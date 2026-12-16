/* G-Kraft-Messer – nutzt die DeviceMotion-API (Beschleunigungssensor inkl. Schwerkraft) */
(function () {
  'use strict';
  // Schutz gegen gemischte Versionen: Passt die Seite nicht zu dieser Programmdatei (z. B. alte Seite aus
  // einem alten Zwischenspeicher), Zwischenspeicher leeren und einmal neu laden.
  try {
    const m = document.querySelector('meta[name="app-version"]');
    if (!m || m.getAttribute('content') !== 'v7') {
      let tried = false;
      try { tried = sessionStorage.getItem('gkraft.reload') === '1'; } catch (e) {}
      if (!tried) {
        try { sessionStorage.setItem('gkraft.reload', '1'); } catch (e) {}
        const go = () => location.replace(location.pathname + '?r=' + Date.now());
        const jobs = [];
        if (window.caches) jobs.push(caches.keys().then((ks) => Promise.all(ks.map((k) => caches.delete(k)))));
        if (navigator.serviceWorker) jobs.push(navigator.serviceWorker.getRegistrations().then((rs) => Promise.all(rs.map((r) => r.unregister()))));
        Promise.all(jobs).then(go, go);
      }
      return;
    }
  } catch (e) { /* weiter */ }
  const G = 9.80665;
  const $ = (id) => document.getElementById(id);
  const VERSION = 'v7';
  const TAU = [0, 0.08, 0.2, 0.45]; // Glättung: Aus, Leicht, Mittel, Stark (Zeitkonstante in s)

  const state = {
    running: false,
    gotEvent: false,
    samples: [],            // letzte Rohwerte für Kalibrierung
    calib: null,            // { up:[x,y,z], fwd:[x,y,z], right:[x,y,z] }
    calibrating: null,      // { until, buf:[] }
    filt: null,             // geglätteter Beschleunigungsvektor
    lastT: 0,
    long: 0, lat: 0, tot: 0,
    peaks: { acc: 0, brake: 0, left: 0, right: 0, tot: 0 },
    trail: [],
    recording: false,
    rec: [],
    recStart: 0,
    wakeLock: null,
    settings: { smooth: 2, invLong: false, invLat: false },
    beepArmed: true,        // Piepton bereit (Hysterese)
    beepCount: 0,           // Anzahl ausgelöster Pieptöne (auch für Tests)
    autoCalOnData: false,   // nach Start automatisch kalibrieren, sobald Sensordaten kommen
    poseSince: 0,           // seit wann die Lage deutlich von der Kalibrierung abweicht
    poseHint: false,
    gravFilt: null,         // langsam geglätteter Rohvektor (für Lageprüfung)
    reorientTimer: null
  };
  let audioCtx = null;
  let beepEnd = 0;          // Zeitpunkt (Audio-Uhr), bis zu dem ein Piepton läuft
  const BEEP_ON = 0.31;     // Piepton ab |quer| >= 0,31 g
  const BEEP_REARM = 0.26;  // erst wieder bereit, wenn |quer| < 0,26 g
  const BEEP_DUR = 1.0;     // Dauer in Sekunden

  // ---------- Hilfsfunktionen Vektoren ----------
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => Math.hypot(a[0], a[1], a[2]);
  const normalize = (a) => { const n = norm(a); return n > 1e-9 ? [a[0] / n, a[1] / n, a[2] / n] : null; };
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  function projectOut(v, axis) { return sub(v, scale(axis, dot(v, axis))); }

  // ---------- Einstellungen speichern ----------
  function loadSettings() {
    // Keine Einstellungen mehr: feste Standardwerte (Glättung Mittel, keine Richtungsumkehr).
    state.settings = { smooth: 2, invLong: false, invLat: false };
    try {
      localStorage.removeItem('gkraft.settings');
      // Gespeicherte Kalibrierung wird bewusst NICHT übernommen: beim Start wird neu kalibriert.
      localStorage.removeItem('gkraft.calib');
    } catch (e) { /* ignorieren */ }
  }
  function saveCalib() { /* nicht mehr gespeichert */ }

  let toastTimer = null;
  const QUIET = ['Kalibriert – bereit', 'Nicht gestartet'];
  function hideToast() {
    const el = $('toast');
    if (el) el.classList.add('hidden');
  }
  function setStatus(text, cls, sticky) {
    const el = $('toast');
    if (!el) return;
    clearTimeout(toastTimer);
    if (!text || QUIET.indexOf(text) >= 0) { hideToast(); return; }
    el.textContent = text;
    el.className = 'toast' + (cls ? ' ' + cls : '');
    if (!sticky) toastTimer = setTimeout(hideToast, 3000);
  }

  // ---------- Piepton ----------
  function unlockAudio() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    } catch (e) { /* kein Ton möglich */ }
  }

  function playBeep() {
    unlockAudio();
    if (!audioCtx) return false;
    const now = audioCtx.currentTime;
    if (now < beepEnd) return false; // kein Überlappen
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'square';
    osc.frequency.value = 1000;
    const fade = 0.015;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.5, now + fade);
    gain.gain.setValueAtTime(0.5, now + BEEP_DUR - fade);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + BEEP_DUR);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + BEEP_DUR + 0.01);
    beepEnd = now + BEEP_DUR;
    return true;
  }

  function checkBeep(lat) {
    const a = Math.abs(lat);
    if (state.beepArmed && a >= BEEP_ON) {
      state.beepArmed = false;
      state.beepCount++;
      playBeep();
    } else if (!state.beepArmed && a < BEEP_REARM) {
      state.beepArmed = true;
    }
  }

  // ---------- Kalibrierung ----------
  // up: Richtung der Schwerkraft-Gegenkraft (nach oben), aus dem Mittelwert im Stillstand.
  // vorwärts: Bildschirm zeigt zum Fahrer, also ist vorne ungefähr die Richtung hinter dem Display (-z),
  // projiziert auf die waagerechte Ebene.
  function computeCalib(avg) {
    const up = normalize(avg);
    if (!up) return null;
    let fwd = projectOut([0, 0, -1], up);
    if (norm(fwd) < 0.25) {
      // Handy liegt flach: Oberkante des Handys (+y) als Vorwärtsrichtung nehmen
      fwd = projectOut([0, 1, 0], up);
      if (norm(fwd) < 0.25) fwd = projectOut([1, 0, 0], up);
    }
    fwd = normalize(fwd);
    const right = normalize(cross(fwd, up));
    return { up, fwd, right, gravity: avg.slice() };
  }

  function startCalibration(text) {
    if (!state.running) { setStatus('Bitte zuerst Start drücken', 'warn'); return; }
    state.calibrating = { until: performance.now() + 1200, buf: [] };
    state.poseSince = 0;
    state.poseHint = false;
    setStatus(typeof text === 'string' ? text : 'Kalibriere … Handy ruhig halten');
  }

  function finishCalibration() {
    const buf = state.calibrating.buf;
    state.calibrating = null;
    if (buf.length < 3) { setStatus('Kalibrierung fehlgeschlagen: keine Sensordaten', 'warn'); return; }
    const avg = [0, 1, 2].map((i) => buf.reduce((s, v) => s + v[i], 0) / buf.length);
    const c = computeCalib(avg);
    if (!c) { setStatus('Kalibrierung fehlgeschlagen', 'warn'); return; }
    state.calib = c;
    state.filt = null;
    state.beepArmed = true;
    saveCalib();
    resetPeaks();
    state.gravFilt = null;
    state.trail = [];
    state.long = 0; state.lat = 0; state.tot = 0;
    setStatus('Kalibriert – bereit', 'ok');
  }

  // ---------- Sensorwerte verarbeiten ----------
  function onMotion(ev) {
    let a = ev.accelerationIncludingGravity;
    if (!a || a.x === null || a.x === undefined) {
      // Fallback: lineare Beschleunigung ohne Schwerkraft ist nicht brauchbar für die Ausrichtung
      return;
    }
    if (!state.gotEvent) {
      state.gotEvent = true;
      $('overlay').classList.add('hidden');
    }
    if (state.autoCalOnData) {
      state.autoCalOnData = false;
      startCalibration('Kalibriere … Handy ruhig halten');
    }
    const v = [a.x, a.y, a.z];
    const now = performance.now();

    if (state.calibrating) {
      state.calibrating.buf.push(v);
      if (now >= state.calibrating.until) finishCalibration();
      return;
    }
    if (!state.calib) return;

    // Lineare Beschleunigung = Messwert minus Ruhewert (Schwerkraft)
    const lin = sub(v, state.calib.gravity);

    // Tiefpass
    const dt = state.lastT ? Math.min(0.2, (now - state.lastT) / 1000) : 0.016;
    state.lastT = now;
    const tau = TAU[state.settings.smooth] || 0;
    if (!state.filt || tau === 0) state.filt = lin.slice();
    else {
      const alpha = 1 - Math.exp(-dt / tau);
      state.filt = state.filt.map((f, i) => f + alpha * (lin[i] - f));
    }

    let lg = dot(state.filt, state.calib.fwd) / G;
    let lt = dot(state.filt, state.calib.right) / G;
    if (state.settings.invLong) lg = -lg;
    if (state.settings.invLat) lt = -lt;
    const tot = Math.hypot(lg, lt);

    state.long = lg; state.lat = lt; state.tot = tot;
    checkBeep(lt);
    const p = state.peaks;
    if (lg > p.acc) p.acc = lg;
    if (-lg > p.brake) p.brake = -lg;
    if (-lt > p.left) p.left = -lt;
    if (lt > p.right) p.right = lt;
    if (tot > p.tot) p.tot = tot;

    state.trail.push({ x: lt, y: lg, t: now });
    while (state.trail.length && now - state.trail[0].t > 2500) state.trail.shift();

    checkPose(v, lin, now);

    if (state.recording) {
      state.rec.push([(now - state.recStart) / 1000, lg, lt, tot, state.speedKmh]);
      if (state.rec.length % 20 === 0) $('recInfo').textContent = 'Aufzeichnung läuft: ' + state.rec.length + ' Werte';
    }
  }

  // Lageprüfung: Weicht die Richtung der Schwerkraft länger als 3 s um mehr als 15°
  // von der Kalibrierung ab, während kaum Bewegung herrscht (|Messwert| nahe g), Hinweis zeigen.
  function checkPose(v, lin, now) {
    if (!state.gravFilt) state.gravFilt = v.slice();
    else state.gravFilt = state.gravFilt.map((f, i) => f + 0.05 * (v[i] - f));
    const gf = state.gravFilt;
    const n = norm(gf);
    const calm = Math.abs(norm(v) - norm(state.calib.gravity)) < 0.12 * G;
    let changed = false;
    if (calm && n > 1e-6) {
      const c = dot(gf, state.calib.up) / n;
      changed = c < Math.cos(15 * Math.PI / 180);
    }
    if (changed) {
      if (!state.poseSince) state.poseSince = now;
      if (!state.poseHint && now - state.poseSince > 3000) {
        state.poseHint = true;
        setStatus('Lage geändert – bitte neu kalibrieren', 'warn', true);
      }
    } else {
      state.poseSince = 0;
      if (state.poseHint && calm) {
        state.poseHint = false;
        setStatus('Kalibriert – bereit', 'ok');
      }
    }
  }

  // Bildschirm gedreht: nach kurzer Beruhigungszeit automatisch neu kalibrieren
  function onOrientationChange() {
    if (!state.running) return;
    clearTimeout(state.reorientTimer);
    state.reorientTimer = setTimeout(() => {
      if (state.running && state.gotEvent) startCalibration('Bildschirm gedreht – kalibriere … Handy ruhig halten');
    }, 1000);
  }
  window.addEventListener('orientationchange', onOrientationChange);
  if (screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener('change', onOrientationChange);

  // ---------- Anzeige ----------
  const fmt = (x) => (Math.abs(x) < 0.005 ? 0 : x).toFixed(2);
  function updateNumbers() {
    $('vLong').textContent = fmt(state.long);
    $('vLat').textContent = fmt(state.lat);
    $('vTot').textContent = fmt(state.tot);
    $('sLong').textContent = state.long > 0.03 ? 'g Beschleunigen' : state.long < -0.03 ? 'g Bremsen' : 'g';
    $('sLat').textContent = state.lat > 0.03 ? 'g rechts' : state.lat < -0.03 ? 'g links' : 'g';
    const p = state.peaks;
    $('pAcc').textContent = fmt(p.acc) + ' g';
    $('pBrake').textContent = fmt(p.brake) + ' g';
    $('pLeft').textContent = fmt(p.left) + ' g';
    $('pRight').textContent = fmt(p.right) + ' g';
    $('pTot').textContent = fmt(p.tot) + ' g';
  }

  const canvas = $('plot');
  const ctx = canvas.getContext('2d');
  function draw() {
    const wrap = canvas.parentElement;
    let size;
    if (window.matchMedia("(orientation: landscape)").matches) {
      // Querformat: Scheibe so groß wie die Höhe (kleiner Rand), höchstens halbe Breite
      size = Math.max(120, Math.floor(Math.min(window.innerHeight - 4, window.innerWidth * 0.5)));
    } else {
      size = Math.max(120, Math.min(wrap.clientWidth, wrap.clientHeight));
    }
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(size * dpr)) {
      canvas.width = Math.round(size * dpr);
      canvas.height = Math.round(size * dpr);
      canvas.style.width = size + 'px';
      canvas.style.height = size + 'px';
      document.documentElement.style.setProperty('--disc', (size + 12) + 'px');
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cx = size / 2, cy = size / 2;
    const maxG = 1.25;
    const R = size / 2 - 22;
    const k = R / maxG;
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#0f151c';
    ctx.beginPath(); ctx.arc(cx, cy, R + 4, 0, Math.PI * 2); ctx.fill();

    // Achsen
    ctx.strokeStyle = '#2a3542'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy); ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R); ctx.stroke();

    // Ringe
    ctx.font = Math.round(size / 32) + 'px system-ui, sans-serif';
    [0.25, 0.5, 0.75, 1.0].forEach((g) => {
      ctx.strokeStyle = g === 1.0 ? '#4a5a6c' : '#2f3b49';
      ctx.lineWidth = g === 1.0 ? 2 : 1;
      ctx.beginPath(); ctx.arc(cx, cy, g * k, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#6b7a8a';
      ctx.fillText(g.toFixed(2).replace('.', ','), cx + 3, cy - g * k - 3);
    });

    // Beschriftung
    ctx.fillStyle = '#8a98a8';
    ctx.textAlign = 'center';
    const fs = Math.round(size / 30);
    ctx.font = fs + 'px system-ui, sans-serif';
    ctx.fillText('Beschleunigen', cx, cy - R - 6);
    ctx.fillText('Bremsen', cx, cy + R + fs + 2);
    ctx.save(); ctx.translate(cx - R - 6, cy); ctx.rotate(-Math.PI / 2); ctx.fillText('links', 0, 0); ctx.restore();
    ctx.save(); ctx.translate(cx + R + 6, cy); ctx.rotate(Math.PI / 2); ctx.fillText('rechts', 0, 0); ctx.restore();
    ctx.textAlign = 'start';

    const toXY = (lat, lg) => {
      let x = lat, y = lg;
      const m = Math.hypot(x, y);
      if (m > maxG) { x *= maxG / m; y *= maxG / m; }
      return [cx + x * k, cy - y * k];
    };

    // Spur
    const now = performance.now();
    for (let i = 1; i < state.trail.length; i++) {
      const a = state.trail[i - 1], b = state.trail[i];
      const age = (now - b.t) / 2500;
      const [x1, y1] = toXY(a.x, a.y), [x2, y2] = toXY(b.x, b.y);
      ctx.strokeStyle = 'rgba(255,176,32,' + Math.max(0, 0.8 * (1 - age)).toFixed(3) + ')';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }

    // Punkt
    const [dx, dy] = toXY(state.lat, state.long);
    ctx.fillStyle = state.calib ? '#ff4d4d' : '#555';
    ctx.beginPath(); ctx.arc(dx, dy, Math.max(7, size / 40), 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();

    if (!state.calib && state.running) {
      ctx.fillStyle = '#ffb020';
      ctx.textAlign = 'center';
      ctx.font = 'bold ' + Math.round(size / 20) + 'px system-ui, sans-serif';
      ctx.fillText('Bitte kalibrieren', cx, cy - size / 8);
      ctx.textAlign = 'start';
    }
    updateNumbers();
    requestAnimationFrame(draw);
  }

  function resetPeaks() {
    state.peaks = { acc: 0, brake: 0, left: 0, right: 0, tot: 0 };
  }


  // ---------- GPS-Geschwindigkeit ----------
  let geoWatch = null;
  state.speedKmh = null;
  function showSpeed() {
    const el = $('vSpeed');
    if (el) el.textContent = state.speedKmh === null ? '–' : String(state.speedKmh);
  }
  function startGps() {
    stopGps();
    if (!navigator.geolocation) { setStatus('GPS ist in diesem Browser nicht verfügbar', 'warn'); return; }
    try {
      geoWatch = navigator.geolocation.watchPosition((pos) => {
        const sp = pos && pos.coords ? pos.coords.speed : null;
        state.speedKmh = (sp === null || sp === undefined || !isFinite(sp) || sp < 0) ? null : Math.round(sp * 3.6);
        showSpeed();
      }, (err) => {
        state.speedKmh = null;
        showSpeed();
        if (err && err.code === 1) setStatus('Standort nicht erlaubt – keine GPS-Geschwindigkeit', 'warn');
      }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
    } catch (e) { /* GPS nicht möglich */ }
  }
  function stopGps() {
    if (geoWatch !== null) { try { navigator.geolocation.clearWatch(geoWatch); } catch (e) {} geoWatch = null; }
    state.speedKmh = null;
    showSpeed();
  }

  // ---------- Wake Lock ----------
  async function requestWakeLock() {
    try {
      if ('wakeLock' in navigator) {
        state.wakeLock = await navigator.wakeLock.request('screen');
        state.wakeLock.addEventListener('release', () => { state.wakeLock = null; });
      }
    } catch (e) { /* z. B. Energiesparmodus */ }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.running) requestWakeLock();
  });

  // ---------- Start ----------
  async function start() {
    unlockAudio(); // im Tipp auf „Start“, damit Android den Ton erlaubt
    try {
      const el = document.documentElement;
      if (!document.fullscreenElement && el.requestFullscreen) {
        const fp = el.requestFullscreen({ navigationUI: 'hide' });
        if (fp && fp.catch) fp.catch(() => {});
      }
    } catch (e) { /* Vollbild nicht möglich */ }
    if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
      try {
        const res = await DeviceMotionEvent.requestPermission();
        if (res !== 'granted') {
          showOverlay('Der Zugriff auf die Bewegungssensoren wurde nicht erlaubt. Bitte Seite neu laden und erneut versuchen.');
          return;
        }
      } catch (e) {
        showOverlay('Die Bewegungssensoren konnten nicht aktiviert werden: ' + (e && e.message ? e.message : e));
        return;
      }
    }
    if (!('DeviceMotionEvent' in window)) {
      showOverlay('Dieses Gerät bzw. dieser Browser liefert keine Bewegungssensordaten.');
      return;
    }
    state.running = true;
    state.gotEvent = false;
    state.autoCalOnData = true;
    state.calib = null;
    window.removeEventListener('devicemotion', onMotion);
    window.addEventListener('devicemotion', onMotion);
    requestWakeLock();
    startGps();
    $('overlay').classList.add('hidden');
    $('btnStart').textContent = 'Stopp';
    $('btnStart').classList.add('running');
    setTimeout(() => {
      if (!state.gotEvent) {
        showOverlay('Es kommen keine Sensordaten an. Bitte die Seite auf dem Handy in Chrome oder Samsung Internet öffnen (https), nicht in einer eingebetteten Ansicht. Falls ein Energiesparmodus aktiv ist, diesen ausschalten und erneut auf Start tippen.');
        setStatus('Keine Sensordaten', 'warn');
      }
    }, 2000);
  }


  // Kleiner Knopf: nach dem Start „Stopp“. Stoppen beendet die Sensoren und setzt die Anzeige zurück.
  function stop() {
    state.running = false;
    state.autoCalOnData = false;
    state.calibrating = null;
    window.removeEventListener('devicemotion', onMotion);
    stopGps();
    state.calib = null;
    state.filt = null;
    state.trail = [];
    state.long = 0; state.lat = 0; state.tot = 0;
    state.poseSince = 0; state.poseHint = false;
    clearTimeout(state.reorientTimer);
    if (state.recording) toggleRec();
    if (state.wakeLock) { try { state.wakeLock.release(); } catch (e) {} state.wakeLock = null; }
    $('btnStart').textContent = 'Start';
    $('btnStart').classList.remove('running');
    hideToast();
    showOverlay('Gestoppt. Tippe bei stehendem Auto auf „Start“. Die App kalibriert sich dann automatisch.');
  }

  function showOverlay(text) {
    $('overlayText').textContent = text;
    $('overlay').classList.remove('hidden');
  }

  // ---------- Aufzeichnung ----------
  function toggleRec() {
    if (!state.recording) {
      state.recording = true;
      state.rec = [];
      state.recStart = performance.now();
      $('btnRec').textContent = 'Aufzeichnung stoppen';
      $('btnRec').classList.add('rec');
      $('recInfo').textContent = 'Aufzeichnung läuft';
    } else {
      state.recording = false;
      $('btnRec').textContent = 'Aufzeichnung starten';
      $('btnRec').classList.remove('rec');
      $('recInfo').textContent = 'Aufzeichnung beendet: ' + state.rec.length + ' Werte';
      $('btnCsv').disabled = state.rec.length === 0;
    }
  }

  function exportCsv() {
    if (!state.rec.length) return;
    const lines = ['# G-Kraft ' + VERSION, 'zeit;laengs_g;quer_g;gesamt_g;speed_kmh'];
    for (const r of state.rec) lines.push(r.slice(0, 4).map((x) => x.toFixed(3).replace('.', ',')).join(';') + ';' + (r[4] === null || r[4] === undefined ? '' : String(r[4])));
    const blob = new Blob(['\ufeff' + lines.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const a = document.createElement('a');
    a.href = url;
    a.download = 'gkraft_' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '_' + pad(d.getHours()) + pad(d.getMinutes()) + '.csv';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 2000);
  }

  // ---------- Initialisierung ----------
  loadSettings();

  $('btnStart').addEventListener('click', () => { if (state.running) stop(); else start(); });
  $('btnOverlayStart').addEventListener('click', start);
  $('btnCal').addEventListener('click', startCalibration);
  $('btnReset').addEventListener('click', resetPeaks);
  $('btnRec').addEventListener('click', toggleRec);
  $('btnCsv').addEventListener('click', exportCsv);

  requestAnimationFrame(draw);

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded) return;
      reloaded = true;
      // Neue Version hat übernommen: einmal neu laden, außer gerade läuft eine Aufzeichnung
      if (!state.recording) location.reload();
    });
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
        reg.update().catch(() => {});
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') reg.update().catch(() => {});
        });
      }).catch(() => {});
    });
  }

  window.__gkraftVersion = VERSION;
  try { console.info('G-Kraft ' + VERSION); } catch (e) {}

  // Für Tests
  window.__gkraft = state;
})();

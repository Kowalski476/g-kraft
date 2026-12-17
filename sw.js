const VERSION = 'v8';
const CACHE = 'gkraft-v8';
const ASSETS = [
  './style.css?v=' + VERSION.slice(1),
  './app.js?v=' + VERSION.slice(1),
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png'
];
const PAGES = ['./', './index.html'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    // Alles frisch aus dem Netz laden (am HTTP-Cache vorbei), damit nie alte und neue Dateien gemischt werden.
    for (const u of PAGES.concat(ASSETS)) {
      const res = await fetch(new Request(u, { cache: 'reload' }));
      if (!res.ok) throw new Error('Precache fehlgeschlagen: ' + u);
      await c.put(u, res);
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function fromCache(key) {
  const c = await caches.open(CACHE);
  return c.match(key);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    // Seite: immer die Seite DIESER Version ausliefern (aus dem eigenen Cache), damit nie eine Seite
    // einer anderen Version mit den Dateien dieser Version gemischt wird.
    e.respondWith((async () => {
      const cached = (await fromCache('./index.html')) || (await fromCache('./'));
      if (cached) {
        // Im Hintergrund aktualisieren, aber nur mit einer Seite derselben Version.
        e.waitUntil((async () => {
          try {
            const res = await fetch(new Request(req.url, { cache: 'no-store' }));
            if (res.ok) {
              const txt = await res.clone().text();
              if (txt.indexOf('name="app-version" content="' + VERSION + '"') >= 0) {
                const c = await caches.open(CACHE);
                await c.put('./index.html', res.clone()); await c.put('./', res.clone());
              }
            }
          } catch (err) { /* offline */ }
        })());
        return cached;
      }
      try {
        return await fetch(req, { cache: 'no-store' });
      } catch (err) {
        return Response.error();
      }
    })());
    return;
  }

  const file = url.pathname.split('/').pop();
  const versioned = url.searchParams.get('v');
  if ((file === 'app.js' || file === 'style.css') && versioned) {
    // Versionierte Dateien: aus dem Cache dieser Version, sonst Netz. Nie eine Datei einer anderen Version liefern.
    e.respondWith((async () => {
      const key = './' + file + '?v=' + versioned;
      const hit = await fromCache(key);
      if (hit) return hit;
      try {
        const res = await fetch(req, { cache: 'no-store' });
        if (res.ok && versioned === VERSION.slice(1)) { const c = await caches.open(CACHE); await c.put(key, res.clone()); }
        return res;
      } catch (err) {
        return Response.error();
      }
    })());
    return;
  }

  e.respondWith((async () => {
    try {
      const res = await fetch(req, { cache: 'no-cache' });
      if (res.ok) { const c = await caches.open(CACHE); await c.put(req, res.clone()); }
      return res;
    } catch (err) {
      return (await fromCache(req)) || Response.error();
    }
  })());
});

# G-Kraft-Messer

Eine kleine Web-App (PWA), die mit dem Beschleunigungssensor des Handys die G-Kräfte im Auto misst: **längs** (Beschleunigen +, Bremsen −), **quer** (links/rechts) und **gesamt**.

**Adresse:** https://kowalski476.github.io/g-kraft/

Die App läuft im Browser, es muss nichts aus dem Play Store installiert werden. Nach dem ersten Laden funktioniert sie auch offline.

## Zum Startbildschirm hinzufügen

1. Die Adresse oben auf dem Samsung-Handy in **Chrome** oder **Samsung Internet** öffnen.
2. **Chrome:** oben rechts auf die drei Punkte tippen → **Zum Startbildschirm hinzufügen** → **Installieren** (oder **Hinzufügen**).
   **Samsung Internet:** unten rechts auf das Menü (drei Striche) tippen → **Seite hinzufügen zu** → **Startbildschirm**.
3. Danach startet „G-Kraft“ wie eine normale App vom Startbildschirm, im Vollbild.

## Bedienung

1. Handy in die Halterung legen (hochkant oder quer, Bildschirm zum Fahrer). Im Querformat passt alles auf einen Bildschirm.
2. Bei **stehendem Auto** auf **Start** tippen. Damit werden die Sensoren aktiviert, der Bildschirm bleibt an und die App wechselt nach Möglichkeit ins Vollbild. Die App kalibriert sich dabei automatisch (ca. 1 Sekunde, Handy ruhig halten).
3. Wenn das Handy danach anders in der Halterung liegt oder der Bildschirm gedreht wurde, bei stehendem Auto auf **Kalibrieren** tippen. Nach dem Drehen des Bildschirms kalibriert sich die App auch selbst neu. Wenn sich die Lage des Handys deutlich geändert hat, zeigt die App „Lage geändert – bitte neu kalibrieren“ an.
4. Die Anzeige zeigt den Punkt im G-Kreis (Ringe bei 0,25 / 0,5 / 0,75 / 1,0 g) mit Spur, die großen Werte und die Spitzenwerte.
5. **Spitzen zurücksetzen** setzt die Maximalwerte zurück.
6. Zeigt die App beim Beschleunigen Minus, unter **Einstellungen** (im Querformat über das Zahnrad ⚙ oben) „Längs-Richtung umkehren“ einschalten. Zeigt sie in der Linkskurve „links“ statt „rechts“, „Quer-Richtung umkehren“ einschalten. Dort lässt sich auch die Glättung wählen (Aus / Leicht / Mittel / Stark).
7. **Piepton:** Sobald die Querbeschleunigung (nach links oder rechts) 0,31 g oder mehr erreicht, piept das Handy eine Sekunde lang. Der nächste Piepton kommt erst, wenn die Querbeschleunigung wieder unter 0,26 g gefallen ist. Der Piepton funktioniert erst nach dem Kalibrieren. Mit **Ton testen** hörst du, wie laut der Piepton ist; die Lautstärke stellst du mit den Lautstärketasten des Handys ein (Medienlautstärke).
8. Optional: **Aufzeichnung starten/stoppen** und danach **CSV exportieren** (Spalten: zeit, laengs_g, quer_g, gesamt_g).

Wenn nach dem Start keine Sensordaten kommen, zeigt die App eine Meldung an. Die Seite muss über https geöffnet sein (die Adresse oben ist https).

Hinweis: Die Werte sind Messwerte des Handy-Sensors und nur zur Information gedacht. Nicht während der Fahrt bedienen.

## Dateien

- `index.html`, `style.css`, `app.js` – die App
- `manifest.webmanifest`, `sw.js` – Installation und Offline-Betrieb
- `icon-192.png`, `icon-512.png` – App-Symbole
- `.nojekyll` – für GitHub Pages

Gehostet mit GitHub Pages (Branch `main`, Ordner `/`).

Die kleine Anzeige „v4“ neben „G-Kraft“ zeigt die Version der App.

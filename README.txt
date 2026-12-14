LOS. V0.45 – PWA

1. Alle Dateien dieses Ordners gemeinsam auf einen statischen HTTPS-Webhost laden (z. B. GitHub Pages oder Netlify).
2. Die HTTPS-Adresse auf dem Handy in Chrome öffnen.
3. Menü ⋮ > App installieren / Zum Startbildschirm hinzufügen. Alternativ Einstellungen > LOS. als App, falls der Browser die Installation anbietet.
4. Standortfreigabe bei Bedarf erlauben.

Lokaler Test auf einem PC: python -m http.server 8000 (in diesem Ordner), http://localhost:8000 öffnen. Die LAN-IP ist nicht gleich localhost und benötigt HTTPS für Standort/PWA.

Der Service Worker speichert nur die App-Oberfläche, keine VGN-/DB-Abfragen und keine API-Schlüssel. Live-Daten erfordern Internet. Standortdaten werden nicht dauerhaft gespeichert. Einstellungen aus einer lokal geöffneten HTML-Datei werden nicht automatisch in die HTTPS-App übernommen. DB-Schlüssel lokal eingeben, nicht ins Hosting-Repository schreiben.

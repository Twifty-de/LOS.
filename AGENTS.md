# LOS. – Entwicklungsregeln für KI-Agenten

## Ziel und Produkt
LOS. ist ein persönlicher ÖPNV-Navigator und Abfahrtsmonitor. Primäres Zielgerät ist ein fest installiertes 7-Zoll-Touchdisplay am Raspberry Pi im Flur (Querformat, Browser/Kioskmodus). Priorität haben verlässliche Verkehrsinformationen, eine ruhige, intuitive Bedienung und schnelle Darstellung auf diesem Gerät. Smartphone, Tablet und Desktop bleiben vollständig unterstützt. Die App ist deutschsprachig.

## Arbeitsweise
- Vor Änderungen den aktuellen Stand, vorhandene Dokumentation, Dateien und betroffene Funktionen prüfen. Der derzeitige Einstiegspunkt ist index.html; keine Build-Architektur oder Testbefehle voraussetzen, sondern zunächst ermitteln.
- Kleine, nachvollziehbare Änderungen auf einem eigenen Branch durchführen. Bestehende Nutzerfunktionen, Einstellungen, gespeicherte Favoriten und PWA-Funktionalität erhalten.
- Keine direkten Pushes auf main, automatischen Merges oder Live-Releases ohne ausdrückliche Freigabe. Pull Requests mit klarer Beschreibung, Risiken, Tests und ggf. Screenshots vorbereiten.
- Keine unnötigen Abhängigkeiten oder Framework-Wechsel. Größere Refactorings begründen und in überprüfbare Schritte teilen.
- Keine Zugangsdaten, API-Schlüssel, privaten Ortsdaten oder Logs mit persönlichen Daten committen. Externe Eingaben sicher behandeln, HTML-Injektionen verhindern und externe API-Limits respektieren.

## UX und Design
- 7-Zoll-Display-first und responsive: zuerst die kleinen Querformat-Viewports des Wandgeräts berücksichtigen; Smartphone, Hochformat und große Abfahrtsmonitore ebenfalls prüfen. Klare visuelle Hierarchie, ausreichend große Touch-Ziele, konsistente Abstände und gut lesbare Informationen. Keine überladenen Ansichten.
- Bedienung über Tastatur, sichtbarer Fokus, ausreichender Kontrast und reduzierte Bewegung berücksichtigen. Kritische Informationen nicht allein durch Farbe vermitteln.
- Ziel: fünf deutlich unterschiedliche, in sich stimmige Themes. Bestehende Nutzereinstellungen bei einer Umstellung sinnvoll migrieren. Skandi Warm verwendet warme Braun-, Beige- und Sandtöne statt unpassender grüner Akzente; Verkehrs- und Warnfarben funktional erhalten.
- Lade-, Leer-, Fehler- und Offline-Zustände verständlich gestalten. Keine erfundenen Echtzeitdaten.

## Primäres Zielgerät: Raspberry Pi mit 7-Zoll-Touchdisplay
- Vollbild im Querformat, zunächst mit CSS-Viewport 1024 × 600 und zusätzlich 800 × 480 testen. Das genaue Panel, die tatsächliche CSS-Auflösung, Skalierung, Pi-Modell und Browser-Version vor gerätespezifischen Annahmen verifizieren.
- Wandgerät im Flur: dekorative Standby-Uhr, per Berührung große, klare Navigationsbuttons öffnen; Verbindung auswählen und anschließend bildschirmfüllend mit prominentem, fortlaufendem Countdown anzeigen. Einfacher Rückweg zu Navigation und Uhr.
- Die wichtigsten Informationen müssen ohne horizontales Scrollen oder verdeckte Bedienelemente sichtbar sein. Sekundäre Details bei Bedarf einklappbar oder scrollbar. Lesbarkeit aus etwas Abstand, klare Touch-Ziele (möglichst mindestens 44 × 44 CSS-Pixel), keine Hover-abhängigen Aktionen, kein Zwang zu Maus oder Tastatur. Alle fünf Themes auf diesem Display prüfen.
- Chromium-kompatiblen Kiosk-/Vollbildbetrieb auf Raspberry Pi OS berücksichtigen. Effiziente Aktualisierungen, begrenzte Animationen und Netzwerkanfragen; keine unnötigen Hintergrundprozesse. Längerer Betrieb, Wiederverbindung nach Netzausfall, Neuladen und Wiederherstellung der Anzeige prüfen. Alte Verkehrsdaten ausdrücklich als veraltet markieren.
- Browser-Viewport-Tests sind keine echten Hardwaretests. Physische Touch-Bedienung, Performance und Dauerbetrieb am Raspberry Pi nur als verifiziert melden, wenn tatsächlich am Gerät getestet. Andernfalls offen ausweisen.

## Suche
- Suchintention berücksichtigen: Haltestelle, Straße, Adresse, Ort und Geschäft/POI als unterschiedliche Typen kennzeichnen; Ortszusatz bzw. Stadtteil bei Mehrdeutigkeit anzeigen.
- Relevante exakte Namen und plausible Typen bevorzugen, aber Suchintention nicht übermäßig aggressiv erzwingen. Beispieltests: Lorenzkirche, eine konkrete Straße, Edel & Weiß (Zahnarzt als POI, sofern Datenquelle verfügbar).
- Echte Dubletten anhand stabiler IDs, Typ, Name und ggf. Lage zusammenführen; unterschiedliche Haltestellen, Richtungen oder tatsächlich verschiedene Orte nicht blind verschmelzen.
- Suchanfragen entprellen; verspätete Antworten älterer Anfragen dürfen neuere Ergebnisse nicht überschreiben. Datenquellenfehler sichtbar und verständlich behandeln.

## Qualität und Freigabe
- Vor Änderungen reproduzierbare Ausgangslage ermitteln. Nach Änderungen vorhandene Tests ausführen; geeignete Regressionstests ergänzen.
- Wo möglich im Browser prüfen: Suche, Routenauswahl, Abfahrtsmonitor, Countdown, Verzögerungen, Ausfälle, Umstiege, Favoriten, Einstellungen, Themen, Neuladen und PWA-Cache/Updates.
- Pflichtprüfungen: 1024 × 600 und 800 × 480 im Querformat als 7-Zoll-Kiosk-Testgrößen, schmale Smartphone-Ansicht im Hoch- und Querformat und Desktop/Monitor. Für sichtbare Änderungen möglichst Screenshots der beiden Kiosk-Testgrößen beilegen. Live-API-Tests und reproduzierbare Tests mit Fixtures unterscheiden.
- Performance, Netzwerkanfragen, Rendering, Fehlermeldungen und Barrierefreiheit prüfen. Tote Codepfade nur entfernen, wenn ihre Nichtverwendung belegt ist.
- Abschlussbericht auf Deutsch: Änderungen, tatsächlich durchgeführte Tests und Ergebnisse, nicht geprüfte Punkte, Risiken, offene Entscheidungen und PR-Link. Niemals bestandene Tests oder Veröffentlichung behaupten, wenn nicht bestätigt.
- Priorität: Korrektheit und Stabilität vor kosmetischen Änderungen; bestehende Funktionen vor neuen Extras. Bei Konflikten mit dem konkreten Nutzerauftrag Rückfrage bzw. begründete sichere Annahme dokumentieren.

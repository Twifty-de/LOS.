# LOS. 0.49.2 – gemeinsames Test-Update

Erste Zieltreffer erscheinen, sobald VGN oder Photon antworten. Im Querformat blättert der Abfahrtsmonitor passend zur verfügbaren Höhe und zeigt die nächste erreichbare Abfahrt samt Loszeit. Bei einer Fahrtwarnung lässt sich eine Ersatzverbindung prüfen und bewusst auswählen. Der Vorschlag kennzeichnet Sollzeiten und Prognosen getrennt.

## Integration

GitHub Pages meldete den Build von `254bbd6` als erfolgreich. Dieser Stand auf `main` enthält 0.49.1. Der direkte HTTP-Abruf des öffentlichen Manifests aus der Testumgebung lieferte 403. Für den Update-Test kamen alle sechs Originaldateien der App aus genau diesem Build zum Einsatz.

- #5 bis `e8df51b` basiert auf dem bereits in main enthaltenen `8ece041`. Übernommen wurden nur die beiden nachfolgenden Such- und Update-Commits.
- #6 bis `6d5aae6` liefert das Blättern, #7 bis `e82c4ef` setzt darauf auf. Die zwei zusätzlichen Commits ergänzen Empfehlung, Loszeit und stabile Zeilen.
- #8 bis `66f770f` stammt direkt von `254bbd6` und ergänzt den Ersatzvorschlag in der Fahrtansicht.
- Die Textkonflikte betrafen die gemeinsame lange HTML-Zeile, angrenzende Styles und Zustandsvariablen sowie am selben Dateiende ergänzte Browserfälle. Versionsanzeige, Monitorsteuerung und Fahrtbedienung wurden zusammengeführt. Alle Testdefinitionen der vier Drafts sind enthalten. Der DB-/OpenBoards-Prototyp war außerhalb des Umfangs.

## Browserprüfung

Chromium 156, Einstieg über die Standby-Uhr der lokal per HTTP ausgelieferten App. Playwright verwendete kontrollierte Verkehrsantworten und simulierte Touch- und Tastatureingaben. Reproduzierbar mit `python3 -m http.server 8765 --bind 127.0.0.1` im Repository und `node --test tests/regression.cjs` in einem zweiten Terminal.

- **Suche:** Beide Antwortreihenfolgen liefern bedienbare Teiltreffer. Späte Antworten erhalten Trefferidentität und Fokus auf Filter oder „Mehr“. Geprüft wurden auch Entprellung, Abbruch, Teilausfall, Favoriten und Navigation.
- **Monitor:** Zwei Haltestellen, chronologische Seiten, Wegzeit und Puffer, Wechsel der Empfehlung, Ausfall, reine Sollzeit, Datenalter und Wiederherstellung. Der Geometrietest prüft die Scrollmaße von Dokument, Anzeigepanel und Ergebnisliste sowie vollständige sichtbare Zeilen.
- **Fahrt:** Aus der gewählten Fahrt einen Ausfall anzeigen, Alternative suchen, Vorschlag prüfen und erst nach Bestätigung wechseln. Alte Antworten, unpassende Fahrten, vergangene Abfahrten und nicht erreichbare Umstiege wurden verworfen. Reine Fahrplandaten, teilweise vorhandene und vollständige Prognosen wurden getrennt geprüft.
- **Darstellung:** 1024 × 600, 800 × 480, 360 × 780, 780 × 360 und 1440 × 900. OLED Night, Skandi Warm, Transit Mono, Glass Metro und Timetable Pro wurden in der Viewport-Matrix geprüft.
- **PWA:** Installation von 0.49.1 mit nativem Service Worker. Nach dem Dateiaustausch das Update über den App-Dialog anwenden, Versionswechsel und Bereinigung des alten Shell-Caches prüfen. Anschließend die Seite schließen und in einem neuen Tab desselben offline geschalteten Browserprofils wieder öffnen.

**Ergebnis:** 24 Browserfälle bestanden, 0 fehlgeschlagen, 0 übersprungen. Nach dem Offline-Start waren der markierte Favorit, Skandi Warm und der individuell eingestellte Puffer von sieben Minuten erhalten.

| Querformat mit langen Zielnamen | Frische Daten | Beide Abrufe fehlerhaft | Ein später Fehler | Veraltete Daten |
| --- | ---: | ---: | ---: | ---: |
| 1024 × 600 | 5 | 4 | 5 | 4 |
| 800 × 480 | 4 | 3 | 4 | 3 |
| 780 × 360 | 2 | 2 | 2 | 2 |

Die Zahlen geben vollständig sichtbare Abfahrten auf der ersten Seite an. Ein erster Test erwartete bei jeder Warnung weniger Zeilen. Bei 780 × 360 passten die Warnungen in den freien Raum unter zwei mehrzeiligen Zielen. Der Test prüft hier die tatsächlichen Grenzen und Scrollmaße. Die ursprünglichen Fälle mit kurzen Zielen prüfen weiterhin, dass die Anzahl bei zwei Fehlern abnimmt.

## Bildschirmfotos

Der Monitor zeigt synthetische Abfahrten in Skandi Warm. „Musterwald“ ist die empfohlene erreichbare Fahrt.

![Monitor mit Loszeit bei 1024 × 600](monitor-loszeit-1024.png)

![Monitor mit Loszeit bei 800 × 480](monitor-loszeit-800.png)

## Grenzen und Risiken

Die nutzbare Zeilenzahl hängt von Schriftmetriken, Skalierung und Meldungslänge ab. Die Verkehrsantworten sind reproduzierbare Testdaten. Tatsächliche Ausfälle, Antwortzeiten der Live-Anbieter, physische Touchbedienung, Display-Lesbarkeit und Dauerbetrieb auf dem Raspberry Pi wurden in diesem Lauf nicht geprüft. Der Offline-Neustart erfolgte im Browserprofil ohne Neustart des Betriebssystems.

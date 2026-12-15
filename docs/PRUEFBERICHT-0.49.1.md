# LOS. – Prüfung von 0.49.0 und Änderungen für 0.49.1

Ausgangspunkt war Commit `824a760`. Die Priorität richtet sich danach, ob jemand wegen der Anzeige eine falsche Fahrtentscheidung treffen, Daten verlieren oder die App nicht bedienen könnte. Der Bericht unterscheidet beobachtete Fehler von Risiken aus der Codeprüfung.

## Kritische Fehler

| Befund und Auswirkung | Stand im Branch |
|---|---|
| Beim Öffnen der Fahrt setzte `openFocus` den Stand auf die aktuelle Uhrzeit. Nach einem fehlgeschlagenen Abruf erschien die alte Fahrt wieder aktuell. Die Warnung am Ende der Liste konnte außerhalb des sichtbaren Bereichs liegen. | Behoben. Die Fahrt übernimmt die Abrufzeit der Liste. Fehler erscheinen vor den Ergebnissen. Nach zwei Minuten warnt die App auch ohne erneute Antwort. |
| Nach einer Ausfallmeldung konnten eine leere Folgeantwort oder ein Netzfehler den Countdown wieder aktivieren. Ein Ausfall auf Ebene der ganzen Verbindung wurde übersehen. | Behoben für die geprüften Ausfallfelder. Eine eindeutige neue Fahrtmeldung ist nötig, um den Ausfall aufzuheben. Beim Zurückgehen verschwindet das alte Angebot. |
| Bei negativer Umstiegszeit lief der Countdown weiter. Bei 800 × 480 lag der Warntext im Test unter dem sichtbaren Ausschnitt. | Der Fahrtmodus zeigt anstelle der Aufforderung zum Aufbruch den rechnerisch verpassten Anschluss. Die Warnung steht vor den Zeitangaben. |
| Gleichnamige Ziele desselben Typs konnten trotz verschiedener IDs den bisherigen Favoriten ersetzen. | Behoben für Ziele mit eindeutiger ID. Ältere Einträge ohne ID bleiben über den Namen nutzbar. Frühere Überschreibungen lassen sich nicht rekonstruieren. |
| Negative oder geleerte Wegzeiten konnten im Monitor zu einer falschen Loszeit führen. | Die App prüft die Hauptwegzeit und den Puffer vor Berechnung und Speicherung. |

## Wichtige Optimierungen

| Thema | Befund und Stand |
|---|---|
| Suche und Dubletten | **Behoben.** VGN lieferte für Lorenzkirche ohne Formatangabe ganzzahlige Koordinaten. Mit expliziten WGS84-Dezimalgraden lässt sich die Haltestelle mit den nahe gelegenen OSM-Eingängen zusammenführen. Unterschiedliche VGN-IDs bleiben getrennt. POIs mit abweichenden Adressen bleiben erhalten. |
| Ortstypen | **Behoben.** Photon liefert für Königstraße 12 den Schlüssel `place=house`. Die Suche zeigt nun „Adresse“. Edel & Weiss erscheint als Zahnarztpraxis. Bei einem Teilausfall gibt es auch bei leerer Ergebnisliste einen Hinweis. |
| Navigation und Bedienbarkeit | **Verbessert.** Tastaturfokus auf Uhr und Startmenü, größere Suchfilter, Löschtaste, Navigation und Einstellungen. Eine fehlgeschlagene Erstanfrage zeigt keine laufende Suche mehr an. |
| Daten und Sicherheit | **Verbessert.** Defekte lokale Listeneinträge werden abgefangen. Wegzeiten aus dem Speicher werden vor der HTML-Ausgabe in Zahlen umgewandelt. HTML im Test-Zielnamen blieb Text. DB-Zugangsdaten gehören nicht zu den gespeicherten Präferenzen. |
| Standby | **Verbessert.** Die verdeckten Listen werden im Standby nicht mehr sekündlich aktualisiert. Der Fahrtmodus behält seinen Sekundentakt. |
| Datenqualität | **Offen.** Fehlende Prognosen bleiben Sollzeiten. Die Abdeckung der VGN-Prognosen und die Ausfallkennzeichen je Verkehrsmittel müssen weiter mit realen Fällen geprüft werden. Keine Verspätungen aus fehlenden Feldern ableiten. |
| Suche | **Offen.** Gleichnamige Haltestellen mit unterschiedlichen IDs können trotz korrekter Trennung gleich aussehen. Ortsteil, Richtung oder Steig ergänzen, wenn die Quelle das erlaubt. Die 200-m-Regel für gleichnamige OSM-Treffer mit Grenzfällen prüfen. Ranking für Ziele außerhalb Nürnbergs und das Entfernen aller schwächeren Treffer bei einem starken Treffer evaluieren. |
| Laufzeit und Netzwerk | **Offen.** Die Suche wartet auf beide Dienste, regulär bis zu 9 Sekunden, bei einer zusätzlichen Suche ohne & auch länger. Teilergebnisse früher anzeigen. Haltestellen-IDs zeitlich begrenzt zwischenspeichern, überholte Routenanfragen abbrechen und konkurrierende DB-/VGN-Aktualisierungen zusammenführen. |
| Einstellungen | **Offen.** Die separate Haltestellensuche und Umgebungssuche teilen sich eine Ergebnisfläche ohne Schutz gegen verspätete Antworten. Wegzeiten für zusätzliche Haltestellen benötigen ebenso klare Grenzen und Fehlermeldungen wie die Hauptwegzeit. |
| Datenschutz und Sicherheit | **Offen.** Rohdatenexporte können Koordinaten und Verbindungen enthalten. Vor Export deutlicher hinweisen und eine bereinigte Variante anbieten. Dynamisches HTML schrittweise durch DOM-Methoden ersetzen. Vor einer strengen Content Security Policy eingebettete Skripte und Stile prüfen. |
| Architektur und Tests | **Offen.** Fast alle Funktionen, Markup und wiederholt überschriebene CSS-Regeln liegen in einer Datei. Zuerst Datenaufbereitung und Zeitlogik isolieren, dann Ansichten trennen. Neue Dateien im Service-Worker-Cache berücksichtigen. Regressionstests in CI aufnehmen. |
| Barrierefreiheit | **Offen.** Fokus nach Filterwechsel und beim Zurückkehren zur gewählten Fahrt verbessern. Kleine Checkboxen samt Label, Schriftgrößen im Monitor, Bildschirmtastatur, Kontrast und Screenreader auf Zielgeräten prüfen. |

## Optionale Verbesserungen

- Nicht mehr aktive Theme-Regeln nach einem Vergleich aller fünf Designs entfernen. Die Migration gespeicherter Theme-Namen beibehalten.
- Leere Zustände und Beschriftungen vereinheitlichen. Die Bezeichnung „Stadtteile“ deckt eigenständige Orte nur teilweise ab.
- Die ältere Versionsangabe in README.txt durch eine zentrale Versionsreferenz ersetzen und Versionswechsel automatisch auf Konsistenz prüfen.
- Vorher-Nachher-Messungen zu Speicherbedarf und Bildrate im Langzeitbetrieb auf dem Raspberry Pi ergänzen.

## Nachweise und Grenzen

**Lokal reproduzierbar.** Im Projektordner mit Python 3 den Server über `python3 -m http.server 8765 --bind 127.0.0.1` starten. In einem zweiten Terminal mit Node.js, auflösbarem Paket `playwright` und Chromium `node --test tests/regression.cjs` ausführen. Für abweichende Browserpfade die Variable `CHROMIUM` setzen. Die App selbst benötigt keinen Build. Die Tests verwenden kontrollierte Antworten für Suche, Fahrt, Verbindungsfehler, Verspätung und Ausfall.

**Chromium.** 1024 × 600, 800 × 480, 360 × 780, 780 × 360 und 1440 × 900. OLED Night, Skandi Warm, Transit Mono, Glass Metro und Timetable Pro wurden auf horizontale Seitenüberbreite der Suche und auf Sichtbarkeit zentraler Elemente der Fahrtansicht geprüft. Der lokale Wechsel von 0.49.0 auf 0.49.1 mit manuellem Update, anschließendem Offline-Neuladen, Theme und Testfavorit wurde separat geprüft.

**Live.** Photon und VGN antworteten über HTTPS im Testbrowser mit den Systemzertifikaten der Cloud. Geprüft wurden Lorenzkirche, Königstraße 12 Nürnberg, Edel & Weiß, Abfahrten und die Fahrt von Langwasser Süd zum Hauptbahnhof. Die Routenabfrage lieferte sechs Verbindungen. Eine lokale Messung ergab rund 95 ms bis zum Ladeereignis und 0,45 bis 0,83 s je Suche ab Eingabebestätigung. Diese Stichprobe ist kein Leistungsvergleich und enthält keine Aussage zur Geschwindigkeit am Pi.

**Ungeprüft.** Physische Touchbedienung und Dauerbetrieb am Pi, echte GPS-Fahrten, DB OpenBoards mit Zugangsdaten, reale Ausfälle und Verspätungen, vollständiges Sicherheits- oder Barrierefreiheitsaudit und weitere Browser. Keine Veröffentlichung vorgenommen.

## Kioskansicht mit synthetischer Verspätung

Beide Abbildungen zeigen denselben Testfall mit fiktiven Haltestellen A, B und C. Der erste Zug kommt laut Testprognose drei Minuten nach der Anschlussabfahrt an.

![800 × 480 mit OLED Night](kiosk-800.png)

![1024 × 600 mit Skandi Warm](kiosk-1024.png)

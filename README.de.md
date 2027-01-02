# BigBBoy Agent Pulse UI

[简体中文](./README.md) · [English](./README.en.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · **Deutsch** · [Français](./README.fr.md) · [Español](./README.es.md) · [Português](./README.pt-BR.md)

**0.20.6 · Nur Desktop**

## Lokale Aktivitäten

In den Einstellungen kannst du für jeden KI- oder MCP-Client einen Schlüssel ausstellen oder widerrufen. Belege, Änderungen, Sitzungsbäume und stündliche Tokenwerte bleiben bis zu sieben Tage sichtbar. Signaturen und Meldungen sind als Angaben markiert. Fehlende Kosten und Limits bleiben unbekannt. Die Wiedergabe folgt den Zeitstempeln mit 0.5× / 1× / 2×.

[0.20.6 · MCP / REST / JSON](./docs/local-monitoring.md#individual-clients)

## Kernfunktionen

Graph und Prüfung benötigen keine externe KI. Die drei Dateien gehören in denselben Plugin-Ordner. Sichere vor dem Update das Plugin und seine Einstellungen.

`.obsidian/plugins/bigbboy-agent-pulse-ui/` · `manifest.json` · `main.js` · `styles.css`

Das Auge in der Graphansicht öffnet das Menü. Die Scanschaltfläche startet die Prüfung und zeigt anschließend alle Ergebnisse an einer Stelle. Grün zeigt eine Reparatur an. Eine rote Warnung weist auf ein Problem hin.

Prüfungen sind schreibgeschützt. Nur gewählte Reparaturen ändern Notizen. Jede Runde lässt sich rückgängig machen. Die Liste geschützter Pfade ist anfangs leer. Trage in den Einstellungen pro Zeile eine Datei oder einen Ordner ein.

Im Menü kannst du Aktivitäten abspielen und Tagesberichte erstellen. Starte einen Test über das Kolbensymbol im Augenmenü oder in den Einstellungen. Ein zweiter Klick, das Ende der Runde oder ein Neustart führt zurück zur Liveansicht. Die Kamerasperre bleibt bis zum manuellen Entsperren aktiv. Die Sterngröße hängt von Links und bestätigten KI-Lese-, Schreib- und Suchvorgängen der letzten sieben Tage ab.

## Hosts und Datenschutz

Rechts erscheint je ein Avatar pro aktivem Codex-Chat und pro aktueller Grok-Bot-Rolle. Türkis steht für Lesen, ein rotierender grüner Ring für Schreiben und Grau für Leerlauf. Beim Überfahren werden die ersten 20 Zeichen des Titels angezeigt. Ein Klick hebt die Tätigkeit hervor, ein zweiter hebt die Auswahl auf. +N zeigt beim Überfahren die vollständige Liste. Im Augenmenü öffnet „Einblenden“ die Arbeitsdetails. Aktive Avatare stehen über den kleineren, blasseren in Bereitschaft. Abgewinkelte Leiterbahnen verbinden die Avatare. Ohne Auftrag für eine Notiz dieses Tresors startet die automatische Prüfung, sofern aktiviert.

- ChatGPT · Claude · Grok / Grok Bot
- Codex `~/.codex/sessions` · Claude Code `~/.claude/projects` · Cursor `~/.cursor/projects/*/agent-transcripts` · Gemini CLI `~/.gemini/tmp/*/chats`

Gefäße verlaufen nur vom Auge zu bestätigten Notizen. Rot fließt beim Schreiben nach außen, Blau beim Lesen zurück. Suchen haben eine dünnere Linie. Beim Überfahren erscheint der Akteur. Halte im fokussierten Graphen die Leertaste zum Sperren gedrückt und drücke Esc zum Entsperren. Erkannte Avatare nehmen am Test teil. Mit Kamerasperre besucht das Auge auch Notizen außerhalb des sichtbaren Bereichs. Aktivität im Augenmenü filtert nach Akteur, Pfad und Zeit. Ein Rechtsklick öffnet den Verlauf einschließlich Umbenennungen. Nur belegte Aktionen zählen. Signaturen erscheinen separat. Ein Klick startet die Aufnahme der Wiedergabefläche.

Auf dem Desktop liest die Erweiterung Installations- und Prozessdaten, strukturierte Entwicklerprotokolle sowie Skill- und Plugin-Verzeichnisse außerhalb des Tresors. Codex-Ziele sind schreibgeschützt. Keine Chatverläufe, Browser-Caches oder Anmeldedaten werden gelesen. Nur für Obsidian Desktop. Erkennung, Protokolle und lokaler Empfang benötigen Node.js. IndexedDB speichert lokal höchstens 50.000 Einträge für sieben Tage. Die Bereinigung läuft beim Start und im Betrieb. Keine Übertragung an externe Analysedienste.

Hosts und Ordner lassen sich in den Einstellungen wählen. Erst nach Freigabe werden Benutzer-Hooks ergänzt. Vorhandenes Node.js und das lokale Rust-Modul filtern die Eingaben. Optionale Telemetrie von Claude Code und Gemini CLI bleibt auf dem Rechner. Prompts und unnötige Inhalte sind deaktiviert. Bestehende Einstellungen bleiben erhalten. Vertrauen im Host bestätigen. Beim Widerruf oder normalen Entladen werden nur eigene Einträge entfernt.

`~/.codex/hooks.json` · `~/.claude/settings.json` · `~/.cursor/hooks.json` · `~/.gemini/settings.json`

Lokale Zugangsdaten sind nach Tresor und Aufrufer getrennt und kennzeichnen nur den Meldeweg. Das unten genannte Profil enthält die Schlüssel und Filter. Automatische Einrichtung und externe Meldungen sind standardmäßig aus und teilen einen Loopback-Port. Für die Rückkehr Zugriff widerrufen und die drei Dateien sowie Einstellungen aus der Sicherung wiederherstellen.

`~/.local/share/bigbboy-agent-pulse-ui/` · `127.0.0.1` · [Hooks, OTLP, MCP, REST](./docs/local-monitoring.md)

Grok Bot Desktop wird anhand des Prozesses, der Installation und der lokalen App-Daten erkannt. Die aktuellen Namen stehen unter Einstellungen → Hosts → Grok Bot und im Avatar-Hinweis. Die Liste wird mit der aktiven Desktop-Auswahl abgeglichen. Gruppen sowie entfernte oder ausgeblendete Einträge entfallen. Ist die Zuordnung unklar, erscheint ein Hinweis. Der Avatar-Cache wird nicht als Liste genutzt. Namen werden weder in Notizen noch Einstellungen gespeichert.

[Claude Code](https://code.claude.com/docs/en/sessions) · [Gemini CLI](https://geminicli.com/docs/cli/session-management/) · [Obsidian](https://docs.obsidian.md/Developer%20policies#Disclosures)

## Unteragenten

Die Einstellungen zeigen MCP-Kanäle und lokale Melder. Nur Dateinamen, Größen und Änderungszeiten der Kanalprotokolle werden geprüft. Der Inhalt bleibt privat. Der Verbindungsstatus benötigt einen Beleg. KI-Plugins stehen je nach Manifest und Aktivierung in der Obsidian-Gruppe. Die Aktivierung belegt keine Urheberschaft. Der Verlauf ist in der Zeitleiste verfügbar.

Aktiviere lokale Meldungen oder einen Einzelkanal und kopiere Meldeadresse und Zugangsdaten. Nur der äußere Ring zeigt die Aktivität an. Der Endpunkt empfängt nur Metadaten und liefert oder ändert keine Notizen.

`POST /check-in` · [MCP / REST](./docs/local-monitoring.md#subagents)

## Optionale lokale Ereignisse

Der lokale Eingang ist zunächst deaktiviert. Aktiviere ihn und kopiere den Token aus den Einstellungen. Die Loopback-Adresse akzeptiert JSON, Arrays oder JSONL. Gemeldete Rollen verschwinden bei Abschluss. Chat-Apps zeigen ihren eigenen Status. Es werden weder Aufgaben versendet noch empfangene Befehle ausgeführt.

```http
POST /event HTTP/1.1
Host: 127.0.0.1:18923
Authorization: Bearer <TOKEN>
Content-Type: application/x-ndjson

{"actor":"Editor","action":"reading","note":"Notes/Outline.md","task_id":"example-1","phase":"start"}
{"actor":"Editor","action":"idle","task_id":"example-1","phase":"done"}
```

## Build und Tests

```sh
npm ci
npm run build
npm test
npm run test:rust
```

[LICENSE](./LICENSE) · [Rust dependencies](./rust/THIRD_PARTY_NOTICES.txt)

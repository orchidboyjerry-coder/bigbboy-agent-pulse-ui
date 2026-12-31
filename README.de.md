<p align="center">
  <img src="./assets/icon.png" alt="BigBBoy Agent Pulse UI Offizielles Logo" width="112" />
</p>

<h1 align="center">BigBBoy Agent Pulse UI</h1>

<p align="center">
  <strong>Beobachte im Obsidian-Graphen, welche Notizen deine KI gerade liest oder bearbeitet · <code>0.16.2</code></strong>
</p>

<p align="center">
  <a href="./README.md">简体中文</a> · <a href="./README.en.md">English</a> · <a href="./README.ja.md">日本語</a> · <a href="./README.ko.md">한국어</a> · <a href="./README.de.md"><strong>Deutsch</strong></a> · <a href="./README.fr.md">Français</a> · <a href="./README.es.md">Español</a> · <a href="./README.pt-BR.md">Português (BR)</a>
</p>

Eine Notiz ist ein Stern. Anhand der sichtbaren Links ordnet BigBBoy die Sterne um bis zu sieben zentrale Notizen an. Öffne die Graphen-Ansicht in Obsidian, um deine eigenen Sternsysteme zu sehen. Dafür brauchst du weder ein KI-Konto noch die Demo.

![Dunkle Graphen-Ansicht mit Sternsystemen, Codex-Auge und zwei Bot-Karten](./assets/r16-galaxies.png)

*Beispiel mit 257 Testnotizen, 236 Links und simulierter Aktivität. Die Form deiner Systeme hängt von den Links und Filtern in deinem Vault ab.*

## Installation

**Obsidian für Desktop ab 1.7.2.** Öffne die Community-Erweiterungen in den Einstellungen, suche nach [BigBBoy Agent Pulse UI](https://community.obsidian.md/plugins/bigbboy-agent-pulse-ui) und installiere und aktiviere die Erweiterung. Für ein Update wähle dort die Suche nach Aktualisierungen.

Für die manuelle Installation schließe Obsidian und lade aus den **Assets** der [Version 0.16.2](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/tag/0.16.2) die Dateien `main.js`, `manifest.json` und `styles.css` herunter. Lege alle drei direkt in `.obsidian/plugins/bigbboy-agent-pulse-ui/` in deinem Vault ab. Behalte beim Update die vorhandene `data.json`. Öffne den Vault erneut und aktiviere die Erweiterung. Der Rust-Kern ist als WebAssembly eingebettet.

Alternativ kannst du das [ZIP mit den drei Plug-in-Dateien](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/download/0.16.2/BigBBoy-v0.16.2-R16-Plugin.zip) herunterladen und entpacken.

**Die Sternsysteme aus dem Video ausprobieren.** Lade den [Demo-Vault](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/download/0.16.2/BigBBoy-Demo-Vault-0.16.2.zip) herunter, entpacke ihn und öffne den entpackten Ordner in Obsidian als eigenen Vault. Er enthält 257 fiktive Notizen auf Chinesisch, 236 interne Links und 14 isolierte Notizen. Installiere und aktiviere das Plug-in auch in diesem Vault. Öffne den globalen Graphen und klicke auf **Demo**.

## Die ersten Schritte

1. Öffne den Graphen und klicke auf die schwebende Kugel. Wähle bei Bedarf über das Globussymbol Deutsch. Mit **Graph einpassen** siehst du die gesamte Anordnung.
2. Zoome in eine Gruppe hinein. Ohne den Zentralstern bilden 1–12 Notizen eine Bahn, 13–27 mehrere Bahnen und ab 28 Notizen entstehen 6–9 Spiralarme. Unverlinkte Notizen ziehen einen Kometenschweif hinter sich her. Eigene Gruppenfarben haben Vorrang.
3. Klicke auf **Demo**. Bei genügend sichtbaren Notizen folgt das Auge jeweils 3–5 Zielen. Die Demo läuft lokal, sendet keine KI-Aufträge und verbraucht kein Modellkontingent. Mit **Stopp** wechselst du zur Live-Ansicht.
4. Die blaue Bewegung nach innen steht für Lesen, die rote nach außen für Schreiben. Türkis zeigt eine Prüfung an, Gelb eine Wartezeit. Bei aktivierten weichen Verbindungslinien leuchten vorhandene Links gelegentlich auf. Ein dünnes Vieleck markiert die aktuelle Auswahl des Auges. Dabei entstehen keine neuen Notizlinks.

## Mit KI arbeiten

Über das Pulssymbol öffnest du den **Aktivitätsmonitor**. Im Leerlauf prüft das Auge Notizen lokal. Die Bot-Karten zeigen gemeldete Ereignisse an. Ein offener Port allein bestätigt keine laufende Aufgabe.

- **Codex** braucht eine kompatible lokale Installation mit angemeldetem Konto. Halte die Umschalttaste gedrückt und ziehe eine Notiz auf das Auge. Prüfe die Vorschau und bestätige den Versand. Für einen Textausschnitt wähle **Auswahl an Codex senden**. Die Antworten findest du unter **Codex-Aufgaben und Ergebnisse**.
- **Grok Bot** benötigt Obsidian ab 1.11.4 mit sicherem Schlüsselspeicher. Öffne **Grok Bot verbinden**, kopiere die Anweisung in eine eigene Webhook-Routine im offiziellen Client und verknüpfe URL und Bearer-Token mit einem Avatar. Der verbundene Rechner muss lokale Rückmeldungen zulassen. Eine HTTP-Antwort 200 bestätigt nur die Zustellung. Fortschritt und Ergebnis erscheinen nach der Rückmeldung des Bots.
- **Notizen prüfen** hilft dir, isolierte Notizen oder gleichnamige Dateien zu finden. Prüfe vorgeschlagene Links vor dem Einfügen.

### Datenschutz

Der lokale Ereignisdienst lauscht standardmäßig auf `127.0.0.1:18923`. Die Überwachung kann lesbare lokale Sitzungsprotokolle auswerten. Aufgaben und Ergebnisse können lokal gespeichert werden. Bei bestätigten KI-Aufträgen gehen die in der Vorschau angezeigten Inhalte an den gewählten Anbieter. Dabei kann dein Kontingent belastet werden. Sende nur Daten, die du weitergeben darfst.

## Lizenz

© 2026 orchidboy92jerry · BigBBoy. Alle Rechte vorbehalten. Die persönliche, nicht kommerzielle Nutzung in Obsidian ist kostenlos. Für kommerzielle Nutzung, Weiterverbreitung und Bearbeitungen ist eine vorherige schriftliche Genehmigung erforderlich. Der Quellcode ist öffentlich einsehbar. Es gilt die [Lizenz](./LICENSE) des Autors, keine Open-Source-Lizenz.

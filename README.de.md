# BigBBoy Agent Pulse UI (`v0.13.0`)

[简体中文](./README.md) · [English](./README.en.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [Español](./README.es.md) · [Português (BR)](./README.pt-BR.md)

> **Verwandelt Obsidians nativen Graph View & Local Graph in eine Live-Schaltzentrale für mehrere KI-Agenten: echte Avatare, gleichzeitige Lese-/Schreibstrahlen, dynamisches Ranking, 6-Dimensionen-Telemetrie und 5x-Replay.**

- **Autor**: `orchidboy92jerry` (Marke **BigBBoy**)
- **Version**: `0.13.0` (Obsidian `1.7.2+` Desktop)
- **Offizielles Verzeichnis**: [Obsidian Community Plugins · BigBBoy Agent Pulse UI](https://community.obsidian.md/plugins/bigbboy-agent-pulse-ui)
- **Lizenz**: **All Rights Reserved** — Kostenlos für persönliche Nutzung in Obsidian; kommerzielle Nutzung, Weiterverbreitung und Derivate untersagt.

- **v0.13.0 Interaktions- & Kollaborations-Upgrade**: Hover-Schnellkarte, Kontextmenü, `Shift+Ziehen` auf Bot-Avatare oder das Codex-Auge, `Bot ↔ Notiz ↔ Codex` Relay-Funken, Schreibkonflikt-Schild, differenziertes Lesen/Schreiben/Fehler-Feedback und einheitliche Zeitachsen-Wiedergabe (8 Sprachen 1:1).

![Light Mode](./assets/hero-light.png)
![Dark Mode](./assets/hero-dark.png)

---


### Neu in v0.13.0
- **Cyber-Schaltkreis-Augapfel komplett überarbeitet**: Blinzeln durch Echtzeit-Stromversorgung in den 3D-Sklera-Leiterbahnen ersetzt (inkl. aufleuchtender Lötpads & Last-Stromstöße), plus blickgeführte Bewegung, kurvige Federsteuerung, Leerlauf-Erkundung, 1:1-Zoom-Skalierung und elastische Kamerafolge.
- **Vollständig zufälliger Dauer-Demomodus**: Feste 5 Szenarien und synchrone Schübe entfernt; aktive Bot-Anzahl, zufällige Zielknoten im gesamten Sichtfeld, Verbindungsdauer (`3.6s–10.8s`) und weiträumiges Augapfel-Roaming laufen völlig unabhängig zufällig.
- **Strikte 8-Sprachen-1:1-Parität & Optik**: Vollständige Übereinstimmung von Plugin und allen 8 Dokumentationen, offizielles BigBBoy-Logo und kontrastreiche Dark-Mode-Strahlen.

## Vollständige Funktionsübersicht

- **Natives Graph-View-Overlay**: Erhält Obsidians Kraft-Physik und Dragging vollständig; Strahlen rasten ohne Drift exakt auf echten Notizknoten ein. Kontrastschleier (`0.46` hell / `0.52` dunkel) dimmt unbeteiligte Knoten.
- **Dynamisches Bot-Dock & echte Avatare**: Wechsel zwischen rahmenloser Avatar-Spalte und `44px`-Kapselkarten. Aktive Agenten steigen automatisch nach oben; inaktive Agenten bleiben abgedunkelt ohne Strahlen.
- **Parallele Multi-Bot-Strahlen & Links/Rechts-Trennung**: Links Live-Strahlen zu echten Vault-Notizen (**6–8+ parallele Agenten**), rechts Kollaborationsbögen zwischen Bots. Durchgezogene/gestrichelte Linien passen zu Rahmen und Port-Punkten; strenge Z-Sortierung nach Rang.
- **6-Dimensionen-Knotentelemetrie & Spotlight**: Status, beteiligte Bots, Lese-/Schreibhäufigkeit, Dauer, Änderungsübersicht und Abhängigkeiten per Hover. Hover-Spotlight (18 % Resthelligkeit), Klick-Solo und Direktsprung zu Problemnotizen.
- **1-Hz-Live-Uhr, 90-s-Stall-Warnung, 5x-Replay & Vault-Audit**: `▶ 5x`-Replay, `🔥 7-Tage-Heatmap`, `🧭 Verwaiste Notizen` und `🔗 Fehlende Links` mit 1-Klick-`[[wikilink]]`-Ergänzung.
- **Dauerhafte 6–8-Agenten-Demo & strenge Datentrennung**: Läuft kontinuierlich bis zum erneuten Klick; `realSessions` und `testSessions` bleiben strikt getrennt.
- **30-Sekunden-Integration (HTTP-API + portloses JSONL)**: `http://127.0.0.1:18923` sowie `live-events.jsonl`, inklusive Kopiervorlagen für Grok Bot, Claude Code, Codex, Python, PowerShell und cURL.

![Telemetry](./assets/telemetry-card.png)
![Audit & Replay](./assets/audit-replay.png)

---

## Installation

### Methode 1: Obsidian Community Plugins (Empfohlen)
1. Obsidian öffnen → **Einstellungen → Community-Plugins** → Eingeschränkten Modus deaktivieren.
2. **Durchsuchen** → nach **`BigBBoy Agent Pulse UI`** suchen → **Installieren** → **Aktivieren**.
3. Updates später einfach per **Nach Updates suchen** laden.

### Methode 2: Manuelle Installation über GitHub Releases
1. `main.js`, `manifest.json` und `styles.css` aus dem [neuesten Release](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/latest) herunterladen.
2. In `<Dein Vault>/.obsidian/plugins/bigbboy-agent-pulse-ui/` ablegen, Liste aktualisieren und aktivieren.

### Schnellstart in 3 Schritten
1. `Ctrl + G` (`Cmd + G` auf macOS) für den Graph View drücken.
2. Oben auf **Demo** klicken, um 6–8 Agenten live auf deinen Notizen zu sehen (erneut klicken zum Stoppen).
3. Unter **Einstellungen → BigBBoy Agent Pulse UI** die passende Integrationsvorlage kopieren.

---

## Urheberrecht & Lizenz (All Rights Reserved)

Copyright © 2026 **`orchidboy92jerry`** (Brand: **BigBBoy**). All Rights Reserved. Kostenlos für persönliche, nicht-kommerzielle Nutzung in Obsidian. Die Sichtbarkeit des Quellcodes dient ausschließlich der Transparenz und der Sicherheitsprüfung im Obsidian-Plugin-Verzeichnis; kommerzielle Nutzung, Weiterverbreitung oder abgeleitete Werke sind ohne schriftliche Genehmigung untersagt.

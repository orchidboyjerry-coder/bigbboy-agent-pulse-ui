<p align="center">
  <img src="./assets/icon.png" alt="BigBBoy Agent Pulse UI Offizielles Logo" width="112" />
</p>

<h1 align="center">BigBBoy Agent Pulse UI</h1>

<p align="center">
  <strong>Echtzeit-Multi-Agenten-Pulsstrahlen, Codex-Cyber-Auge & 6-Dimensionen-Vault-Telemetrie direkt auf dem nativen Obsidian Graph View (<code>v0.14.0</code>)</strong>
</p>

<p align="center">
  <a href="./README.md">简体中文</a> · <a href="./README.en.md">English</a> · <a href="./README.ja.md">日本語</a> · <a href="./README.ko.md">한국어</a> · <a href="./README.de.md"><strong>Deutsch</strong></a> · <a href="./README.fr.md">Français</a> · <a href="./README.es.md">Español</a> · <a href="./README.pt-BR.md">Português (BR)</a>
</p>

> [!NOTE]
> **Offizielle Live-Demo-Videobühne (in Produktion)**
> Dieser Platz ist für das offizielle `v0.14.0`-Demo-Video reserviert (parallele Multi-Bot-Strahlen, Live-Codex-Cyber-Auge, `Shift+Ziehen`-Auftragsvergabe, Drei-Parteien-Relay-Bögen und 5x-Replay). Nach Fertigstellung wird das Video direkt hier eingebettet – alte statische Screenshots werden nicht mehr verwendet.

---

## v0.14.0 Versionshinweise

**BigBBoy Agent Pulse UI v0.14.0** — Wenn Sie es nicht selbst steuern, patrouilliert das Codex-Cyber-Auge den nativen Beziehungsgraphen ruhig für Sie.

### Höhepunkte

1. **Selbstständige Augen-Patrouille**: Ohne echte Codex-Aufgabe prüft das Auge jeweils etwa 5 echte Notizknoten, in der Reihenfolge letzte Änderungen, dann Auffälligkeiten und blinde Stellen, dann Wissenscluster, dann Rotation über den ganzen Vault, und zeigt für jeden ein Prüfergebnis.
2. **Intelligentes Ausweichen vor Knoten**: Das Auge hält in freiem Raum neben den Prüfzielen und bleibt von diesen Knoten fern, damit die Notizen selbst nicht verdeckt werden.
3. **Nur Auffälligkeiten markieren, gesunde Knoten in Ruhe lassen**: Gesunde Knoten behalten keinen dauerhaften Ring und kein Abzeichen. Nur Warn- und Fehlerknoten bleiben markiert, und die Markierung verschwindet, wenn ein Knoten wieder gesund ist. Sind alle geprüften Knoten gesund, zeigt das Auge kurz „Prüfung bestanden ×5“.
4. **Nur echte native Verknüpfungen aufleuchten lassen**: Nach einer Prüfung leuchten nur Verknüpfungen auf, die zwischen diesen Knoten in Obsidian wirklich existieren. Gibt es keine echte Verknüpfung, wird nichts gezeichnet. Es wird keine synthetische Linie in der Reihenfolge der Fertigstellung ergänzt.
5. **Langsames Schweben über den ganzen Graphen**: Die Knoten des nativen Graphen treiben sehr sanft. Beim Überfahren oder Ziehen bleibt genau dieser Knoten ruhig stehen, ohne Zoom, Ziehen oder das gewohnte Physikgefühl zu verändern.
6. **Sofortige Übernahme durch eine echte Codex-Aufgabe**: Sobald eine echte Codex-Aufgabe eintrifft, gibt die Patrouillensteuerung sofort ab. Die feinen Gefäße der Leerlauf-Patrouille behalten nur ein Zurückziehen und Ausblenden von etwa 180 ms und konkurrieren nicht mit der echten Aufgabe. Untätige Bot-Avatare bleiben still und ziehen von sich aus keine Patrouillenlinien.

### Neueste Live-Screenshots

<p align="center">
  <img src="./assets/v0.14.0-links.png" alt="v0.14.0 Close-up" width="780" /><br/>
  <sub><b>Nahaufnahme-Hero (Breitbild)</b> · Cyber-Augapfel-Makro, organische Kapillaren & 1:1 echte native Links</sub>
</p>

<table>
  <tr>
    <td align="center" width="33%">
      <img src="./assets/v0.14.0-patrol.png" alt="Patrol" width="290" /><br/>
      <sub><b>① Autonome Patrouille & Ausweichen</b><br/>Parkt im Freiraum ohne Überdeckung · 10 Bots bleiben ruhig</sub>
    </td>
    <td align="center" width="33%">
      <img src="./assets/v0.14.0-anomaly.png" alt="Anomaly" width="290" /><br/>
      <sub><b>② Keine Spur & nur Anomalien markiert</b><br/>Gesunde Knoten ohne Dauerring · Bernsteinring nur bei Fehlern</sub>
    </td>
    <td align="center" width="33%">
      <img src="./assets/v0.14.0-takeover.png" alt="Takeover" width="290" /><br/>
      <sub><b>③ Sofortige Codex-Übernahme</b><br/>Echter Task-Puls übernimmt sauber · klare Linientrennung</sub>
    </td>
  </tr>
</table>

### Hinweise

- Die Patrouille liest nur Notizen und Verknüpfungen. Sie schreibt dabei nichts in den Vault.
- Die Oberflächensprache lässt sich live zwischen 8 Sprachen wechseln, und der Prüftext auf der Patrouillenfläche folgt der aktuellen Sprache.

---

## Funktionsübersicht & Schritt-für-Schritt-Bedienung

### 1. Nahtloses Overlay für den nativen Graph View & Fokusmodus

- **Was es macht**: Legt sich direkt über Obsidians nativen globalen und lokalen Graphen (Local Graph), ohne die eigene Canvas zu ersetzen. Zoom, Panning, Filter und Physik bleiben unverändert; zusätzlich gibt es sanfte Link-Abdunklung, Auto-Fit und einen ablenkungsfreien Zen-Präsentationsmodus.
- **So bedienst du es**:
  1. Klicke links in der Obsidian-Seitenleiste auf das **Orbit-Symbol** oder starte `Open Native Graph with Agent Pulse` über die Befehlspalette.
  2. Über die Befehlspalette kannst du das Overlay ein-/ausschalten, aktive Knoten automatisch einrahmen oder Hintergrund-Links abdunkeln.
  3. Drücke im fokussierten Graphen `Shift+P` (oder nutze den Befehl) für den **Zen-Präsentationsmodus**; `Esc` beendet nacheinander Zen-Modus, Bot-Fokus und offene Popovers.

### 2. Schwebende Bot-Avatar-Leiste & Links/Rechts-Andocken

- **Was es macht**: Rahmenlose schwebende Bot-Avatar-Leiste mit einem Liquid-Glass-Steuerorb. Sortiert aktive Bots dynamisch in Echtzeit mit echten Avataren, Statuspunkten und Aufgabenanzahl, inklusive Links/Rechts-Andocken und Full/Mini-Ansicht.
- **So bedienst du es**:
  1. **Schnellleiste öffnen**: Klicke auf den Liquid-Glass-Steuerorb, um die Werkzeugleiste seitlich in die Fläche auszuklappen (ohne die Avatar-Leiste darunter zu verdecken).
  2. **Links oder rechts andocken**: Ziehe den Steuerorb oder die Avatar-Leiste horizontal an den linken oder rechten Rand des Graph Views und lasse los – die Leiste rastet automatisch ein.
  3. **Einzelnen Bot fokussieren**: Klicke auf einen Bot-Avatar, um nur dessen Strahlen und bearbeitete Notizen hervorzuheben; erneuter Klick oder `Esc` hebt den Fokus auf.
  4. **Ansicht wechseln**: Schalte `dockMode` (Full / Mini) jederzeit über die Schnellleiste oder die Plugin-Einstellungen um.

### 3. Codex-Cyber-Auge & lokaler Echtzeit-Watcher

- **Was es macht**: Eine animierte Cyber-Auge-Entität für lokale Codex-Sitzungen. Überwacht standardmäßig schreibgeschützt `~/.codex/sessions/*.jsonl` (oder ein eigenes `codexSessionsDir`) und visualisiert Datei-Lese/Schreibzugriffe, Shell-Befehle, Denkvorgänge und Freigabe-Wartezustände live.
- **So bedienst du es**:
  1. **Sofort startklar**: `enableCodexWatcher` ist standardmäßig aktiv – sobald eine lokale Codex-Sitzung läuft, erscheint das Auge automatisch und verfolgt relevante Notizen.
  2. **Doppelklick für Details**: **Doppelklicke auf das Cyber-Auge**, um das Live-Inspektions-Popover mit Sitzungsstatus und Pfaden zu öffnen.
  3. **Rechtsklick-Menü**: **Rechtsklicke auf das Auge** für Detailansicht, Codex-Aktivitäts-Replay, optimale Kamera-Ausrichtung (Best Fit) oder Verfolgungs-Sperre (Follow Lock).
  4. **Ansicht zurücksetzen**: Manuelles Verschieben löst die Verfolgung automatisch; mit `Reset Eyeball View` aus der Befehlspalette zentrierst du wieder neu.

### 4. Direkte Graph-Interaktion: Hover-Karten, Kontextmenüs, `Shift+Ziehen`-Versand, Drei-Parteien-Relay & Konflikt-Schild

- **Was es macht**: Verwandelt den Graph View vom passiven Monitor in ein interaktives Steuerpult mit sofortigen Hover-Werten, Knoten-Kontextmenü, Drag-and-Drop-Auftragsvergabe, Drei-Parteien-Relay-Bögen und einem rot-bernsteinfarbenen Schreibkonflikt-Schildring bei parallelen Änderungen.
- **So bedienst du es**:
  1. **Hover-Schnellkarte**: Fahre mit der Maus über einen Knoten oder Bot, um Live-Telemetrie und zuletzt beteiligte Agenten einzusehen.
  2. **Knoten-Rechtsklick**: **Rechtsklicke auf einen Knoten**, um ihn direkt an Top-Bots zu senden, das Codex-Auge herbeizurufen, die Zugriffshistorie anzusehen oder die Notiz zu öffnen.
  3. **`Shift+Linksklick-Ziehen`**: Halte `Shift`, ziehe eine Notiz auf einen Bot-Avatar oder das Codex-Auge und lasse los. Der Aufgabenkontext wird kopiert, in `.obsidian/plugins/bigbboy-agent-pulse-ui/dispatch-queue.jsonl` eingetragen und löst einen Versand-Puls aus.
  4. **Relay-Bögen & Konflikt-Schild erkennen**: Übergaben zwischen Bots und Codex erscheinen als gerichtete Relay-Bögen; gleichzeitige Schreibzugriffe auf dieselbe Notiz aktivieren sofort den pulsierenden rot-bernsteinfarbenen Schildring.

### 5. 6-Dimensionen-Knotentelemetrie, Live-Timer & 5x-Unified-Replay

- **Was es macht**: Erfasst fortlaufend 6 Telemetrie-Dimensionen pro Notiz (Umfang/Änderungsdelta, Link-Topologie & Waisen, Frontmatter & Aufgabenfortschritt, Lese-/Schreib-/Fehler-Hotspots, Parallelkonflikte/Schutzpfade/Geheimnisrisiko, Alterung/Überlänge & Mensch-vs.-Bot-Quelle) plus 1Hz-Timer, 90-Sekunden-Stauwarnung, 5x-Replay und Tagesbericht-Export.
- **So bedienst du es**:
  1. **Timer & Stauwarnung**: Verfolge laufende Zeiten am Steuerorb und der Bot-Leiste; ab 90 Sekunden Inaktivität (über `stalledAfterSec` anpassbar) erscheint eine Stauwarnung.
  2. **Unified-Replay-Leiste**: Klicke im Steuerorb auf **Replay** oder starte `Replay Recent Agent Pulse`, um die untere Steuerleiste mit **Pause/Fortsetzen**, **Zeitachsen-Schieberegler** und **Stopp** zu öffnen.
  3. **Tagesbericht exportieren**: Kopiere den täglichen Bot-Bericht über die Befehlspalette in die Zwischenablage oder speichere ihn als Markdown im Ordner `Agent-Pulse-Reports`.

### 6. Vault-Gesundheitsprüfung, Heatmap & Ein-Klick-Wikilink-Reparatur (mit Mehrstufen-Undo)

- **Was es macht**: Integrierte Diagnose- und Reparatur-Engine mit 7-Tage-Heatmap, verwaisten Notizen, fehlenden Link-Vorschlägen und Markierungen für defekte/veraltete/überlange/konfliktbehaftete Notizen – samt sicherer Ein-Klick-`[[Wikilink]]`-Ergänzung und persistentem Mehrstufen-Undo.
- **So bedienst du es**:
  1. **Prüfebenen umschalten**: Öffne im Steuerorb das **Health Center** und aktiviere Heatmap, Waisen, fehlende Links, defekt/veraltet, Konflikte oder überlange Notizen einzeln.
  2. **Ein-Klick-Reparatur**: Bestätige empfohlene fehlende Links und klicke auf Reparieren, um Wikilinks sicher einzufügen und einen grünen Heilungspuls anzuzeigen.
  3. **Mehrstufen-Undo**: Jede Reparaturrunde legt einen Snapshot im Plugin-Ordner ab; über den Zähler kannst du Runde für Runde verlustfrei rückgängig machen.
  4. **Schutzgrenzen pflegen**: Lege in den Einstellungen `protectedPaths` und `exemptFolders` (Standard: `templates`, `drafts`, `模板`, `草稿`) fest.

### 7. Echt-Zufalls-Dauerdemo (strikte Trennung von Echtdaten & Demo)

- **Was es macht**: Eingebauter Dauersimulationsmodus zum sofortigen Ausprobieren ohne externe Einrichtung. Demo-Ereignisse laufen in einem isolierten Bucket und berühren weder echte Telemetrie noch Replay-Verlauf oder Vault-Dateien.
- **So bedienst du es**:
  1. Klicke im Steuerorb auf **Demo** oder starte `Toggle Continuous Demo` über die Befehlspalette.
  2. Während die Demo läuft, kannst du Dock-Ziehen, Bot-Fokus, `Shift+Ziehen`, Hover-Karten und Replay frei testen und per erneutem Klick sauber beenden.

### 8. 30-Sekunden-Lokalanbindung (HTTP API + portloses JSONL) & 8-Sprachen-Sofortwechsel

- **Was es macht**: Zwei einfache lokale Eingangswege (Loopback-HTTP-API und portloses JSONL-Tailing) für Skripte oder externe Agenten sowie 8 integrierte UI-Sprachen (Standard: Vereinfachtes Chinesisch `zh`) mit Sofortwechsel ohne Neustart.
- **So bedienst du es**:
  1. **HTTP API (Standard `127.0.0.1:18923`)**: Bietet `GET /health`, `GET /agents`, `GET /telemetry`, `GET /graph/context`, `GET /stream` (SSE) sowie `POST /event`, `POST /events/batch`, `POST /agents/sync`. Bei gesetztem `authToken` über `X-Pulse-Token: <token>` oder `?token=<token>` authentifizieren.
  2. **Portloses JSONL-Tailing**: Trage in den Einstellungen `jsonlPath` auf eine beliebige `.jsonl`-Datei ein und hänge pro Zeile ein Event-JSON an.
  3. **8 Sprachen live wechseln**: Über die Sprachschaltfläche im Steuerorb oder in den Einstellungen (`zh`, `en`, `ja`, `ko`, `de`, `fr`, `es`, `pt-BR`) aktualisiert sich die gesamte Oberfläche sofort.

```bash
# 30-Sekunden-Test: Einen Live-Lese-Puls an den lokalen Event-Server senden
curl -X POST http://127.0.0.1:18923/event \
  -H "Content-Type: application/json" \
  -d '{"agentId":"e01","agentName":"E01 Engineering","type":"read","path":"README.md","summary":"Dokumentationsstruktur wird geprüft"}'
```

---

## Schnellübersicht der Bedienung

| Einstieg / Auslöser | Aktion | Ergebnis |
| --- | --- | --- |
| Linke Seitenleiste **Orbit-Symbol** | Klick | Nativen Graph View mit Agent-Pulse-Overlay öffnen |
| **Liquid-Glass-Steuerorb** | Klick | Seitliche Schnellwerkzeugleiste ein-/ausklappen |
| **Steuerorb / Bot-Leiste** | Nach links oder rechts ziehen | Schwebende Leiste am linken oder rechten Rand andocken |
| **Bot-Avatar** | Klick | Spotlight-Filter für diesen Bot umschalten |
| **`Shift + Linksklick-Ziehen`** | Notiz auf Bot oder Auge ziehen | Kontext kopieren & in `dispatch-queue.jsonl` einreihen |
| **Graph-Knoten** | Rechtsklick | An Bot senden / Codex-Auge rufen / Verlauf / Notiz öffnen |
| **Codex-Cyber-Auge** | Doppelklick / Rechtsklick | Doppelklick: Details; Rechtsklick: Details, Replay, Best Fit, Follow Lock |
| **`Shift + P`** | Tastenkürzel | Zen-Präsentationsmodus umschalten |
| **`Esc`** | Tastenkürzel | Zen beenden, Bot-Fokus löschen oder Popovers schließen |

---

## Installation & Schnellstart

> **Voraussetzungen**: Nur **Obsidian Desktop** (Windows / macOS / Linux), `Obsidian >= 1.7.2`.

### Option 1: Manuelle Installation über GitHub Release (derzeit empfohlen)

1. Lade von der [GitHub-Releases-Seite](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases) die 3 Dateien `main.js`, `manifest.json` und `styles.css` der neuesten Version (`v0.14.0`) herunter.
2. Erstelle `<DeinVault>/.obsidian/plugins/bigbboy-agent-pulse-ui/` und kopiere alle drei Dateien hinein.
3. Öffne Obsidian → **Einstellungen → Community-Plugins**, lade die Liste neu und aktiviere **BigBBoy Agent Pulse UI**.

### Option 2: Offizieller Obsidian Community-Plugin-Store (in Prüfung)

Die Einreichung im offiziellen Obsidian Community-Plugin-Verzeichnis befindet sich derzeit in der Prüfung. Nach Freigabe ist die Installation direkt per Suche nach `BigBBoy Agent Pulse UI` möglich; bis dahin nutze bitte Option 1.

### Erste Schritte in 3 Schritten

1. **Overlay öffnen**: Klicke links auf das Orbit-Symbol und prüfe, ob der Liquid-Glass-Steuerorb im Graph View erscheint.
2. **Demo testen**: Aktiviere im Steuerorb den **Demo-Modus** und probiere Links/Rechts-Andocken, Knoten-Rechtsklick, `Shift+Ziehen` und die Replay-Leiste aus.
3. **Echte Agenten anbinden**: Lokale Codex-Sitzungen unter `~/.codex/sessions/*.jsonl` werden automatisch erkannt; eigene Skripte senden Events an `http://127.0.0.1:18923/event` oder schreiben in `jsonlPath`.

---

## Lizenz & Urheberrecht (All Rights Reserved)

Copyright (c) 2026 `orchidboy92jerry` (Brand: **BigBBoy**). All rights reserved.

- **Kostenlose private Nutzung**: Kostenlos zur Installation und Nutzung in Obsidian für rein private, nicht-kommerzielle Zwecke.
- **Einschränkungen**: Kommerzielle Nutzung, kostenpflichtige Weitergabe, Spiegelung/Neuverpackung, Unterlizenzierung oder Veröffentlichung abgewandelter Versionen sind ohne vorherige schriftliche Genehmigung untersagt.
- **Quellcode-Sichtbarkeit**: Der Quellcode ist ausschließlich für Transparenz und die Sicherheitsprüfung durch Obsidian Community Plugins öffentlich einsehbar und stellt keine Open-Source-Lizenz dar. Details siehe [LICENSE](./LICENSE).

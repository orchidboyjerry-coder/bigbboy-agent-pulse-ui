# BigBBoy Agent Pulse UI

[简体中文](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.md) · [English](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.en.md) · [日本語](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.ja.md) · [한국어](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.ko.md) · **Deutsch** · [Français](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.fr.md) · [Español](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.es.md) · [Português](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.pt-BR.md)

Echtzeit-Visualisierung für parallele KI-Agenten-Lese- und Schreibimpulse, direkt als Overlay auf der **nativen Graph-Ansicht von Obsidian**.

![BigBBoy Agent Pulse UI — Echtzeit-Overlay auf der nativen Graph-Ansicht](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/preview.png)

## Highlights

- **100 % native Graph-Ansicht**: Keine Fake-Knoten und kein Ersatz-Canvas. Deine echten Vault-Notizen, Farbgruppen (`.obsidian/graph.json`), Zoom, Pan und die native Force-Directed-Physik bleiben vollständig erhalten.
- **Universelle dynamische Agentenliste & echte Avatare**: Sofort nutzbar für eigene Grok Bots oder lokale KI-Agenten. Automatische Registrierung beim ersten Event oder über `POST /agents/sync`, inklusive runder Avatare (`https://` oder offline `data:image`) mit Emoji-/Initialen-Fallback.
- **Klare Lese-/Schreib-Visualisierung**:
  - **Schreiben (`Agent → Notiz`)**: Durchgezogene leuchtende Bézier-Kurve mit gerichteten Lichtimpulsen vom Agenten zur Notiz.
  - **Lesen (`Notiz → Agent`)**: Gestrichelte leuchtende Bézier-Kurve mit gerichteten Lichtimpulsen von der Notiz zum Agenten.
  - **Parallele Agenten & geteilte Knoten**: Alle aktiven Agenten verbinden sich gleichzeitig; greifen mehrere auf dieselbe Notiz zu, erscheinen konzentrische Farbringe. Inaktive Agenten bleiben ruhig.
- **3-Phasen-Animation**: 220 ms Kurvenaufbau + 350 ms Knoten-Ripple beim Start, gleichmäßiger Impulsfluss im Betrieb und 300 ms Ausblenden an Ort und Stelle (0 % Aktivität im Leerlauf).
- **Hell-/Dunkelmodus**: Passt sich über native Obsidian-CSS-Variablen automatisch jedem Theme an.

## Schnellstart (3 Schritte)

1. **Installieren & aktivieren**: In Obsidian **Einstellungen → Community-Plugins → Durchsuchen** öffnen, **BigBBoy Agent Pulse UI** installieren, aktivieren und die native **Graph-Ansicht** öffnen.
2. **Agenten synchronisieren (optional)**: Eigene Bots & Avatare per `POST http://127.0.0.1:18923/agents/sync` senden (oder überspringen — automatische Registrierung beim ersten Event).
3. **Live-Events senden**: Bei Lese-/Schreibzugriffen JSON-Events an `POST http://127.0.0.1:18923/event` schicken — die Strahlen docken live an den echten Notizknoten an.

## Lokale Event-API (`http://127.0.0.1:18923`)

Der lokale HTTP-Server läuft strikt auf `127.0.0.1` (Port in den Plugin-Einstellungen anpassbar, Standard `18923`):

- `GET /health` — Version, Status, verbundene Graph-Ansichten und aktive Agenten.
- `POST /agents/sync` — Agentenliste synchronisieren: `{ "agents": [{ "id", "name", "duty", "avatar_url", "color" }] }`.
- `POST /event` — Live-Event senden: `{ "bot_id", "bot_name", "avatar_url", "direction": "read"|"write", "target_notes": ["pfad/notiz.md"], "process_label", "stage": "processing"|"done"|"error", "ttl_ms" }`.

```bash
curl http://127.0.0.1:18923/health

curl -X POST http://127.0.0.1:18923/event \
  -H "Content-Type: application/json" \
  -d '{"bot_id":"architect","bot_name":"Architect","direction":"write","target_notes":["Architecture.md"],"stage":"processing"}'
```

## Datenschutz & 100 % lokal

- Lauscht ausschließlich auf **`127.0.0.1`** — niemals im LAN oder Internet erreichbar.
- **Keine externen Netzwerkanfragen**, keine Telemetrie, keine Uploads.
- **Keine Änderungen an deinen Notizen** (reines Lese-Overlay).
- Speichert nur Plugin-Einstellungen in `<vault>/.obsidian/plugins/bigbboy-agent-pulse-ui/data.json`.

## Installation & Updates

- **Über Obsidian Community-Plugins (empfohlen)**: Unter **Einstellungen → Community-Plugins → Durchsuchen** nach **BigBBoy Agent Pulse UI** suchen, installieren und Updates bequem per **Nach Updates suchen** beziehen.
- **Manuell**: `main.js`, `manifest.json` und `styles.css` aus dem [aktuellen Release](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/latest) in `<vault>/.obsidian/plugins/bigbboy-agent-pulse-ui/` ablegen.

> **Nur Desktop**: Benötigt Node.js für den lokalen `127.0.0.1`-HTTP-Server.

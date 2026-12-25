# BigBBoy Agent Pulse UI

[简体中文](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.md) · **English** · [日本語](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.ja.md) · [한국어](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.ko.md) · [Deutsch](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.de.md) · [Français](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.fr.md) · [Español](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.es.md) · [Português](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.pt-BR.md)

Real-time multi-agent activity visualization overlaid directly onto **Obsidian's native Graph View**.

![BigBBoy Agent Pulse UI — Native Graph View Overlay](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/preview.png)

## Highlights

- **100% Native Graph View Base**: Zero fake nodes or replacement canvas. Keeps your real vault notes, `.obsidian/graph.json` color groups, zoom, pan, and native force-directed drag physics.
- **Universal Dynamic Agent Roster & Real Avatars**: Works out of the box with any user's Grok Bots or local AI agents. Automatically registers agents from live events or `POST /agents/sync`, maps real circular avatars (`https://` or offline `data:image`), and falls back cleanly to Emoji or initials.
- **Clear Read / Write Visual Language**:
  - **Write (`Agent → Note`)**: Solid luminous Bezier curve with directional light orbs flowing from the agent card to the note node.
  - **Read (`Note → Agent`)**: Dashed luminous Bezier curve with directional light orbs flowing from the note node to the agent card.
  - **Concurrent Agents & Shared Nodes**: Multiple active agents connect simultaneously, shared notes display concentric multi-color rings, and idle agents stay quiet with zero beams.
- **3-Stage Animation Lifecycle**: 220ms curve growth + 350ms node ripple on connect, steady directional flow while active, and 300ms in-place fade-out on completion or note switch (zero cross-screen drift; 100% static when idle).
- **Theme Adaptive**: Follows Obsidian's native CSS variables to harmonize cleanly with both light and dark themes.

## Quick Start (3 Steps)

1. **Install & Enable**: Open **Settings → Community plugins → Browse**, search for **BigBBoy Agent Pulse UI**, click **Install** and **Enable**, then open the native **Graph View**.
2. **Sync Your Agents (optional)**: Push your bots with real avatars to `POST http://127.0.0.1:18923/agents/sync` (or skip — agents auto-register on their first event).
3. **Stream Live Events**: Whenever an AI agent reads or writes a vault note, send a JSON event to `POST http://127.0.0.1:18923/event`. Beams lock onto the real note nodes in real time and fade out in place when done.

## Local Event API (`http://127.0.0.1:18923`)

The plugin runs a local HTTP server bound strictly to `127.0.0.1` (configurable port in plugin settings, default `18923`):

- `GET /health` — Plugin version, status, attached native Graph View count, and active agent IDs.
- `POST /agents/sync` — Push your agent roster `{ "agents": [{ "id", "name", "duty", "avatar_url", "color" }] }`.
- `POST /event` — Push a live read/write event `{ "bot_id", "bot_name", "avatar_url", "direction": "read"|"write", "target_notes": ["path/to/note.md"], "process_label", "stage": "processing"|"done"|"error", "ttl_ms" }`.

```bash
# 1. Check server health
curl http://127.0.0.1:18923/health

# 2. Sync agent roster (supports https:// or offline data:image avatars)
curl -X POST http://127.0.0.1:18923/agents/sync \
  -H "Content-Type: application/json" \
  -d '{"agents":[{"id":"architect","name":"Architect","duty":"System design","avatar_url":"data:image/png;base64,..."}]}'

# 3. Emit a live read/write pulse event
curl -X POST http://127.0.0.1:18923/event \
  -H "Content-Type: application/json" \
  -d '{"bot_id":"architect","bot_name":"Architect","direction":"write","target_notes":["System Architecture.md"],"stage":"processing"}'
```

## Privacy & Local-Only Guarantee

- Listens strictly on **`127.0.0.1`** — never exposed to LAN or the internet.
- **Zero external network calls**, zero telemetry, zero data uploads.
- **Zero vault note writes** — never creates, modifies, or deletes any note.
- Stores only plugin settings (agent roster and port) in `<vault>/.obsidian/plugins/bigbboy-agent-pulse-ui/data.json`.
- Use `data:image` avatar URLs for 100% offline/local avatar rendering.

## Installation & Updates

### From Obsidian Community Plugins (Recommended)
1. Open **Settings → Community plugins → Browse** and search for **BigBBoy Agent Pulse UI**.
2. Click **Install**, then **Enable**.
3. Use **Check for updates** in **Settings → Community plugins** for future releases.

### Manual Install from GitHub Releases
1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/latest).
2. Place the three files into `<vault>/.obsidian/plugins/bigbboy-agent-pulse-ui/`.
3. Enable **BigBBoy Agent Pulse UI** in **Settings → Community plugins**.

> **Desktop only**: requires Node.js for the local `127.0.0.1` HTTP event server.

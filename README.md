# BigBBoy Agent Pulse UI

Real-time multi-agent activity visualization overlaid directly onto **Obsidian's native Graph View**.

![BigBBoy Agent Pulse UI — Native Graph View Overlay](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/preview.png)

## Highlights
- **100% Native Obsidian Graph View Base**: Zero fake nodes or replacement canvas. Keeps your real vault notes, `.obsidian/graph.json` color groups, zoom, pan, and native force-directed drag physics.
- **Universal Dynamic Agent Roster & Real Avatars**: Works out of the box with any user's Grok Bots or local AI agents. Automatically registers agents from live events or `POST /agents/sync`, maps real circular avatars (`avatar_url` / `data:image`), and falls back cleanly to Emoji or initials.
- **Clear Read / Write Visual Language**:
  - **Write (`Agent → Note`)**: Solid luminous Bezier curve with directional light orbs flowing from the agent card to the note node.
  - **Read (`Note → Agent`)**: Dashed luminous Bezier curve with directional light orbs flowing from the note node to the agent card.
  - **Shared Nodes**: Concentric multi-color rings when multiple agents access the same note concurrently.
- **True 3-Stage Animation Lifecycle**: 220ms curve growth + 350ms node ripple on connect, steady directional flow while running, and 300ms in-place fade-out on completion or note switch (zero cross-screen drift; 100% static when idle).
- **Theme Adaptive**: Uses Obsidian native CSS variables to harmonize cleanly with both light and dark themes.

## Quick Start (3 Steps)

1. **Install & Enable**: Install **BigBBoy Agent Pulse UI** from **Settings → Community plugins → Browse**, enable it, and open Obsidian's native **Graph View**.
2. **Sync Your Agents (optional)**: Push your bots with real avatars to `POST http://127.0.0.1:18923/agents/sync` (or skip this step — agents also auto-register on their first event).
3. **Stream Live Events**: Whenever an AI agent reads or writes a vault note, send a JSON event to `POST http://127.0.0.1:18923/event`. Beams lock onto the real note nodes in real time and fade out in place when done.

## Local Event API (`http://127.0.0.1:18923`)

The plugin runs a local HTTP server bound strictly to `127.0.0.1` (configurable port in plugin settings, default `18923`).

- `GET /health` — Plugin status, attached native Graph View count, and active agent IDs.
- `POST /agents/sync` — Push your agent roster `{ "agents": [{ "id", "name", "duty", "avatar_url", "color" }] }`.
- `POST /event` — Push a live read/write event `{ "bot_id", "bot_name", "avatar_url", "direction": "read"|"write", "target_notes": ["path/to/note.md"], "process_label", "stage": "processing"|"done"|"error", "ttl_ms" }`.

```bash
# 1. Check server health
curl http://127.0.0.1:18923/health

# 2. Sync agent roster (supports https:// or local data:image avatars)
curl -X POST http://127.0.0.1:18923/agents/sync \
  -H "Content-Type: application/json" \
  -d '{"agents":[{"id":"architect","name":"Architect","duty":"System design","avatar_url":"data:image/png;base64,..."}]}'

# 3. Emit a live read/write pulse event
curl -X POST http://127.0.0.1:18923/event \
  -H "Content-Type: application/json" \
  -d '{"bot_id":"architect","bot_name":"Architect","direction":"write","target_notes":["System Architecture.md"],"stage":"processing"}'
```

## Privacy & Local-Only Guarantee

- The event server listens **only on `127.0.0.1`** — never exposed to LAN or the internet.
- **Zero external network calls** made by the plugin itself.
- **Zero note writes** — never creates, modifies, or deletes any vault note.
- Stores only plugin settings (agent roster and port) in its own `data.json` inside `<vault>/.obsidian/plugins/bigbboy-agent-pulse-ui/`.
- Use `data:image` avatar URLs if you want avatars to remain 100% offline/local.

## Installation

### From Obsidian Community Plugins (Recommended)
1. Open **Settings → Community plugins → Browse** and search for **BigBBoy Agent Pulse UI**.
2. Click **Install**, then **Enable**.
3. Use **Check for updates** in **Settings → Community plugins** for future releases.

### Manual Install from GitHub Releases
1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/latest).
2. Place the three files into `<vault>/.obsidian/plugins/bigbboy-agent-pulse-ui/`.
3. Enable **BigBBoy Agent Pulse UI** in **Settings → Community plugins**.

> **Desktop only**: requires Node.js for the local `127.0.0.1` HTTP event server.

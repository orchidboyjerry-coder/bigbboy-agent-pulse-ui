# BigBBoy Agent Pulse UI

Real-time multi-agent activity visualization overlaid directly onto **Obsidian's native Graph View**.

## Features
- **100% Native Obsidian Graph View Base**: Zero fake nodes or replacement canvas. Uses your real vault notes, `.obsidian/graph.json` color groups, zoom, pan, and native force-directed drag physics.
- **Universal Dynamic Agent Roster & Real Avatars**: Works with any user's Grok Bots or local AI agents. Automatically registers agents from live events or `POST /agents/sync`, maps real circular avatars (`avatar_url` / `data:image`), and falls back cleanly to Emoji or initials.
- **Clear Read / Write Visual Language**:
  - **Write (`Agent → Note`)**: Solid luminous Bezier curve with directional light orbs flowing from the agent card to the note node.
  - **Read (`Note → Agent`)**: Dashed luminous Bezier curve with directional light orbs flowing from the note node to the agent card.
  - **Shared Nodes**: Concentric multi-color rings when multiple agents access the same note concurrently.
- **True 3-Stage Animation Lifecycle**: 220ms curve growth + 350ms node ripple on connect, steady directional flow while running, and 300ms in-place fade-out on completion or note switch (zero cross-screen drift; 100% static when idle).
- **Theme Adaptive**: Uses Obsidian native CSS variables to harmonize with both light and dark themes.

## How it works with the native Graph View

The plugin does not replace Graph View and does not draw a second graph. When a native Graph View is open, it attaches an overlay on top of that view and draws agent cards plus read/write beams between those cards and the real note nodes already on the graph. Zoom, pan, drag, and color groups stay with the native graph. When no Graph View is open, the local event API still accepts events, and the overlay appears once a Graph View is opened.

## Local Event API (`http://127.0.0.1:18923`)

The plugin starts a local HTTP server bound only to `127.0.0.1` (default port `18923`). Other programs on the same computer can push the agent roster and live read/write events.

- `GET /health` — Plugin status, attached native Graph View count, and active agent IDs.
- `POST /agents/sync` — Push your agent roster `{ "agents": [{ "id", "name", "duty", "avatar_url", "color" }] }`.
- `POST /event` — Push a live read/write event `{ "bot_id", "bot_name", "avatar_url", "direction": "read"|"write", "target_notes": ["path/to/note.md"], "process_label", "stage": "processing"|"done"|"error", "ttl_ms" }`.

Example:

```bash
curl http://127.0.0.1:18923/health

curl -X POST http://127.0.0.1:18923/agents/sync \
  -H "Content-Type: application/json" \
  -d '{"agents":[{"id":"writer","name":"Writer","duty":"Draft notes"}]}'

curl -X POST http://127.0.0.1:18923/event \
  -H "Content-Type: application/json" \
  -d '{"bot_id":"writer","bot_name":"Writer","direction":"write","target_notes":["path/to/note.md"],"stage":"processing"}'
```

## Privacy and local-only behavior

- The event server listens only on `127.0.0.1`. It is not exposed to the local network or the internet.
- The plugin does not call external network services on its own.
- The plugin does not create, modify, or delete notes. It only reads the open Graph View and draws an overlay.
- Plugin settings (agent roster and port) are stored in the plugin's own `data.json` inside the vault plugin folder. That is the only file the plugin writes.
- If an agent avatar is given as an `https://` URL, Obsidian's renderer loads that image the same way it loads any image URL. Use a `data:image` URL if you want avatars to stay fully local.

## Installation

### From a GitHub release (manual)

1. Download `main.js`, `manifest.json`, and `styles.css` from the [0.5.0 release](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/tag/0.5.0).
2. Create the folder `<vault>/.obsidian/plugins/bigbboy-agent-pulse-ui/`.
3. Copy the three files into that folder.
4. In Obsidian, open **Settings → Community plugins**, turn off Restricted mode if needed, and enable **BigBBoy Agent Pulse UI**.
5. Open the native Graph View to see the overlay.

### From the community directory

After the plugin is published in the community directory, install it from **Settings → Community plugins → Browse**, then use **Check for updates** there for later versions.

## Usage

1. Enable the plugin and open Graph View.
2. Send the agent roster to `POST /agents/sync`, or let agents register themselves by sending events.
3. Send read/write activity to `POST /event`.
4. Watch the agent cards and beams on the native graph. Idle state stays still; finished events fade out in place.

Desktop only: the local HTTP server uses Node.js.

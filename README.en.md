# BigBBoy Agent Pulse UI (`v0.13.0`)

[简体中文](./README.md) · [English](./README.en.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [Español](./README.es.md) · [Português (BR)](./README.pt-BR.md)

> **Turn Obsidian's native Graph View & Local Graph into a live multi-AI-Agent command center: real bot avatars, concurrent read/write pulse beams, live dynamic ranking, 6-dimension node telemetry, 5x replay, and vault health audits.**

- **Author**: `orchidboy92jerry` (Brand: **BigBBoy**)
- **Version**: `0.13.0` (Obsidian `1.7.2+` Desktop)
- **Official Directory**: [Obsidian Community Plugins · BigBBoy Agent Pulse UI](https://community.obsidian.md/plugins/bigbboy-agent-pulse-ui)
- **License**: **All Rights Reserved** — Free for personal use in Obsidian; commercial use, redistribution, and derivative works are prohibited without written permission.

- **v0.13.0 Interactive & Collaboration Overhaul**: Hover quick-action cards, right-click menus, `Shift+drag` assignment to Bot avatars or the Codex eyeball, `Bot ↔ Node ↔ Codex` tri-party relay sparks, concurrent write conflict shields, differentiated read/write/error node feedback, and unified `Bot + Codex` timeline replay (strict 8-language 1:1 parity).

![Light Mode Overview](./assets/hero-light.png)
![Dark Mode Overview](./assets/hero-dark.png)

---


### What's New in v0.13.0
- **Cyber Circuit-Vein Eyeball Overhaul**: Replaced eyelid blinking with real-time 3D spherical sclera circuit-vein electric current supply (energized solder pads & workload surge pulses), gaze-leads-body anticipation, curved spring steering, idle curiosity inspection, 1:1 Graph View zoom scaling, and click-to-toggle elastic camera follow.
- **Full-Random Continuous Demo Mode**: Removed fixed 5-scenario scripts and synchronized bursts; active bot count, shuffled full-viewport target nodes, per-beam duration (`3.6s–10.8s`), and decoupled long-range eyeball roaming are all independently randomized.
- **Strict 8-Language 1:1 Parity & Visual Polish**: Full runtime + documentation parity across 8 languages, official BigBBoy brand icon, and high-contrast dark-mode beams.

## Complete Feature Guide

### 1. Native Graph View Overlay (Zero Compromise on Physics)
- Overlays directly onto Obsidian's native **Graph View** and **Local Graph** without breaking native force-directed physics or dragging. Every beam locks onto real note centers with zero drift during pan or zoom.
- High-contrast figure-ground veil (`0.46` light / `0.52` dark) dims untouched notes cleanly with zero messy halos.

### 2. Right-Side Dynamic Bot Dock & Real Avatar Mapping
- Maps real Bot avatars onto a right-side dock with 1-click toggle between a **frameless avatar stack** and **44px concentric capsule cards**.
- **Live Dynamic Ranking**: Active agents automatically rise to the top by latest activity; idle agents dim out with zero beams.
- Strictly mutually exclusive bottom mode switches (`Live` / `Activity` / `Compact`) that adapt to any Obsidian window aspect ratio.

### 3. Concurrent Multi-Bot Beams & Left/Right Channel Separation
- **Left Side (Agent → Vault Notes)**: Every working agent fires live beams concurrently to its real Obsidian notes (**6–8+ simultaneous agents** supported, never queued or faked).
- **Right Side (Agent ↔ Agent Collaboration Arcs)**: Inter-bot delegation and handoff arcs render cleanly on the right side so note beams never tangle.
- **Unified Visual Grammar**: Solid beams (read/write/orchestrate) match solid borders & solid outer port dots; dashed beams (thinking/searching/waiting) match dashed borders & hollow port dots.
- **Strict Rank-Order Z-Layering**: Higher-ranked agents always layer their beams cleanly over lower-ranked ones.

### 4. 6-Dimension Node Telemetry & Hover Spotlight
![6-Dimension Node Telemetry & Spotlight](./assets/telemetry-card.png)
- Hover or click any monitored node for **6-dimension live telemetry**: status, active agents, read/write counts, recent duration, change summary, and dependency links.
- **Hover Spotlight & Click Solo**: Hovering a bot dims unrelated beams to 18%; clicking locks solo view; clicking warning/error/stalled cards jumps directly to the note (`Ctrl/Cmd + Click` to edit).

### 5. True 1Hz Clock, 90s Stall Alert, 5x Replay & Vault Health Audits
![5x Replay & Vault Audits](./assets/audit-replay.png)
- **1Hz Live Timer & 90s Heartbeat Alert**: Tracks exact elapsed duration per task and flags stalled agents after 90s without heartbeat; click the top-left health light for port, last packet, JSONL tailer, and 1-click reconnect.
- **5x Cinematic Replay**: Replay today's activity (`▶ 5x Replay Today`) or trace a specific `task_id` end-to-end.
- **3 Vault Health Lenses**: `🔥 Heatmap` (7-day read/write ring), `🧭 Orphans` (unlinked notes), and `🔗 Missing Links` (detects repeated `read A → write B` patterns without a link and lets you insert `[[wikilink]]` in 1 click).

### 6. Nonstop 6–8 Concurrent Agent Demo (Strict Real/Test Isolation)
- Click **Demo** to run **6–8 concurrent agents** continuously across your own real Vault notes covering all states and inter-bot arcs until you click Demo again to stop.
- `realSessions` and `testSessions` are strictly isolated; stopping Demo clears immediately without touching real logs, and incoming real events auto-exit Demo mode.

### 7. 30-Second Integration (Local HTTP API + Portless JSONL)
- **Local HTTP API** (`http://127.0.0.1:18923`): `GET /health`, `GET /agents`, `GET /telemetry`, `GET /graph/context?node=<path>`, `GET /stream` (SSE), `POST /agents/sync`, `POST /event`, `POST /events/batch`.
- **Portless JSONL Tailer**: Append JSON lines to `live-events.jsonl` in the plugin folder with zero open ports.
- Built-in 1-click copy templates for **Grok Bot, Claude Code, Codex, Python, PowerShell, and cURL**.

---

## Installation

### Method 1: Obsidian Community Plugins (Recommended)
1. Open Obsidian Desktop → **Settings** (bottom-left).
2. Go to **Community plugins** → click **Turn on community plugins**.
3. Click **Browse** and search for **`BigBBoy Agent Pulse UI`**.
4. Click **Install** → **Enable**.
5. For future updates, simply click **Check for updates** in Community plugins.

### Method 2: Manual Install from GitHub Releases
1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest Release](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/latest).
2. Create `<Your Vault>/.obsidian/plugins/bigbboy-agent-pulse-ui/` and copy all 3 files into it.
3. In Obsidian → **Settings → Community plugins**, refresh the list and enable **BigBBoy Agent Pulse UI**.

### 3-Step Quick Start
1. Press `Ctrl + G` (`Cmd + G` on macOS) to open Graph View.
2. Click **Demo** in the top bar to watch 6–8 agents work concurrently on your real notes (click again to stop).
3. Open **Settings → BigBBoy Agent Pulse UI** to copy a 30-second integration snippet for your AI agents.

---

## Copyright & License (All Rights Reserved)
Copyright © 2026 **`orchidboy92jerry`** (Brand: **BigBBoy**). All Rights Reserved.

- **Personal Free Use**: Free to install and use in Obsidian for personal, non-commercial use.
- **Source Visibility**: Source code is publicly visible solely for transparency and Obsidian Community Plugins security review, and does not grant an open-source license.
- **Restrictions**: Commercial use, redistribution, mirroring, or derivative works are strictly prohibited without prior written permission from `orchidboy92jerry`.

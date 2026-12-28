<p align="center">
  <img src="./assets/icon.png" alt="BigBBoy Agent Pulse UI Official Logo" width="112" />
</p>

<h1 align="center">BigBBoy Agent Pulse UI</h1>

<p align="center">
  <strong>Real-time Multi-Agent Pulse Beams, Codex Cyber Eyeball & 6-Dimension Vault Telemetry Directly on Obsidian's Native Graph View (<code>v0.15.0</code>)</strong>
</p>

<p align="center">
  <a href="./README.md">简体中文</a> · <a href="./README.en.md"><strong>English</strong></a> · <a href="./README.ja.md">日本語</a> · <a href="./README.ko.md">한국어</a> · <a href="./README.de.md">Deutsch</a> · <a href="./README.fr.md">Français</a> · <a href="./README.es.md">Español</a> · <a href="./README.pt-BR.md">Português (BR)</a>
</p>

> [!NOTE]
> **Official Live Walkthrough Video Showcase (In Production)**
> This showcase slot is reserved for the official `v0.15.0` walkthrough video (covering concurrent multi-bot beams, live Codex cyber eyeball tracking, `Shift+Drag` dispatch, tri-party relay arcs, and 5x unified replay). Once finalized, the video will be embedded directly here instead of outdated static screenshots.

---

## v0.15.0 Release Notes

**BigBBoy Agent Pulse UI v0.15.0** — The native relationship graph becomes a galaxy orbiting a central black hole, the Codex cyber eyeball patrols it, and node health is visible at a glance.

### Highlights

1. **Galaxy layout**: Note nodes form galaxies by knowledge cluster and slowly orbit the black hole at the center of the view. Large nodes act as galaxy cores, and the layout stays outside the black hole.
2. **Node health states**: Nodes show health-check results such as healthy, warning, error, and conflict with state rings and marks. Healthy nodes stay quiet; only nodes that need attention keep a mark.
3. **Eyeball patrol and self-healing**: When no real Codex task is running, the eyeball inspects note nodes in order and reports a health result. L1 automatic repair is off by default and only repairs safely fixable issues after you turn it on in settings.
4. **Living vessels**: Read and write vessels between the eyeball and nodes grow out from the root and retract along the same path when the task ends or the state changes. Vessels are thinner than before. Thinking, waiting, errors, and summoning are shown only through the eyeball's own colors and shape.
5. **Circuit-style avatar links**: Links between Bot avatars use a circuit-trace style with 45-degree bends, and links from avatars to nodes are thinner.
6. **War room**: Click the central black hole to open the war room, which gathers vault health, repair history, and status in one place.
7. **Follow lock**: When locked, the camera smoothly follows the eyeball while the eyeball keeps patrolling and wandering and the galaxy keeps moving.
8. **Redacted exports**: Copied or saved reports and diagnostics automatically hide secrets, tokens, and local absolute paths.
9. **Built-in read-only lock**: Built-in project folders and locked files are always read-only and cannot be turned off in settings.

### Latest live screenshots

<p align="center">
  <img src="./assets/v0.15.0-hero.png" alt="v0.15.0 Galaxy" width="780" /><br/>
  <sub><b>Galaxy overview</b> · Central black hole, node galaxies orbiting it, and the Bot avatar rail on the right</sub>
</p>

<table>
  <tr>
    <td align="center" width="33%">
      <img src="./assets/v0.15.0-write.png" alt="Living vessels" width="290" /><br/>
      <sub><b>① Living vessels</b><br/>While writing, a thin vessel reaches from the eyeball to the target node</sub>
    </td>
    <td align="center" width="33%">
      <img src="./assets/v0.15.0-wait.png" alt="Waiting" width="290" /><br/>
      <sub><b>② Waiting</b><br/>While waiting, the eyeball itself turns amber</sub>
    </td>
    <td align="center" width="33%">
      <img src="./assets/v0.15.0-error.png" alt="Error" width="290" /><br/>
      <sub><b>③ Error</b><br/>On error, the eyeball itself lights up in warning red</sub>
    </td>
  </tr>
</table>

### Notes

- Patrol only reads notes and links. Patrol itself does not write to the Vault.
- The interface can switch live among 8 languages, and the health-check text on the patrol canvas follows the current language.

---

## Features & Step-by-Step Operations

### 1. Seamless Native Graph View Overlay & Focus Mode

- **What it does**: Overlays directly onto Obsidian's native Global Graph and Local Graph without replacing the built-in canvas, keeping your native zoom, pan, filters, and physics intact. Includes soft link dimming, automatic viewport fitting, and a distraction-free Zen presentation mode.
- **How to operate**:
  1. Click the **Orbit icon** in Obsidian's left ribbon, or run `Open Native Graph with Agent Pulse` from the Command Palette.
  2. Use the Command Palette to toggle the overlay (`Toggle Native Graph Agent Pulse`), re-center active nodes (`Fit Native Graph Viewport`), or soften background graph links (`Toggle Soft Graph Links`).
  3. Press `Shift+P` while the graph is focused (or run the command) to enter/exit **Zen Presentation Mode**; press `Esc` to step back out of Zen mode, clear bot spotlight focus, or dismiss open popovers.

### 2. Floating Bot Avatar Rail & Left/Right Snap Docking

- **What it does**: A frameless floating Bot avatar rail paired with a frosted liquid-glass control orb. Dynamically ranks active Bots in real time with real avatars, live status dots, and active task counts, supporting left/right edge docking and full/compact display modes.
- **How to operate**:
  1. **Open quick controls**: Click the frosted liquid-glass control orb to expand the quick action bar sideways into the canvas (never blocking the avatar rail below).
  2. **Drag to dock left or right**: Hold and drag the control orb or avatar rail horizontally toward the left or right edge of the Graph View; release to snap-dock and auto-adjust canvas margins.
  3. **Spotlight a single Bot**: Click any Bot avatar on the rail to spotlight only that Bot's beams and touched notes; click again or press `Esc` to clear.
  4. **Switch density**: Toggle `dockMode` (Full / Mini) from the quick bar or plugin settings whenever you want a smaller footprint.

### 3. Codex Cyber Eyeball & Zero-Config Local Watcher

- **What it does**: A dedicated animated cyber eyeball representing local Codex sessions. By default it watches `~/.codex/sessions/*.jsonl` in read-only mode (or a custom `codexSessionsDir`), visualizing file reads, writes, shell activity, reasoning, and approval gates in real time.
- **How to operate**:
  1. **Zero-config startup**: `enableCodexWatcher` is enabled by default; as soon as a local Codex session runs, the eyeball appears and tracks active vault notes automatically.
  2. **Double-click to inspect**: **Double-click the cyber eyeball** on the graph to open the live session inspection popover with paths and activity details.
  3. **Right-click eyeball menu**: **Right-click the eyeball** to inspect session details, launch Codex activity replay, best-fit the camera around the eyeball and its targets, or toggle Follow Lock.
  4. **Reset camera**: Manual graph panning automatically releases Follow Lock; run `Reset Eyeball View` from the Command Palette anytime to re-center.

### 4. Direct Graph Interactions: Hover Cards, Context Menus, `Shift+Drag` Dispatch, Tri-Party Relay & Conflict Shield

- **What it does**: Turns your Graph View from a passive monitor into an interactive dispatch desk. Provides instant hover telemetry, right-click node actions, drag-and-drop task dispatch, tri-party handoff arcs with directional sparks, and a crimson/amber Conflict Shield ring when multiple agents write to the same note concurrently.
- **How to operate**:
  1. **Hover quick card**: Hover over any graph node or Bot to preview live telemetry metrics and recent participating agents.
  2. **Right-click node menu**: **Right-click any node** to dispatch it directly to your top Bots, summon the Codex eyeball to that note, inspect the node's touch history trace, or open the note.
  3. **`Shift+Left-Drag` dispatch**: Hold `Shift`, left-drag any note node onto a Bot avatar or the Codex eyeball, and release. The plugin copies the formatted task context, appends it to `.obsidian/plugins/bigbboy-agent-pulse-ui/dispatch-queue.jsonl`, and fires a visual dispatch pulse.
  4. **Read relay arcs & conflict shields**: Sequential handoffs between Bots and Codex automatically draw tri-party relay arcs; simultaneous writes to the same file trigger a pulsing crimson/amber shield ring around the node.

### 5. 6-Dimension Node Telemetry, Live Timer & 5x Unified Replay

- **What it does**: Continuously tracks 6 telemetry dimensions per note (size & line/word deltas, link topology & orphans, frontmatter & task completion, read/write/error hotspots, concurrent conflicts/protected paths/secret risks, plus staleness/bloat & human-vs-bot source). Includes a live 1Hz timer, 90-second stall alerts, a unified 5x timeline replay bar, and daily War Report export.
- **How to operate**:
  1. **Monitor live timers & stalls**: Watch active durations on the control orb and Bot rail; tasks idle past 90 seconds (configurable via `stalledAfterSec`) automatically surface a stall warning.
  2. **Control unified replay**: Click **Replay** in the control orb bar or run `Replay Recent Agent Pulse` from the Command Palette to open the bottom replay bar with **Pause/Resume**, **timeline scrubbing slider**, and **Stop**.
  3. **Export daily War Reports**: Run the Command Palette actions to copy the daily Bot War Report to your clipboard or save it as Markdown inside your configured `Agent-Pulse-Reports` folder.

### 6. Vault Health Audit, Heatmap & One-Click Wikilink Repair (with Multi-Round Undo)

- **What it does**: Built-in vault diagnostics and repair engine that overlays a 7-day activity heatmap, orphan notes, missing-link candidates, and broken/stale/bloated/conflict flags directly onto the Graph View—complete with one-click `[[wikilink]]` repair and persistent multi-round undo.
- **How to operate**:
  1. **Toggle audit layers**: Open the **Health Center** from the control orb and toggle Heatmap, Orphans, Missing Links, Broken/Stale, Conflicts, or Bloated Notes individually.
  2. **One-click link repair**: Review suggested missing links and click repair to insert wikilinks safely while playing a green heal pulse on the graph.
  3. **Multi-round undo**: Every repair round saves an undo snapshot in the plugin directory; check the undo counter badge and click Undo to roll back round by round.
  4. **Set protection boundaries**: Configure `protectedPaths` and `exemptFolders` (defaulting to `templates`, `drafts`, `模板`, `草稿`) in settings to safeguard templates and critical folders.

### 7. True-Random Continuous Demo Mode (Strict Real/Demo Isolation)

- **What it does**: Built-in continuous simulation mode so you can explore multi-bot beams, eyeball states, and graph interactions immediately with zero external setup. Demo events live in an isolated bucket and never pollute real telemetry, replay history, or vault files.
- **How to operate**:
  1. Click **Demo** in the control orb quick bar or run `Toggle Continuous Demo` in the Command Palette.
  2. While Demo is running, freely test left/right dock dragging, Bot spotlighting, `Shift+Drag` dispatch, hover cards, and replay; click again anytime to exit cleanly.

### 8. 30-Second Local Integration (HTTP API + Port-Free JSONL) & 8-Language Hot Switch

- **What it does**: Two zero-friction ingestion paths—a local loopback HTTP API and port-free JSONL file tailing—so any script or external agent can stream live events in seconds. Ships with 8 built-in UI languages (defaulting to Simplified Chinese `zh`) with instant hot switching.
- **How to operate**:
  1. **HTTP API (default `127.0.0.1:18923`)**: Exposes `GET /health`, `GET /agents`, `GET /telemetry`, `GET /graph/context`, `GET /stream` (SSE), and `POST /event`, `POST /events/batch`, `POST /agents/sync`. If `authToken` is configured, pass `X-Pulse-Token: <token>` or `?token=<token>`.
  2. **Port-free JSONL tailing**: Set `jsonlPath` in plugin settings to any `.jsonl` file and append one event JSON object per line.
  3. **Hot-switch 8 languages**: Click the language button in the control orb bar or select a language in settings (`zh`, `en`, `ja`, `ko`, `de`, `fr`, `es`, `pt-BR`) to update every panel, menu, and notice immediately without restarting Obsidian.

```bash
# 30-second smoke test: push a live file-read pulse to the local event server
curl -X POST http://127.0.0.1:18923/event \
  -H "Content-Type: application/json" \
  -d '{"bot_id":"demo","bot_name":"Demo Bot","state":"reading","input_path":"README.md","summary":"Inspecting documentation structure"}'
```

---

## Quick Controls Cheat Sheet

| Entry Point / Trigger | Action | Result |
| --- | --- | --- |
| Left Ribbon **Orbit Icon** | Click | Open native Graph View with the Agent Pulse overlay |
| **Liquid-Glass Control Orb** | Click | Expand / collapse the sideways quick action bar |
| **Control Orb / Bot Rail** | Drag left or right to edge | Snap-dock the floating rail to the left or right side |
| **Bot Avatar** | Click | Toggle spotlight filtering for that Bot |
| **`Shift + Left-Drag`** | Drag note onto Bot or eyeball | Package note context, copy prompt & append to `dispatch-queue.jsonl` |
| **Graph Node** | Right-click | Dispatch to Bot / Summon Codex eyeball / View trace / Open note |
| **Codex Cyber Eyeball** | Double-click / Right-click | Double-click to inspect; right-click for inspect, replay, best-fit, follow lock |
| **`Shift + P`** | Keyboard shortcut | Toggle distraction-free Zen presentation mode |
| **`Esc`** | Keyboard shortcut | Exit Zen mode, clear Bot spotlight, or close open popovers |

---

## Installation & Quick Start

> **Requirements**: **Obsidian Desktop only** (Windows / macOS / Linux), `Obsidian >= 1.7.2`.

### Option 1: Manual Installation via GitHub Release

1. Go to the [GitHub Releases page](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases) and download `main.js`, `manifest.json`, and `styles.css` from the latest release (`v0.15.0`).
2. Create `<YourVault>/.obsidian/plugins/bigbboy-agent-pulse-ui/` and copy all three files into that folder.
3. Open Obsidian → **Settings → Community Plugins**, reload installed plugins, and enable **BigBBoy Agent Pulse UI**.

### Option 2: Obsidian Official Community Plugins Store (Recommended)

Open the community plugin browser in Obsidian settings and search for `BigBBoy Agent Pulse UI` to install it. You can check for updates in settings later, or visit the [community plugin page](https://community.obsidian.md/plugins/bigbboy-agent-pulse-ui).

### First-Time 3-Step Walkthrough

1. **Open the overlay**: Click the left-ribbon Orbit icon and confirm the liquid-glass control orb appears on your Graph View.
2. **Try Demo mode**: Click the control orb → toggle **Demo**, then test dragging the dock left/right, right-clicking a node, `Shift+Drag` dispatch, and scrubbing the replay bar.
3. **Connect real agents**: Local Codex sessions at `~/.codex/sessions/*.jsonl` are detected automatically; for custom scripts or other agents, POST events to `http://127.0.0.1:18923/event` or configure `jsonlPath`.

---

## License & Copyright (All Rights Reserved)

Copyright (c) 2026 `orchidboy92jerry` (Brand: **BigBBoy**). All rights reserved.

- **Personal Free Use**: Free to install and use inside Obsidian for personal, non-commercial purposes.
- **Restrictions**: Commercial use, paid distribution, mirroring/repackaging, sublicensing, or publishing derivative works is prohibited without prior written permission from the copyright holder.
- **Source Visibility**: Source code is publicly visible solely for transparency and Obsidian Community Plugins security review, not as an open-source license grant. See [LICENSE](./LICENSE) for full terms.

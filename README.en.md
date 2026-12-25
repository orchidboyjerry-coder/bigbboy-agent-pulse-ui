# BigBBoy Agent Pulse UI (v0.9.0)

[简体中文](./README.md) · [English](./README.en.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [Español](./README.es.md) · [Português (BR)](./README.pt-BR.md)

> **Overlay live multi-agent read/write pulse beams, real bot avatars, Tribal Galaxy layout, and implicit missing-link discovery directly onto Obsidian's native Graph View & Local Graph.**

- **Author**: `orchidboy92jerry` (**BigBBoy**)
- **Version**: `0.9.0` (Obsidian `1.7.2+` Desktop)
- **License**: MIT License

## What's New in v0.9.0
- **Tribal Galaxy Layout**: Auto-scaled physics preset (weak center + strong links + balanced repel) with live engine sync. Click `⊞` to pack connected tribes across your viewport aspect ratio; right-click for **Tribal Galaxy / Compact Overview / Restore Original**.
- **Strict Dual-Bucket Isolation**: `realSessions` and `testSessions` never collide. Stopping Demo wipes only test visuals and restores real work; incoming real events automatically exit Demo mode.
- **Hover Spotlight, Solo Follow & Error Fly-To**: Hover an active Bot card to dim unrelated beams to 18%, click to Solo, click error/waiting/stalled cards to fly directly to the target note, or `Ctrl/Cmd + Click` to open.
- **True 1Hz Live Timer, 90s Stalled Alert & Health Popover**: Click the top-left status light to inspect port status, last packet time, JSONL tailing, active sessions, and reconnect in one click.
- **5x Movie Replay**: Replay today's real activity or a specific `task_id` at 5x speed from the Trail tab.
- **7-Day Heatmap, Orphan Audit & Implicit Missing-Link Discovery**: Toggle `🔥 Heat`, `🧭 Orphans`, and `🔗 Links` (`Read A → Write B` dashed suggestion with one-click `[[wikilink]]` append).
- **30-Second One-Click Integration**: Pre-filled snippets for Grok Bot, Claude Code Hook, Codex Hook, Python, PowerShell, and cURL in Settings.

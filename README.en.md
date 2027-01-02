# BigBBoy Agent Pulse UI

[简体中文](./README.md) · **English** · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [Español](./README.es.md) · [Português](./README.pt-BR.md)

**0.20.6 · Desktop only**

## Local activity

Issue or revoke a key for each AI or MCP client in settings. Review up to seven days of receipts, note changes, session trees and hourly token use. Signatures and reports are labelled as claims. Unreported costs and limits stay unavailable. Replay follows the original timestamps at 0.5× / 1× / 2×.

[0.20.6 · MCP / REST / JSON](./docs/local-monitoring.md#individual-clients)

## Core

The graph and inspections work without an external AI. Keep the three files together in the plugin folder. Back up your plugin and settings before upgrading.

`.obsidian/plugins/bigbboy-agent-pulse-ui/` · `manifest.json` · `main.js` · `styles.css`

Open Graph view. The eye icon opens the panel. The scan button starts an inspection and shows one results panel when finished. Green marks a repair. A red warning indicates an issue.

Inspections are read-only. Only repairs you choose change notes. You can undo each repair round. Protected paths start empty. Add the files or folders you need to protect in settings, one per line.

Open playback and daily reports from the panel. Use the flask in the eye menu or the setting to run one test. Click again to stop. Completion and startup return to live mode. Camera lock lasts until you unlock it. Star size reflects both links and verified AI reads, writes and searches over seven days.

## Hosts and privacy

The right column shows active Codex threads and current Grok Bot roles individually. A cyan ring indicates a read, rotating green a write and grey idle. Hover for the first 20 characters of a title. Click to isolate one participant and again to reset. Hover +N for the full list. Choose Show in the eye menu to show work capsules. Busy avatars rise above smaller, dimmed standby avatars. Angled traces connect avatars. Idle patrol resumes when no task targets a note in this vault, if enabled.

- ChatGPT · Claude · Grok / Grok Bot
- Codex `~/.codex/sessions` · Claude Code `~/.claude/projects` · Cursor `~/.cursor/projects/*/agent-transcripts` · Gemini CLI `~/.gemini/tmp/*/chats`

Vessels run only from the eye to verified notes. Red carries writes outward, blue brings reads back and a thinner return marks search. Hover for the owner. Parallel operations have separate paths. With the graph focused, hold Space to lock the camera and press Esc to release it. Detected avatars join manual tests. A locked test visits all real note nodes in the graph, including those outside the viewport. Choose Activity in the eye panel to filter by executor, note and time. Right-click a note to follow its path history. Only verified actions count. Signatures are separate claims. Video capture saves only the replay canvas after an explicit click.

Desktop discovery reads installation and process metadata, structured coding events, skill and plugin folders outside the vault. Codex goal status is read-only. Chat hosts supply non-conversation signals only. No chat history, browser cache or sign-in data is read. This release supports desktop Obsidian only. Host discovery, log readers and the loopback receiver require Node.js. Local IndexedDB retains up to 50,000 operation records for seven days, pruned at startup and while running. No usage data is sent to external analytics.

Toggle hosts or override folders in Settings. Only explicit approval adds the user-level hooks below. Hooks filter input using existing Node.js and the local Rust module. Optional Claude Code and Gemini CLI telemetry stays on loopback with prompts and unnecessary payloads disabled. Conflicting settings are preserved. Confirm any host-native trust prompt in that app. Revocation or normal unload removes only the entries added here.

`~/.codex/hooks.json` · `~/.claude/settings.json` · `~/.cursor/hooks.json` · `~/.gemini/settings.json`

Credentials identify local clients only. They are scoped by vault and caller. The local profile below holds the credentials and filter. Automatic integration and external reporting default to off and share a loopback listener. To roll back, revoke access first, then restore the three plugin files and settings from your backup.

`~/.local/share/bigbboy-agent-pulse-ui/` · `127.0.0.1` · [Hooks, OTLP, MCP, REST](./docs/local-monitoring.md)

Grok Bot Desktop is detected from its local process, installation and app data. See current bot names under Settings → Hosts → Grok Bot or hover over the avatar. The read-only roster is matched to the active desktop selection. Groups and removed or hidden entries are excluded. If the roster cannot be verified, the plugin reports it as unavailable. It never reconstructs a list from avatar caches or saves names to notes or settings.

[Claude Code](https://code.claude.com/docs/en/sessions) · [Gemini CLI](https://geminicli.com/docs/cli/session-management/) · [Obsidian](https://docs.obsidian.md/Developer%20policies#Disclosures)

## Subagents

Settings lists MCP channels and local reporters. Only per-channel log names, sizes and modification times are inspected. Log contents are never read. Connection status requires explicit evidence. Vault AI plugins appear under Obsidian based on installed manifests and the enabled list. Enabling a plugin alone never establishes authorship. Choose Timeline to see their history.

Enable local reporting or an individual channel, then copy the check-in address and corresponding credential. Avatar activity uses the outer ring only. The endpoint receives operation metadata only. It cannot serve or modify notes.

`POST /check-in` · [MCP / REST](./docs/local-monitoring.md#subagents)

## Optional local events

The local listener is off by default. Enable it and copy the token in settings. One loopback address accepts a JSON object, an array or JSONL. Reported roles leave on completion. Detected chat apps have their own connection state. The plugin does not dispatch work or execute posted commands.

```http
POST /event HTTP/1.1
Host: 127.0.0.1:18923
Authorization: Bearer <TOKEN>
Content-Type: application/x-ndjson

{"actor":"Editor","action":"reading","note":"Notes/Outline.md","task_id":"example-1","phase":"start"}
{"actor":"Editor","action":"idle","task_id":"example-1","phase":"done"}
```

## Build and test

```sh
npm ci
npm run build
npm test
npm run test:rust
```

[LICENSE](./LICENSE) · [Rust dependencies](./rust/THIRD_PARTY_NOTICES.txt)

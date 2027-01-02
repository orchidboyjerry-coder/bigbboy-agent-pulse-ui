# Local activity in BigBBoy Agent Pulse UI 0.20.6

Open Graph view, click the eye, then choose **Activity**. You can also open the local activity command, or use the file menu for one note. The time filter ranges from one hour to seven days. Click a path to see its history, including earlier names. The status, outcome and evidence labels answer different questions. A command can finish successfully while its effect on a specific file is still unknown.

## Local data

- Graph health and native vault notifications work without AI software. Inspections are read-only. Explicit link repair and saving a report are separate user actions. A report is a new file. A signature never changes a note.
- On desktop the plugin reads OS package and process metadata, known app directories, metadata from coding tools and structured tool records. It observes changes to the vault's configuration and installed plugins, excluding its own files. It does not install or update plugins in response to these events.
- Native Codex events may include session, turn, trigger, tool results, subagents, approval information and token usage. Where the runtime provides a compatible SQLite reader, the observer can query only status and update time for observed thread IDs in a stable local goals database. It does not checkpoint or write to host databases. The working directory is used locally for path resolution. Its final component can appear in the activity view.
- ChatGPT, Claude Desktop and Grok Bot use non-conversation signals. Process metrics can suggest activity. They never identify a note. For Grok Bot the optional sources are the selected local roster, automation metadata and the execution daemon's structured spans. The parser skips message previews, prompts, credentials and all other record payloads. MCP detection uses per-server log filenames, sizes and modification times and explicit local channel reports. The observer does not open MCP logs or inspect their contents. Browser storage and account data are out of scope.
- Desktop Obsidian is required. Local monitoring uses Node.js file, HTTP and operating-system APIs. The activity journal uses the current device's IndexedDB, isolated by vault. It stores metadata such as paths, timestamps, outcomes, identifiers, counts and evidence. Records expire after seven days. The oldest records may be removed earlier at the 50,000-record limit. The observer expires records at startup and during use. The application must be running for cleanup. If local storage fails the panel indicates a limitation and the current in-memory view remains available.
- No analytics, hosted reporting endpoint, external account, API key, payment or background daemon is required. This plugin never uploads monitoring data. The local history, files you export and any explicit video capture can show file names. The replay button records only the playback canvas to a local WebM, without desktop, video-camera or audio capture. Exports remain until you remove them.

## Optional integrations

Enable automatic hook setup in Settings on a trusted personal desktop. This explicitly authorizes additions to user-level settings for detected coding hosts. The integration uses a locally installed Node.js runtime, a fixed stdin filter and the bundled WebAssembly kernel. It does not execute received code. It launches no persistent process. Host trust decisions remain with the host. A configured channel shows pending status until it supplies evidence.

| Host | User file | Protocol |
| --- | --- | --- |
| Codex | `$CODEX_HOME/hooks.json` or `~/.codex/hooks.json` | [Native hooks and review](https://developers.openai.com/codex/hooks/) |
| Claude Code | `$CLAUDE_CONFIG_DIR/settings.json` or `~/.claude/settings.json` | [Tool hooks](https://code.claude.com/docs/en/hooks) and [opt-in local OTLP logs](https://code.claude.com/docs/en/monitoring-usage) |
| Cursor | `~/.cursor/hooks.json` | [Version 1 agent hooks](https://cursor.com/docs/agent/hooks) |
| Gemini CLI | `~/.gemini/settings.json` | [BeforeTool and AfterTool](https://geminicli.com/docs/hooks/reference/) and [local file operation events](https://geminicli.com/docs/cli/telemetry/) |

If a telemetry destination already exists, the integration preserves it. In that case only compatible hooks are added. The local telemetry receiver accepts the relevant subset of [OTLP/HTTP](https://opentelemetry.io/docs/specs/otlp/). It discards resource identifiers, bodies and arbitrary attributes. Claude prompt, response, detail and raw-body logging stay off in the supplied configuration. Gemini prompt logging and detailed traces stay off. File metrics with only a line count cannot establish a target. They can join a reliable tool path through the same invocation identifier. An unavailable Node.js executable, locked or unsupported settings leave the native read-only observer available.

Only local connection preferences, generated channel credentials, the hook filter and data needed to undo configuration changes are kept under `~/.local/share/bigbboy-agent-pulse-ui/<vault-key>/`. Do not publish or sync that folder. Disable the option to revoke these channels and remove the plugin's additions. Normal unload removes the active hook entries. If other software changed a file incompatibly, the original data is preserved and a conflict is reported. After an unclean shutdown, reopen the same installation before revoking. Keep the previous release and settings when upgrading.

## Reporting to the existing local listener

The listener is opt-in, bound to `127.0.0.1` only, without browser origins or cross-origin permission. The generic bearer credential is separate from each host credential. Keep keys local. No operation is performed on a caller's behalf. Existing MCP and REST tools can send a copy of an operation receipt after it runs. Do not send prompts or note contents. The caller credential identifies the submitting channel only.

| POST route | Expected data |
| --- | --- |
| `/event` | Host report, existing generic JSON/JSONL protocol, or locally filtered hook metadata with its own credential |
| `/audit/mcp` | Local MCP audit receipt with method, request ID, tool, file arguments and result status |
| `/audit/rest` | Local REST audit receipt with method, request ID, vault-relative path and response code |
| `/v1/logs` | Authorized local coding-tool logs. Metric and trace requests on the same loopback receiver are discarded |

Example declarations using the appropriate caller's credential in the authorization header

```json
{"id":"sample-1","method":"tools/call","params":{"name":"read_file","arguments":{"path":"Field/Notes.md"}},"result":{"isError":false}}
```

```json
{"id":"sample-2","method":"PATCH","path":"/vault/Field/Notes.md","status":200}
```

An explicit handoff needs an originating declaration and a matching executor reference. Proximity of two events does not create a handoff. For a managed integration the same opaque handoff key can be used in both messages.

```json
{"op":"handoff","executor":"codex","handoff":"example-transfer","status":"success"}
```

## Subagents

A chat host can have multiple Obsidian MCP channels. Each has an entry in the plugin settings and its own timeline. A channel with an unambiguous roster match uses the corresponding role. The Obsidian group holds AI plugins discovered from the current vault's plugin manifests, the presence of main.js, and community-plugins.json. Missing enablement data stays unknown. A listed plugin alone has no authority over any edit. This observer does not load plugin code or read third-party plugin settings.

On desktop the monitor checks the host's local logs directory for mcp-server-<name>.log entries. Only names identifying Obsidian and channels explicitly associated by local reports are shown. The file can show recent activity but cannot confirm a connection or identify a note. A channel's own authenticated connection or disconnection notice supplies that status. Generic server names can be linked by reporting their exact name as the channel.

Enable the existing local receiver or a dedicated chat-host channel. Use the copy buttons in settings for the current loopback URL and matching key. Submit UTF-8 JSON to POST /check-in with the Authorization header set to Bearer followed by the key. No new service or separate port is needed. Requests originating from a browser page are rejected. No response ever includes note content.

```json
{"brain":"claude","protocol":"mcp","channel":"obsidian-library","connection":"connected"}
```

```json
{"brain":"grok","subagent_id":"research","operation_id":"example-1","op":"read","path":"Field/Notes.md","status":"success"}
```

```json
{"plugin_id":"copilot","operation_id":"example-2","op":"write","path":"Field/Notes.md","status":"success"}
```

Use the same operation ID for retries. Each peer has a separate scope. A host credential determines the parent independently of the supplied label. A generic receiver accepts declarations only. A reported read changes the avatar ring to cyan. A reported write sets a rotating green ring. Idle rings are grey. Avatar activity never creates a connector. Events with failed outcomes, absent or off-screen targets, and earlier sessions do not produce a fresh connection to a different note. Select a child to isolate related nodes. Right-click its avatar to inspect the declared history. Signatures, enabled plugins and coincident activity never turn a declaration into verified authorship.

## Individual clients

In Settings → Local activity, expand the MCP / REST section. Give the client a unique name, select its host and protocol, then issue and copy its key. Existing MCP connections keep working unchanged. Configure the caller to send a receipt to the loopback address shown in settings. The listener does not proxy requests or open a vault API. A reporter must supply the metadata itself. The generic channel cannot obtain a registered client's identity.

Use `Authorization: Bearer <client-key>` with `Content-Type: application/json`. Keep credentials out of URLs, note text and posted fields. Use a stable, distinct `operation_id` per action, or an MCP request ID unique within a session. Retries must reuse the same identifier. A valid credential binds the caller, even if the payload names a different actor. A rejected credential is recorded as unknown. Revoking a key invalidates it immediately. Reissue under a new client identity when needed. The Receipts button remains available for earlier calls.

```json
{"operation_id":"example-read","op":"read","path":"Field/Notes.md","status":"success","device_id":"desk","device_scope":"local"}
```

```json
{"operation_id":"example-search","op":"search","result_count":0,"status":"success","automation_id":"weekly-review"}
```

For `/event` or `/check-in`, use `create`, `modify`, `delete`, `rename` or `move` for changes. Send `previous` and `path` for both ends of a move. Supported outcomes include `success`, `refused` and `failed`. Optional `device_id`, `device_scope` (`local` or `other`), `collaborator_id` and `automation_id` are source declarations. Omitted information stays unknown. Use an opaque identifier. Never post account credentials or unnecessary request material.

To show a handoff, send the first record under the delegating key and the second under the receiving key. Supply `target_client_id` to distinguish two registered clients on the same host. The ID appears in the client's receipt. Shared file names and nearby timestamps do not link tasks.

```json
{"op":"handoff","handoff_id":"review-example","executor":"codex","task_id":"outline","status":"success"}
```

```json
{"op":"read","operation_id":"review-example-read","handoff_id":"review-example","path":"Field/Notes.md","status":"success"}
```

## Reading the journal

The time-ordered history merges multiple signals for one operation. The same local database has an append-only receipt log for status changes. Both stores roll off after seven days or 50,000 entries each. Activity recorded before upgrading may lack receipts. The player uses original event times and shows the interval covered by the selected records. Multiplied speeds group screen updates without changing the underlying events.

- The changes view includes line positions and link counts when a prior fingerprint exists. Recent non-sensitive excerpts stay in a small memory cache only. A restart can leave positions without excerpts. Monitoring never inserts signatures, accepts changes, undoes changes or writes a report. A matching native editor input and saved revision are evidence of typing. Opening a note or changing it programmatically is insufficient.
- A paragraph can carry `<!-- ai-block source="Codex" -->`, optionally closed by `<!-- /ai-block -->`. The `#agent-authored` tag can also have a named suffix. Generic tags identify no particular author. The note view counts non-space characters, excludes metadata and separates declarations, traceable inserted lines and unknowns. A replacement or absent baseline can leave text unattributed. Fingerprints are bounded to Markdown files up to 512 KiB and fewer than 20,000 lines.
- Session trees require explicit parent identifiers. Child changes roll up once. Tool calls, explicit skill references and reads of skill guides are separate facts. The coding tool adapter extracts skill names locally and never saves prompt text. Chat-client conversations are not inspected. A stopped, expired or old session does not count as live work.
- Hourly usage and shares come from request counts or differences between cumulative readings. Blank cells lack measurements. Costs require reported USD fields. No conversion from token totals to subscription cost takes place. Quota cards show the last reported windows, sample times and reset times.
- Daily counts distinguish observed actions from caller declarations. Searches without a result count stay unknown unless the tool explicitly signals a miss. Two distinct writers, or a write after a different reader, within 120 seconds can trigger an informational alert. Reports remain marked as such. No tools are blocked.


## Reading the dashboard

- Overview follows the selected time range. Daily activity starts at local midnight and uses the same action categories, including configuration changes. Independently observed unknown writes stay in the unknown row. Authenticated declarations have a separate table. Repeated reads and misses are separate segments of the same totals.
- A lock with a reason marks missing data or an unavailable permission. Hover or focus it for details. A gray offline state and red failed operation have separate meanings. Open alert groups to inspect the tool, operation and structured cause. Missing causes are never reconstructed from chat text, terminal output or command lines.
- For Grok Bot, role icons are local symbols based on visible roster entries. A green dot indicates a recorded activity in the past five minutes. Process and memory rings show shares among measured AI hosts. CPU displays the host's reported percentage. No message contents are read.
- The hourly chart combines the selected range by local hour. Choose a day for a single 24-hour view. An empty slot without a reading is distinct from an observed zero.

## Release and recovery

The existing community plugin ID stays `bigbboy-agent-pulse-ui`. Use the standard three release assets in one plugin directory. Turn off integrations before a manual rollback. Disable the plugin, restore your backed-up release assets and settings, then enable the previous version. Keep a separate copy of user-saved reports or recordings.

See [Obsidian developer policies](https://docs.obsidian.md/Developer%20policies), [plugin guidelines](https://docs.obsidian.md/Plugins/Releasing/Plugin%20guidelines) and the [embedded dependency notices](../rust/THIRD_PARTY_NOTICES.txt).

## Reading the graph and history

Use the grid button in the eye menu to expand or collapse working avatars. The right column shows active Codex conversations and configured Grok Bot roles. The thin angled circuits connect participants. They do not indicate a note operation. A conversation without a vault target keeps its place in the column while the eye is free to run automatic health checks.

Open the eye menu and select the flask to test the graph on real note positions. The example actions do not modify notes or increase star counts. Stop the test with the same button. The camera follows the eye across zoom, resize and reopening until you click unlock or press Esc in the graph. Hold Space in the focused graph to lock. A locked demo visits each eligible note in this graph, including notes outside the original frame. The manual test changes avatar rings and simulates eye connections without sending work to any host. Motion settings that request reduced animation also disable release momentum.

The graph uses distinct adjacent nodes and seven days of successful, attributed reads, writes and targeted searches. The journal excludes duplicates, misses, unknown sources and unresolved paths from this measure. Each running file operation with a visible, verified note has one vessel from the eye. Concurrent calls on the same file keep separate lanes. Hover for the owner and action. Red travels outward for writes, blue inward for reads. Targeted searches use a thinner return. Bursts of work increase the pulse rate. Unlocated work remains visible in the activity panel.

The session tree and right column use explicit titles when available. For the default Codex sessions directory the plugin may read session_index.jsonl metadata to label matching active sessions and session tree entries. Titles stay in memory. The fallback is the first eight characters. Use the copy icon to put the full identifier on the clipboard.

The panel refreshes on journal and host changes. Only Overview uses the three selectors. In progress lists current operations, including those with no note to draw. The daily report groups alerts by type. Select a count to expand its details. Alerts show the preceding seven days. Hover over a mark for its timestamp and count. Dense groups above 240 records use hourly marks. Only the latest 240 details expand. Growth replay provides 0.5×, 1× and 2× playback.

## Participant column and privacy

The right column contains one avatar per active Codex thread detected in the configured local sessions folder and one per current Grok Bot role. Directories outside the active sessions tree, including the archive, do not contribute to the Codex roster. Recently active session metadata is sampled through the existing watcher. A thread without fresh evidence for 30 minutes leaves the live column. A missing, unreadable or truncated log can delay identification. Host availability, chat content and tool counts are never used to guess which note changed.

Hover a participant for up to twenty characters of its title. Click once to isolate its work and again to restore the graph. When the available height is limited, hover the remaining count for the full list. The active graph pauses and dims when a panel is open. Switch Obsidian between its light and dark themes to change the graph, charts and panels together.

Session titles, role names, paths and identifiers are local runtime data. Only use a demonstration vault and synthetic identities for public illustrations. Check recordings and exports for sensitive data before sharing them.

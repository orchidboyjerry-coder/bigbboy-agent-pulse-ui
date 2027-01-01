# Local activity in BigBBoy Agent Pulse UI 0.19.1

Open Graph view, click the eye, then choose **Activity**. You can also open the local activity command, or use the file menu for one note. The time filter ranges from one hour to seven days. Click a path to see its history, including earlier names. The status, outcome and evidence labels answer different questions. A command can finish successfully while its effect on a specific file is still unknown.

## Local data

- Graph health and native vault notifications work without AI software. Inspections are read-only. Explicit link repair and saving a report are separate user actions. A report is a new file. A signature never changes a note.
- On desktop the plugin reads OS package and process metadata, known app directories, metadata from coding tools and structured tool records. It observes changes to the vault's configuration and installed plugins, excluding its own files. It does not install or update plugins in response to these events.
- Native Codex events may include session, turn, trigger, tool results, subagents, approval information and token usage. Where the runtime provides a compatible SQLite reader, the observer can query only status and update time for observed thread IDs in a stable local goals database. It does not checkpoint or write to host databases. The working directory is used locally for path resolution. Its final component can appear in the activity view.
- ChatGPT, Claude Desktop and Grok Bot use non-conversation signals. Process metrics can suggest activity. They never identify a note. For Grok Bot the optional sources are the selected local roster, automation metadata and the execution daemon's structured spans. The parser skips message previews, prompts, credentials and all other record payloads. MCP detection uses per-server log filenames, sizes and modification times and explicit local channel reports. The observer does not open MCP logs or inspect their contents. Browser storage and account data are out of scope.
- Operating-system access and local integrations are disabled on mobile. The activity journal uses the current device's IndexedDB, isolated by vault. It stores metadata such as paths, timestamps, outcomes, identifiers, counts and evidence. Records expire after seven days. The oldest records may be removed earlier at the 50,000-record limit. The observer expires records at startup and during use. The application must be running for cleanup. If local storage fails the panel indicates a limitation and the current in-memory view remains available.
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

A chat host can have multiple Obsidian MCP channels. Each has its own small avatar alongside the parent. The Obsidian group holds AI plugins discovered from the current vault's plugin manifests, the presence of main.js, and community-plugins.json. Missing enablement data stays unknown. A listed plugin alone has no authority over any edit. This observer does not load plugin code or read third-party plugin settings.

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

Use the same operation ID for retries. Each peer has a separate scope. A host credential determines the parent independently of the supplied label. A generic receiver accepts declarations only. A reported read pulses toward the child avatar in cyan. A reported write pulses toward the note in blue. Dashed lines indicate a pending or unconfirmed outcome. Events with failed outcomes, absent or off-screen targets, and earlier sessions do not produce a fresh connection to a different note. Select a child to inspect its declared history and separate read and write totals. Signatures, enabled plugins and coincident activity never turn a declaration into verified authorship.

## Release and recovery

The existing community plugin ID stays `bigbboy-agent-pulse-ui`. Use the standard three release assets in one plugin directory. Turn off integrations before a manual rollback. Disable the plugin, restore your backed-up release assets and settings, then enable the previous version. Keep a separate copy of user-saved reports or recordings.

See [Obsidian developer policies](https://docs.obsidian.md/Developer%20policies), [plugin guidelines](https://docs.obsidian.md/Plugins/Releasing/Plugin%20guidelines) and the [embedded dependency notices](../rust/THIRD_PARTY_NOTICES.txt).

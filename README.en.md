<p align="center">
  <img src="./assets/icon.png" alt="BigBBoy Agent Pulse UI Official Logo" width="112" />
</p>

<h1 align="center">BigBBoy Agent Pulse UI</h1>

<p align="center">
  <strong>See which notes your AI agents are working on in Obsidian’s Graph view · <code>0.16.0</code> (R16)</strong>
</p>

<p align="center">
  <a href="./README.md">简体中文</a> · <a href="./README.en.md"><strong>English</strong></a> · <a href="./README.ja.md">日本語</a> · <a href="./README.ko.md">한국어</a> · <a href="./README.de.md">Deutsch</a> · <a href="./README.fr.md">Français</a> · <a href="./README.es.md">Español</a> · <a href="./README.pt-BR.md">Português (BR)</a>
</p>

Open Graph view and watch your linked notes form galaxies around a central black hole. Select a Bot to follow its work, or send notes to Codex and trace the answer back to its sources. The layout runs locally using Rust and WebAssembly bundled with the plugin. **No AI account, API key or developer tools are needed to explore the graph or run Demo.**

[Install in Obsidian](https://community.obsidian.md/plugins/bigbboy-agent-pulse-ui) · [Download plugin ZIP](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/download/0.16.0/BigBBoy-v0.16.0-R16-Plugin.zip) · [Try the sample vault](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/download/0.16.0/BigBBoy-Demo-Vault-0.16.0.zip)

![Seven groups of notes with the Codex eye following three targets and two Bots working on other notes](./assets/r16-galaxies.png)

*Controlled preview with 257 sample notes, 236 links and simulated activity. The groups, colors and protection markers you see depend on your vault and settings.*

## Get started

1. In **Obsidian desktop 1.7.2 or later**, open **Settings → Community plugins → Browse**. Search for **BigBBoy Agent Pulse UI**, then install and enable it. Existing users can check for updates in Community plugins.
2. If the controls appear in Chinese, choose **English** under **界面语言** in the plugin settings. Open Graph view, or use the orbit icon on the left ribbon. Expand the floating control and choose **Fit graph to view**.
3. Select **Demo** to see a continuous stream of simulated activity. With enough visible notes, the eye follows three to five targets at a time. Select **Stop** to return to live activity. Demo itself sends no AI requests and uses no model quota.

**Want to try the different galaxies without touching your notes?** Unzip the [sample vault](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/download/0.16.0/BigBBoy-Demo-Vault-0.16.0.zip). In Obsidian, choose **Open folder as vault** and select the extracted `Vault` folder. Install and enable the plugin in that vault too. Open the global graph, clear any search filter and include orphans. The sample contains Chinese event-planning notes in seven groups, plus 14 isolated notes. Try **Demo** and zoom in on a large group.

**Manual installation.** Unzip the [plugin ZIP](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/download/0.16.0/BigBBoy-v0.16.0-R16-Plugin.zip) or download the three files separately from [Release 0.16.0](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/tag/0.16.0). Quit Obsidian. Place `main.js`, `manifest.json` and `styles.css` directly inside `.obsidian/plugins/bigbboy-agent-pulse-ui/` in the target vault. Keep your existing `data.json` when updating. Reopen Obsidian and enable the plugin.

## Read the graph

Each star is a note. The plugin uses visible links to select up to seven hubs. The number of members **excluding the hub** determines the shape.

| Members | Shape |
| --- | --- |
| 1–12 | A single orbit |
| 13–27 | A layered cluster |
| 28 or more | Six to nine spiral arms, with outer orbits in dense systems |

- **Comets** are unlinked notes. Their tails follow their motion. Sparse graphs may have fewer galaxies. Obsidian’s group colors and hover highlights take precedence.
- **Graph link flash** briefly reveals existing links when you fit the graph and at intervals. The faint polygon connecting the eye’s current targets shows the scope of that task. Neither effect creates links or adds notes.
- **Node activity** shows reads in blue moving inward, writes in red moving outward, reviews in teal, waits in amber and warnings as segmented red rings. Dashed protection rings follow actual protection rules.
- **Work monitor** opens from the pulse icon. Check the source of each event, select a Bot to focus its connections or use the crosshair on an expanded card to follow its target. Replay recent activity at 5× to see handoffs and conflicts.
- **Review notes** finds isolated notes and matching titles. Check suggested links before applying them. Use the health view for scan results and the central black hole for the vault dashboard.

## Connect real work

### Codex

The eye can patrol locally while Codex is idle. Watching an existing desktop session depends on readable local session logs. To run a task, install a compatible Codex runtime on this computer and sign in with ChatGPT.

1. Hold **Shift** and drag one or more graph notes to the eye. For a smaller scope, select text in the editor and choose **Send selection to Codex**.
2. Review the preview and choose **Send to Codex**. A note task shares the selected notes’ full text and instructions with OpenAI. A selection task shares the selected passage, note title and instructions. Monitor progress in **Work monitor**.
3. Open **Codex tasks & results** to revisit answers, check source citations, save a Markdown result or continue an available thread. If a source changes, you can request a fresh analysis and keep the earlier answer.

### Grok Bot

Direct delivery requires **Obsidian 1.11.4 or later** with SecretStorage, an available Grok account and a connected computer that permits local callbacks.

1. In **Work monitor → Connect Grok Bot**, copy the routine instructions. In the official Grok Bot client, create a dedicated Webhook routine for the target Bot and paste the instructions.
2. Bind the official HTTPS endpoint and Bearer key to the matching avatar. These credentials go into Obsidian’s secret storage. Confirm that the local event listener is running.
3. Drag notes to the bound avatar and check the preview before sending. HTTP 200 confirms delivery only. The plugin displays acceptance, progress and completion when the Bot reports them. Check the official client, approval policy, connection and available quota if no callback arrives.

## Privacy and integrations

- Sending a real task shares the previewed content with the selected service. Account usage limits, charges and approval policies may apply. Only send material you can share. Results can be cached locally per vault.
- The local event listener uses `http://127.0.0.1:18923/event` by default. Its optional authentication token starts blank. Review this setting on shared computers. Other tools can post events here or append events to a configured JSONL file. A listening port alone does not indicate that any Bot is connected.
- Review changes before saving results or repairing notes. Keep backups of important vaults. The appearance of the graph can change with filters, zoom, the active theme and reduced-motion preferences.

## License

Copyright © 2026 orchidboy92jerry (BigBBoy). All rights reserved.

Free for personal, non-commercial use inside Obsidian. Commercial use, redistribution, repackaging, sublicensing and creating or publishing derivative works require prior written permission. Source is visible for transparency and review. No open-source license is granted. See [LICENSE](./LICENSE).

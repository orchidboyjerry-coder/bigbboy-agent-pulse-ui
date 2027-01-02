# BigBBoy Agent Pulse UI 0.20.1

- Expand grouped alerts to see the tool, activity and reported reason. File paths are available on hover or keyboard focus.
- Daily reports and Overview count the same kinds of operations, including configuration writes. The report covers today, starting at local midnight.
- Inspect device attribution, subagent relationships and skill use from Overview. Focus a lock for an explanation when a source has no evidence.
- Review host charts, Grok Bot role and group icons, and hourly token bars in eight languages.
- The embedded Rust kernel now handles log projection, authorization decisions, receipt indexing, report generation, replay timing and chart data. Existing history remains local.

This version supports desktop Obsidian only. Discovery and local monitoring use Node.js. Optional local reporting and hook setup remain opt-in. Back up the current plugin and settings before upgrading. See the [local activity guide](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/0.20.1/docs/local-monitoring.md).
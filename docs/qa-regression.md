# Graph and panel release checks

Use a sample vault, the release build and a real desktop graph. Record the OS, Obsidian version, build hash, theme, language, result and limitations. Keep recordings with runtime identities private. Use synthetic data for all public illustrations. Reuse results for unchanged paths. For the same defect recurring in a later release, replace the corresponding manual rule with a focused Rust regression where the rule is computable.

## 0.20.6 build checks

The four tests in `tests/rail-regression.test.mjs` run before the production bundle. They replace manual checks of the following rules.

1. Circuits connect only adjacent participant ports with 45° bends. Handoff anchors stay separate from note endpoints.
2. The grid control works with the live roster, saves expanded or compact mode and shows work details only on active capsules.
3. An unrelated turn leaves idle health checks running. A real vault note action takes priority. Checks resume after it ends.
4. Order before clipping. Active participants rise above smaller, translucent standby avatars. Preserve overflow access.

## Required 0.20.5 checks

1. **Eye-only connections.** Exercise concurrent hand calls, including duplicate notifications and separate calls to the same file. Verify one eye-to-note path per active, attributable action with a visible Markdown target. End actions separately and check the count after each completion. A missing target must not acquire an invented note. Check the owner on hover, the corresponding avatar and activity details. In live work and manual tests, verify that no note vessel starts at a host, channel or role. Read rings are cyan, writes rotate in green and idle rings are grey.
2. **Participants.** Compare individual active Codex threads with the configured read-only sessions source. Check completion, archive removal, stale data and title fallback. Compare Grok Bot roles with the current local roster. Verify one unframed right column in both themes. At fractional UI scale and short window heights check the visible count plus +N, hover the latter to see all entries and move away. Hover a participant for up to 20 title characters. Click to highlight only that participant’s work and click again to restore. Scan staged code and assets for private names, titles and identifiers.
3. **Two themes.** With native light and dark palettes and an external skin, inspect the full canvas, text, statistics, progress bars, report and panel. Check both ends of the blue-grey light gradient and legible foreground colours. Take all four panel-open and panel-closed screenshots.
4. **Panel layering.** While work is visible open the activity panel. Read the compositor order, graph clock and 40% brightness. Check 20px blur, 1.8 saturation and dark/light panel backgrounds. Commands, monitoring and panel activity continue. Close the panel and verify that motion and brightness return without cancelling a user pause.
5. **Grouping.** Check all eleven tabs, all graph controls, popovers and settings across zh, en, ja, ko, de, fr, es and pt, at wide and narrow sizes. Require one segmented track, one highlighted tab and a single three-select strip only on Overview. The light toolbar has no white box. Check the actual computed styles with an external button skin. No nested card or control frames. Preserve native switches and data graphics.
6. **Black hole.** Check a roughly 40px core at the fitted overview, scaled hit target, 2px orange ring only during events, half-radius halo at 0.18 opacity, and slow inward dust even when idle. Confirm pause and reduced motion.
7. **Eye.** Lock and unlock the camera and inspect active work. Only the animated eye and its single activity ring should remain outside the body. No four-corner targeting frame.
8. **Vessels.** Verify soft red outward writes and soft blue inward reads on both themes. Check 1–3px width, thick root, fine tip, 0.55 opacity, at most three moving glints, activity-driven pulses and no floating digits or caption boxes. Confirm that no lines remain after completion.
9. **Growth replay.** Inspect the single reference axis. Check 0.5×, 1× and 2×, a seek, an incoming history event and the labelled net change.
10. **Daily report.** Open the rendered Markdown. Each alert kind appears once with its total and starts collapsed. Expand groups and compare counts with actual details, including more than forty records, empty fields and protected paths. Check history refresh and closing the report.

## Retained checks from 0.20.4

- Hold Space in a focused graph to lock the camera. Release to keep following. Esc unlocks. Text fields, editors, buttons and unrelated leaves keep their own keyboard behaviour. Retain the lock through zoom, resize, inspector reopening and plugin reload.
- Use the Rust test `lock_after_inline_start_covers_the_entire_graph_once` for the complete candidate set. In a partial view start a demo before locking. Track actual contact with visible and initially offscreen notes. A queued target alone does not count. Return to live mode after one pass, on demand and on restart. Never dispatch a model task, write a note or add synthetic history. Only real note activity may preempt the test.
- Compare star radii against link count and successful, attributable reads, writes and searches. Check compact fitting, clearance, click targets, coasting after a drag and a stationary release. Failed and duplicate receipts must not inflate activity.
- Test the build, Rust and Node suites, language parity and release integrity. Check the installed version and actual idle timer after updating. Preserve the preceding release and the local rollback files.

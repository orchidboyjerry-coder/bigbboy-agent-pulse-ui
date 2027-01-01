import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import esbuild from "esbuild";

import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url));

const obsidianStubPlugin = {
  name: "obsidian-stub",
  setup(build) {
    build.onResolve({ filter: /^obsidian$/ }, () => ({
      path: "obsidian",
      namespace: "obsidian-stub",
    }));
    build.onLoad({ filter: /.*/, namespace: "obsidian-stub" }, () => ({
      contents: `
        export class TFile {
          constructor(p = "") {
            this.path = p;
            this.basename = p.split("/").pop().replace(/\.md$/i, "");
            this.extension = "md";
          }
        }
        export class Notice {}
        export class Menu {}
        export class Plugin {}
        export class PluginSettingTab {}
        export class Setting {}
        export function setIcon() {}
      `,
      loader: "js",
    }));
  },
};

async function loadTsModule(relPath, withTFile = false) {
  const res = await esbuild.build({
    ...(withTFile
      ? { stdin: { contents: 'export * from "./' + relPath + '"; export { TFile } from "obsidian";', resolveDir: root } }
      : { entryPoints: [path.join(root, relPath)] }),
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    plugins: [obsidianStubPlugin],
    external: ["http", "fs", "path", "url", "os"],
  });
  const code = res.outputFiles[0].text;
  const dataUrl = "data:text/javascript;base64," + Buffer.from(code, "utf8").toString("base64");
  return import(dataUrl);
}

// 1. Visual styles
test("1. getUnifiedVisualStyle returns solid/dashed/alert single-source styles", async () => {
  const { getUnifiedVisualStyle } = await loadTsModule("src/types.ts");
  const wr = getUnifiedVisualStyle("writing", "write");
  assert.equal(wr.dashed, false);
  assert.equal(wr.particleDir, "out");
  assert.equal(wr.color, "var(--color-blue)");

  const rd = getUnifiedVisualStyle("reading", "read");
  assert.equal(rd.dashed, false);
  assert.equal(rd.particleDir, "in");
  assert.equal(rd.color, "var(--color-cyan)");

  const th = getUnifiedVisualStyle("thinking", "read");
  assert.equal(th.dashed, true);
  assert.equal(th.particleDir, "pulse");

  const err = getUnifiedVisualStyle("error", "write");
  assert.equal(err.color, "var(--color-red)");
  assert.equal(err.particleDir, "alert");
});

// 2. Secret risk detection
test("2. detectSecretRisk whitelists SHA-256/UUID/code blocks while catching real secrets", async () => {
  const { detectSecretRisk } = await loadTsModule("src/nodeTelemetry.ts");
  const safeNote = [
    "SHA-256: bad71b816c9c0d3c6869014cd345930754285bad8b27392bd5ce5a04dac01ea7",
    "UUID: 00000000-0000-4000-8000-000000000002",
    "```bash",
    "export API_KEY=sk-proj-1234567890abcdef1234567890abcdef",
    "```",
  ].join("\n");
  assert.equal(detectSecretRisk(safeNote), false);
  assert.equal(detectSecretRisk("Production key: sk-proj-ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890"), true);
});

// 3. Local date formatting
test("3. localDateIso formats local calendar YYYY-MM-DD cleanly", async () => {
  const { localDateIso } = await loadTsModule("src/nodeTelemetry.ts");
  assert.equal(localDateIso(new Date(2026, 11, 25, 0, 5, 0)), "2026-12-25");
});

// 4. ExtStrings 8-language distinctness
test("4. getExtStrings returns distinct localized strings for all 8 supported languages", async () => {
  const { getExtStrings } = await loadTsModule("src/i18n.ts");
  const langs = ["zh", "en", "ja", "ko", "de", "fr", "es", "pt"];
  for (const lang of langs) {
    const ext = getExtStrings(lang);
    assert.ok(ext.auditShort.length > 0, `empty auditShort for ${lang}`);
    assert.ok(ext.ctxReport.length > 0, `empty ctxReport for ${lang}`);
  }
  assert.notEqual(getExtStrings("zh").auditShort, getExtStrings("en").auditShort);
  assert.notEqual(getExtStrings("ja").auditShort, getExtStrings("de").auditShort);
});

// 5. RuntimeStrings 8-language completeness & distinctness
test("5. getRuntimeStrings provides complete 8-language runtime strings with zero Traditional Chinese", async () => {
  const { getRuntimeStrings, getFeatureStrings, SUPPORTED_LANGS } = await loadTsModule("src/i18n.ts");
  assert.equal(SUPPORTED_LANGS.length, 8);
  const langs = ["zh", "en", "ja", "ko", "de", "fr", "es", "pt"];
  const titles = new Set();
  for (const lang of langs) {
    const rt = getRuntimeStrings(lang);
    const fsStr = getFeatureStrings(lang);
    assert.ok(rt.healthCenter.length > 0);
    assert.ok(rt.legendTitle.length > 0);
    assert.ok(rt.jellyCardTitle.length > 0);
    assert.ok(rt.reportSecBots.length > 0);
    assert.ok(fsStr.repairTitle.length > 0);
    titles.add(rt.jellyCardTitle);
  }
  assert.equal(titles.size, 8, "Each of the 8 languages must have its own localized jellyCardTitle");
  // Ensure simplified Chinese only (no Traditional Chinese markers in zh dictionary)
  const zhRt = JSON.stringify(getRuntimeStrings("zh"));
  assert.ok(!/[體繁點設報圖線連結監]/.test(zhRt), "zh dictionary must not contain Traditional Chinese");
});

// 6. 8-language README parity gate
test("6. 8-language parity gate: SUPPORTED_LANGS strictly matches 8 READMEs (no Traditional Chinese)", async () => {
  const readmes = fs.readdirSync(root).filter((f) => /^README(\.[a-zA-Z-]+)?\.md$/.test(f));
  const expectedReadmes = [
    "README.md",
    "README.en.md",
    "README.ja.md",
    "README.ko.md",
    "README.de.md",
    "README.fr.md",
    "README.es.md",
    "README.pt-BR.md",
  ];
  for (const r of expectedReadmes) {
    assert.ok(readmes.includes(r), `Missing README: ${r}`);
  }
  assert.equal(readmes.length, 8);
  const { SUPPORTED_LANGS } = await loadTsModule("src/i18n.ts");
  assert.deepEqual(
    SUPPORTED_LANGS.map((l) => l.code),
    ["zh", "en", "ja", "ko", "de", "fr", "es", "pt"]
  );
  assert.ok(!SUPPORTED_LANGS.some((l) => l.nativeName.includes("繁") || l.code.includes("tw")));
});

// 7. Full-repo zero hardcoded CJK gate across ALL src/*.ts runtime files
test("7. Full-repo zero hardcoded CJK gate across all runtime src/*.ts files", () => {
  const srcDir = path.join(root, "src");
  const tsFiles = fs.readdirSync(srcDir).filter((f) => f.endsWith(".ts"));
  const skipFiles = new Set(["i18n.ts", "featureI18n.ts", "interactionI18n.ts", "v24I18n.ts", "codexI18n.ts", "coreI18n.ts", "hostI18n.ts", "operationI18n.ts"]);
  const violations = [];

  for (const f of tsFiles) {
    if (skipFiles.has(f)) continue;
    const lines = fs.readFileSync(path.join(srcDir, f), "utf8").split("\n");
    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) continue;
      const codeOnly = lines[i].replace(/\/\/.*$/, "");
      if (!/[\u4e00-\u9fff]/.test(codeOnly)) continue;

      // Explicit allowlist: regex role/index matchers, native language names in dropdown, vault default folder/status matchers
      const isAllowed =
        /\/[^/]*[\u4e00-\u9fff][^/]*\/[a-z]*/.test(codeOnly) ||
        /\.addOption\("(zh|ja)",\s*"(简体中文|日本語)"\)/.test(codeOnly) ||
        /exemptFolders:/.test(codeOnly) ||
        /\["done",\s*"completed"/.test(codeOnly) ||
        /l\.includes\("进度快照"\)/.test(codeOnly);

      if (!isAllowed) {
        violations.push(`src/${f}:L${i + 1}: ${codeOnly.trim().slice(0, 100)}`);
      }
    }
  }
  assert.deepEqual(violations, [], "Found hardcoded CJK strings in runtime files:\n" + violations.join("\n"));
});

// 8. CSS zero !important & 4-tier z-index gate
test("8. styles.css has zero !important and strictly uses 4-tier z-index (10/20/40/60)", () => {
  const css = fs.readFileSync(path.join(root, "styles.css"), "utf8");
  assert.ok(!/!important/i.test(css), "styles.css must contain zero !important");
  const allowedZ = new Set([10, 20, 40, 60]);
  const badZ = [];
  for (const m of css.matchAll(/z-index:\s*(\d+)\s*;/g)) {
    const z = Number(m[1]);
    if (!allowedZ.has(z)) badZ.push(z);
  }
  assert.deepEqual(badZ, [], `Unexpected z-index values outside {10, 20, 40, 60}: ${badZ.join(", ")}`);
});

// 9. Zero shadowBlur & zero purple hexes gate
test("9. Zero shadowBlur and zero purple hexes across src/*.ts and styles.css", () => {
  const srcDir = path.join(root, "src");
  const files = [
    ...fs.readdirSync(srcDir).filter((f) => f.endsWith(".ts")).map((f) => path.join(srcDir, f)),
    path.join(root, "styles.css"),
  ];
  const purpleRe = /#(7c3aed|8b5cf6|9333ea|a855f7|6d28d9|c084fc)/i;
  for (const fp of files) {
    const txt = fs.readFileSync(fp, "utf8");
    assert.ok(!/shadowBlur\s*=\s*[1-9]/.test(txt), `Non-zero shadowBlur in ${path.basename(fp)}`);
    assert.ok(!purpleRe.test(txt), `Purple hex found in ${path.basename(fp)}`);
  }
});

// 10. Dead settings deletion gate
test("10. Dead settings (folderFilter, enableJsonlTailer, enableOneHopRipple) are removed", () => {
  const typesTxt = fs.readFileSync(path.join(root, "src/types.ts"), "utf8");
  const settingsTxt = fs.readFileSync(path.join(root, "src/settings.ts"), "utf8");
  for (const dead of ["folderFilter", "enableJsonlTailer", "enableOneHopRipple"]) {
    assert.ok(!typesTxt.includes(dead), `${dead} still present in src/types.ts`);
    assert.ok(!settingsTxt.includes(dead), `${dead} still present in src/settings.ts`);
  }
});

// 11. Jellyfish pull curve exact C1 continuity at t = 0.42
test("11. evalPullCurve is strictly C1-continuous at t = 0.42 with zero velocity jump", async () => {
  const { evalPullCurve, PULL_SPLIT_T } = await loadTsModule("src/jellyfishPhysics.ts");
  assert.equal(evalPullCurve(0), 0);
  assert.equal(evalPullCurve(1), 1);

  // Strictly monotonic increasing
  let prev = -1;
  for (let i = 0; i <= 100; i++) {
    const v = evalPullCurve(i / 100);
    assert.ok(v >= prev, `Non-monotonic at i=${i}: ${v} < ${prev}`);
    prev = v;
  }

  // Numerical left and right derivatives at t = 0.42 must match tightly
  const eps = 1e-6;
  const dLeft = (evalPullCurve(PULL_SPLIT_T) - evalPullCurve(PULL_SPLIT_T - eps)) / eps;
  const dRight = (evalPullCurve(PULL_SPLIT_T + eps) - evalPullCurve(PULL_SPLIT_T)) / eps;
  assert.ok(
    Math.abs(dLeft - dRight) < 1e-3,
    `C1 derivative jump at t=0.42: left=${dLeft.toFixed(5)}, right=${dRight.toFixed(5)}`
  );
});

// 12. Multi-node centroid accuracy + zero-overlap clearance for tight clusters
test("12. computeMultiNodeCentroid keeps wide 3-node harvest near center and guarantees zero overlap on tight nodes", async () => {
  const { computeMultiNodeCentroid, EYEBALL_RADIUS } = await loadTsModule("src/jellyfishPhysics.ts");
  // Wide 3-node triangle: centroid (500, 360) is well outside eyeball radius -> stays within <= 6px of center
  const wide = [
    { nodeId: "A.md", pt: { x: 340, y: 260 } },
    { nodeId: "B.md", pt: { x: 660, y: 260 } },
    { nodeId: "C.md", pt: { x: 500, y: 560 } },
  ];
  const wideCoords = new Map([
    ["A.md", { x: 340, y: 260 }],
    ["B.md", { x: 660, y: 260 }],
    ["C.md", { x: 500, y: 560 }],
    ["X1.md", { x: 495, y: 355 }],
    ["X2.md", { x: 492, y: 358 }],
  ]);
  const resWide = computeMultiNodeCentroid(wide, wideCoords, 1.0, 1200, 800);
  const err = Math.hypot(resWide.cx - 500, resWide.cy - 360);
  assert.ok(err <= 6.01, `Expected wide centroid error <= 6px, got ${err.toFixed(2)}px`);

  // Tight 2-node cluster: eyeball MUST step outside so neither node is covered
  const tight = [
    { nodeId: "T1.md", pt: { x: 500, y: 400 } },
    { nodeId: "T2.md", pt: { x: 540, y: 400 } },
  ];
  const tightCoords = new Map(tight.map((c) => [c.nodeId, c.pt]));
  const resTight = computeMultiNodeCentroid(tight, tightCoords, 1.0, 1200, 800);
  const minClear = EYEBALL_RADIUS * 2.15 + 34;
  for (const item of tight) {
    const d = Math.hypot(resTight.cx - item.pt.x, resTight.cy - item.pt.y);
    assert.ok(d >= minClear, `Expected eyeball to clear ${item.nodeId} by >= ${minClear.toFixed(1)}px, got ${d.toFixed(1)}px`);
  }
});

// 13. Single-node hover offset guarantees zero overlap & visible connecting vessel
test("13. computeMultiNodeCentroid positions single-node hover clear of target with visible vessel gap", async () => {
  const { computeMultiNodeCentroid, EYEBALL_RADIUS } = await loadTsModule("src/jellyfishPhysics.ts");
  const cluster = [{ nodeId: "Solo.md", pt: { x: 500, y: 400 } }];
  const allCoords = new Map([["Solo.md", { x: 500, y: 400 }]]);
  const res = computeMultiNodeCentroid(cluster, allCoords, 1.0, 1200, 800);
  const dist = Math.hypot(res.cx - 500, res.cy - 400);
  const eyeballR = EYEBALL_RADIUS * 2.15;
  assert.equal(res.cx, 500);
  assert.ok(dist >= eyeballR + 45, `Expected standoff >= ${(eyeballR + 45).toFixed(1)}px, got ${dist.toFixed(1)}px`);
});

// 14. Twin-tentacle non-crossing geometry
test("14. checkTwinTentacleNonCrossing distinguishes clean vs crossing twin tentacles", async () => {
  const { checkTwinTentacleNonCrossing } = await loadTsModule("src/jellyfishPhysics.ts");
  const leftClean = [{ x: 0, y: 0 }, { x: -8, y: 12 }, { x: -12, y: 28 }, { x: -10, y: 46 }];
  const rightClean = [{ x: 0, y: 0 }, { x: 8, y: 12 }, { x: 12, y: 28 }, { x: 10, y: 46 }];
  assert.equal(checkTwinTentacleNonCrossing(leftClean, rightClean), true);

  const rightCrossed = [{ x: 0, y: 0 }, { x: 8, y: 12 }, { x: -20, y: 28 }, { x: -18, y: 46 }];
  assert.equal(checkTwinTentacleNonCrossing(leftClean, rightCrossed), false);
});

// 15. PCB stable lane assignment across mid-flight splice
test("15. allocateStableLane assigns persistent lanes immune to mid-flight splice", async () => {
  const { allocateStableLane } = await loadTsModule("src/jellyfishPhysics.ts");
  const active = [];
  let seq = 0;
  const laneA = allocateStableLane(active, seq++);
  active.push(laneA);
  const laneB = allocateStableLane(active, seq++);
  active.push(laneB);
  const laneC = allocateStableLane(active, seq++);
  active.push(laneC);
  assert.deepEqual(new Set([laneA, laneB, laneC]), new Set([0, 1, 2]));
  // Expire first arc (splice): remaining arcs keep their own stored laneIdx!
  active.splice(0, 1);
  assert.equal(active[0], laneB);
  assert.equal(active[1], laneC);
  // Next arc reuses the freed laneA
  const laneD = allocateStableLane(active, seq++);
  assert.equal(laneD, laneA);
});

// 16. PCB 45-degree trace safe edge clamping (zero stub inversion)
test("16. computePcbTraceGeometry clamps chamfer near canvas edges without inverting stubs", async () => {
  const { computePcbTraceGeometry } = await loadTsModule("src/jellyfishPhysics.ts");
  // Right dock very close to right edge (port at x=992 on width=1000)
  const gRight = computePcbTraceGeometry({ x: 992, y: 100 }, { x: 992, y: 220 }, 2, false, 1000);
  assert.ok(gRight.busX <= 995, "busX must stay inside canvas");
  assert.ok(gRight.stubFromX >= 992, `Right-dock stub inverted: stubFromX=${gRight.stubFromX} < port=992`);
  assert.ok(gRight.stubFromX <= gRight.busX, "stubFromX must not overshoot busX");

  // Left dock very close to left edge (port at x=8 on width=1000)
  const gLeft = computePcbTraceGeometry({ x: 8, y: 100 }, { x: 8, y: 220 }, 2, true, 1000);
  assert.ok(gLeft.busX >= 5, "busX must stay inside canvas");
  assert.ok(gLeft.stubFromX <= 8, `Left-dock stub inverted: stubFromX=${gLeft.stubFromX} > port=8`);
  assert.ok(gLeft.stubFromX >= gLeft.busX, "stubFromX must not overshoot busX");
});

// 17. Adaptive drift throttle for 500+ node vaults
test("17. computeAdaptiveDriftStride throttles 500+ and 1200+ node vaults", async () => {
  const { computeAdaptiveDriftStride } = await loadTsModule("src/jellyfishPhysics.ts");
  assert.equal(computeAdaptiveDriftStride(120), 1);
  assert.equal(computeAdaptiveDriftStride(499), 1);
  assert.equal(computeAdaptiveDriftStride(500), 2);
  assert.equal(computeAdaptiveDriftStride(1199), 2);
  assert.equal(computeAdaptiveDriftStride(1200), 4);
});

// 18. Shared isPathProtected single source of truth
test("18. Shared isPathProtected blocks exact, subfolder, backslash, and case-insensitive paths", async () => {
  const { isPathProtected } = await loadTsModule("src/types.ts");
  const rules = ["brain/core-rules", "Locked-Folder/"];
  assert.equal(isPathProtected("brain/core-rules", rules), true);
  assert.equal(isPathProtected("brain\\core-rules\\rule1.md", rules), true);
  assert.equal(isPathProtected("LOCKED-FOLDER/secret.md", rules), true);
  assert.equal(isPathProtected("notes/daily.md", rules), false);
});

// 19. Vault repair engine protected-path blocking
test("19. applyAutoFixes strictly skips protected paths and never mutates them", async () => {
  const { applyAutoFixes } = await loadTsModule("src/vaultRepairEngine.ts");
  let modified = false;
  const mockApp = {
    vault: {
      getAbstractFileByPath: () => null,
      read: async () => "bad\x07text",
      modify: async () => { modified = true; },
      adapter: { exists: async () => false, read: async () => "", write: async () => {}, remove: async () => {} },
    },
  };
  const report = {
    scannedAt: Date.now(),
    totalNotes: 1,
    counts: { auto: 1, confirm: 0, blocked: 0, total: 1 },
    nodeSeverity: new Map(),
    issues: [
      {
        id: "ctrl:locked/a.md",
        path: "locked/a.md",
        title: "a",
        category: "structure",
        tier: "auto",
        code: "control-chars",
        summary: "ctrl",
        whyCannotAutoFix: "",
        suggestedNextStep: "",
        autoFix: { kind: "strip-control-chars" },
      },
    ],
  };
  const res = await applyAutoFixes(mockApp, report, ["locked/"]);
  assert.equal(res.skippedProtected, 1);
  assert.equal(res.fixedCount, 0);
  assert.equal(modified, false);
});

// 20. Vault repair engine rolling 3-round undo stack & rollback
test("20. pushRollingUndo keeps last 3 rounds and undoLastRepair restores latest round", async () => {
  const { pushRollingUndo, undoLastRepair, applyYellowCandidate, TFile, MAX_UNDO_ROUNDS } =
    await loadTsModule("src/vaultRepairEngine.ts", true);
  assert.equal(MAX_UNDO_ROUNDS, 3);
  let hist = [];
  for (let i = 1; i <= 5; i++) {
    hist = pushRollingUndo(hist, { createdAt: i, entries: [{ path: `n${i}.md`, beforeContent: `v${i}` }] });
  }
  assert.equal(hist.length, 3);
  assert.deepEqual(hist.map((h) => h.createdAt), [3, 4, 5]);

  // Verify rollback restores content and pops only latest snapshot
  const files = new Map([["n5.md", "v5"]]);
  let storedJson = JSON.stringify({ history: hist.slice(0,2) });
  const selected = new TFile("n5.md");
  const mockApp = {
    vault: {
      getAbstractFileByPath: (p) => files.has(p) ? selected : null,
      read: async (f) => files.get(f.path),
      process: async (f, transform) => {
        const next=transform(files.get(f.path)); files.set(f.path, next); return next;
      },
      adapter: {
        exists: async () => storedJson.length > 0,
        read: async () => storedJson,
        write: async (_p, data) => { storedJson = data; },
        remove: async () => { storedJson = ""; },
      },
    },
  };
  await applyYellowCandidate(mockApp, {path:"n5.md"}, {kind:"append-link",toTarget:"safe"}, [], null);
  assert.match(files.get("n5.md"), /\[\[safe\]\]/);
  const parsedBefore = JSON.parse(storedJson);
  assert.equal(parsedBefore.history.length, 3);
  const restored = await undoLastRepair(mockApp, null);
  assert.equal(restored, 1);
  assert.equal(files.get("n5.md"), "v5");
  const parsedAfter = JSON.parse(storedJson);
  assert.equal(parsedAfter.history.length, 2, "Rolling undo must pop only 1 round, leaving 2 rounds");
  assert.deepEqual(parsedAfter.history.map((h) => h.createdAt), [3, 4]);
  assert.equal(typeof restored, "number");
});

// 21. Battle report disambiguated [[path|basename]] links & 8-language rendering
test("21. buildRoundBattleReportMarkdown disambiguates duplicate basenames and renders cleanly in EN/JA", async () => {
  const { buildRoundBattleReportMarkdown, formatReportLink, buildDuplicateBasenameSet } = await loadTsModule("src/interactiveBridge.ts");
  const dups = buildDuplicateBasenameSet(["alpha/Notes.md", "beta/Notes.md", "unique/Plan.md"]);
  assert.equal(formatReportLink("alpha/Notes.md", dups), "[[alpha/Notes|Notes]]");
  assert.equal(formatReportLink("unique/Plan.md", dups), "[[Plan]]");

  const mdEn = buildRoundBattleReportMarkdown({
    agents: [],
    sessions: new Map(),
    trail: [],
    codexSnap: null,
    diff: {
      planned: ["alpha/Notes.md"],
      actual: ["alpha/Notes.md"],
      matched: ["alpha/Notes.md"],
      missed: [],
      unplanned: [],
      collisions: [],
      protectedHits: [],
    },
    language: "en",
    allVaultPaths: ["alpha/Notes.md", "beta/Notes.md"],
  });
  assert.ok(mdEn.includes("tags: [agent-pulse/report]"));
  assert.ok(mdEn.includes("[[alpha/Notes|Notes]]"));
  assert.ok(!/[\u4e00-\u9fff]/.test(mdEn), "English battle report must contain zero Chinese characters");
});

// 22. Eyeball 2.5D spherical gaze clamping (<= 0.36R), elliptical foreshortening (0.76..1.0), and 0.35x sclera parallax
test("22. computeEyeballGaze clamps offset <= 0.55R, foreshortens in [0.64, 1.0], and applies 0.55x sclera parallax", async () => {
  const { computeEyeballGaze, EYEBALL_MAX_GAZE_RATIO, EYEBALL_MIN_FORESHORTEN } = await loadTsModule("src/jellyfishPhysics.ts");
  const R = 25;
  const center = computeEyeballGaze(0, 0, R);
  assert.equal(center.offsetX, 0);
  assert.equal(center.offsetY, 0);
  assert.equal(center.foreshorten, 1);

  const far = computeEyeballGaze(900, -450, R);
  const mag = Math.hypot(far.offsetX, far.offsetY);
  assert.ok(mag <= R * EYEBALL_MAX_GAZE_RATIO + 1e-6, `Expected mag <= 0.55R, got ${mag}`);
  assert.ok(Math.abs(mag - R * 0.55) < 1e-6, "Far target should saturate cleanly at 0.55R");
  assert.ok(far.foreshorten >= EYEBALL_MIN_FORESHORTEN - 1e-6 && far.foreshorten <= 1.0);
  assert.ok(Math.abs(far.foreshorten - 0.64) < 1e-6, "Far target foreshortening should reach 0.64");
  assert.ok(Math.abs(far.scleraParallaxX - far.offsetX * 0.55) < 1e-6);
  assert.ok(Math.abs(far.scleraParallaxY - far.offsetY * 0.55) < 1e-6);
});

// 23. Idle slow-gaze easing continuity (easeInOutCubic)
test("23. evalIdleGazeStep eases smoothly with C1-like cubic curve and zero abrupt jumps", async () => {
  const { evalIdleGazeStep, easeInOutCubic } = await loadTsModule("src/jellyfishPhysics.ts");
  assert.equal(easeInOutCubic(0), 0);
  assert.equal(easeInOutCubic(0.5), 0.5);
  assert.equal(easeInOutCubic(1), 1);

  const start = evalIdleGazeStep(-0.4, 0.2, 0.5, -0.3, 0, 1.2);
  const mid = evalIdleGazeStep(-0.4, 0.2, 0.5, -0.3, 0.6, 1.2);
  const end = evalIdleGazeStep(-0.4, 0.2, 0.5, -0.3, 1.2, 1.2);
  assert.equal(start.done, false);
  assert.ok(Math.abs(mid.x - 0.05) < 1e-6 && Math.abs(mid.y - -0.05) < 1e-6);
  assert.equal(end.done, true);
  assert.ok(Math.abs(end.x - 0.5) < 1e-6 && Math.abs(end.y - -0.3) < 1e-6);

  // Verify bounded step delta across 60 samples (smooth slow glide)
  let prev = evalIdleGazeStep(-0.4, 0.2, 0.5, -0.3, 0, 1.2);
  for (let i = 1; i <= 60; i++) {
    const cur = evalIdleGazeStep(-0.4, 0.2, 0.5, -0.3, (i / 60) * 1.2, 1.2);
    const stepDist = Math.hypot(cur.x - prev.x, cur.y - prev.y);
    assert.ok(stepDist <= (3.0 * Math.hypot(0.9, -0.5)) / 60 + 1e-4, `Unexpected idle gaze jump at step ${i}: ${stepDist}`);
    prev = cur;
  }
});

// 24. Artery (SEND/WRITE outward) vs Vein (RECEIVE/READ inward) flow mapping
test("24. getVesselFlowSpec strictly maps write->artery outward theme blue and read->vein inward theme cyan", async () => {
  const { getVesselFlowSpec } = await loadTsModule("src/jellyfishPhysics.ts");
  const artDark = getVesselFlowSpec("write", true);
  assert.equal(artDark.kind, "artery");
  assert.equal(artDark.direction, "outward");
  assert.equal(artDark.color, "var(--color-blue)");
  assert.equal(artDark.core, "color-mix(in srgb, var(--color-blue), var(--color-base-00) 40%)");

  const veinDark = getVesselFlowSpec("read", true);
  assert.equal(veinDark.kind, "vein");
  assert.equal(veinDark.direction, "inward");
  assert.equal(veinDark.color, "var(--color-cyan)");
  assert.equal(veinDark.core, "color-mix(in srgb, var(--color-cyan), var(--color-base-00) 40%)");

  const veinLight = getVesselFlowSpec("read", false);
  assert.equal(veinLight.kind, "vein");
  assert.equal(veinLight.direction, "inward");
  assert.equal(veinLight.color, "var(--color-cyan)");
});

// 25. Peristaltic blood-vessel wall swelling (1.0x..1.45x) & delayed capillary filling
test("25. evalVesselBloodSurge swells wall 1.0x..1.45x with outward artery vs inward vein waves and delayed capillary fill", async () => {
  const { evalVesselBloodSurge, evalCapillaryDelayedFill } = await loadTsModule("src/jellyfishPhysics.ts");
  const crestArt = evalVesselBloodSurge(0.4, 0.4, "artery");
  const troughArt = evalVesselBloodSurge(0.9, 0.4, "artery");
  assert.ok(crestArt.swell > 1.40 && crestArt.swell <= 1.451, `Expected artery crest swell ~1.45, got ${crestArt.swell}`);
  assert.ok(troughArt.swell >= 1.0 && troughArt.swell < 1.08, `Expected artery trough swell ~1.0, got ${troughArt.swell}`);

  // Verify vein wave moves inward (head at u = 1 - phase)
  const crestVein = evalVesselBloodSurge(0.7, 0.3, "vein");
  const farVein = evalVesselBloodSurge(0.2, 0.3, "vein");
  assert.ok(crestVein.surgeIntensity > 0.95 && crestVein.swell > 1.38);
  assert.ok(crestVein.surgeIntensity > farVein.surgeIntensity);

  // Verify capillary fork fills AFTER main-trunk surge passes bifurcation (120-180ms lag -> delayCycles = 0.15)
  const atArrival = evalCapillaryDelayedFill(0.75, 0.75, "artery", 0.15);
  const afterDelay = evalCapillaryDelayedFill(0.90, 0.75, "artery", 0.15);
  assert.ok(afterDelay > atArrival && afterDelay > 0.95, `Expected delayed capillary peak > arrival (${afterDelay} vs ${atArrival})`);
});

// 26. Trailing vessels removed (0 trailing vessels), 1.35x eyeball, blood-droplet routing falls back cleanly to eyeball center
test("26. zero trailing vessels, 1.35x eyeball radius, and blood droplets route cleanly when vesselTips is null", async () => {
  const phys = await loadTsModule("src/jellyfishPhysics.ts");
  const { TRAILING_VESSEL_SPECS, EYEBALL_RADIUS, EYEBALL_BASE_RADIUS, resolveBloodDropletRoute } = phys;
  assert.equal(TRAILING_VESSEL_SPECS.length, 0, "trailing vessels removed");
  assert.ok(Math.abs(EYEBALL_RADIUS / EYEBALL_BASE_RADIUS - 1.35) < 1e-9, "eyeball radius is 1.35x");

  const jellySrc = fs.readFileSync(path.join(root, "src/codexJellyfish.ts"), "utf8");
  assert.ok(/public getVesselTips\(\): VesselTips \| null/.test(jellySrc), "getVesselTips exposes live tip coordinates");
  assert.ok(/const EYEBALL_R = EYEBALL_RADIUS;/.test(jellySrc), "renderer uses enlarged eyeball radius");
  assert.ok(!/vesselKind: "(artery|vein)", fanRad/.test(jellySrc), "no inline 4-vessel definitions remain");
  assert.ok(/const sectorCount = 18;/.test(jellySrc), "360-deg 18-sector spherical PCB circuit-vein network");
  assert.match(jellySrc, /\.sphere_frame\(/, "sclera uses the batched sphere transform");
  const { kernel, floats } = await loadTsModule("src/pulseKernel.ts");
  const mesh = floats(5);
  mesh.set([0, 0, 1, 0.6, 0]);
  kernel().set_sphere(1);
  kernel().sphere_frame(0.3, 0.4, 0.6, 0, 1);
  assert.deepEqual(Array.from(floats(4).slice(0, 2)), [0.3, 0.4]);
  assert.ok(Math.abs(floats(4)[2] - Math.sqrt(0.75)) < 1e-12, "rotated pole stays on the sphere");
  assert.ok(!/Fine emerald iris-rim radial fringe/.test(jellySrc), "no iris-rim green fringe ticks");
  assert.ok(!/tailDirX = -0\.74/.test(jellySrc), "trailing vessels no longer locked to lower-left");
  assert.ok(!/this\.drawTrailingVessels\(/.test(jellySrc), "trailing vessels are not drawn");

  const brain = { x: 100, y: 100 };
  const bot = { x: 300, y: 220 };
  const tips = { arteryTip: { x: 70, y: 140 }, veinTip: { x: 60, y: 160 } };
  const send = resolveBloodDropletRoute("send", tips, brain, bot);
  assert.deepEqual(send.from, tips.arteryTip, "send starts at artery tip");
  assert.deepEqual(send.to, bot, "send ends at bot port");
  assert.equal(send.wall, "var(--color-blue)");
  assert.equal(send.core, "color-mix(in srgb, var(--color-blue), var(--color-base-00) 40%)");
  const suck = resolveBloodDropletRoute("suck", tips, brain, bot);
  assert.deepEqual(suck.from, bot, "receive starts at bot port");
  assert.deepEqual(suck.to, tips.veinTip, "receive ends at vein tip");
  assert.equal(suck.core, "color-mix(in srgb, var(--color-cyan), var(--color-base-00) 40%)");

  const bridgeSrc = fs.readFileSync(path.join(root, "src/interactiveBridge.ts"), "utf8");
  assert.ok(/resolveBloodDropletRoute\(p\.behavior/.test(bridgeSrc), "bridge routes droplets by send/suck behavior");
  assert.ok(/traceDrop/.test(bridgeSrc), "droplets drawn as teardrop shapes");
  const overlaySrc = fs.readFileSync(path.join(root, "src/nativeGraphOverlay.ts"), "utf8");
  assert.ok(!/vesselTips: this\.codexJellyfish\.getVesselTips\(\)/.test(overlaySrc), "overlay omits redundant vesselTips on map-fixed blood droplets");
});

// 27. Outer PCB bus routing: nested interval lanes, port fan-out, corridor distribution
test("27. PCB outer buses get non-overlapping lanes per Y interval, distinct port slots, and never collapse to one x", async () => {
  const { assignNestedPcbLanes, assignPortSlotOffsets, computePcbLaneBusX, computePcbTraceGeometry } = await loadTsModule("src/jellyfishPhysics.ts");
  const edges = [
    { id: "e0", fromBotId: "a01", toBotId: "e01", y1: 100, y2: 160 },
    { id: "e1", fromBotId: "a01", toBotId: "e04", y1: 100, y2: 300 },
    { id: "e2", fromBotId: "a01", toBotId: "e05", y1: 100, y2: 420 },
    { id: "e3", fromBotId: "e01", toBotId: "e04", y1: 160, y2: 300 },
    { id: "e4", fromBotId: "e03", toBotId: "a03", y1: 520, y2: 560 },
  ];
  const lanes = assignNestedPcbLanes(edges);
  const lanes2 = assignNestedPcbLanes(edges.slice().reverse());
  for (const e of edges) assert.equal(lanes.get(e.id), lanes2.get(e.id), "lane assignment is deterministic regardless of input order");
  for (let i = 0; i < edges.length; i++) {
    for (let j = i + 1; j < edges.length; j++) {
      const a = edges[i], b = edges[j];
      const overlap = Math.min(Math.max(a.y1, a.y2), Math.max(b.y1, b.y2)) >= Math.max(Math.min(a.y1, a.y2), Math.min(b.y1, b.y2)) - 12;
      if (overlap) assert.notEqual(lanes.get(a.id), lanes.get(b.id), "overlap but share lane");
    }
  }
  assert.ok(lanes.get("e0") < lanes.get("e2"), "short span uses inner lane, long span outer lane");
  assert.equal(lanes.get("e4"), 0);

  const slots = assignPortSlotOffsets(edges);
  const a01 = ["e0|from", "e1|from", "e2|from"].map((k) => slots.get(k));
  assert.equal(new Set(a01.map((v) => v.toFixed(3))).size, 3, "same-avatar multi-port lead-outs have distinct Y offsets");
  assert.ok(a01[0] < a01[1] && a01[1] < a01[2], "upper targets take upper slots");

  const width = 1000;
  const portX = 962;
  const xs = [0, 1, 2, 3, 4].map((l) => computePcbLaneBusX(portX, l, 5, false, width));
  for (let i = 1; i < xs.length; i++) assert.ok(xs[i] - xs[i - 1] > 1.5, "lane gap too small: " + xs);
  for (const x of xs) assert.ok(x > portX && x <= width - 4, "bus x outside corridor: " + x);
  const xl = [0, 1, 2].map((l) => computePcbLaneBusX(38, l, 3, true, width));
  for (let i = 1; i < xl.length; i++) assert.ok(xl[i - 1] - xl[i] > 1.5, "left lane gap too small: " + xl);

  const g = computePcbTraceGeometry({ x: portX, y: 100 }, { x: portX, y: 300 }, 1, false, width, { busX: xs[1], fromDy: -5, toDy: 5 });
  assert.equal(g.pts[0].y, 95);
  assert.equal(g.pts[5].y, 305);
  assert.ok(Math.abs(g.busX - xs[1]) < 1e-6);

  const beamSrc = fs.readFileSync(path.join(root, "src/beamRenderer.ts"), "utf8");
  assert.ok(/allocateInnermostPcbLane\(/.test(beamSrc) && /allocatePortSlot\(/.test(beamSrc), "renderer uses fixed innermost lane + port slot routing");
  assert.ok(/Same unordered Bot pair already has an active PCB trace/.test(beamSrc), "same bot pair reuses active trace");
  const css = fs.readFileSync(path.join(root, "styles.css"), "utf8");
  assert.ok(/\.t1p-dock\.is-right \{\s*right: 16px;/.test(css) && /\.t1p-dock\.is-left \{\s*left: 16px;/.test(css), "host rail is inset by 16px on either side");
});

// 28. Pupil dilation by workload
test("28. pupil ratio grows monotonically with workload across 4 tiers and stays within physiological bounds", async () => {
  const { computePupilRatioForWorkload, computeEyeballWorkload, stepPupilRatio } = await loadTsModule("src/jellyfishPhysics.ts");
  const idle = computePupilRatioForWorkload(computeEyeballWorkload(0, 0.2, false, false));
  const light = computePupilRatioForWorkload(computeEyeballWorkload(1, 0.5, false, true));
  const mid = computePupilRatioForWorkload(computeEyeballWorkload(2, 0.6, false, true));
  const heavy = computePupilRatioForWorkload(computeEyeballWorkload(4, 0.9, true, true));
  assert.ok(Math.abs(idle - 0.17) < 1e-9, "idle pupil ~0.17, got " + idle);
  assert.ok(idle < light && light < mid && mid < heavy, "expected idle < light < mid < heavy, got " + [idle, light, mid, heavy]);
  assert.ok(heavy - idle >= 0.55, "pupil dilation range should be visually unmistakable (>=0.55), got " + (heavy - idle));
  for (const v of [idle, light, mid, heavy]) assert.ok(v >= 0.14 && v <= 0.84);
  assert.ok(Math.abs(computePupilRatioForWorkload(1) - 0.80) < 1e-9);
  const up = stepPupilRatio(0.17, 0.80, 0.2) - 0.17;
  const down = 0.80 - stepPupilRatio(0.80, 0.17, 0.2);
  assert.ok(up > down * 1.5, "dilation should be faster than constriction");
});


// 29. Click-to-follow elastic drag camera physics: deadzone stability, soft lag (no rigid snap), smooth convergence
test("29. elastic camera follow respects deadzone, lags smoothly without rigid snap, and converges", async () => {
  const { stepElasticCameraFollow } = await loadTsModule("src/jellyfishPhysics.ts");

  const idle = stepElasticCameraFollow(10, -8, 0, 0, 0.016);
  assert.equal(idle.dx, 0);
  assert.equal(idle.dy, 0);
  assert.equal(idle.moving, false);

  const first = stepElasticCameraFollow(240, 0, 0, 0, 0.016);
  assert.ok(first.dx > 0 && first.dx < 20, `first frame should gently pull, got ${first.dx}`);
  assert.equal(first.moving, true);

  let errX = 240;
  let errY = -140;
  let vx = 0;
  let vy = 0;
  for (let i = 0; i < 120; i++) {
    const s = stepElasticCameraFollow(errX, errY, vx, vy, 0.016);
    errX -= s.dx;
    errY -= s.dy;
    vx = s.vx;
    vy = s.vy;
  }
  assert.ok(Math.hypot(errX, errY) < 35, `camera should settle near deadzone, remaining=${Math.hypot(errX, errY).toFixed(1)}`);
});

// 30. True 8-language translation coverage gate (zero ...EN fallback, <=15% identical keys, zero 截图/撮影 leftovers)
test("30. 8-language translation coverage gate: zero ...EN spreads, <=15% identical keys, zero leftover screenshot labels", async () => {
  const i18nSrc = fs.readFileSync(path.join(root, "src/i18n.ts"), "utf8");
  const featSrc = fs.readFileSync(path.join(root, "src/featureI18n.ts"), "utf8");
  assert.ok(!/\.\.\.EN\b/.test(i18nSrc), "src/i18n.ts must not contain ...EN fallback spread");
  assert.ok(!/\.\.\.EXT_EN\b/.test(i18nSrc), "src/i18n.ts must not contain ...EXT_EN fallback spread");
  assert.ok(!/\.\.\.EN\b/.test(featSrc), "src/featureI18n.ts must not contain ...EN fallback spread");

  const { getStrings, getExtStrings, getFeatureStrings, getRuntimeStrings } = await loadTsModule("src/i18n.ts");
  const langs = ["zh", "ja", "ko", "de", "fr", "es", "pt"];
  const universalAllowed = new Set([
    "PULSE", "Mini", "Live", "Replay", "DEMO", "Demo", "Zen", "OK", "ID",
    "Audit", "Links", "Pause", "Status", "BigBBoy Agent Pulse UI (v1.0)",
  ]);

  const checkDict = (name, getter) => {
    const enObj = getter("en");
    const keys = Object.keys(enObj).filter((k) => typeof enObj[k] === "string");
    for (const lang of langs) {
      const obj = getter(lang);
      let same = 0;
      for (const k of keys) {
        if (obj[k] === enObj[k] && !universalAllowed.has(enObj[k]) && !/^🔴|^🟡|^🟢/.test(enObj[k])) {
          same++;
        }
      }
      const ratio = same / keys.length;
      assert.ok(
        ratio <= 0.15,
        `${name}[${lang}] has ${same}/${keys.length} (${(ratio * 100).toFixed(1)}%) identical strings to EN (max 15%)`
      );
    }
  };
  checkDict("getStrings", getStrings);
  checkDict("getExtStrings", getExtStrings);
  checkDict("getFeatureStrings", getFeatureStrings);

  for (const lang of ["zh", "en", "ja", "ko", "de", "fr", "es", "pt"]) {
    const rt = getRuntimeStrings(lang);
    assert.ok(!/截图|撮影/.test(rt.moreViewsTitle), `moreViewsTitle[${lang}] still contains removed screenshot label`);
  }
});

// 31. Zero hardcoded English UI strings in dockPanel.ts / settings.ts & requestUrl compliance
test("31. Zero hardcoded English UI strings in dockPanel.ts/settings.ts and requestUrl compliance", () => {
  const dockSrc = fs.readFileSync(path.join(root, "src/dockPanel.ts"), "utf8");
  const setSrc = fs.readFileSync(path.join(root, "src/settings.ts"), "utf8");
  assert.ok(!/"Activity Trail"/.test(dockSrc), "dockPanel.ts must not hardcode Activity Trail");
  assert.ok(!/"Live Diagnostics & Pulse"/.test(setSrc), "settings.ts must not hardcode Live Diagnostics & Pulse");
  assert.ok(!/"Quick Copy"/.test(setSrc), "settings.ts must not hardcode Quick Copy");
  assert.ok(!/"Advanced Visual Effects"/.test(setSrc), "settings.ts must not hardcode Advanced Visual Effects");
  assert.ok(!/\bfetch\s*\(/.test(setSrc), "settings.ts must use Obsidian requestUrl instead of native fetch()");
  assert.doesNotMatch(setSrc,/requestUrl|[.]checkLoopback|[.]configureJsonlTail/, "settings never dispatch a network test");
});

// 32. Obsidian Community Store & repo hygiene gate
test("32. manifest.json omits Obsidian product name, dead .t1p-orb-row removed, no temporary reference image", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
  assert.ok(!/obsidian/i.test(manifest.description), "manifest.json description must not contain 'Obsidian'");
  const css = fs.readFileSync(path.join(root, "styles.css"), "utf8");
  assert.ok(!/\.t1p-orb-row\b/.test(css), "styles.css must not contain dead .t1p-orb-row rule");
  assert.ok(!fs.existsSync(path.join(root, "assets/eyeball-concept.jpg")), "assets/eyeball-concept.jpg must be removed");
});

// 33. Render architecture, dark theme, unified drawers, UTF-8 chunking, and port-safety regression gate
test("33. Render architecture & lifecycle regression gate (step/draw split, mapScale droplets, dark theme, unified drawers)", async () => {
  const ngoSrc = fs.readFileSync(path.join(root, "src/nativeGraphOverlay.ts"), "utf8");
  const dockSrc = fs.readFileSync(path.join(root, "src/dockPanel.ts"), "utf8");
  const ibSrc = fs.readFileSync(path.join(root, "src/interactiveBridge.ts"), "utf8");
  const evSrc = fs.readFileSync(path.join(root, "src/eventServer.ts"), "utf8");
  const cwSrc = fs.readFileSync(path.join(root, "src/codexWatcher.ts"), "utf8");
  const css = fs.readFileSync(path.join(root, "styles.css"), "utf8");

  assert.ok(ngoSrc.includes('body.classList.contains("theme-light")') && ngoSrc.includes('body.classList.contains("theme-dark")'));
  assert.ok(/\[data-lg-theme="dark"\]/.test(css), "CSS [data-lg-theme=dark] selectors must exist");

  const stepPos = ngoSrc.indexOf("this.codexJellyfish.step(");
  const labelPos = ngoSrc.indexOf("this.reserveEyeSpace(");
  assert.equal(ngoSrc.includes("this.renderHarvestedNodeLabels("),false);
  assert.ok(ngoSrc.indexOf("this.renderer.render(this.ctx") > stepPos, "route beams using this frame's eye position");
  const crossPos = ngoSrc.indexOf("this.crossPulse.render(");
  const drawPos = ngoSrc.indexOf("this.codexJellyfish.draw(");
  assert.ok(stepPos > 0 && labelPos > stepPos && crossPos > labelPos && drawPos > crossPos,
    "eyeball step() must run before collision boxes & crossPulse, and draw() strictly topmost last");

  assert.ok(!/Math\.max\(0\.55, Math\.min\(1\.65, mapScale\)\)/.test(ibSrc), "tight [0.55, 1.65] droplet clamp removed");
  assert.ok(!/\bshowcase\b/i.test(dockSrc), "zero showcase remnants in dockPanel.ts");
  assert.ok(!dockSrc.includes("healthPopoverEl") && ngoSrc.includes("t1p-health-panel"), "one health result surface");
  assert.ok(/this\.trailPopoverEl = this\.orbPanelEl\.createDiv/.test(dockSrc), "trailPopoverEl inside orbPanelEl");
  assert.ok(/closeAllConnections/.test(evSrc), "eventServer closes active connections on stop");
  assert.ok(!/startJsonlTailer/.test(evSrc), "dead startJsonlTailer removed from eventServer");
  assert.match(cwSrc,/lineWindow\(chunk/,"Codex uses the shared byte framer");
  const {lineWindow}=await loadTsModule("src/pulseKernel.ts");
  const data=Buffer.from('{"测试":"📖"}\r\n{"note":"图谱"}\n');
  for(let i=1;i<data.length;i++){
    const first=data.subarray(0,i),second=data.subarray(i);
    const a=lineWindow(first);
    const b=lineWindow(second,a.skip,first.length-a.end);
    const text=first.subarray(0,a.end).toString("utf8")+
      Buffer.concat([first.subarray(a.end),second.subarray(b.start,b.end)]).toString("utf8");
    assert.equal(text,data.toString("utf8"));
  }
  const skip=lineWindow(Buffer.from("unfinished"),false,0,4);
  assert.equal(skip.skip,true);
  assert.equal(lineWindow(Buffer.from("discarded\ntest\n"),true).start,10);
});

// 34. Gaze-leads-body anticipation: body holds thrust during anticipation, then accelerates; velocity preserved on retarget
test("34. gaze-leads-body anticipation holds body briefly, then spring launches without velocity reset", async () => {
  const { stepOrganicBody, computeAnticipationSec } = await loadTsModule("src/jellyfishPhysics.ts");
  const lead = computeAnticipationSec(300, 1);
  assert.ok(lead >= 0.09 && lead <= 0.15, `anticipation ${lead} within 90..150ms`);
  const b = { x: 0, y: 0, vx: 0, vy: 0, anticipation: lead, arcSign: 1, tripStartX: 0, tripStartY: 0 };
  let held = 0;
  while (b.anticipation > 0) {
    stepOrganicBody(b, { targetX: 300, targetY: 0, dt: 0.016, s: 1, thrust: 0 });
    held += 0.016;
  }
  assert.ok(held >= 0.085 && held <= 0.17, `held ${held}`);
  assert.ok(Math.hypot(b.x, b.y) < 0.5, "body stays put while gaze leads");
  for (let i = 0; i < 12; i++) stepOrganicBody(b, { targetX: 300, targetY: 0, dt: 0.016, s: 1, thrust: 1 });
  assert.ok(b.x > 5 && b.vx > 0, "body accelerates after anticipation");
  const vxBefore = b.vx;
  stepOrganicBody(b, { targetX: 300, targetY: 250, dt: 0.016, s: 1 });
  assert.ok(b.vx > vxBefore * 0.5, "mid-flight retarget preserves forward velocity (no hard brake)");
  const src = fs.readFileSync(path.join(root, "src/codexJellyfish.ts"), "utf8");
  assert.ok(!/this\.movePhase = "orient"/.test(src), "rigid orient pre-launch freeze removed");
});

// 35. Curved steering + dt spike stability
test("35. curved steering bends path off the straight line and dt spikes stay bounded", async () => {
  const { stepOrganicBody, clampDt } = await loadTsModule("src/jellyfishPhysics.ts");
  const b = { x: 0, y: 0, vx: 0, vy: 0, anticipation: 0, arcSign: 1, tripStartX: 0, tripStartY: 0 };
  let maxLat = 0;
  for (let i = 0; i < 240; i++) {
    stepOrganicBody(b, { targetX: 400, targetY: 0, dt: 0.016, s: 1 });
    maxLat = Math.max(maxLat, Math.abs(b.y));
  }
  assert.ok(maxLat > 3, `path curves laterally (max lateral ${maxLat.toFixed(2)})`);
  assert.ok(Math.hypot(b.x - 400, b.y) < 4, "settles at target");
  assert.equal(clampDt(5), 0.05);
  const c = { x: 0, y: 0, vx: 0, vy: 0, anticipation: 0, arcSign: -1, tripStartX: 0, tripStartY: 0 };
  stepOrganicBody(c, { targetX: 400, targetY: 0, dt: 30, s: 1 });
  assert.ok(Number.isFinite(c.x) && c.x >= -1 && c.x <= 420, `dt spike does not teleport (${c.x})`);
});

// 36. Sclera PCB circuit-vein electric current supply (replaces eyelid blink)
test("36. sclera circuit-vein current flows inward with sharp leading head, dual-packet working mode, and zero eyelid blink", async () => {
  const { evalCircuitVeinCurrent } = await loadTsModule("src/jellyfishPhysics.ts");
  const atHead = evalCircuitVeinCurrent(0.6, 0.6, 0, 1);
  const trailing = evalCircuitVeinCurrent(0.52, 0.6, 0, 1);
  const ahead = evalCircuitVeinCurrent(0.68, 0.6, 0, 1);
  assert.ok(atHead > 0.8, `peak energy at head (${atHead})`);
  assert.ok(trailing > ahead, `asymmetric inward tail (${trailing}) brighter than ahead (${ahead})`);
  const boosted = evalCircuitVeinCurrent(0.52, 0.6, 0.9, 1);
  assert.ok(boosted > trailing, `surge boosts vein energy (${boosted} > ${trailing})`);
  const secondPacket = evalCircuitVeinCurrent(0.1, 0.6, 0, 2);
  assert.ok(secondPacket > 0.8, `working dual-packet mode energizes opposite phase (${secondPacket})`);
  const jellySrc = fs.readFileSync(path.join(process.cwd(), "src/codexJellyfish.ts"), "utf8");
  assert.ok(!/Natural blink: curved upper/.test(jellySrc), "eyelid blink rendering is removed");
  assert.match(jellySrc, /const charge\s*=\s*mesh\[j\s*\+\s*3\]/, "renderer consumes the live fourth mesh component");
  const { kernel, floats } = await loadTsModule("src/pulseKernel.ts");
  floats(10).set([0,0,1,0.6,0, 0,1,0,0.1,0]);
  kernel().set_sphere(2);
  kernel().sphere_frame(0,0,0.6,0,2);
  assert.equal(floats(8)[3], atHead);
  assert.equal(floats(8)[7], secondPacket);
});

// 37. Idle curiosity state transitions
test("37. idle curiosity cycles wander -> spot -> glance -> approach -> inspect -> driftAway -> wander within bounds", async () => {
  const { createCuriosityState, stepCuriosity } = await loadTsModule("src/jellyfishPhysics.ts");
  let seed = 99;
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const c = createCuriosityState();
  const cands = [{ id: "a", x: 500, y: 320 }, { id: "b", x: 420, y: 380 }];
  const bounds = { minX: 80, minY: 80, maxX: 900, maxY: 600 };
  const seen = [c.phase];
  let blinked = false;
  for (let i = 0; i < 3000; i++) {
    stepCuriosity(c, 0.016, 450, 300, cands, bounds, rand, 1);
    if (seen[seen.length - 1] !== c.phase) seen.push(c.phase);
    if (c.surgeRequested) blinked = true;
    assert.ok(c.targetX >= bounds.minX && c.targetX <= bounds.maxX && c.targetY >= bounds.minY && c.targetY <= bounds.maxY, "curiosity target stays in safe bounds");
    if (seen.includes("wander") && seen.lastIndexOf("wander") > 0 && seen.length > 5) break;
  }
  for (const ph of ["spot", "glance", "approach", "inspect", "driftAway"]) assert.ok(seen.includes(ph), `phase ${ph} visited: ${seen.join("->")}`);
  assert.ok(blinked, "relaxed blink requested when drifting away after inspection");
});

// 38. Camera shift estimation for pan/zoom immunity + elastic retraction
test("38. camera shift estimation recovers pan/zoom rigidly and vessel retraction is springy and monotonic-safe", async () => {
  const { estimateCameraShift, stepElasticRetraction } = await loadTsModule("src/jellyfishPhysics.ts");
  const px = [10, 50, 90, 130, 200];
  const py = [20, 60, 15, 80, 44];
  const nx = px.map((x) => x + 40);
  const ny = py.map((y) => y - 25);
  nx[2] += 30; // one node moving on its own must not fool the median
  const est = estimateCameraShift(px, py, nx, ny, 5, 1, [], []);
  assert.ok(Math.abs(est.tx - 40) < 1e-9 && Math.abs(est.ty + 25) < 1e-9, "pan recovered");
  const k = 1.25;
  const zx = px.map((x) => x * k + 12);
  const zy = py.map((y) => y * k - 7);
  const ez = estimateCameraShift(px, py, zx, zy, 5, k, [], []);
  assert.ok(Math.abs(ez.tx - 12) < 1e-9 && Math.abs(ez.ty + 7) < 1e-9, "zoom transform recovered");
  let r = 1;
  let v = 0;
  let frames = 0;
  while (r > 0.02 && frames < 200) {
    const n = stepElasticRetraction(r, v, 0.016);
    assert.ok(n.reach >= 0 && n.reach <= 1.0001);
    r = n.reach;
    v = n.vel;
    frames++;
  }
  assert.ok(frames > 8 && frames < 120, `elastic retraction completes smoothly (${frames} frames)`);
  const src = fs.readFileSync(path.join(root, "src/codexJellyfish.ts"), "utf8");
  assert.ok(!/reach -= dt \* 3\.8/.test(src), "linear retraction removed");
  assert.ok(/this\.compensateCamera\(coords, gs\)/.test(src), "pan/zoom compensation hooked into step");
});

// 39. Wave 1: extractVaultNotes supports Emoji, CJK, and Chinese punctuation/parentheses
test("39. Wave 1: extractVaultNotes matches Emoji and Chinese-punctuation relative .md notes", async () => {
  const { extractVaultNotes } = await loadTsModule("src/codexWatcher.ts");
  const vaultPaths = [
    "brain/🧠 项目索引示例.md",
    "brain/🧠 规则说明（最新版）.md",
    "notes/normal-note.md",
  ];
  const r1 = extractVaultNotes('cat "brain/🧠 项目索引示例.md"', "", vaultPaths);
  assert.deepEqual(r1, ["brain/🧠 项目索引示例.md"]);

  const r2 = extractVaultNotes("rg -n foo brain/🧠 规则说明（最新版）.md", "", vaultPaths);
  assert.deepEqual(r2, ["brain/🧠 规则说明（最新版）.md"]);

  const r3 = extractVaultNotes("inspect 🧠 项目索引示例.md and normal-note.md", "", vaultPaths);
  assert.ok(r3.includes("brain/🧠 项目索引示例.md"));
  assert.ok(r3.includes("notes/normal-note.md"));
});

// 40. Wave 1: inferCommandMode prioritizes write/redirect/patch before read patterns
test("40. Wave 1: inferCommandMode classifies mixed read+write commands as write", async () => {
  const { inferCommandMode } = await loadTsModule("src/codexWatcher.ts");
  assert.equal(inferCommandMode("Get-Content a.md | Set-Content b.md").mode, "write");
  assert.equal(inferCommandMode("cat a.md > b.md").mode, "write");
  assert.equal(inferCommandMode("echo hi >> notes.md").mode, "write");
  assert.equal(inferCommandMode("rg foo src/ && apply_patch patch.diff").mode, "write");
  assert.equal(inferCommandMode("rg -n pattern a.md 2>&1").mode, "read");
  assert.equal(inferCommandMode("git status").mode, "read");
});

// 41. Wave 1: computePlanVsActual excludes stale history and detects Bot<->Bot write collisions
test("41. Wave 1: computePlanVsActual uses current-round targets only and catches Bot<->Bot write collisions", async () => {
  const { computePlanVsActual } = await loadTsModule("src/interactiveBridge.ts");
  const sessions = new Map([
    [
      "e01",
      {
        bot: { id: "e01", name: "E01", duty: "", color: "#0284c7" },
        state: "writing",
        direction: "write",
        writeTargets: ["brain/a.md"],
        readTargets: [],
        targetQueries: ["brain/a.md"],
        outputPath: "brain/a.md",
      },
    ],
    [
      "e03",
      {
        bot: { id: "e03", name: "E03", duty: "", color: "#10b981" },
        state: "writing",
        direction: "write",
        writeTargets: ["brain/a.md"],
        readTargets: [],
        targetQueries: ["brain/a.md"],
        outputPath: "brain/a.md",
      },
    ],
  ]);
  const codexSnap = {
    visible: true,
    brainPt: null,
    state: "reading",
    stateLabel: "reading",
    detail: "",
    alertReason: "",
    hasAlert: false,
    cwd: "",
    contextLoadPct: 10,
    isTest: false,
    targets: [],
    history: [
      {
        ts: Date.now() - 60000,
        state: "writing",
        label: "old",
        alertReason: "",
        protectedHit: false,
        cwd: "",
        contextLoad: 0.2,
        isTest: false,
        targets: [{ query: "brain/a.md", nodeId: "brain/a.md", mode: "write", dashed: false, label: "a", protectedHit: false }],
      },
    ],
    replaying: false,
    replayPaused: false,
    replayProgress: 0,
  };
  const diff = computePlanVsActual(sessions, codexSnap, (p) => p, "en");
  // Stale history MUST NOT leak into actual/matched
  assert.deepEqual(diff.actual, []);
  assert.deepEqual(diff.matched, []);
  assert.deepEqual(diff.missed, ["brain/a.md"]);
  // Bot <-> Bot concurrent write collision MUST be detected
  assert.equal(diff.collisions.length, 1);
  assert.equal(diff.collisions[0].nodeId, "brain/a.md");
  assert.ok(diff.collisions[0].reason.includes("E01") && diff.collisions[0].reason.includes("E03"));
});

test("42. A display-only extension cannot queue or issue jobs", () => {
  for (const n of ["interactiveBridge", "nativeGraphOverlay", "eventServer", "sessionStore"]) {
    const code=fs.readFileSync(path.join(root,"src",n+".ts"),"utf8");
    assert.doesNotMatch(code, /dispatch-queue|dispatchNodesToBot|appendCappedJsonl|onGrokDrop|onCodexDrop/);
  }
});

// 43. Wave 1: hitTestTentacleCurve hits curved vessel points and clamps t <= 0.90
test("43. Wave 1: hitTestTentacleCurve matches curved vessel samples and never steals clicks at t > 0.90", async () => {
  const { hitTestTentacleCurve } = await loadTsModule("src/codexJellyfish.ts");
  const pts = [];
  for (let k = 0; k <= 10; k++) {
    const u = k / 10;
    const bend = Math.sin(u * Math.PI) * 30;
    pts.push({ x: u * 200, y: bend });
  }
  // Midpoint on the curve (x=100, y=30) must hit cleanly
  const midHit = hitTestTentacleCurve(100, 30, pts, 10, 0.12, 0.90);
  assert.ok(midHit !== null && midHit < 1);
  // Straight chord midpoint (x=100, y=0) is 30px away from curve -> must miss
  assert.equal(hitTestTentacleCurve(100, 0, pts, 10, 0.12, 0.90), null);
  // Target node endpoint (x=200, y=0, t=1.0) is > 10px past t=0.90 (x=180, y=9.27) -> must NOT steal node click
  assert.equal(hitTestTentacleCurve(200, 0, pts, 10, 0.12, 0.90), null);
});

// 44. Wave 1: 8-language 1:1 parity for all new Wave 1 interactive menu & collision strings
test("44. Wave 1: new 8-language interactive strings are localized across all 8 languages", async () => {
  const { getFeatureStrings, getRuntimeStrings } = await loadTsModule("src/i18n.ts");
  const langs = ["zh", "en", "ja", "ko", "de", "fr", "es", "pt"];
  const inspectTitles = new Set();
  const botCollisions = new Set();
  for (const lang of langs) {
    const f = getFeatureStrings(lang);
    const rt = getRuntimeStrings(lang);
    assert.ok(f.menuEyeballInspect.length > 0);
    assert.ok(f.menuNodeSummonEyeball.length > 0);
    assert.equal(f.hcBtnDispatch, undefined);
    assert.ok(f.summonEyeballNotice("Test", 3).includes("Test"));
    inspectTitles.add(f.menuEyeballInspect);
    botCollisions.add(rt.botCollisionReason("A", "B"));
  }
  assert.equal(inspectTitles.size, 8);
  assert.equal(botCollisions.size, 8);
});

// 45. Wave 2: TriPartyRelayTracker detects Bot->Node->Codex and Codex->Node->Bot within window
test("45. Wave 2: TriPartyRelayTracker detects bidirectional Bot <-> Codex node relays", async () => {
  const { TriPartyRelayTracker } = await loadTsModule("src/interactiveBridge.ts");
  const tracker = new TriPartyRelayTracker(60_000);
  const t0 = 1_700_000_000_000;

  // Bot writes node A, then Codex reads node A 10s later -> bot-to-codex relay
  assert.equal(tracker.recordBotTouch("brain/a.md", "e01", "E01", "write", t0), null);
  const r1 = tracker.recordCodexTouch("brain/a.md", "read", t0 + 10_000);
  assert.ok(r1 !== null);
  assert.equal(r1.direction, "bot-to-codex");
  assert.equal(r1.botId, "e01");
  assert.equal(r1.nodeId, "brain/a.md");

  // Codex writes node B, then Bot A03 reads node B 5s later -> codex-to-bot relay
  assert.equal(tracker.recordCodexTouch("brain/b.md", "write", t0 + 20_000), null);
  const r2 = tracker.recordBotTouch("brain/b.md", "a03", "A03", "read", t0 + 25_000);
  assert.ok(r2 !== null);
  assert.equal(r2.direction, "codex-to-bot");
  assert.equal(r2.botId, "a03");

  // Outside window (> 60s later) on node C -> no relay
  tracker.recordBotTouch("brain/c.md", "e01", "E01", "write", t0);
  assert.equal(tracker.recordCodexTouch("brain/c.md", "write", t0 + 120_000), null);
});

// 46. Wave 2: Conflict shield metadata for both Bot<->Codex and Bot<->Bot collisions
test("46. Wave 2: getNodeConflicts extracts both Bot<->Codex and Bot<->Bot conflict shield metadata", async () => {
  const { computePlanVsActual, getNodeConflicts } = await loadTsModule("src/interactiveBridge.ts");
  const sessions = new Map([
    [
      "e01",
      {
        bot: { id: "e01", name: "E01", duty: "", color: "#0284c7" },
        state: "writing",
        direction: "write",
        writeTargets: ["brain/shared.md"],
        readTargets: [],
        targetQueries: ["brain/shared.md"],
        outputPath: "brain/shared.md",
      },
    ],
    [
      "e03",
      {
        bot: { id: "e03", name: "E03", duty: "", color: "#10b981" },
        state: "writing",
        direction: "write",
        writeTargets: ["brain/shared.md"],
        readTargets: [],
        targetQueries: ["brain/shared.md"],
        outputPath: "brain/shared.md",
      },
    ],
  ]);
  const codexSnap = {
    visible: true,
    brainPt: null,
    state: "writing",
    stateLabel: "writing",
    detail: "",
    alertReason: "",
    hasAlert: false,
    cwd: "",
    contextLoadPct: 30,
    isTest: false,
    targets: [
      { query: "brain/shared.md", nodeId: "brain/shared.md", mode: "write", dashed: false, label: "shared", protectedHit: false },
    ],
    history: [],
    replaying: false,
    replayPaused: false,
    replayProgress: 0,
  };
  const diff = computePlanVsActual(sessions, codexSnap, (p) => p, "en");
  const cols = getNodeConflicts(diff, "brain/shared.md");
  // Expect 1 Bot<->Bot + 2 Bot<->Codex collisions (E01 x Codex, E03 x Codex)
  assert.equal(cols.length, 3);
  assert.ok(cols.some((c) => c.reason.includes("E01") && c.reason.includes("E03")));
  assert.ok(cols.some((c) => c.reason.includes("E01") && c.reason.includes("Codex")));
  assert.ok(cols.some((c) => c.reason.includes("E03") && c.reason.includes("Codex")));
  assert.deepEqual(getNodeConflicts(diff, "brain/uncontested.md"), []);
});

// 47. Wave 2: Differentiated physical feedback classification (read / write / delete-or-error)
test("47. Wave 2: classifyPhysicalFeedback cleanly separates read, write, and delete/error", async () => {
  const { classifyPhysicalFeedback } = await loadTsModule("src/interactiveBridge.ts");
  assert.equal(classifyPhysicalFeedback("read"), "read");
  assert.equal(classifyPhysicalFeedback("thinking"), "read");
  assert.equal(classifyPhysicalFeedback("write"), "write");
  assert.equal(classifyPhysicalFeedback("writing"), "write");
  assert.equal(classifyPhysicalFeedback("create"), "write");
  assert.equal(classifyPhysicalFeedback("modify"), "write");
  assert.equal(classifyPhysicalFeedback("delete"), "error");
  assert.equal(classifyPhysicalFeedback("error"), "error");
  assert.equal(classifyPhysicalFeedback("conflict"), "error");
});

// 48. Wave 2: Unified Bot + Codex chronological timeline merge & ordering
test("48. Wave 2: mergeUnifiedTimeline orders Bot, Codex, Relay, and Conflict events chronologically", async () => {
  const { mergeUnifiedTimeline } = await loadTsModule("src/interactiveBridge.ts");
  const botRecords = [
    {
      id: "r1",
      ts: 1000,
      botId: "e01",
      botName: "E01",
      color: "#0284c7",
      state: "writing",
      notePath: "brain/a.md",
      processLabel: "Bot write",
      taskId: "t1",
      event: { bot_id: "e01" },
    },
    {
      id: "r2",
      ts: 3000,
      botId: "a03",
      botName: "A03",
      color: "#10b981",
      state: "reading",
      notePath: "brain/a.md",
      processLabel: "Bot review",
      taskId: "t1",
      event: { bot_id: "a03" },
    },
  ];
  const codexHistory = [
    {
      ts: 2000,
      state: "writing",
      label: "Codex patch",
      alertReason: "",
      protectedHit: false,
      cwd: "",
      contextLoad: 0.4,
      isTest: false,
      targets: [{ query: "brain/a.md", nodeId: "brain/a.md", mode: "write", dashed: false, label: "a", protectedHit: false }],
    },
    {
      ts: 4000,
      state: "error",
      label: "Protected hit",
      alertReason: "redline",
      protectedHit: true,
      cwd: "",
      contextLoad: 0.5,
      isTest: false,
      targets: [{ query: "brain/p.md", nodeId: "brain/p.md", mode: "error", dashed: false, label: "p", protectedHit: true }],
    },
  ];
  const relays = [
    {
      id: "relay-1",
      nodeId: "brain/a.md",
      direction: "bot-to-codex",
      botId: "e01",
      botName: "E01",
      botAction: "write",
      codexMode: "write",
      createdAt: 2500,
      sparkUntilMs: 5700,
    },
  ];
  for (const entry of [...codexHistory, ...relays]) entry.taskId = "t1";
  const merged = mergeUnifiedTimeline({ botRecords, codexHistory, relays, filterTaskId: "t1" });
  assert.deepEqual(
    merged.map((m) => [m.ts, m.source]),
    [
      [1000, "bot"],
      [2000, "codex"],
      [2500, "relay"],
      [3000, "bot"],
      [4000, "conflict"],
    ]
  );
});

// 49. Wave 2: 8-language 1:1 i18n completeness (zero Traditional Chinese, distinct across all 8 languages)
test("49. Wave 2: all new Wave 2 i18n keys are localized across all 8 languages with zero Traditional Chinese", async () => {
  const { getFeatureStrings } = await loadTsModule("src/i18n.ts");
  const langs = ["zh", "en", "ja", "ko", "de", "fr", "es", "pt"];
  const shields = new Set();
  const relays = new Set();
  for (const lang of langs) {
    const f = getFeatureStrings(lang);
    assert.ok(f.relayBadge.length > 0);
    assert.ok(f.conflictShieldTitle.length > 0);
    assert.ok(f.relayBotToCodex("E01").includes("E01"));
    assert.ok(f.relayCodexToBot("A03").includes("A03"));
    assert.ok(f.unifiedReplayNotice(5, 3, 2).includes("5"));
    shields.add(f.conflictShieldTitle);
    relays.add(f.relayBadge);
  }
  assert.equal(shields.size, 8);
  assert.equal(relays.size, 8);
  const zhJson = JSON.stringify(getFeatureStrings("zh"));
  assert.ok(!/[體繁點設報圖線連結監護]/.test(zhJson), "zh Wave 2 strings must not contain Traditional Chinese");
});

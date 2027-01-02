
import fs from "fs"; import crypto from "crypto"; import esbuild from "esbuild";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url));
const rd = (f) => fs.readFileSync(root + "/" + f, "utf8");
async function load(entry) {
  const out = await esbuild.build({ entryPoints: [root + "/" + entry], bundle: true, loader: { ".png": "dataurl" }, write: false, format: "esm", platform: "node" });
  return import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
}
const langs = ["zh", "en", "ja", "ko", "de", "fr", "es", "pt"];
let fail = 0;
const ok = (c, msg) => { console.log((c ? "PASS " : "FAIL ") + msg); if (!c) fail++; };
console.log("== artifacts ==");
for (const f of ["main.js", "styles.css", "manifest.json", "assets/lens-core-light.png", "assets/lens-core-dark.png"]) {
  const b = fs.readFileSync(root + "/" + f);
  ok(b.length > 0, f + " " + b.length + " bytes sha256=" + crypto.createHash("sha256").update(b).digest("hex"));
}
const main = rd("main.js");
const uris = main.match(/data:image\/png;base64,[A-Za-z0-9+/=]+/g) || [];
for (const f of ["assets/lens-core-light.png", "assets/lens-core-dark.png"]) {
  const core = fs.readFileSync(root + "/" + f).toString("base64");
  ok(uris.some((u) => u.slice("data:image/png;base64,".length) === core), f + " inlined into main.js as data URI (no relative path)");
}
console.log("== 8-language parity ==");
const dicts = [];
const V = await load("src/v24I18n.ts"); dicts.push(["v24I18n", V.V24_STRINGS]);
const I = await load("src/i18n.ts");
const F = await load("src/featureI18n.ts");
const X = await load("src/interactionI18n.ts");
const byLang = (fn) => Object.fromEntries(langs.map((l) => [l, fn(l)]));
dicts.push(["i18n.strings", byLang((l) => I.getStrings(l))]);
dicts.push(["i18n.ext", byLang((l) => I.getExtStrings(l))]);
dicts.push(["i18n.runtime", byLang((l) => I.getRuntimeStrings(l))]);
dicts.push(["featureI18n.feature", byLang((l) => F.getFeatureStrings(l))]);
for (const p of [1, 2, 3, 4]) dicts.push(["featureI18n.phase" + p, byLang((l) => F["getPhase" + p + "Strings"](l))]);
dicts.push(["interactionI18n", byLang((l) => X.getInteractionDict(l))]);
const C = await load("src/codexI18n.ts");
const cxKeys = [...rd("src/codexI18n.ts").matchAll(/^\s*([a-zA-Z]\w*)\s*:\s*\[/gm)].map(m => m[1]);
ok(["kernelError","undoStorage","undoRead","copyFail","failed","reading","saved","running","cancelled"].every(k=>cxKeys.includes(k)) && new Set(cxKeys).size===cxKeys.length, "Codex keys present and unique");
dicts.push(["codexI18n",byLang(l=>Object.fromEntries(cxKeys.map(k=>[k,C.cx(l,k)])))]);
const core = await load("src/coreI18n.ts");
const keys = Object.keys(core.coreLabels);
ok(["eye","scan","scanning","readOnly","codexActive","demo","demoHelp","events","token","sessionFolder","protect"].every(key=>keys.includes(key)),"Core, session observer and extension labels present");
dicts.push(["coreI18n",byLang(lang=>Object.fromEntries(keys.map(k=>[k,core.coreText(lang,k)])))]);
const hosts = await load("src/hostI18n.ts");
dicts.push(["hostI18n",byLang(lang=>Object.fromEntries(Object.keys(hosts.hostLabels).map(k=>[k,hosts.hostText(lang,k)])))]);
const operations=await load("src/operationI18n.ts");
dicts.push(["operationI18n",byLang(lang=>Object.fromEntries(Object.keys(operations.operationLabels).map(k=>[k,operations.tr(lang,k)])))]);
const flat = (o, p = "") => Object.entries(o).flatMap(([k, v]) => (v && typeof v === "object" ? flat(v, p + k + ".") : [[p + k, v]]));
// Traditional-only characters (never used in Simplified Chinese)
const trad = /[們為與時會說國學開關無東車書長門問間見視覺認識讓請謝買賣錢銀鐵龍鳳鳥馬魚體臺灣裡麼樣條從應當還進經過來對現實發動電話語讀寫圖畫區醫華萬專業叢絲兩嚴喪豐臨麗舉義烏樂喬習鄉亂爭於雲亞產畝親褻億僅侖倉儀價眾優傘偉傳傷倫偽餘傭債傾償儲兌兒黨蘭關興養獸內岡冊寫軍農馮沖決況凍淨淒涼淩減湊凜鳧凱擊劃劉則剛創刪別刮製券剎刺刻劊劑剝劇勸辦務動勵勁勞勢勳匱協單賣盧鹵臥衛卻廠廳歷厲壓厭廁廂廈廚個這]/;
for (const [name, d] of dicts) {
  const keys = Object.fromEntries(langs.map((l) => [l, flat(d[l]).map(([k]) => k).sort()]));
  const base = keys.zh;
  let miss = 0, extra = 0, empty = 0, tradHits = 0, cjkLeak = 0;
  for (const l of langs) {
    miss += base.filter((k) => !keys[l].includes(k)).length;
    extra += keys[l].filter((k) => !base.includes(k)).length;
    for (const [k, v] of flat(d[l])) {
      if (typeof v === "string" && !v.trim()) empty++;
      if (l !== "ja" && typeof v === "string" && trad.test(v)) tradHits++;
      if (l !== "zh" && l !== "ja" && typeof v === "string" && /[\u4e00-\u9fff]/.test(v)) cjkLeak++;
    }
  }
  ok(miss === 0 && extra === 0 && empty === 0 && tradHits === 0, name + ": keys=" + base.length + " missing=" + miss + " extra=" + extra + " empty=" + empty + " traditional=" + tradHits + " zhCharsInOtherLocales=" + cjkLeak);
}
console.log("== palette / metadata / boundaries ==");
const purpleHex = /#(?:a855f7|9333ea|8b5cf6|7c3aed|6d28d9|5b21b6|4c1d95|c026d3|d946ef|a78bfa|7e22ce|6b21a8|581c87|c084fc|d8b4fe|e9d5ff|a21caf|86198f|701a75)\b|\b(?:purple|violet|rebeccapurple)\b/i;
const srcAll = fs.readdirSync(root + "/src").filter((f) => f.endsWith(".ts")).map((f) => rd("src/" + f).split(/\r?\n/).filter((ln) => !/^\s*raw === "#[0-9a-f]{6}"\s*(\|\||;)?$/i.test(ln)).join("\n")).join("\n");
ok(!purpleHex.test(rd("styles.css").replace(/\/\*[\s\S]*?\*\//g, "")) && !purpleHex.test(srcAll.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")), "zero banned purple hex/keywords in styles.css and src/*.ts");
const man = JSON.parse(rd("manifest.json")), pkg = JSON.parse(rd("package.json"));
ok(man.author === "BigBBoy" && pkg.author === "BigBBoy", "author BigBBoy (manifest + package)");
ok(pkg.license === "LicenseRef-All-Rights-Reserved" && /All Rights Reserved/i.test(rd("LICENSE")), "All Rights Reserved intact");
ok(man.version === "0.20.2" && pkg.version === "0.20.2", "version match (manifest " + man.version + ", package " + pkg.version + ")");
ok(!/reportIndexFile|索引\.md/.test(rd("src/interactiveBridge.ts")) && !/reportIndexFile/.test(rd("src/nativeGraphOverlay.ts")), "no automatic index-file writes remain");
function hasProjectSpecificGuard(source) {
  return /\bisL\d+(?:Uuid|[A-Z][a-z]*\d+|\w*LockedFile)/u.test(source);
}
ok(!hasProjectSpecificGuard(srcAll) && !/enableL1AutoRepair|dispatchNodesToBot|dispatch-queue\.jsonl|onGrokDrop|grokProfiles|configureJsonlTail/.test(srcAll), "no private project protections, unattended repairs or dispatch/JSONL tail");
ok(!/\brgba?\s*\(|#[0-9a-f]{6}\b/i.test(rd("styles.css")+"\n"+srcAll), "styles and canvas consume theme colors");
ok(/protectedPaths: \[\]/.test(rd("src/types.ts")) && /eventsEnabled: false/.test(rd("src/types.ts")), "empty protected paths and optional receiver");
ok(!/new Phase3Runtime|getPhase3Avatars/.test(rd("src/nativeGraphOverlay.ts")), "No hardware monitor, registered avatar list or fallback folders");
const report = rd("src/interactiveBridge.ts"), overlay = rd("src/nativeGraphOverlay.ts");
ok(report.includes("create(destination,redactExportText(markdown))") &&
   report.includes("createFreshReport(app,markdown,baseStem") &&
   overlay.includes("createFreshReport(this.app, this.monitor?activityReport(this.monitor):this.telemetry.generateDailyWarReport()") &&
   overlay.includes("redactExportText(this.monitor?activityReport(this.monitor):this.telemetry.generateDailyWarReport())") &&
   !overlay.slice(overlay.indexOf("public async saveDailyWarReport"),overlay.indexOf("public handleEvent",overlay.indexOf("public async saveDailyWarReport"))).includes(".modify("),
   "export redaction applied to both create-only report paths and copy");
console.log(fail === 0 ? "ALL CHECKS PASS" : fail + " CHECK(S) FAILED");
process.exit(fail ? 1 : 0);

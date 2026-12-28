/**
 * Phase 3 — Local engineering radar + platform/device/external-channel avatars. Pure logic:
 * no DOM, no Node imports (Node access lives in phase3Runtime.ts behind lazy loaders).
 */

export type RadarSeverity = "ok" | "warn" | "alert" | "unknown";

export interface Phase3SettingsLike {
  phase3Enabled?: boolean;
  phase3PortMonitor?: boolean;
  phase3Ports?: string[];
  phase3GitTracker?: boolean;
  phase3RepoPath?: string;
  phase3TestSummaryFile?: string;
  phase3ResourceRadar?: boolean;
  phase3CpuWarnPct?: number;
  phase3MemWarnPct?: number;
  phase3DiskPath?: string;
  phase3DiskWarnFreePct?: number;
  phase3DiskAlertFreePct?: number;
  phase3HotDirWatcher?: boolean;
  phase3HotDirs?: string[];
  phase3GithubAvatar?: boolean;
  phase3GithubSnapshotFile?: string;
  phase3HostAvatars?: boolean;
  phase3HostsFile?: string;
  phase3HostOfflineSec?: number;
  phase3ProcessAvatars?: boolean;
  phase3Processes?: string[];
  phase3ChannelAvatars?: boolean;
  phase3ChannelEventsFile?: string;
  phase3PollSec?: number;
}

export const PHASE3_MONITOR_KEYS = ["phase3PortMonitor", "phase3GitTracker", "phase3ResourceRadar", "phase3HotDirWatcher"] as const;
export const PHASE3_AVATAR_KEYS = ["phase3GithubAvatar", "phase3HostAvatars", "phase3ProcessAvatars", "phase3ChannelAvatars"] as const;

export function phase3On(s: Phase3SettingsLike, key: (typeof PHASE3_MONITOR_KEYS)[number] | (typeof PHASE3_AVATAR_KEYS)[number]): boolean {
  if (s.phase3Enabled === false) return false;
  const v = (s as Record<string, unknown>)[key];
  return v !== false;
}

/** "18923" or "18923:events" -> { port, label }. Invalid entries dropped. */
export function parsePortList(list: string[] | undefined): Array<{ port: number; label: string }> {
  const out: Array<{ port: number; label: string }> = [];
  for (const raw of list || []) {
    const m = String(raw).trim().match(/^(\d{1,5})(?:\s*[:=]\s*(.+))?$/);
    if (!m) continue;
    const port = Number(m[1]);
    if (port < 1 || port > 65535) continue;
    out.push({ port, label: (m[2] || String(port)).trim() });
  }
  return out;
}

export interface GitStatusSummary {
  dirty: number;
  staged: number;
  unstaged: number;
  untracked: number;
  branch: string;
}

/** Parse "git status --porcelain=v1 -b" output. */
export function parseGitStatus(text: string): GitStatusSummary {
  const out: GitStatusSummary = { dirty: 0, staged: 0, unstaged: 0, untracked: 0, branch: "" };
  for (const line of String(text || "").split(/\r?\n/)) {
    if (!line) continue;
    if (line.startsWith("## ")) {
      out.branch = line.slice(3).split("...")[0].trim();
      continue;
    }
    if (line.length < 3) continue;
    out.dirty++;
    const x = line[0];
    const y = line[1];
    if (x === "?" && y === "?") { out.untracked++; continue; }
    if (x !== " " && x !== "?") out.staged++;
    if (y !== " " && y !== "?") out.unstaged++;
  }
  return out;
}

export interface TestSummary {
  tests: number | null;
  pass: number | null;
  fail: number | null;
  passRate: number | null;
  buildOk: boolean | null;
}

/** Parse node:test summary ("# tests 91", "# pass 91", "# fail 0"), "91/91", "Tests: 3 failed, 88 passed", or build result lines. */
export function parseTestSummary(text: string): TestSummary {
  const t = String(text || "");
  const num = (re: RegExp): number | null => {
    const m = t.match(re);
    return m ? Number(m[1]) : null;
  };
  let tests = num(/^#\s*tests\s+(\d+)/m) ?? num(/Tests:\s+(?:\d+\s+failed,\s+)?(?:\d+\s+skipped,\s+)?(\d+)\s+total/i);
  let pass = num(/^#\s*pass\s+(\d+)/m) ?? num(/Tests:\s+.*?(\d+)\s+passed/i);
  let fail = num(/^#\s*fail\s+(\d+)/m) ?? num(/Tests:\s+.*?(\d+)\s+failed/i);
  if (tests === null || pass === null) {
    const frac = t.match(/\b(\d+)\s*\/\s*(\d+)\s*(?:PASS|passed|tests?)/i);
    if (frac) { pass = pass ?? Number(frac[1]); tests = tests ?? Number(frac[2]); }
  }
  if (fail === null && tests !== null && pass !== null) fail = Math.max(0, tests - pass);
  if (tests === null && pass !== null && fail !== null) tests = pass + fail;
  const passRate = tests && pass !== null ? Math.round((pass / tests) * 1000) / 10 : null;
  let buildOk: boolean | null = null;
  if (/(build (failed|error)|error TS\d+|Could not resolve|BUILD FAILURE)/i.test(t)) buildOk = false;
  else if (/(build (succeeded|ok|passed)|built in\s)/i.test(t)) buildOk = true;
  return { tests, pass, fail, passRate, buildOk };
}

export function testSeverity(s: TestSummary | null): RadarSeverity {
  if (!s || (s.passRate === null && s.buildOk === null)) return "unknown";
  if ((s.fail ?? 0) > 0 || s.buildOk === false) return "alert";
  return "ok";
}

export interface ResourceSample {
  cpuPct: number | null;
  memPct: number | null;
  diskFreePct: number | null;
  diskFreeGb: number | null;
}

export interface ResourceVerdict {
  cpu: RadarSeverity;
  mem: RadarSeverity;
  disk: RadarSeverity;
  worst: RadarSeverity;
}

const SEV_RANK: Record<RadarSeverity, number> = { unknown: 0, ok: 1, warn: 2, alert: 3 };
export function worstSeverity(list: RadarSeverity[]): RadarSeverity {
  let w: RadarSeverity = "unknown";
  for (const s of list) if (SEV_RANK[s] > SEV_RANK[w]) w = s;
  return w;
}

export function judgeResources(r: ResourceSample, s: Phase3SettingsLike): ResourceVerdict {
  const cpuWarn = s.phase3CpuWarnPct ?? 85;
  const memWarn = s.phase3MemWarnPct ?? 90;
  const diskWarn = s.phase3DiskWarnFreePct ?? 15;
  const diskAlert = s.phase3DiskAlertFreePct ?? 5;
  const cpu: RadarSeverity = r.cpuPct === null ? "unknown" : r.cpuPct >= cpuWarn ? "warn" : "ok";
  const mem: RadarSeverity = r.memPct === null ? "unknown" : r.memPct >= memWarn ? "warn" : "ok";
  const disk: RadarSeverity = r.diskFreePct === null ? "unknown" : r.diskFreePct <= diskAlert ? "alert" : r.diskFreePct <= diskWarn ? "warn" : "ok";
  return { cpu, mem, disk, worst: worstSeverity([cpu, mem, disk]) };
}

/** CPU percent between two os.cpus() snapshots. */
export function cpuPercentBetween(a: { idle: number; total: number } | null, b: { idle: number; total: number }): number | null {
  if (!a) return null;
  const dt = b.total - a.total;
  const di = b.idle - a.idle;
  if (dt <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((1 - di / dt) * 1000) / 10));
}

export interface HotFileEntry { path: string; mtimeMs: number; size: number }
export interface HotChange { path: string; kind: "new" | "updated"; ts: number }

/** Compare two directory snapshots; first snapshot (prev null) is the baseline and reports nothing. */
export function diffHotSnapshot(prev: Map<string, HotFileEntry> | null, next: Map<string, HotFileEntry>, now: number): HotChange[] {
  if (!prev) return [];
  const out: HotChange[] = [];
  for (const [p, e] of next) {
    const old = prev.get(p);
    if (!old) out.push({ path: p, kind: "new", ts: now });
    else if (e.mtimeMs > old.mtimeMs || e.size !== old.size) out.push({ path: p, kind: "updated", ts: now });
  }
  return out;
}

// ---- Platform avatars ----

export type Phase3AvatarKind = "github" | "host" | "process" | "channel";

export interface Phase3Avatar {
  id: string;
  kind: Phase3AvatarKind;
  name: string;
  status: "active" | "alert" | "dormant";
  badge: string;
  detail: string;
  health: number | null;
}

function safeJson(text: string): unknown {
  try { return JSON.parse(text); } catch { return null; }
}

/** GitHub snapshot: { repo?, pullRequests?, issues?, ci?: "success"|"failure"|"pending", release? } or arrays. */
export function parseGithubSnapshot(text: string): Phase3Avatar | null {
  const j = safeJson(text) as Record<string, unknown> | null;
  if (!j || typeof j !== "object") return null;
  const count = (v: unknown) => (Array.isArray(v) ? v.length : typeof v === "number" ? v : 0);
  const prs = count(j.pullRequests ?? j.prs ?? j.openPullRequests);
  const issues = count(j.issues ?? j.openIssues);
  const ci = String(j.ci ?? j.ciStatus ?? "").toLowerCase();
  const release = String(j.release ?? j.latestRelease ?? "");
  const repo = String(j.repo ?? j.repository ?? "GitHub");
  const failed = /(fail|error|cancel)/.test(ci);
  const parts = ["PR " + prs, "Issue " + issues];
  if (ci) parts.push("CI " + ci);
  if (release) parts.push(release);
  return {
    id: "github:" + repo,
    kind: "github",
    name: repo,
    status: failed ? "alert" : prs + issues > 0 || ci === "pending" || ci === "in_progress" ? "active" : "dormant",
    badge: failed ? "CI" : String(prs + issues),
    detail: parts.join(" · "),
    health: failed ? 0 : ci === "success" || ci === "passed" ? 1 : null,
  };
}

/** Hosts snapshot: [{ name, online?, lastSeen?, version? }]. Offline when online=false or heartbeat older than offlineSec. */
export function parseHostsSnapshot(text: string, now: number, offlineSec = 120): Phase3Avatar[] {
  const j = safeJson(text) as unknown;
  const list = Array.isArray(j) ? j : j && typeof j === "object" && Array.isArray((j as { hosts?: unknown[] }).hosts) ? (j as { hosts: unknown[] }).hosts : [];
  const out: Phase3Avatar[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const h = raw as Record<string, unknown>;
    const name = String(h.name ?? h.host ?? h.id ?? "").trim();
    if (!name) continue;
    let online = h.online !== false;
    const seen = typeof h.lastSeen === "number" ? h.lastSeen : typeof h.lastSeen === "string" ? Date.parse(h.lastSeen) : NaN;
    if (Number.isFinite(seen) && now - seen > offlineSec * 1000) online = false;
    const version = String(h.version ?? "").trim();
    out.push({
      id: "host:" + name,
      kind: "host",
      name,
      status: online ? "active" : "dormant",
      badge: version ? "v" + version.replace(/^v/i, "") : online ? "on" : "off",
      detail: (online ? "online" : "offline") + (version ? " · " + version : ""),
      health: online ? 1 : 0,
    });
  }
  return out;
}

/** Match configured process names ("MyApp", "MyTool", "docker:redis") against a process listing (one command line per entry). */
export function matchProcesses(configured: string[] | undefined, processLines: string[] | null): Phase3Avatar[] {
  const out: Phase3Avatar[] = [];
  for (const raw of configured || []) {
    const name = String(raw).trim();
    if (!name) continue;
    const needle = name.replace(/^docker:/i, "").toLowerCase();
    let running: boolean | null = null;
    if (processLines) {
      running = processLines.some((l) => l.toLowerCase().includes(needle));
    }
    out.push({
      id: "process:" + name,
      kind: "process",
      name,
      status: running === null ? "dormant" : running ? "active" : "alert",
      badge: running === null ? "?" : running ? "on" : "off",
      detail: running === null ? "unknown" : running ? "running" : "stopped",
      health: running === null ? null : running ? 1 : 0,
    });
  }
  return out;
}

export interface ChannelEvent { channel: string; kind: string; count: number; ts: number }

/** Channel events: [{ channel, kind, count?, ts? }]. Only channel/kind/count/ts are kept — message bodies are never read. */
export function parseChannelEvents(text: string): ChannelEvent[] {
  const j = safeJson(text) as unknown;
  const list = Array.isArray(j) ? j : j && typeof j === "object" && Array.isArray((j as { events?: unknown[] }).events) ? (j as { events: unknown[] }).events : [];
  const out: ChannelEvent[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const e = raw as Record<string, unknown>;
    const channel = String(e.channel ?? e.source ?? "").trim();
    if (!channel) continue;
    const ts = typeof e.ts === "number" ? e.ts : typeof e.ts === "string" ? Date.parse(e.ts) : Date.now();
    out.push({ channel, kind: String(e.kind ?? e.type ?? "event").slice(0, 40), count: typeof e.count === "number" ? e.count : 1, ts: Number.isFinite(ts) ? ts : Date.now() });
  }
  return out;
}

export function channelAvatars(events: ChannelEvent[], now: number, activeWindowMs = 30 * 60000): Phase3Avatar[] {
  const by = new Map<string, { count: number; last: number; kinds: Set<string> }>();
  for (const e of events) {
    const cur = by.get(e.channel) || { count: 0, last: -Infinity, kinds: new Set<string>() };
    cur.count += e.count;
    cur.last = Math.max(cur.last, e.ts);
    cur.kinds.add(e.kind);
    by.set(e.channel, cur);
  }
  return [...by.entries()].map(([channel, v]) => ({
    id: "channel:" + channel,
    kind: "channel" as const,
    name: channel,
    status: now - v.last <= activeWindowMs ? "active" as const : "dormant" as const,
    badge: String(v.count),
    detail: [...v.kinds].slice(0, 4).join(", "),
    health: null,
  }));
}

export interface RadarPortStatus { port: number; label: string; up: boolean | null }

export interface RadarSnapshot {
  available: boolean;
  ports: RadarPortStatus[];
  git: GitStatusSummary | null;
  tests: TestSummary | null;
  resources: ResourceSample;
  resourceVerdict: ResourceVerdict;
  hotChanges: HotChange[];
  avatars: Phase3Avatar[];
  updatedAt: number;
}

export function emptyRadarSnapshot(): RadarSnapshot {
  const resources = { cpuPct: null, memPct: null, diskFreePct: null, diskFreeGb: null };
  return {
    available: false,
    ports: [],
    git: null,
    tests: null,
    resources,
    resourceVerdict: { cpu: "unknown", mem: "unknown", disk: "unknown", worst: "unknown" },
    hotChanges: [],
    avatars: [],
    updatedAt: 0,
  };
}

export function radarOverall(s: RadarSnapshot): RadarSeverity {
  const list: RadarSeverity[] = [s.resourceVerdict.worst, testSeverity(s.tests)];
  if (s.ports.some((p) => p.up === false)) list.push("warn");
  if (s.avatars.some((a) => a.status === "alert")) list.push("warn");
  return worstSeverity(list);
}

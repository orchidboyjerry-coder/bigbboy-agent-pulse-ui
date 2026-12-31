import { kernel, floats, words, putText, eraseText } from "./pulseKernel";
import { HEALTH_CHECK_IDS } from "./vaultHealth";
/** v25 four-platform model: pure logic over existing health, repair and activity data. */
import type { HealthCheckId, HealthFinding } from "./vaultHealth";
import type { RepairIssue } from "./vaultRepairEngine";

export interface V25Palette {
  read: string; write: string; ok: string; warn: string; err: string; off: string;
  panel: string; line: string; fg: string; mut: string; track: string; haloAmber: string;
}
export const V25_DARK: V25Palette = {
  read: "#22d3ee", write: "#38bdf8", ok: "#34d399", warn: "#fbbf24", err: "#f87171", off: "#94a3b8",
  panel: "rgba(10,15,26,0.92)", line: "rgba(148,163,184,0.3)", fg: "#e2f1f8", mut: "#94a3b8", track: "#1e293b", haloAmber: "#8a5a14",
};
export const V25_LIGHT: V25Palette = {
  read: "#0891b2", write: "#2563eb", ok: "#059669", warn: "#d97706", err: "#dc2626", off: "#64748b",
  panel: "#ffffff", line: "rgba(51,65,85,0.14)", fg: "#0f172a", mut: "#475569", track: "#dbe3ec", haloAmber: "#b7791f",
};
export function v25Palette(dark: boolean): V25Palette { return dark ? V25_DARK : V25_LIGHT; }
export function rgbOf(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
}

export type V25Issue = HealthCheckId | "writeConflict" | "other";
export interface NodeStatus {
  path: string;
  issues: Map<V25Issue, number>;
  duplicates: string[];
  tier: "l1" | "l2" | "l3";
  score: number;
  radar: number[];
}

export const RADAR_DIMS: Array<{ key: "dimLinks" | "dimContent" | "dimRelation" | "dimFresh" | "dimConsistent" | "dimSafe"; issues: V25Issue[] }> = [
  { key: "dimLinks", issues: ["brokenLinks", "brokenAttachments"] },
  { key: "dimContent", issues: ["emptyNotes", "yaml"] },
  { key: "dimRelation", issues: ["orphans"] },
  { key: "dimFresh", issues: ["staleOverdue"] },
  { key: "dimConsistent", issues: ["duplicates", "syncConflicts", "writeConflict"] },
  { key: "dimSafe", issues: ["secrets", "protectedGuard"] },
];

const kinds: V25Issue[] = [...HEALTH_CHECK_IDS, "writeConflict", "other"];
const positions = new Map(kinds.map((k, i) => [k, i]));
const issueByCode = new Map<string, V25Issue>();
export function repairCodeToIssue(code: string): V25Issue {
  const known = issueByCode.get(code);
  if (known) return known;
  putText(code);
  try {
    const k = kinds[kernel().issue_code(code.length)];
    if (issueByCode.size < 128) issueByCode.set(code, k);
    return k;
  } finally { eraseText(code.length); }
}

const WIDTH = 26;
function putIssues(v: Float64Array, j: number, issues: Map<V25Issue, number>) {
  for (const [k, n] of issues) v[j + (positions.get(k) ?? 11)] = n;
}
function profile(issues: Map<V25Issue, number>) {
  const v = floats(WIDTH);
  v.fill(0, 0, WIDTH);
  putIssues(v, 0, issues);
  kernel().statuses(1);
  return v;
}
export function nodeScore(issues: Map<V25Issue, number>) { return profile(issues)[12]; }
export function radarValues(issues: Map<V25Issue, number>) { return Array.from(profile(issues).subarray(13, 19)); }

export function scoreColor(score: number, p: V25Palette): string {
  return score >= 85 ? p.ok : score >= 55 ? p.warn : p.err;
}

export function buildNodeStatuses(input: {
  findings: Map<string, HealthFinding[]>;
  repairs: RepairIssue[];
  conflicts: Iterable<string>;
  orphans?: Iterable<string>;
  isProtected: (p: string) => boolean;
}): Map<string, NodeStatus> {
  const raw = new Map<string, { issues: Map<V25Issue, number>; dups: string[]; tier: "l1" | "l2" }>();
  const get = (p: string) => {
    let r = raw.get(p);
    if (!r) { r = { issues: new Map(), dups: [], tier: "l1" }; raw.set(p, r); }
    return r;
  };
  for (const [p, fs] of input.findings) {
    if (!fs.length) continue;
    const r = get(p);
    for (const f of fs) {
      r.issues.set(f.check, (r.issues.get(f.check) || 0) + 1);
      if (f.severity === "alert") r.tier = "l2";
      if (f.check === "duplicates" && f.detail) r.dups.push(...f.detail.split(" / ").filter(Boolean));
    }
  }
  const rep = new Map<string, Map<V25Issue, number>>();
  for (const it of input.repairs) {
    const r = get(it.path);
    if (it.tier !== "auto") r.tier = "l2";
    const k = repairCodeToIssue(it.code);
    const m = rep.get(it.path) || new Map<V25Issue, number>();
    m.set(k, (m.get(k) || 0) + 1);
    rep.set(it.path, m);
  }
  for (const [p, m] of rep) {
    const r = get(p);
    for (const k of m.keys()) if (!r.issues.has(k)) r.issues.set(k, 0);
  }
  for (const p of input.conflicts) {
    const r = get(p);
    r.issues.set("writeConflict", 1);
    r.tier = "l2";
  }
  for (const p of input.orphans || []) {
    const r = get(p);
    if (!r.issues.has("orphans")) r.issues.set("orphans", 1);
  }
  const out = new Map<string, NodeStatus>();
  // Resolve callbacks before borrowing a scratch array.
  const locked = Array.from(raw.keys(), p => input.isProtected(p));
  const batch = floats(raw.size * WIDTH);
  batch.fill(0, 0, raw.size * WIDTH);
  let cursor = 0;
  for (const [path, r] of raw) {
    const j = cursor * WIDTH, fixes = rep.get(path);
    putIssues(batch, j, r.issues);
    if (fixes) putIssues(batch, j + 12, fixes);
    batch[j + 24] = +(r.tier === "l2"); batch[j + 25] = +locked[cursor++];
  }
  kernel().statuses(raw.size);
  cursor = 0;
  for (const [path, r] of raw) {
    const j = cursor++ * WIDTH;
    for (const k of r.issues.keys()) r.issues.set(k, batch[j + positions.get(k)!]);
    out.set(path, {      path, issues: r.issues, duplicates: r.dups,
      tier: batch[j + 19] === 3 ? "l3" : batch[j + 19] === 2 ? "l2" : "l1",
      score: batch[j + 12], radar: Array.from(batch.subarray(j + 13, j + 19))    });
  }
  return out;
}

export function pendingCounts(st: Map<string, NodeStatus>, snoozed: (p: string) => boolean = () => false): { l1: number; l2: number; l3: number } {
  const c = { l1: 0, l2: 0, l3: 0 };
  for (const s of st.values()) if (!snoozed(s.path)) c[s.tier]++;
  return c;
}

/** One source for the war-room KPI, the black-hole halo and the pending ring. */
export function warRoomSummary(items: Array<{ tier: "l1" | "l2" | "l3" }>, totalNotes: number): { l1: number; l2: number; l3: number; health: number } {
  const c = { l1: 0, l2: 0, l3: 0 };
  for (const i of items) c[i.tier]++;
  return { ...c, health: vaultHealthScore(c.l1 + c.l2, totalNotes) };
}

/** Same formula as the war-room health KPI. */
export function vaultHealthScore(pending: number, totalNotes: number): number {
  return kernel().health_score(pending, totalNotes);
}

/** 0 = current blue halo (>=80), 1 = full amber (<=40). */
export function haloAmberMix(score: number): number {
  return kernel().amber(score);
}

export const HALO_TRANSITION_MS = 1500;
export class HaloTween {
  private from = 0;
  private to = 0;
  private at = 0;
  public value(now: number): number {
    return kernel().interpolate(this.from, this.to, now - this.at, HALO_TRANSITION_MS);
  }
  public set(target: number, now: number): void {
    if (Math.abs(target - this.to) < 1e-4) return;
    this.from = this.value(now);
    this.to = target;
    this.at = now;
  }
  public moving(now: number): boolean { return this.from !== this.to && now - this.at < HALO_TRANSITION_MS; }
}

export const REPAIR_RIPPLE_MS = 900;
export function repairRipple(elapsed: number, nodeR: number): { r: number; alpha: number; width: number } | null {
  const v = floats(2);
  if (!kernel().ripple(elapsed, nodeR, REPAIR_RIPPLE_MS)) return null;
  return { r: v[0], alpha: v[1], width: 2 };
}

/** Paths whose repaired issues are gone after the re-check. */
export function verifiedRepairs(fixed: string[], before: RepairIssue[], after: RepairIssue[]): string[] {
  const paths = [...new Set(fixed)];
  if (!paths.length) return [];
  const index = new Map(paths.map((p, i) => [p, i]));
  const length = Math.max(paths.length, before.length + after.length);
  const v = words(length);
  let cursor = 0;
  for (const list of [before, after]) for (const issue of list) v[cursor++] = index.get(issue.path) ?? paths.length;
  const n = kernel().verified(paths.length, before.length, after.length);
  const result = words(length);
  return Array.from({ length: n }, (_, i) => paths[result[i]]);
}

/** Tracks repaired issues that come back. */
export class RecurrenceTracker {
  private fixed = new Map<string, Set<string>>();
  private counts = new Map<string, number>();
  private active = new Set<string>();
  public noteRepaired(path: string, codes: string[]): void {
    const s = this.fixed.get(path) || new Set<string>();
    for (const c of codes) s.add(c);
    this.fixed.set(path, s);
    this.active.delete(path);
  }
  public observe(issues: Array<{ path: string; code: string }>): void {
    if (!this.fixed.size) return;
    const paths = [...this.fixed.keys()], ids = new Map(paths.map((p, i) => [p, i]));
    const codes = new Map<string, number>();
    let fixes = 0;
    for (const set of this.fixed.values()) fixes += set.size;
    const length = paths.length + (fixes + issues.length) * 2;
    let v = words(length), k = paths.length;
    for (let i = 0; i < paths.length; i++) {
      v[i] = +this.active.has(paths[i]);
      for (const c of this.fixed.get(paths[i])!) {
        if (!codes.has(c)) codes.set(c, codes.size);
        v[k++] = i; v[k++] = codes.get(c)!;
      }
    }
    for (const issue of issues) {
      v[k++] = ids.get(issue.path) ?? paths.length;
      v[k++] = codes.get(issue.code) ?? codes.size;
    }
    const n = kernel().recurrence(paths.length, fixes, issues.length);
    v = words(length);
    for (let i = 0; i < paths.length; i++)if (!v[i]) this.active.delete(paths[i]);
    for (let j = 0; j < n; j++) {
      const id = v[paths.length + j], path = paths[id];
      if (v[id] === 2) {
        this.active.add(path);
        this.counts.set(path, (this.counts.get(path) || 0) + 1);
      }
    }
  }
  public forget(path: string): void { this.fixed.delete(path); this.active.delete(path); }
  public count(path: string): number { return this.active.has(path) ? this.counts.get(path) || 0 : 0; }
  public paths(): string[] { return [...this.active]; }
}

export const SNOOZE_MS = 3600_000;
export class SnoozeStore {
  private until = new Map<string, number>();
  public snooze(path: string, now: number): void { this.until.set(path, now + SNOOZE_MS); }
  public isSnoozed(path: string, now: number): boolean {
    const u = this.until.get(path);
    if (u === undefined) return false;
    if (now >= u) { this.until.delete(path); return false; }
    return true;
  }
  public remaining(path: string, now: number): number { return this.isSnoozed(path, now) ? (this.until.get(path)! - now) / SNOOZE_MS : 0; }
  public paths(now: number): string[] { return [...this.until.keys()].filter((p) => this.isSnoozed(p, now)); }
}

export const RECYCLE_AGE_MS = 3600_000;
export class RecycleLog {
  private stamps: number[] = [];
  private seen = new Set<string>();
  /** Records that just aged past one hour. The trail itself is left intact. */
  public take<T extends { id: string; ts: number }>(items: T[], now: number): T[] {
    const live = new Set<string>();
    const out: T[] = [];
    for (const i of items) {
      live.add(i.id);
      if (now - i.ts > RECYCLE_AGE_MS && !this.seen.has(i.id)) { this.seen.add(i.id); out.push(i); }
    }
    for (const id of this.seen) if (!live.has(id)) this.seen.delete(id);
    return out;
  }
  public add(n: number, now: number): void { for (let i = 0; i < n; i++) this.stamps.push(now); }
  public lastHour(now: number): number {
    this.stamps = this.stamps.filter((t) => now - t < RECYCLE_AGE_MS);
    return this.stamps.length;
  }
}
export function splitExpired<T extends { ts: number }>(items: T[], now: number): { keep: T[]; expired: T[] } {
  const keep: T[] = [], expired: T[] = [];
  for (const i of items) (now - i.ts > RECYCLE_AGE_MS ? expired : keep).push(i);
  return { keep, expired };
}

export const MAX_ANIMATED_BEAMS = 3;
export class BeamBudget {
  private used = 0;
  public reset(): void { this.used = 0; }
  public take(): boolean {
    if (this.used >= MAX_ANIMATED_BEAMS) return false;
    this.used++;
    return true;
  }
  public count(): number { return this.used; }
}

/** Eight buckets of real activity for one avatar over the last windowMs. */
export function activityBars(trail: Array<{ botId: string; ts: number }>, botId: string, now: number, windowMs = 120_000): number[] {
  const v = floats(Math.max(8, trail.length));
  let n = 0;
  for (const row of trail) if (row.botId === botId) v[n++] = row.ts;
  kernel().activity(n, now, windowMs);
  return Array.from(v.subarray(0, 8));
}

export function isOfflineEvent(e: { state?: unknown; status?: unknown; activity?: unknown } | undefined): boolean {
  if (!e) return false;
  return [e.state, e.status, e.activity].some((v) => typeof v === "string" && /^(offline|disconnected)$/i.test(v.trim()));
}

export function offlineBots(trail: Array<{ botId: string; ts: number; isTest?: boolean; event?: { state?: unknown; status?: unknown; activity?: unknown } }>): Set<string> {
  const latest = new Map<string, { ts: number; off: boolean }>();
  for (const a of trail) {
    if (a.isTest) continue;
    const cur = latest.get(a.botId);
    if (!cur || a.ts > cur.ts) latest.set(a.botId, { ts: a.ts, off: isOfflineEvent(a.event) });
  }
  return new Set([...latest].filter(([, v]) => v.off).map(([k]) => k));
}

/** L1 auto-repair candidates: only mechanical auto fixes on unprotected, non-recurring paths. */
export function l1AutoCandidates(issues: RepairIssue[], opts: {
  enabled: boolean; isProtected: (p: string) => boolean; blocked: (p: string) => boolean; limit?: number;
}): RepairIssue[] {
  if (!opts.enabled) return [];
  const eligible = issues.filter(i => i.tier === "auto" && i.autoFix && !opts.isProtected(i.path) && !opts.blocked(i.path));
  const ids = new Map<string, number>(), v = words(eligible.length);
  for (let i = 0; i < eligible.length; i++) {
    const path = eligible[i].path;
    if (!ids.has(path)) ids.set(path, ids.size);
    v[i] = ids.get(path)!;
  }
  const n = kernel().repair_batch(eligible.length, opts.limit ?? 3);
  const out = words(eligible.length);
  return Array.from({ length: n }, (_, i) => eligible[out[i]]);
}

/** Pick a hover-card position that avoids the black hole and as many nodes as possible. */
export function placeCard(o: {
  ax: number; ay: number; w: number; h: number; vw: number; vh: number;
  core?: { x: number; y: number; r: number } | null; nodes?: Array<{ x: number; y: number }>;
}): { left: number; top: number } {
  const nodes = o.nodes ?? [], v = floats(Math.max(2, nodes.length * 2));
  let i = 0;
  for (const p of nodes) { v[i++] = p.x; v[i++] = p.y; }
  kernel().card(o.ax, o.ay, o.w, o.h, o.vw, o.vh, o.core?.x ?? 0, o.core?.y ?? 0, o.core?.r ?? -1, nodes.length);
  return { left: v[0], top: v[1] };
}

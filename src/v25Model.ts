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

const WEIGHT: Record<V25Issue, number> = {
  brokenLinks: 14, brokenAttachments: 12, orphans: 10, emptyNotes: 12, yaml: 12, duplicates: 12,
  staleOverdue: 10, secrets: 40, protectedGuard: 40, syncConflicts: 22, writeConflict: 30, other: 8,
};

export function repairCodeToIssue(code: string): V25Issue {
  if (code.startsWith("broken-link")) return "brokenLinks";
  if (code === "missing-attachment") return "brokenAttachments";
  if (code.startsWith("yaml") || code === "control-chars") return "yaml";
  if (code === "empty-note") return "emptyNotes";
  if (code === "orphan-node") return "orphans";
  if (code.startsWith("duplicate")) return "duplicates";
  if (code === "secret-risk") return "secrets";
  return "other";
}

export function nodeScore(issues: Map<V25Issue, number>): number {
  let loss = 0;
  for (const [k, n] of issues) if (n > 0) loss += WEIGHT[k] + Math.min(3, n - 1) * 4;
  return Math.max(5, Math.round(100 - loss));
}

/** Six radar values in 0..1; 1 is fully healthy. */
export function radarValues(issues: Map<V25Issue, number>): number[] {
  return RADAR_DIMS.map((d) => {
    let loss = 0;
    for (const k of d.issues) {
      const n = issues.get(k) || 0;
      if (n > 0) loss += Math.min(1, WEIGHT[k] / 40 + (n - 1) * 0.1);
    }
    return Math.max(0.12, 1 - loss);
  });
}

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
    for (const [k, n] of m) r.issues.set(k, Math.max(n, r.issues.get(k) || 0));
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
  for (const [path, r] of raw) {
    out.set(path, {
      path, issues: r.issues, duplicates: r.dups,
      tier: input.isProtected(path) ? "l3" : r.tier,
      score: nodeScore(r.issues), radar: radarValues(r.issues),
    });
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
  return totalNotes > 0 ? Math.max(0, Math.round(100 - (pending / totalNotes) * 100)) : 100;
}

/** 0 = current blue halo (>=80), 1 = full amber (<=40). */
export function haloAmberMix(score: number): number {
  if (!Number.isFinite(score) || score >= 80) return 0;
  if (score <= 40) return 1;
  return (80 - score) / 40;
}

export const HALO_TRANSITION_MS = 1500;
export class HaloTween {
  private from = 0;
  private to = 0;
  private at = 0;
  public value(now: number): number {
    const u = Math.max(0, Math.min(1, (now - this.at) / HALO_TRANSITION_MS));
    return this.from + (this.to - this.from) * u;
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
  if (elapsed < 0 || elapsed >= REPAIR_RIPPLE_MS) return null;
  const u = elapsed / REPAIR_RIPPLE_MS;
  return { r: nodeR * (1 + 3 * u), alpha: 0.8 * (1 - u), width: 2 };
}

/** Paths whose repaired issues are gone after the re-check. */
export function verifiedRepairs(fixed: string[], before: RepairIssue[], after: RepairIssue[]): string[] {
  const out: string[] = [];
  for (const p of new Set(fixed)) {
    const b = before.filter((i) => i.path === p);
    const a = after.filter((i) => i.path === p);
    if (a.length < b.length) out.push(p);
  }
  return out;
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
    const seen = new Set<string>();
    for (const i of issues) {
      if (!this.fixed.get(i.path)?.has(i.code)) continue;
      seen.add(i.path);
      if (!this.active.has(i.path)) {
        this.active.add(i.path);
        this.counts.set(i.path, (this.counts.get(i.path) || 0) + 1);
      }
    }
    for (const p of [...this.active]) if (!seen.has(p)) this.active.delete(p);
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
  const b = new Array(8).fill(0);
  for (const a of trail) {
    if (a.botId !== botId) continue;
    const age = now - a.ts;
    if (age < 0 || age >= windowMs) continue;
    b[7 - Math.floor((age / windowMs) * 8)]++;
  }
  const max = Math.max(1, ...b);
  return b.map((v) => v / max);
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
  const paths = new Set<string>();
  const out: RepairIssue[] = [];
  for (const i of issues) {
    if (i.tier !== "auto" || !i.autoFix) continue;
    if (opts.isProtected(i.path) || opts.blocked(i.path)) continue;
    if (!paths.has(i.path) && paths.size >= (opts.limit ?? 3)) continue;
    paths.add(i.path);
    out.push(i);
  }
  return out;
}

/** Pick a hover-card position that avoids the black hole and as many nodes as possible. */
export function placeCard(o: {
  ax: number; ay: number; w: number; h: number; vw: number; vh: number;
  core?: { x: number; y: number; r: number } | null; nodes?: Array<{ x: number; y: number }>;
}): { left: number; top: number } {
  const g = 18;
  const cands = [
    [o.ax + g, o.ay + 12], [o.ax - o.w - g, o.ay + 12], [o.ax + g, o.ay - o.h - 12], [o.ax - o.w - g, o.ay - o.h - 12],
  ];
  let best = { left: 12, top: 12 }, bestCost = Infinity;
  cands.forEach(([x, y], i) => {
    const left = Math.max(12, Math.min(o.vw - o.w - 12, x));
    const top = Math.max(12, Math.min(o.vh - o.h - 12, y));
    let cost = i * 0.5 + (Math.abs(left - x) + Math.abs(top - y)) * 0.05;
    const inside = (px: number, py: number, r: number) => px + r > left && px - r < left + o.w && py + r > top && py - r < top + o.h;
    if (inside(o.ax, o.ay, 8)) cost += 1000;
    if (o.core && inside(o.core.x, o.core.y, o.core.r)) cost += 500;
    for (const n of o.nodes || []) if (inside(n.x, n.y, 0)) cost += 1;
    if (cost < bestCost) { bestCost = cost; best = { left, top }; }
  });
  return best;
}

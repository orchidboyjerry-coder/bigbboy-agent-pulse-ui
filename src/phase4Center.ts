/**
 * Phase 4 — Unified operations center: merges Phase 1 vault-health findings and write conflicts,
 * Phase 2 blocked / awaiting-decision avatars, and Phase 3 radar warnings into one severity-sorted
 * alert list with acknowledge / snooze, plus a cross-phase overview. Pure logic, no DOM, no Node.
 */

export type P4Severity = "alert" | "warn" | "info";
export type P4Source = "health" | "conflict" | "blocked" | "radar" | "platform" | "gotcha" | "duplicate";

export interface P4Alert {
  key: string;
  source: P4Source;
  severity: P4Severity;
  /** Subject: note path, avatar name, port label, resource name. */
  subject: string;
  /** Machine code for localization (check id, radar metric, platform kind). */
  code: string;
  detail: string;
  ts: number;
}

export interface Phase4SettingsLike {
  phase4Enabled?: boolean;
  phase4AlertCenter?: boolean;
  phase4IncludeHealth?: boolean;
  phase4IncludeConflicts?: boolean;
  phase4IncludeBlocked?: boolean;
  phase4IncludeRadar?: boolean;
  phase4IncludePlatform?: boolean;
  phase4SnoozeMin?: number;
  phase4Overview?: boolean;
  phase4IncludeGotcha?: boolean;
  phase4IncludeSimilar?: boolean;
}

export const PHASE4_SOURCE_KEYS: Array<keyof Phase4SettingsLike> = [
  "phase4IncludeHealth", "phase4IncludeConflicts", "phase4IncludeBlocked", "phase4IncludeRadar", "phase4IncludePlatform",
];

export function phase4On(s: Phase4SettingsLike, key: keyof Phase4SettingsLike): boolean {
  if (s.phase4Enabled === false) return false;
  return s[key] !== false;
}

const SEV_RANK: Record<P4Severity, number> = { alert: 0, warn: 1, info: 2 };

export interface P4Inputs {
  health?: Iterable<[string, Array<{ check: string; rule?: string; severity: "warn" | "alert"; detail?: string }>]>;
  conflicts?: Array<{ path: string; actors: Array<{ name: string }>; lastTs: number }>;
  sessions?: Iterable<[string, { state?: string; isStalled?: boolean; isError?: boolean; statusText?: string; processLabel?: string; bot?: { name?: string }; updatedAt?: number }]>;
  radar?: {
    available: boolean;
    ports: Array<{ label: string; up: boolean | null }>;
    git: { dirty: number } | null;
    tests: { fail: number | null; buildOk: boolean | null; passRate: number | null } | null;
    resourceVerdict: { cpu: string; mem: string; disk: string };
    resources: { cpuPct: number | null; memPct: number | null; diskFreePct: number | null };
    hotChanges: Array<{ path: string; ts: number }>;
  } | null;
  platform?: Array<{ id: string; kind: string; name: string; status: string; detail: string }>;
  isBlocked?: (e: { state?: string; status_text?: string; process_label?: string }) => boolean;
  gotchas?: Array<{ signature: string; label: string; notes: string[]; occurrences: number }>;
  similar?: Array<{ a: string; b: string; score: number }>;
}

export function collectAlerts(inp: P4Inputs, s: Phase4SettingsLike, now = Date.now()): P4Alert[] {
  const out: P4Alert[] = [];
  if (s.phase4Enabled === false || s.phase4AlertCenter === false) return out;
  if (phase4On(s, "phase4IncludeHealth") && inp.health) {
    for (const [path, fs] of inp.health) {
      for (const f of fs) {
        out.push({ key: "health:" + path + ":" + f.check + ":" + (f.rule || ""), source: "health", severity: f.severity, subject: path, code: f.check, detail: f.rule || f.detail || "", ts: now });
      }
    }
  }
  if (phase4On(s, "phase4IncludeConflicts") && inp.conflicts) {
    for (const c of inp.conflicts) {
      out.push({ key: "conflict:" + c.path, source: "conflict", severity: "alert", subject: c.path, code: "conflict", detail: c.actors.map((a) => a.name).join(" / "), ts: c.lastTs });
    }
  }
  if (phase4On(s, "phase4IncludeBlocked") && inp.sessions) {
    for (const [id, sess] of inp.sessions) {
      const blocked = sess.state === "waiting" || Boolean(sess.isStalled) || Boolean(inp.isBlocked && inp.isBlocked({ state: sess.state, status_text: sess.statusText, process_label: sess.processLabel }));
      const name = sess.bot?.name || id;
      if (sess.isError) out.push({ key: "blocked:" + id + ":error", source: "blocked", severity: "alert", subject: name, code: "error", detail: sess.statusText || "", ts: sess.updatedAt || now });
      else if (blocked) out.push({ key: "blocked:" + id, source: "blocked", severity: "warn", subject: name, code: "blocked", detail: sess.statusText || sess.processLabel || "", ts: sess.updatedAt || now });
    }
  }
  const r = inp.radar;
  if (phase4On(s, "phase4IncludeRadar") && r && r.available) {
    for (const p of r.ports) if (p.up === false) out.push({ key: "radar:port:" + p.label, source: "radar", severity: "warn", subject: p.label, code: "portDown", detail: "", ts: now });
    if (r.tests && ((r.tests.fail ?? 0) > 0 || r.tests.buildOk === false)) {
      out.push({ key: "radar:tests", source: "radar", severity: "alert", subject: "tests", code: r.tests.buildOk === false ? "buildFailed" : "testsFailed", detail: r.tests.passRate !== null ? r.tests.passRate + "%" : "", ts: now });
    }
    const rv = r.resourceVerdict;
    if (rv.disk === "alert" || rv.disk === "warn") out.push({ key: "radar:disk", source: "radar", severity: rv.disk, subject: "disk", code: "diskLow", detail: r.resources.diskFreePct !== null ? r.resources.diskFreePct + "%" : "", ts: now });
    if (rv.cpu === "warn") out.push({ key: "radar:cpu", source: "radar", severity: "warn", subject: "cpu", code: "cpuHigh", detail: r.resources.cpuPct !== null ? r.resources.cpuPct + "%" : "", ts: now });
    if (rv.mem === "warn") out.push({ key: "radar:mem", source: "radar", severity: "warn", subject: "mem", code: "memHigh", detail: r.resources.memPct !== null ? r.resources.memPct + "%" : "", ts: now });
  }
  if (phase4On(s, "phase4IncludePlatform") && inp.platform) {
    for (const a of inp.platform) {
      if (a.status === "alert") out.push({ key: "platform:" + a.id, source: "platform", severity: a.kind === "process" ? "warn" : "alert", subject: a.name, code: a.kind, detail: a.detail, ts: now });
    }
  }
  if (phase4On(s, "phase4IncludeGotcha") && inp.gotchas) {
    for (const g of inp.gotchas) {
      out.push({ key: "gotcha:" + g.signature, source: "gotcha", severity: g.notes.length >= 3 ? "warn" : "info", subject: g.notes[0] || g.label, code: "gotcha", detail: g.label + " \u00d7" + g.notes.length, ts: now });
    }
  }
  if (phase4On(s, "phase4IncludeSimilar") && inp.similar) {
    for (const m of inp.similar) {
      if (m.score < 0.85) continue;
      out.push({ key: "duplicate:" + m.a + "|" + m.b, source: "duplicate", severity: "info", subject: m.a, code: "duplicate", detail: (m.b.split("/").pop() || m.b) + " " + Math.round(m.score * 100) + "%", ts: now });
    }
  }
  return sortAlerts(dedupe(out));
}

function dedupe(list: P4Alert[]): P4Alert[] {
  const seen = new Set<string>();
  return list.filter((a) => (seen.has(a.key) ? false : (seen.add(a.key), true)));
}

export function sortAlerts(list: P4Alert[]): P4Alert[] {
  return list.slice().sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity] || b.ts - a.ts || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/** In-memory acknowledge / snooze state (never persisted, never written to disk). */
export class P4AckStore {
  private acked = new Set<string>();
  private snoozed = new Map<string, number>();

  public acknowledge(key: string): void { this.acked.add(key); }
  public snooze(key: string, minutes: number, now = Date.now()): void {
    const m = Number.isFinite(minutes) && minutes > 0 ? minutes : 30;
    this.snoozed.set(key, now + m * 60000);
  }
  public reset(): void { this.acked.clear(); this.snoozed.clear(); }

  public visible(list: P4Alert[], now = Date.now()): P4Alert[] {
    return list.filter((a) => {
      if (this.acked.has(a.key)) return false;
      const until = this.snoozed.get(a.key);
      return !(until !== undefined && until > now);
    });
  }

  /** Drop acks for alerts that no longer exist, so a recurring problem re-alerts. */
  public prune(current: P4Alert[], now = Date.now()): void {
    const keys = new Set(current.map((a) => a.key));
    for (const k of [...this.acked]) if (!keys.has(k)) this.acked.delete(k);
    for (const [k, until] of [...this.snoozed]) if (until <= now || !keys.has(k)) this.snoozed.delete(k);
  }

  public hiddenCount(list: P4Alert[], now = Date.now()): number {
    return list.length - this.visible(list, now).length;
  }
}

export interface P4Counts { alert: number; warn: number; info: number; total: number }
export function countBySeverity(list: P4Alert[]): P4Counts {
  const c: P4Counts = { alert: 0, warn: 0, info: 0, total: list.length };
  for (const a of list) c[a.severity]++;
  return c;
}

export function worstP4(list: P4Alert[]): P4Severity | "ok" {
  if (list.some((a) => a.severity === "alert")) return "alert";
  if (list.some((a) => a.severity === "warn")) return "warn";
  if (list.length) return "info";
  return "ok";
}

export interface P4Overview {
  healthNotes: number;
  conflicts: number;
  activeSessions: number;
  blocked: number;
  portsUp: number;
  portsTotal: number;
  gitDirty: number | null;
  passRate: number | null;
  diskFreePct: number | null;
  platformOnline: number;
  platformTotal: number;
  gotchaClusters: number;
  similarPairs: number;
}

export function buildOverview(inp: P4Inputs): P4Overview {
  let healthNotes = 0;
  if (inp.health) for (const [, fs] of inp.health) if (fs.length) healthNotes++;
  let active = 0, blocked = 0;
  if (inp.sessions) for (const [, s] of inp.sessions) {
    active++;
    if (s.state === "waiting" || s.isStalled || s.isError) blocked++;
  }
  const r = inp.radar;
  const ports = r && r.available ? r.ports : [];
  const plat = inp.platform || [];
  return {
    healthNotes,
    conflicts: inp.conflicts ? inp.conflicts.length : 0,
    activeSessions: active,
    blocked,
    portsUp: ports.filter((p) => p.up === true).length,
    portsTotal: ports.length,
    gitDirty: r && r.git ? r.git.dirty : null,
    passRate: r && r.tests ? r.tests.passRate : null,
    diskFreePct: r && r.available ? r.resources.diskFreePct : null,
    platformOnline: plat.filter((a) => a.status === "active").length,
    platformTotal: plat.length,
    gotchaClusters: inp.gotchas ? inp.gotchas.length : 0,
    similarPairs: inp.similar ? inp.similar.length : 0,
  };
}

/** Plain-text summary for the clipboard (labels supplied already localized). */
export function formatAlertSummary(list: P4Alert[], label: (a: P4Alert) => string, header: string): string {
  const lines = [header];
  for (const a of list) lines.push("- [" + a.severity + "] " + label(a) + (a.detail ? " — " + a.detail : ""));
  return lines.join("\n");
}

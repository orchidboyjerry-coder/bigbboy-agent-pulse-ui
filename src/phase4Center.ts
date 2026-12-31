import { floats, kernel, ranked, plan } from "./pulseKernel";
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

// Each row contains only raw status or counters. User-facing text, filenames,
// locale selection and any legacy isBlocked callback stay in the host.
export function collectAlerts(inp: P4Inputs, s: Phase4SettingsLike, now = Date.now()): P4Alert[] {
  if (s.phase4Enabled === false || s.phase4AlertCenter === false) return [];
  const cases: unknown[][] = [], labels: (Omit<P4Alert,"severity"> & {errorText?:string})[] = [];
  const add = (facts:unknown[], key:string, source:P4Source, subject:string, code:string, detail:string, ts=now) => {
    cases.push(facts); labels.push({key,source,subject,code,detail,ts});
  };
  if (phase4On(s,"phase4IncludeHealth") && inp.health) {
    for (const [path, issues] of inp.health) for (const f of issues)
      add(["health",f.severity],"health:"+path+":"+f.check+":"+(f.rule||""),"health",path,f.check,f.rule||f.detail||"");
  }
  if (phase4On(s,"phase4IncludeConflicts")) for (const c of inp.conflicts || [])
    add(["conflict"],"conflict:"+c.path,"conflict",c.path,"conflict",c.actors.map(a=>a.name).join(" / "),c.lastTs);
  if (phase4On(s,"phase4IncludeBlocked") && inp.sessions) {
    for (const [id,v] of inp.sessions) {
      const external=inp.isBlocked?.({state:v.state,status_text:v.statusText,process_label:v.processLabel});
      add(["session",v.state,!!v.isError,!!v.isStalled,!!external],"blocked:"+id,"blocked",v.bot?.name||id,"blocked",v.statusText||v.processLabel||"",v.updatedAt||now);
      labels[labels.length-1].errorText=v.statusText;
    }
  }
  const r=inp.radar;
  if (phase4On(s,"phase4IncludeRadar") && r?.available) {
    for (const port of r.ports) add(["port",port.up],"radar:port:"+port.label,"radar",port.label,"portDown","");
    const percent=(n:number|null)=> n===null ? "" : n+"%";
    if (r.tests) add(["tests",r.tests.buildOk,r.tests.fail],"radar:tests","radar","tests","",percent(r.tests.passRate));
    add(["disk",r.resourceVerdict.disk],"radar:disk","radar","disk","diskLow",percent(r.resources.diskFreePct));
    add(["resource",r.resourceVerdict.cpu],"radar:cpu","radar","cpu","cpuHigh",percent(r.resources.cpuPct));
    add(["resource",r.resourceVerdict.mem],"radar:mem","radar","mem","memHigh",percent(r.resources.memPct));
  }
  if (phase4On(s,"phase4IncludePlatform")) for (const agent of inp.platform || [])
    add(["platform",agent.status,agent.kind],"platform:"+agent.id,"platform",agent.name,agent.kind,agent.detail);
  if (phase4On(s,"phase4IncludeGotcha")) for (const g of inp.gotchas || [])
    add(["gotcha",g.notes.length],"gotcha:"+g.signature,"gotcha",g.notes[0]||g.label,"gotcha",g.label+" ×"+g.notes.length);
  if (phase4On(s,"phase4IncludeSimilar")) for (const p of inp.similar || [])
    add(["similar",p.score],"duplicate:"+p.a+"|"+p.b,"duplicate",p.a,"duplicate",(p.b.split("/").pop()||p.b)+" "+Math.round(p.score*100)+"%");
  if (!cases.length) return [];
  const selected=plan<[number,P4Severity,string][]>("alerts",cases);
  const alerts=selected.map(([i,severity,code]) => {
    const row=labels[i];
    const error=code==="error";
    return {key:row.key+(error ? ":error" : ""), source:row.source, severity, subject:row.subject,
      code:code||row.code, detail:error ? row.errorText||"" : row.detail, ts:row.ts};
  });
  return ranked(alerts, a=>a.key, a=>a.ts, a=>SEV_RANK[a.severity], true);
}

export function sortAlerts(list: P4Alert[]): P4Alert[] {
  return ranked(list, a => a.key, a => a.ts, a => SEV_RANK[a.severity]);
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
    const v = floats(list.length);
    for (let i = 0; i < list.length; i++) {
      const k = list[i].key;
      v[i] = this.acked.has(k) ? Infinity : this.snoozed.get(k) ?? -Infinity;
    }
    const n = kernel().admitted(list.length, now, 0, 0);
    return Array.from({ length: n }, (_, i) => list[v[i]]);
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

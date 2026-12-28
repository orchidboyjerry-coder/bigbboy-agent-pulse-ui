/**
 * Phase 2 — Cross-platform avatar ecosystem, grouped avatar bar, workflow beam semantics,
 * dispatch/handoff arcs, blocked badges and load rings. Pure logic, no DOM, no Node imports.
 */

export type ActorSource =
  | "team"
  | "chatgpt"
  | "claude"
  | "gemini"
  | "ollama"
  | "codex"
  | "localAgent"
  | "mcp"
  | "routine"
  | "domain"
  | "human"
  | "self"
  | "device"
  | "github"
  | "host"
  | "process"
  | "channel";

export const ACTOR_SOURCES: ActorSource[] = [
  "team", "chatgpt", "claude", "gemini", "ollama", "codex", "localAgent", "mcp", "routine", "domain", "human", "self", "device", "github", "host", "process", "channel",
];

export type AvatarGroup = "aiTeam" | "localTools" | "external" | "devices";
export const AVATAR_GROUPS: AvatarGroup[] = ["aiTeam", "localTools", "external", "devices"];

export interface ActorLike {
  id: string;
  name?: string;
  duty?: string;
  source?: string;
  toolName?: string;
}

const SOURCE_RULES: Array<[ActorSource, RegExp]> = [
  ["self", /(^|[\s:_-])(self|me|jerry|focus|human-focus)($|[\s:_-])/i],
  ["human", /(^|[\s:_-])(human|person|collaborator|teammate|user)($|[\s:_-])/i],
  ["routine", /(cron|routine|schedul|timer|\u4f8b\u7a0b|\u5b9a\u65f6)/i],
  ["mcp", /(^|[\s:_-])mcp($|[\s:_-])/i],
  ["ollama", /ollama/i],
  ["chatgpt", /(chatgpt|openai|gpt-?\d|\bgpt\b)/i],
  ["claude", /claude/i],
  ["gemini", /gemini/i],
  ["codex", /codex/i],
  ["localAgent", /(cursor|windsurf|aider|opencode|copilot)/i],
  ["domain", /(^|[\s:_-])(domain|folder|directory|vault)($|[\s:_-])/i],
  ["device", /(device|host|machine|server|docker|github)/i],
];

export function classifyActorSource(a: ActorLike): ActorSource {
  const pid = String(a.id || "");
  if (pid.startsWith("github:")) return "github";
  if (pid.startsWith("host:")) return "host";
  if (pid.startsWith("process:")) return "process";
  if (pid.startsWith("channel:")) return "channel";
  const explicit = String(a.source || "").trim();
  if (explicit && (ACTOR_SOURCES as string[]).includes(explicit)) return explicit as ActorSource;
  const hay = `${a.id || ""} ${a.name || ""} ${a.duty || ""} ${a.toolName || ""}`;
  for (const [src, re] of SOURCE_RULES) if (re.test(hay)) return src;
  return "team";
}

export function groupOfSource(s: ActorSource): AvatarGroup {
  if (s === "codex" || s === "localAgent" || s === "mcp" || s === "ollama") return "localTools";
  if (s === "routine" || s === "human" || s === "github" || s === "channel") return "external";
  if (s === "domain" || s === "device" || s === "host") return "devices";
  if (s === "process") return "localTools";
  return "aiTeam";
}

export type Phase2Preset = "minimal" | "standard" | "full";

export interface Phase2SettingsLike {
  phase2Preset?: string;
  phase2Sources?: Partial<Record<string, boolean>>;
  phase2GroupedBar?: boolean;
  phase2WorkflowBeams?: boolean;
  phase2BeamAggregation?: boolean;
  phase2DispatchArcs?: boolean;
  phase2BlockedBadge?: boolean;
  phase2LoadRing?: boolean;
}

export interface Phase2Flags {
  groupedBar: boolean;
  workflowBeams: boolean;
  beamAggregation: boolean;
  dispatchArcs: boolean;
  blockedBadge: boolean;
  loadRing: boolean;
}

export const PHASE2_FLAG_KEYS: Array<keyof Phase2Flags> = ["groupedBar", "workflowBeams", "beamAggregation", "dispatchArcs", "blockedBadge", "loadRing"];

export function presetSources(p: Phase2Preset): Record<ActorSource, boolean> {
  const out = {} as Record<ActorSource, boolean>;
  for (const s of ACTOR_SOURCES) {
    if (p === "full") out[s] = true;
    else if (p === "minimal") out[s] = s === "team" || s === "codex" || s === "self";
    else out[s] = s !== "device";
  }
  return out;
}

export function effectiveSources(s: Phase2SettingsLike): Record<ActorSource, boolean> {
  const p: Phase2Preset = s.phase2Preset === "minimal" || s.phase2Preset === "full" ? s.phase2Preset : "standard";
  const out = presetSources(p);
  for (const k of ACTOR_SOURCES) {
    const v = s.phase2Sources?.[k];
    if (typeof v === "boolean") out[k] = v;
  }
  return out;
}

export function effectiveFlags(s: Phase2SettingsLike): Phase2Flags {
  const minimal = s.phase2Preset === "minimal";
  const pick = (v: boolean | undefined, def: boolean) => (typeof v === "boolean" ? v : def);
  return {
    groupedBar: pick(s.phase2GroupedBar, true),
    workflowBeams: pick(s.phase2WorkflowBeams, !minimal),
    beamAggregation: pick(s.phase2BeamAggregation, true),
    dispatchArcs: pick(s.phase2DispatchArcs, !minimal),
    blockedBadge: pick(s.phase2BlockedBadge, true),
    loadRing: pick(s.phase2LoadRing, !minimal),
  };
}

export function sourceVisible(a: ActorLike, s: Phase2SettingsLike): boolean {
  return effectiveSources(s)[classifyActorSource(a)] !== false;
}

export type ActorStatus = "active" | "alert" | "blocked" | "dormant";

export interface GroupLayoutItem {
  id: string;
  source: ActorSource;
  status: ActorStatus;
}

export interface GroupLayout {
  group: AvatarGroup;
  items: GroupLayoutItem[];
  visible: GroupLayoutItem[];
  collapsedCount: number;
  hasAlert: boolean;
}

/** Group actors; dormant ones are collapsed unless the group is expanded or grouping is off. */
export function layoutGroups(
  items: GroupLayoutItem[],
  expanded: Partial<Record<AvatarGroup, boolean>>,
  groupingOn: boolean
): GroupLayout[] {
  const out: GroupLayout[] = [];
  for (const g of AVATAR_GROUPS) {
    const list = items.filter((i) => groupOfSource(i.source) === g);
    if (list.length === 0) continue;
    const rank = (s: ActorStatus) => (s === "alert" || s === "blocked" ? 0 : s === "active" ? 1 : 2);
    list.sort((a, b) => rank(a.status) - rank(b.status));
    const showAll = !groupingOn || expanded[g] === true;
    const visible = showAll ? list : list.filter((i) => i.status !== "dormant");
    out.push({
      group: g,
      items: list,
      visible,
      collapsedCount: list.length - visible.length,
      hasAlert: list.some((i) => i.status === "alert" || i.status === "blocked"),
    });
  }
  return out;
}

export type WorkflowPhase = "research" | "draft" | "archive" | "reviewReturn" | "other";

export interface WorkflowInput {
  state?: string;
  stage?: string;
  direction?: string;
  processLabel?: string;
  action?: string;
  statusText?: string;
}

export function classifyWorkflowPhase(e: WorkflowInput): WorkflowPhase {
  const hay = `${e.stage || ""} ${e.processLabel || ""} ${e.action || ""} ${e.statusText || ""}`.toLowerCase();
  const st = String(e.state || "").toLowerCase();
  if (/(review[-_ ]?return|reject|returned|changes[-_ ]requested|\u6253\u56de|\u9000\u56de|\u9a73\u56de|\u590d\u6838\u6253\u56de)/.test(hay) || st === "rejected") return "reviewReturn";
  if (/(archive|archiv|\u5f52\u6863|snapshot saved|meditate)/.test(hay)) return "archive";
  if (/(research|verify|verification|investigat|audit|\u67e5\u8bc1|\u8c03\u7814|\u6838\u5b9e|\u9a8c\u8bc1|fact[-_ ]check)/.test(hay)) return "research";
  if (/(draft|\u8d77\u8349|\u64b0\u5199|writing draft)/.test(hay)) return "draft";
  if (String(e.direction || "").toLowerCase() === "write" || st === "writing") return "draft";
  if (st === "reading" || st === "thinking") return "research";
  return "other";
}

export const WORKFLOW_STYLE: Record<WorkflowPhase, { color: string; rgb: string; dash: number[] }> = {
  research: { color: "#0891b2", rgb: "8, 145, 178", dash: [2, 4] },
  draft: { color: "#059669", rgb: "5, 150, 105", dash: [] },
  archive: { color: "#64748b", rgb: "100, 116, 139", dash: [8, 3] },
  reviewReturn: { color: "#e11d48", rgb: "225, 29, 72", dash: [6, 3, 2, 3] },
  other: { color: "#0284c7", rgb: "2, 132, 199", dash: [] },
};

export interface BeamEvent {
  botId: string;
  nodeId: string;
  phase: WorkflowPhase;
  ts: number;
}

export interface AggregatedBeam {
  botId: string;
  nodeId: string;
  phase: WorkflowPhase;
  count: number;
  phases: Partial<Record<WorkflowPhase, number>>;
  lastTs: number;
}

const PHASE_PRIORITY: WorkflowPhase[] = ["reviewReturn", "draft", "archive", "research", "other"];

/** Merge concurrent beams with the same bot+node into one bundle (anti-congestion). */
export function aggregateBeams(events: BeamEvent[], windowMs = 4000, now = Date.now()): AggregatedBeam[] {
  const map = new Map<string, AggregatedBeam>();
  for (const e of events) {
    if (now - e.ts > windowMs) continue;
    const key = e.botId + "\u0000" + e.nodeId;
    let agg = map.get(key);
    if (!agg) {
      agg = { botId: e.botId, nodeId: e.nodeId, phase: e.phase, count: 0, phases: {}, lastTs: 0 };
      map.set(key, agg);
    }
    agg.count++;
    agg.phases[e.phase] = (agg.phases[e.phase] || 0) + 1;
    agg.lastTs = Math.max(agg.lastTs, e.ts);
  }
  for (const agg of map.values()) {
    agg.phase = PHASE_PRIORITY.find((p) => (agg.phases[p] || 0) > 0) || "other";
  }
  return [...map.values()];
}

export interface DispatchArc {
  from: string;
  to: string;
  kind: "dispatch" | "handoff";
  ts: number;
}

export function detectDispatchArc(e: {
  bot_id?: string;
  handoff_to?: string;
  parent_bot_id?: string;
  action?: string;
  stage?: string;
  process_label?: string;
}, ts = Date.now()): DispatchArc | null {
  const from = String(e.bot_id || "").trim();
  if (!from) return null;
  const hay = `${e.action || ""} ${e.stage || ""} ${e.process_label || ""}`.toLowerCase();
  const dispatch = /(dispatch|assign|\u6d3e\u5355|\u59d4\u6d3e|\u5206\u6d3e)/.test(hay);
  const to = String(e.handoff_to || "").trim();
  if (to && to !== from) return { from, to, kind: dispatch ? "dispatch" : "handoff", ts };
  const parent = String(e.parent_bot_id || "").trim();
  if (parent && parent !== from) return { from: parent, to: from, kind: dispatch ? "dispatch" : "handoff", ts };
  return null;
}

export function isBlockedOrAwaiting(e: { state?: string; status?: string; stage?: string; status_text?: string; process_label?: string }): boolean {
  const st = String(e.state || e.status || "").toLowerCase();
  if (st === "waiting" || st === "blocked" || st === "approval") return true;
  const hay = `${e.stage || ""} ${e.status_text || ""} ${e.process_label || ""}`.toLowerCase();
  return /(blocked|awaiting|waiting[-_ ]?(for)?[-_ ]?(decision|approval|jerry)|needs[-_ ]decision|\u963b\u585e|\u5f85\u62cd\u677f|\u7b49\u5f85\u6279\u51c6|\u5f85\u51b3)/.test(hay);
}

/** 0..1 load ratio for the outer ring. Quota wins when provided, else concurrent targets vs capacity. */
export function computeLoadRatio(opts: { activeTargets: number; capacity?: number; quotaUsed?: number; quotaLimit?: number }): number {
  if (opts.quotaLimit && opts.quotaLimit > 0 && typeof opts.quotaUsed === "number") {
    return Math.max(0, Math.min(1, opts.quotaUsed / opts.quotaLimit));
  }
  const cap = Math.max(1, opts.capacity ?? 6);
  return Math.max(0, Math.min(1, (opts.activeTargets || 0) / cap));
}

export function loadRingColor(ratio: number): string {
  if (ratio >= 0.85) return "#e11d48";
  if (ratio >= 0.6) return "#f59e0b";
  return "#0891b2";
}

// ---- Phase 2 event tracker (pure, no DOM) ----

export interface Phase2BeamRecord extends BeamEvent {
  label: string;
}

export interface Phase2ArcRecord extends DispatchArc {
  label: string;
}

export class Phase2Tracker {
  private beams: Phase2BeamRecord[] = [];
  private arcs: Phase2ArcRecord[] = [];
  public readonly windowMs: number;
  public readonly arcMs: number;

  constructor(windowMs = 6000, arcMs = 5000) {
    this.windowMs = windowMs;
    this.arcMs = arcMs;
  }

  public recordBeam(botId: string, nodeId: string, phase: WorkflowPhase, label: string, ts = Date.now()): void {
    if (!botId || !nodeId) return;
    this.beams.push({ botId, nodeId, phase, label, ts });
    if (this.beams.length > 200) this.beams.splice(0, this.beams.length - 200);
  }

  public recordArc(arc: DispatchArc | null, label: string): void {
    if (!arc) return;
    this.arcs.push({ ...arc, label });
    if (this.arcs.length > 32) this.arcs.shift();
  }

  public recentBeams(now = Date.now()): Phase2BeamRecord[] {
    this.beams = this.beams.filter((b) => now - b.ts <= this.windowMs);
    return this.beams.slice();
  }

  public activeArcs(now = Date.now()): Phase2ArcRecord[] {
    this.arcs = this.arcs.filter((a) => now - a.ts <= this.arcMs);
    return this.arcs.slice();
  }

  /** Latest workflow phase recorded for a bot within the window. */
  public latestPhaseFor(botId: string, now = Date.now()): WorkflowPhase | null {
    let best: Phase2BeamRecord | null = null;
    for (const b of this.beams) {
      if (b.botId !== botId || now - b.ts > this.windowMs) continue;
      if (!best || b.ts >= best.ts) best = b;
    }
    return best ? best.phase : null;
  }

  public hasLive(now = Date.now()): boolean {
    return this.recentBeams(now).length > 0 || this.activeArcs(now).length > 0;
  }

  public clear(): void {
    this.beams = [];
    this.arcs = [];
  }
}

/** Details for one aggregated bundle: labels of the merged events, newest first. */
export function bundleDetails(beams: Phase2BeamRecord[], botId: string, nodeId: string): Array<{ label: string; phase: WorkflowPhase; ts: number }> {
  return beams
    .filter((b) => b.botId === botId && b.nodeId === nodeId)
    .sort((a, b) => b.ts - a.ts)
    .map((b) => ({ label: b.label, phase: b.phase, ts: b.ts }));
}

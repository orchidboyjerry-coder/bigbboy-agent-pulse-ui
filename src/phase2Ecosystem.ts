import { kernel, words, floats, putText, eraseText } from "./pulseKernel";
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

const classes = new WeakMap<ActorLike, { id: string; name?: string; duty?: string; source?: string; tool?: string; result: ActorSource }>();
export function classifyActorSource(a: ActorLike): ActorSource {
  const cached = classes.get(a);
  if (cached && cached.id === a.id && cached.duty === a.duty && cached.name === a.name && cached.source === a.source && cached.tool === a.toolName) return cached.result;
  const id = String(a.id || ""), fields = [id, a.name || "", a.duty || "", a.toolName || ""].join(" ");
  const explicit = ACTOR_SOURCES.indexOf(String(a.source || "").trim() as ActorSource);
  putText(fields);
  try {
    const result = ACTOR_SOURCES[kernel().actor_source(id.length, fields.length, explicit)];
    classes.set(a, { id: a.id, name: a.name, duty: a.duty, source: a.source, tool: a.toolName, result });
    return result;
  } finally { eraseText(fields.length); }
}

export function groupOfSource(source: ActorSource): AvatarGroup {
  return AVATAR_GROUPS[kernel().actor_group(ACTOR_SOURCES.indexOf(source))];
}
const statuses: ActorStatus[] = ["alert", "blocked", "active", "dormant"];
export function actorStatus(live: boolean, error: boolean, blocked: boolean, stalled: boolean, patrol: boolean): ActorStatus {
  return statuses[kernel().actor_status(+live, +error, +blocked, +stalled, +patrol)];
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

function settingsMask<T extends string>(keys: T[], preset: string | undefined, values: Partial<Record<string, boolean>> | undefined, features: boolean) {
  let mask = 0, on = 0;
  if (values) for (let i = 0; i < keys.length; i++) {
    const value = values[keys[i]];
    if (typeof value === "boolean") { mask |= 1 << i; if (value) on |= 1 << i; }
  }
  const flags = kernel().actor_flags(preset === "minimal" ? 0 : preset === "full" ? 2 : 1, mask, on, +features);
  const result = {} as Record<T, boolean>;
  for (let i = 0; i < keys.length; i++)result[keys[i]] = !!(flags & (1 << i));
  return result;
}
export function presetSources(p: Phase2Preset) { return settingsMask(ACTOR_SOURCES, p, undefined, false); }
export function effectiveSources(s: Phase2SettingsLike) { return settingsMask(ACTOR_SOURCES, s.phase2Preset, s.phase2Sources, false); }
export function effectiveFlags(s: Phase2SettingsLike): Phase2Flags {
  return settingsMask(PHASE2_FLAG_KEYS, s.phase2Preset, {
    groupedBar: s.phase2GroupedBar, workflowBeams: s.phase2WorkflowBeams, beamAggregation: s.phase2BeamAggregation,
    dispatchArcs: s.phase2DispatchArcs, blockedBadge: s.phase2BlockedBadge, loadRing: s.phase2LoadRing,
  }, true);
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
  const v = words(16 + items.length);
  for (let i = 0; i < items.length; i++)v[i] = ACTOR_SOURCES.indexOf(items[i].source) * 4 + statuses.indexOf(items[i].status);
  const expandedMask = AVATAR_GROUPS.reduce((a, k, i) => expanded[k] ? a | (1 << i) : a, 0);
  const count = kernel().actor_layout(items.length, groupingOn ? expandedMask : 15);
  const r = words(16 + items.length), out: GroupLayout[] = [];
  let cursor = 16;
  for (let i = 0; i < count; i++) {
    const k = i * 4;
    const group = AVATAR_GROUPS[r[k]], list = Array.from({ length: r[k + 1] }, () => items[r[cursor++]]);
    const visible = list.slice(0, r[k + 2]);
    out.push({ group, items: list, visible, collapsedCount: list.length - visible.length, hasAlert: !!r[k + 3] });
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
  putText(hay);
  try {    return PHASE_PRIORITY[kernel().workflow(hay.length, +(st === "rejected"),
      +(String(e.direction || "").toLowerCase() === "write" || st === "writing"), +(st === "reading" || st === "thinking"))];  }
  finally { eraseText(hay.length); }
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
  if (!events.length) return [];
  const size = events.length * 9;
  const v = floats(size), ids = new Map<string, number>();
  for (let i = 0; i < events.length; i++) {
    const e = events[i], key = e.botId + "\0" + e.nodeId;
    if (!ids.has(key)) ids.set(key, ids.size);
    v[i * 3] = ids.get(key)!; v[i * 3 + 1] = PHASE_PRIORITY.indexOf(e.phase); v[i * 3 + 2] = e.ts;
  }
  const n = kernel().bundles(events.length, windowMs, now);
  const data = floats(size);
  return Array.from({ length: n }, (_, i) => {
    const j = i * 9, { botId, nodeId } = events[data[j]];
    const phases: AggregatedBeam["phases"] = {};
    for (let k = 0; k < 5; k++)if (data[j + 4 + k]) phases[PHASE_PRIORITY[k]] = data[j + 4 + k];
    return { botId, nodeId, count: data[j + 1], lastTs: data[j + 2], phase: PHASE_PRIORITY[data[j + 3]], phases };
  });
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
  const to = String(e.handoff_to || "").trim(), parent = String(e.parent_bot_id || "").trim();
  putText(hay);
  try {
    const code = kernel().arc(hay.length, +(!!to && to !== from), +(!!parent && parent !== from));
    if (!code) return null;
    return { from: code > 0 ? from : parent, to: code > 0 ? to : from, kind: Math.abs(code) === 2 ? "dispatch" : "handoff", ts };
  } finally { eraseText(hay.length); }
}

export function isBlockedOrAwaiting(e: { state?: string; status?: string; stage?: string; status_text?: string; process_label?: string }): boolean {
  const st = String(e.state || e.status || "").toLowerCase();
  if (st === "waiting" || st === "blocked" || st === "approval") return true;
  const hay = `${e.stage || ""} ${e.status_text || ""} ${e.process_label || ""}`.toLowerCase();
  return /(blocked|awaiting|waiting[-_ ]?(for)?[-_ ]?(decision|approval|jerry)|needs[-_ ]decision|\u963b\u585e|\u5f85\u62cd\u677f|\u7b49\u5f85\u6279\u51c6|\u5f85\u51b3)/.test(hay);
}

/** 0..1 load ratio for the outer ring. Quota wins when provided, else concurrent targets vs capacity. */
export function computeLoadRatio(opts: { activeTargets: number; capacity?: number; quotaUsed?: number; quotaLimit?: number }): number {
  return kernel().load_ratio(opts.activeTargets || 0, opts.capacity ?? 6, opts.quotaUsed ?? 0, opts.quotaLimit ?? 0, +(typeof opts.quotaUsed === "number"));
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

  // Frame readers need a snapshot, but the backing list can be reused.
  // Events may arrive out of order; keep their object identities for the overlay WeakSet.
  private prune<T extends { ts: number }>(rows: T[], now: number, lifetime: number): number {
    let kept = 0;
    for (let i = 0; i < rows.length; i++) {
      if (now - rows[i].ts <= lifetime) {
        if (kept !== i) rows[kept] = rows[i];
        kept++;
      }
    }
    if (kept !== rows.length) rows.length = kept;
    return kept;
  }

  public recentBeams(now = Date.now()): Phase2BeamRecord[] {
    this.prune(this.beams, now, this.windowMs);
    return this.beams.slice();
  }

  public activeArcs(now = Date.now()): Phase2ArcRecord[] {
    this.prune(this.arcs, now, this.arcMs);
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
    return this.prune(this.beams, now, this.windowMs) + this.prune(this.arcs, now, this.arcMs) > 0;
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

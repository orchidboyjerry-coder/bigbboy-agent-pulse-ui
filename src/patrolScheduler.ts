import { floats, words, kernel } from "./pulseKernel";
/**
 * Four-tier smart 5-node idle patrol scheduler (pure, read-only, deterministic).
 *
 * Tier 1  Hot change      : note created/edited since its last check (mtime newer than lastCheckedMtime,
 *                           or recently modified and not yet patrolled) or recently touched by a Bot.
 *                           Companions: its direct 1-hop wikilink neighbours.
 * Tier 2  Lesion / blind  : previously flagged error (before warn), then never-patrolled blind spots.
 *                           Companions: orphan/warn primaries prefer same-folder / same-tag notes,
 *                           otherwise 1-hop neighbours, then same folder.
 * Tier 3  Knowledge cluster: a hub/index note + its direct children, or notes of one folder.
 * Tier 4  Rotation        : oldest lastPatrolAt across the whole vault fills the batch / picks primary.
 */

export type PatrolHealth = "ok" | "warn" | "error" | "unknown";

export interface PatrolNodeState {
  lastPatrolAt: number;
  lastCheckedMtime: number;
  lastHealth: PatrolHealth;
}

export interface PatrolNodeInput {
  id: string;
  mtime: number;
  folder: string;
  tags?: string[];
  /** Last time a Bot read/wrote this note (0 if never). */
  botTouchedAt?: number;
}

export interface PatrolGraphInput {
  nodes: PatrolNodeInput[];
  /** Directed resolved wikilinks: source -> targets. */
  links: Map<string, string[]>;
  now: number;
  /** Window for "recently" modified / Bot-touched notes. */
  recentMs?: number;
  batchSize?: number;
}

export interface PatrolBatch {
  primary: string;
  nodes: string[];
  tier: 1 | 2 | 3 | 4;
  companions: { oneHop: string[]; folder: string[]; rotation: string[] };
}

export const PATROL_RECENT_MS = 30 * 60 * 1000;

export function folderOf(p: string): string {
  const i = p.lastIndexOf("/");
  return i < 0 ? "" : p.slice(0, i);
}

export function isHotChange(n: PatrolNodeInput, st: PatrolNodeState, now: number, recentMs: number): boolean {
  return !!kernel().hot(n.mtime, n.botTouchedAt || 0, st.lastPatrolAt, st.lastCheckedMtime, now, recentMs);
}
export function pickPatrolBatch(input: PatrolGraphInput, states: Map<string, PatrolNodeState>): PatrolBatch | null {
  const nodes = input.nodes;
  if (nodes.length === 0) return null;
  const index = new Map(nodes.map((v, i) => [v.id, i]));
  const rank = new Map([...index.keys()].sort().map((id, i) => [id, i]));
  let slots = nodes.length * 11;
  for (const targets of input.links.values()) slots += 2 * targets.length;
  for (const n of nodes) slots += n.tags?.length ?? 0;
  const data = floats(slots);
  let k = nodes.length * 11;
  for (const [src, targets] of input.links) {
    const a = index.get(src);
    if (a === undefined) continue;
    for (const dst of targets) {
      const b = index.get(dst);
      if (b !== undefined && a !== b) { data[k++] = a; data[k++] = b; }
    }
  }
  const edges = (k - nodes.length * 11) / 2, folders = new Map<string, number>(), tags = new Map<string, number>();
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i] as PatrolNodeInput & { x?: number; y?: number };
    const s = states.get(n.id), j = i * 11;
    if (!folders.has(n.folder)) folders.set(n.folder, folders.size);
    data[j] = n.mtime; data[j + 1] = n.botTouchedAt || 0;
    data[j + 2] = s?.lastPatrolAt ?? 0; data[j + 3] = s?.lastCheckedMtime ?? 0;
    data[j + 4] = s?.lastHealth === "error" ? 2 : s?.lastHealth === "warn" ? 1 : 0;
    data[j + 5] = folders.get(n.folder)!; data[j + 6] = rank.get(n.id)!;
    data[j + 7] = n.x ?? NaN; data[j + 8] = n.y ?? 0; data[j + 9] = k;
    for (const tag of n.tags ?? []) {
      if (!tags.has(tag)) tags.set(tag, tags.size);
      data[k++] = tags.get(tag)!;
    }
    data[j + 10] = k;
  }
  const size = Math.min(nodes.length, Math.ceil(input.batchSize ?? 5));
  const count = kernel().patrol(nodes.length, edges, input.now, input.recentMs ?? PATROL_RECENT_MS, Math.max(1, size));
  const v = floats(slots);
  const chosen: string[] = [], oneHop: string[] = [], folder: string[] = [], rotation: string[] = [];
  const buckets = [oneHop, folder, rotation];
  for (let i = 0; i < count; i++) {
    const id = nodes[v[2 * i + 1]].id;
    chosen.push(id);
    if (i) buckets[v[2 * i + 2] - 1].push(id);
  }
  return { primary: chosen[0], nodes: chosen, tier: v[0] as PatrolBatch["tier"], companions: { oneHop, folder, rotation } };
}

/** Record a completed read-only inspection for one node. */
export function recordPatrolResult(
  states: Map<string, PatrolNodeState>,
  id: string,
  at: number,
  mtime: number,
  health: PatrolHealth
): void {
  states.set(id, { lastPatrolAt: at, lastCheckedMtime: mtime, lastHealth: health });
}

export interface PatrolPoint {
  x: number;
  y: number;
  /** Rendered node radius in px (optional). */
  r?: number;
}

export interface PatrolStationInput {
  targets: PatrolPoint[];
  others: PatrolPoint[];
  eyeballRadius: number;
  viewport: { width: number; height: number };
  /** Section 21: follow lock lets stations sit outside the current viewport (camera follows). */
  unbounded?: boolean;
  /** Extra clearance beyond the eyeball radius for the inspected targets (default 56). */
  targetClearance?: number;
  /** Previous station offset from the target centroid (graph-anchored, so camera follow stays stable). */
  previous?: { x: number; y: number } | null;
}

export interface PatrolStation {
  x: number;
  y: number;
  targetMin: number;
  otherMin: number;
  required: number;
  satisfied: boolean;
  kept: boolean;
  /** Station offset from the target centroid; pass back as previous next frame. */
  ox: number;
  oy: number;
}

/**
 * Deterministic avoidance station for the idle eyeball while it inspects a batch of nodes.
 * Samples rings (1.15x-1.75x of the target envelope, plus clearance-based rings) at 24 angles,
 * keeps candidates inside the viewport safe margin (eyeballRadius + 32), and picks the spot that
 * never covers a target (distance >= eyeballRadius + clearance) while maximising the gap to
 * neighbouring nodes and staying close enough for short vessels.
 */
export function choosePatrolStation(input: PatrolStationInput): PatrolStation | null {
  const targets = input.targets.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (targets.length === 0) return null;
  const v = floats(Math.max(8, 3 * (targets.length + input.others.length)));
  let i = 0;
  for (const group of [targets, input.others]) for (const p of group) { v[i++] = p.x; v[i++] = p.y; v[i++] = p.r ?? 0; }
  kernel().patrol_station(targets.length, input.others.length, input.eyeballRadius, input.targetClearance ?? 56,
    input.viewport.width, input.viewport.height, +!!input.unbounded, input.previous?.x ?? NaN, input.previous?.y ?? NaN);
  return { x: v[0], y: v[1], targetMin: v[2], otherMin: v[3], required: v[4], satisfied: v[2] >= v[4], kept: !!v[5], ox: v[6], oy: v[7] };
}

export type PersistentMarkerKind = "warn" | "error";

/**
 * Persistent health marker rule: only nodes with a health problem keep a standing marker.
 * Fully healthy ("ok"/"green") and not-yet-checked ("unknown") nodes get none, so a node that
 * recovers from warn/error to ok loses its marker on the next render.
 */
export function persistentHealthMarker(status: string | null | undefined): PersistentMarkerKind | null {
  if (status === "warn" || status === "yellow") return "warn";
  if (status === "error" || status === "red") return "error";
  return null;
}

export interface PatrolCompletion {
  nodeId: string;
  rule?: string;
  startedAt: number;
  finishedAt: number;
  completedAtMs: number;
  durationMs: number;
  status: string;
}

export interface PatrolActivationLink {
  from: string;
  to: string;
  /** Always a real Obsidian link (metadataCache.resolvedLinks); no synthetic links are ever produced. */
  kind: "edge";
  /** Index in completedOrder of the later-finishing endpoint, whose completion activates this link. */
  activateIndex: number;
  /** Real completion time (performance.now ms) of the later-finishing endpoint. */
  activateAt: number;
}

/**
 * Links activated by real completion order.
 * STRICT: only real Obsidian wikilink edges (from metadataCache.resolvedLinks) whose BOTH endpoints
 * are inspected batch nodes that have really finished. A real edge is activated when the later of
 * its two endpoints finished, at that node's real finishedAt. Nodes that are not really linked in
 * Obsidian are never joined, whatever the completion order; with no real edges the result is empty.
 */
export function buildPatrolActivationLinks(
  order: Array<{ nodeId: string; finishedAt: number }>,
  edges: Array<[string, string]> = []
): PatrolActivationLink[] {
  const out: PatrolActivationLink[] = [];
  const indexOf = new Map<string, number>();
  order.forEach((o, i) => { if (!indexOf.has(o.nodeId)) indexOf.set(o.nodeId, i); });
  let v = words(edges.length * 2);
  for (let i = 0; i < edges.length; i++) {
    v[i * 2] = indexOf.get(edges[i][0]) ?? 0xffffffff;
    v[i * 2 + 1] = indexOf.get(edges[i][1]) ?? 0xffffffff;
  }
  const count = kernel().edge_order(edges.length);
  v = words(edges.length * 2);
  for (let i = 0; i < count; i++) {
    const [from, to] = edges[v[2 * i]], later = v[2 * i + 1];
    out.push({ from, to, kind: "edge", activateIndex: later, activateAt: order[later].finishedAt });
  }
  return out;
}

export const PATROL_VISUAL_STAGGER_MS = 140;

/**
 * Visual reveal start for each completion, in completion order. Real timestamps are preserved by
 * the caller; this only spaces the animation so near-simultaneous finishes stay distinguishable.
 */
export function patrolVisualRevealTimes(
  order: Array<{ finishedAt: number }>,
  minGapMs = PATROL_VISUAL_STAGGER_MS
): number[] {
  const v = floats(order.length);
  for (let i = 0; i < order.length; i++)v[i] = order[i].finishedAt;
  kernel().reveals(order.length, minGapMs);
  return Array.from(v.subarray(0, order.length));
}

export const PATROL_YIELD_FADE_MS = 180;

/**
 * Idle patrol yields to a real Codex task immediately (control switches on the same frame);
 * only the idle micro-vessels linger for a ~180ms retract/fade. Returns remaining visibility 1..0.
 */
export function patrolYieldFade(elapsedMs: number, durationMs = PATROL_YIELD_FADE_MS): number {
  if (elapsedMs <= 0) return 1;
  if (elapsedMs >= durationMs) return 0;
  return kernel().shrink(elapsedMs / durationMs);
}

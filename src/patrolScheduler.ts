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

function stateOf(states: Map<string, PatrolNodeState>, id: string): PatrolNodeState {
  return states.get(id) || { lastPatrolAt: 0, lastCheckedMtime: 0, lastHealth: "unknown" };
}

/** Undirected 1-hop adjacency built from directed resolved links. */
export function buildAdjacency(links: Map<string, string[]>, ids: Set<string>): Map<string, Set<string>> {
  const adj = new Map<string, Set<string>>();
  for (const id of ids) adj.set(id, new Set());
  for (const [src, targets] of links) {
    if (!ids.has(src)) continue;
    for (const t of targets) {
      if (t === src || !ids.has(t)) continue;
      adj.get(src)!.add(t);
      adj.get(t)!.add(src);
    }
  }
  return adj;
}

function byOldest(states: Map<string, PatrolNodeState>) {
  return (a: string, b: string) =>
    stateOf(states, a).lastPatrolAt - stateOf(states, b).lastPatrolAt || (a < b ? -1 : a > b ? 1 : 0);
}

export function isHotChange(n: PatrolNodeInput, st: PatrolNodeState, now: number, recentMs: number): boolean {
  if (st.lastPatrolAt > 0) {
    if (n.mtime > st.lastCheckedMtime) return true;
    if ((n.botTouchedAt || 0) > st.lastPatrolAt) return true;
    return false;
  }
  // Never patrolled: only count as "hot" when the edit/touch itself is recent.
  if (now - n.mtime <= recentMs && n.mtime > 0) return true;
  if ((n.botTouchedAt || 0) > 0 && now - (n.botTouchedAt || 0) <= recentMs) return true;
  return false;
}

function sharesTag(a: PatrolNodeInput | undefined, b: PatrolNodeInput | undefined): boolean {
  if (!a?.tags || !b?.tags || a.tags.length === 0) return false;
  return b.tags.some((t) => a.tags!.includes(t));
}

export function pickPatrolBatch(input: PatrolGraphInput, states: Map<string, PatrolNodeState>): PatrolBatch | null {
  const nodes = input.nodes;
  if (nodes.length === 0) return null;
  const size = Math.max(1, Math.min(input.batchSize ?? 5, nodes.length));
  const recentMs = input.recentMs ?? PATROL_RECENT_MS;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const ids = new Set(byId.keys());
  const adj = buildAdjacency(input.links, ids);
  const oldest = byOldest(states);

  let primary = "";
  let tier: 1 | 2 | 3 | 4 = 4;

  // Tier 1: hot changes, newest edit/touch first.
  const hot = nodes.filter((n) => isHotChange(n, stateOf(states, n.id), input.now, recentMs));
  if (hot.length > 0) {
    hot.sort((a, b) => Math.max(b.mtime, b.botTouchedAt || 0) - Math.max(a.mtime, a.botTouchedAt || 0) || oldest(a.id, b.id));
    primary = hot[0].id;
    tier = 1;
  }

  // Tier 2: flagged error, then flagged warn, then never-patrolled blind spots.
  if (!primary) {
    const patrolTimes = nodes.map((n) => stateOf(states, n.id).lastPatrolAt).sort((a, b) => a - b);
    const medianPatrol = patrolTimes[Math.floor(patrolTimes.length / 2)] || 0;
    // A flagged node is due again only once it is no newer than the median, so a persistent
    // lesion is revisited often without starving the rest of the vault.
    const lesionDue = (id: string) => stateOf(states, id).lastPatrolAt <= medianPatrol;
    const errs = nodes.filter((n) => stateOf(states, n.id).lastHealth === "error" && lesionDue(n.id)).map((n) => n.id).sort(oldest);
    const warns = nodes.filter((n) => stateOf(states, n.id).lastHealth === "warn" && lesionDue(n.id)).map((n) => n.id).sort(oldest);
    const blind = nodes.filter((n) => stateOf(states, n.id).lastPatrolAt === 0).map((n) => n.id).sort(oldest);
    const pick = errs[0] ?? warns[0] ?? blind[0];
    if (pick) {
      primary = pick;
      tier = 2;
    }
  }

  // Tier 3: knowledge cluster — hub/index note with children, else the folder holding the oldest note.
  let clusterMembers: string[] = [];
  if (!primary) {
    const oldestId = nodes.map((n) => n.id).sort(oldest)[0];
    const hubs = nodes
      .map((n) => ({ id: n.id, deg: adj.get(n.id)?.size || 0 }))
      .filter((h) => h.deg >= 2)
      .sort((a, b) => oldest(a.id, b.id) || b.deg - a.deg);
    // Prefer a hub whose own cluster still contains stale notes; hubs rotate by oldest lastPatrolAt.
    const hubStaleEnough =
      hubs.length > 0 && stateOf(states, hubs[0].id).lastPatrolAt <= stateOf(states, oldestId).lastPatrolAt;
    if (hubs.length > 0 && hubStaleEnough) {
      primary = hubs[0].id;
      clusterMembers = [...(adj.get(primary) || [])];
      tier = 3;
    } else {
      const seed = oldestId;
      const folder = byId.get(seed)!.folder;
      const sib = nodes.filter((n) => n.folder === folder).map((n) => n.id);
      primary = seed;
      if (sib.length >= 2) {
        clusterMembers = sib.filter((id) => id !== seed);
        tier = 3;
      } else {
        tier = 4;
      }
    }
  }

  const chosen: string[] = [primary];
  const companions = { oneHop: [] as string[], folder: [] as string[], rotation: [] as string[] };
  const has = (id: string) => chosen.includes(id);
  const pNode = byId.get(primary)!;
  const pState = stateOf(states, primary);

  const addFrom = (cands: string[], bucket: string[]) => {
    for (const id of cands) {
      if (chosen.length >= size) break;
      if (has(id) || !ids.has(id)) continue;
      chosen.push(id);
      bucket.push(id);
    }
  };

  const oneHop = [...(adj.get(primary) || [])].sort(oldest);
  const sameFolder = nodes.filter((n) => n.id !== primary && n.folder === pNode.folder).map((n) => n.id).sort(oldest);
  const sameTag = nodes.filter((n) => n.id !== primary && sharesTag(pNode, n)).map((n) => n.id).sort(oldest);

  if (tier === 1) {
    addFrom(oneHop, companions.oneHop);
    addFrom(sameFolder, companions.folder);
  } else if (tier === 2) {
    const lesion = pState.lastHealth === "warn" || pState.lastHealth === "error";
    if (lesion) {
      addFrom(sameFolder, companions.folder);
      addFrom(sameTag, companions.folder);
      addFrom(oneHop, companions.oneHop);
    } else {
      addFrom(oneHop, companions.oneHop);
      addFrom(sameFolder, companions.folder);
    }
  } else if (tier === 3) {
    addFrom([...clusterMembers].sort(oldest), companions.oneHop);
    addFrom(sameFolder, companions.folder);
  } else {
    addFrom(oneHop, companions.oneHop);
    addFrom(sameFolder, companions.folder);
  }

  // Tier 4 fallback fill: oldest lastPatrolAt across the whole vault (nearby first on ties).
  if (chosen.length < size) {
    const p = pNode as PatrolNodeInput & { x?: number; y?: number };
    const rest = nodes.filter((n) => !has(n.id)).map((n) => n.id);
    rest.sort((a, b) => {
      const d = stateOf(states, a).lastPatrolAt - stateOf(states, b).lastPatrolAt;
      if (d !== 0) return d;
      const na = byId.get(a) as PatrolNodeInput & { x?: number; y?: number };
      const nb = byId.get(b) as PatrolNodeInput & { x?: number; y?: number };
      if (p.x !== undefined && na.x !== undefined && nb.x !== undefined) {
        const da = Math.hypot((na.x || 0) - (p.x || 0), (na.y || 0) - (p.y || 0));
        const db = Math.hypot((nb.x || 0) - (p.x || 0), (nb.y || 0) - (p.y || 0));
        if (da !== db) return da - db;
      }
      return a < b ? -1 : a > b ? 1 : 0;
    });
    addFrom(rest, companions.rotation);
  }

  return { primary, nodes: chosen, tier, companions };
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
  const R = Math.max(4, input.eyeballRadius || 0);
  const clearance = input.targetClearance ?? 56;
  let cx = 0, cy = 0;
  for (const t of targets) { cx += t.x; cy += t.y; }
  cx /= targets.length; cy /= targets.length;
  let envelope = 0;
  let maxNodeR = 0;
  for (const t of targets) {
    envelope = Math.max(envelope, Math.hypot(t.x - cx, t.y - cy) + (t.r ?? 0));
    maxNodeR = Math.max(maxNodeR, t.r ?? 0);
  }
  // Centre-to-centre requirement: eyeball rim clears the node rim by the safety margin.
  const required = R + Math.max(clearance, maxNodeR + 28);
  const margin = R + 32;
  const vw = input.viewport.width, vh = input.viewport.height;
  const minX = margin, maxX = vw - margin, minY = margin, maxY = vh - margin;
  const inside = (x: number, y: number) => Boolean(input.unbounded) || (maxX >= minX && maxY >= minY && x >= minX && x <= maxX && y >= minY && y <= maxY);
  const clampX = (x: number) => Math.max(Math.min(minX, maxX), Math.min(Math.max(minX, maxX), x));
  const clampY = (y: number) => Math.max(Math.min(minY, maxY), Math.min(Math.max(minY, maxY), y));

  const targetGap = (x: number, y: number) => {
    let m = Infinity;
    for (const t of targets) m = Math.min(m, Math.hypot(t.x - x, t.y - y) - (t.r ?? 0) * 0);
    return m;
  };
  const otherGap = (x: number, y: number) => {
    let m = Infinity;
    for (const o of input.others) {
      if (!Number.isFinite(o.x) || !Number.isFinite(o.y)) continue;
      m = Math.min(m, Math.hypot(o.x - x, o.y - y) - (o.r ?? 0));
    }
    return m;
  };
  const evaluate = (x: number, y: number) => {
    const targetMin = targetGap(x, y);
    const otherMin = otherGap(x, y);
    return { x, y, targetMin, otherMin, satisfied: targetMin >= required };
  };
  const cap = R + 40;
  const score = (c: { x: number; y: number; targetMin: number; otherMin: number; satisfied: boolean }) => {
    const dCent = Math.hypot(c.x - cx, c.y - cy);
    if (c.satisfied) {
      // Prefer open surroundings; mild penalty for long vessels.
      return 1e6 + Math.min(c.otherMin, cap) * 1.0 + Math.min(c.targetMin, required * 1.6) * 0.1 - dCent * 0.12;
    }
    // Crowded: maximise the minimum distance to the inspected targets first.
    return c.targetMin * 10 + Math.min(c.otherMin, cap) * 0.2 - dCent * 0.02;
  };

  const prevOff = input.previous;
  const prev = prevOff ? { x: cx + prevOff.x, y: cy + prevOff.y } : null;
  if (prev && Number.isFinite(prev.x) && Number.isFinite(prev.y) && inside(prev.x, prev.y)) {
    const e = evaluate(prev.x, prev.y);
    const dCent = Math.hypot(prev.x - cx, prev.y - cy);
    const limit = Math.max(envelope * 1.75, required) + R * 1.5 + 40;
    if (e.satisfied && dCent <= limit && e.otherMin >= R * 0.6) {
      return { ...e, required, kept: true, ox: prevOff!.x, oy: prevOff!.y };
    }
  }

  const base = Math.max(envelope, 1);
  const radii: number[] = [];
  for (const f of [1.15, 1.3, 1.45, 1.6, 1.75]) radii.push(base * f);
  for (const f of [1.0, 1.25, 1.5]) radii.push(envelope + required * f);
  const cands: Array<ReturnType<typeof evaluate>> = [];
  const ANGLES = 24;
  for (const rad of radii) {
    for (let a = 0; a < ANGLES; a++) {
      const ang = (a / ANGLES) * Math.PI * 2 - Math.PI / 2;
      const x = cx + Math.cos(ang) * rad;
      const y = cy + Math.sin(ang) * rad;
      if (inside(x, y)) cands.push(evaluate(x, y));
      else {
        const qx = clampX(x), qy = clampY(y);
        cands.push(evaluate(qx, qy));
      }
    }
  }
  // Viewport centre fallback when the safe rect collapsed.
  if (cands.length === 0) cands.push(evaluate(vw / 2, vh / 2));
  let best = cands[0];
  let bestScore = score(best);
  for (let i = 1; i < cands.length; i++) {
    const sc = score(cands[i]);
    if (sc > bestScore + 1e-9) { best = cands[i]; bestScore = sc; }
  }
  // If the previous station is still valid but was not kept above (e.g. neighbour gap), fine.
  return { ...best, required, kept: false, ox: best.x - cx, oy: best.y - cy };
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
  const seen = new Set<string>();
  for (const [a, b] of edges) {
    if (a === b) continue;
    const ia = indexOf.get(a), ib = indexOf.get(b);
    // Both endpoints must be batch nodes that have really finished (present in completedOrder).
    if (ia === undefined || ib === undefined) continue;
    const key = a < b ? a + "\u0000" + b : b + "\u0000" + a;
    if (seen.has(key)) continue;
    seen.add(key);
    const later = Math.max(ia, ib);
    out.push({ from: a, to: b, kind: "edge", activateIndex: later, activateAt: order[later].finishedAt });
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
  const out: number[] = [];
  for (let i = 0; i < order.length; i++) {
    const real = order[i].finishedAt;
    out.push(i === 0 ? real : Math.max(real, out[i - 1] + minGapMs));
  }
  return out;
}

export const PATROL_YIELD_FADE_MS = 180;

/**
 * Idle patrol yields to a real Codex task immediately (control switches on the same frame);
 * only the idle micro-vessels linger for a ~180ms retract/fade. Returns remaining visibility 1..0.
 */
export function patrolYieldFade(elapsedMs: number, durationMs = PATROL_YIELD_FADE_MS): number {
  if (elapsedMs <= 0) return 1;
  if (elapsedMs >= durationMs) return 0;
  const u = elapsedMs / durationMs;
  return 1 - u * u * (3 - 2 * u);
}

/**
 * Pure headless physics & geometry helpers for the Codex Jellyfish,
 * PCB 45-degree circuit traces, and large-vault adaptive throttling.
 * Zero Obsidian/DOM dependencies so unit tests can verify exact math.
 */

export interface Point2D {
  x: number;
  y: number;
}

export interface ClusterNodeInput {
  nodeId: string;
  pt: Point2D;
}

export interface PcbTraceGeometry {
  pts: Point2D[];
  busX: number;
  chamfer: number;
  stubFromX: number;
  stubToX: number;
  laneIdx: number;
  totalLen: number;
  segLens: number[];
}

export const PULL_SPLIT_T = 0.42;
const PULL_P1 = 1.85;
const PULL_P2 = 3.2;
// Exact analytical C1-continuity split weight:
// k1'(t0) = a * p1 / t0 === k2'(t0) = (1 - a) * p2 / (1 - t0)
const PULL_RATIO = (PULL_P2 * PULL_SPLIT_T) / (PULL_P1 * (1 - PULL_SPLIT_T));
export const PULL_SPLIT_A = PULL_RATIO / (1 + PULL_RATIO);

/**
 * Two-piece mathematically C1-continuous speed curve for jellyfish grapple pull:
 * - [0, 0.42]: smooth ease-in acceleration
 * - [0.42, 1]: pronounced water-drag ease-out deceleration
 * Left and right derivatives at t = 0.42 match to floating-point precision.
 */
export function evalPullCurve(tRaw: number): number {
  const t = Math.max(0, Math.min(1, tRaw));
  if (t < PULL_SPLIT_T) {
    const u = t / PULL_SPLIT_T;
    return PULL_SPLIT_A * Math.pow(u, PULL_P1);
  }
  const u = (t - PULL_SPLIT_T) / (1 - PULL_SPLIT_T);
  return PULL_SPLIT_A + (1 - PULL_SPLIT_A) * (1 - Math.pow(1 - u, PULL_P2));
}

/**
 * Compute jellyfish hover centroid for single or multi-node harvest.
 * When grabbing 2+ nodes (e.g. A/B/C), non-target node repulsion is tightly
 * clamped to <= 6 * gs so the jellyfish stays centered at the geometric centroid.
 */
export function computeMultiNodeCentroid(
  cluster: ClusterNodeInput[],
  allCoords: Map<string, Point2D>,
  gs: number,
  width: number,
  height: number
): { cx: number; cy: number; rawCx: number; rawCy: number; repulsionMag: number } {
  const safeGs = Math.max(0.08, Math.min(8.0, gs || 1));
  const renderScale = Math.max(0.18, Math.min(14.0, 2.15 * safeGs));
  const eyeballR = EYEBALL_RADIUS * renderScale;
  const singleStandoff = eyeballR + 46 * safeGs;
  const minNodeClear = eyeballR + 36 * safeGs;
  const padL = Math.max(48, Math.min(width * 0.25, eyeballR + 14));
  const padR = Math.max(64, Math.min(width * 0.25, eyeballR + 24));
  const padT = Math.max(48, Math.min(height * 0.25, eyeballR + 14));
  const padB = Math.max(48, Math.min(height * 0.25, eyeballR + 14));

  let rawCx = width * 0.5;
  let rawCy = height * 0.5;
  if (cluster.length === 1) {
    const p = cluster[0].pt;
    rawCx = p.x;
    // Prefer hovering above target; if too close to top edge, flip below so clamping never pushes onto the node
    rawCy = p.y - singleStandoff >= padT ? p.y - singleStandoff : p.y + singleStandoff;
  } else if (cluster.length >= 2) {
    rawCx = 0;
    rawCy = 0;
    for (const item of cluster) {
      rawCx += item.pt.x;
      rawCy += item.pt.y;
    }
    rawCx /= cluster.length;
    rawCy /= cluster.length;
  }

  const activeIds = new Set(cluster.map((c) => c.nodeId));
  let repX = 0;
  let repY = 0;
  const avoidR = eyeballR + 24 * safeGs;
  for (const [id, pt] of allCoords.entries()) {
    if (activeIds.has(id)) continue;
    const dx = rawCx - pt.x;
    const dy = rawCy - pt.y;
    const d = Math.hypot(dx, dy);
    if (d > 0.5 && d < avoidR) {
      const push = ((avoidR - d) / avoidR) * (24 * safeGs);
      repX += (dx / d) * push;
      repY += (dy / d) * push;
    }
  }

  const maxRep = cluster.length >= 2 ? 6 * safeGs : 36 * safeGs;
  const repLen = Math.hypot(repX, repY);
  if (repLen > maxRep && repLen > 0) {
    repX = (repX / repLen) * maxRep;
    repY = (repY / repLen) * maxRep;
  }

  let cx = Math.max(padL, Math.min(width - padR, rawCx + repX));
  let cy = Math.max(padT, Math.min(height - padB, rawCy + repY));

  // Hard zero-overlap clearance pass against EVERY harvested target node so:
  // 1) the user can always click every harvested node cleanly
  // 2) the connecting blood vessel from eyeball to node is clearly visible
  if (cluster.length >= 1) {
    const reqDist = cluster.length === 1 ? singleStandoff : minNodeClear;
    for (let iter = 0; iter < 6; iter++) {
      let overlap = false;
      let pushX = 0;
      let pushY = 0;
      for (const item of cluster) {
        const dx = cx - item.pt.x;
        const dy = cy - item.pt.y;
        const d = Math.hypot(dx, dy);
        if (d < reqDist - 0.5) {
          overlap = true;
          const need = reqDist - d;
          if (d > 0.5) {
            pushX += (dx / d) * need;
            pushY += (dy / d) * need;
          } else {
            // Directly on top of node: escape toward open canvas space (default upward)
            pushY += cy > height * 0.45 ? -need : need;
          }
        }
      }
      if (!overlap) break;
      const plen = Math.hypot(pushX, pushY);
      if (plen < 0.1) {
        // Symmetric cluster deadlock around centroid: slide cleanly outside the cluster toward open canvas space
        const avgX = cluster.reduce((s, c) => s + c.pt.x, 0) / cluster.length;
        const avgY = cluster.reduce((s, c) => s + c.pt.y, 0) / cluster.length;
        const dirY = avgY - reqDist >= padT ? -1 : 1;
        cx = Math.max(padL, Math.min(width - padR, avgX));
        cy = Math.max(padT, Math.min(height - padB, avgY + dirY * (reqDist + 16 * safeGs)));
      } else {
        cx = Math.max(padL, Math.min(width - padR, cx + pushX));
        cy = Math.max(padT, Math.min(height - padB, cy + pushY));
      }
    }
  }

  return { cx, cy, rawCx, rawCy, repulsionMag: Math.hypot(repX, repY) };
}

function orient2d(a: Point2D, b: Point2D, c: Point2D): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function segmentsIntersect(a1: Point2D, a2: Point2D, b1: Point2D, b2: Point2D): boolean {
  const o1 = orient2d(a1, a2, b1);
  const o2 = orient2d(a1, a2, b2);
  const o3 = orient2d(b1, b2, a1);
  const o4 = orient2d(b1, b2, a2);
  return o1 * o2 < 0 && o3 * o4 < 0;
}

/**
 * Verify that two twin-tentacle polylines never cross each other (ignoring shared root at index 0).
 */
export function checkTwinTentacleNonCrossing(leftPts: Point2D[], rightPts: Point2D[]): boolean {
  for (let i = 1; i < leftPts.length - 1; i++) {
    for (let j = 1; j < rightPts.length - 1; j++) {
      if (segmentsIntersect(leftPts[i], leftPts[i + 1], rightPts[j], rightPts[j + 1])) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Assign a persistent PCB lane (0, 1, or 2) at handoff-arc creation time so
 * concurrent arcs never jump lanes mid-flight when an earlier arc expires/splices.
 */
export function allocateStableLane(activeLanes: number[], sequenceCounter: number): number {
  const counts = [0, 0, 0];
  for (const lane of activeLanes) {
    if (lane >= 0 && lane < 3) counts[lane]++;
  }
  const start = ((sequenceCounter % 3) + 3) % 3;
  let bestLane = start;
  let bestCount = counts[start];
  for (let offset = 1; offset < 3; offset++) {
    const cand = (start + offset) % 3;
    if (counts[cand] < bestCount) {
      bestCount = counts[cand];
      bestLane = cand;
    }
  }
  return bestLane;
}

/**
 * Compute edge-safe 45-degree PCB circuit trace geometry between two Bot dock ports.
 * Clamps chamfer cleanly against remaining horizontal margin so stubs never invert.
 */
export function computePcbTraceGeometry(
  pFrom: Point2D,
  pTo: Point2D,
  laneIdx: number,
  isLeftDock: boolean,
  width: number,
  routing?: { busX?: number; fromDy?: number; toDy?: number }
): PcbTraceGeometry {
  const safeLane = Math.max(0, laneIdx);
  const fromY = pFrom.y + (routing?.fromDy ?? 0);
  const toY = pTo.y + (routing?.toDy ?? 0);
  const spanY = Math.abs(toY - fromY);
  const dirY = toY >= fromY ? 1 : -1;
  const outDir = isLeftDock ? -1 : 1;

  const busOffset = 12 + safeLane * 5;
  const rawBusX = isLeftDock
    ? Math.min(pFrom.x, pTo.x) - busOffset
    : Math.max(pFrom.x, pTo.x) + busOffset;
  const busX =
    routing?.busX !== undefined
      ? Math.max(4, Math.min(width - 4, routing.busX))
      : Math.max(5, Math.min(width - 5, rawBusX));

  // Signed horizontal clearance in the outward direction (non-negative when bus sits outside port)
  const clearanceFrom = Math.max(0, (busX - pFrom.x) * outDir);
  const clearanceTo = Math.max(0, (busX - pTo.x) * outDir);
  const minClearance = Math.min(clearanceFrom, clearanceTo);

  // Clamp chamfer strictly <= minClearance so horizontal stubs never fold back / invert
  const chamfer = Math.max(0, Math.min(8, spanY * 0.28, minClearance));
  const stubFromX = busX - outDir * chamfer;
  const stubToX = busX - outDir * chamfer;

  const pts: Point2D[] = [
    { x: pFrom.x, y: fromY },
    { x: stubFromX, y: fromY },
    { x: busX, y: fromY + dirY * chamfer },
    { x: busX, y: toY - dirY * chamfer },
    { x: stubToX, y: toY },
    { x: pTo.x, y: toY },
  ];

  const segLens: number[] = [];
  let totalLen = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const l = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
    segLens.push(l);
    totalLen += l;
  }

  return { pts, busX, chamfer, stubFromX, stubToX, laneIdx: safeLane, totalLen, segLens };
}

/**
 * Adaptive ambient-drift frame stride for large Obsidian vaults (500+ nodes).
 * Returns 1 (every frame) for small/medium vaults, 2 for 500..1199 nodes, 4 for 1200+ nodes.
 */
export function computeAdaptiveDriftStride(nodeCount: number): number {
  if (nodeCount >= 1200) return 4;
  if (nodeCount >= 500) return 2;
  return 1;
}

// === BIOMECHANICAL EYEBALL 2.5D GAZE, IDLE EASING & ARTERY/VEIN FLOW ===

export const EYEBALL_MAX_GAZE_RATIO = 0.55;
/** Idle glance amplitude range as a fraction of R (0.30R..0.48R). */
export const EYEBALL_IDLE_GAZE_MIN_R = 0.30;
export const EYEBALL_IDLE_GAZE_MAX_R = 0.48;
/** Sclera circuit-vein parallax factor relative to iris gaze offset. */
export const EYEBALL_SCLERA_PARALLAX = 0.55;
/** Pupil corneal-refraction forward shift along the gaze axis, fraction of R, scaled by gaze magnitude. */
export const EYEBALL_PUPIL_CORNEA_SHIFT = 0.08;
export const EYEBALL_MIN_FORESHORTEN = 0.64;

export interface EyeballGazeState {
  offsetX: number;
  offsetY: number;
  angle: number;
  normDist: number;
  foreshorten: number;
  scleraParallaxX: number;
  scleraParallaxY: number;
}

export interface VesselFlowSpec {
  kind: "artery" | "vein" | "amber" | "error";
  direction: "outward" | "inward";
  color: string;
  glow: string;
  core: string;
}

/**
 * Smooth cubic ease-in-out for slow, lifelike idle eyeball looking.
 */
export function easeInOutCubic(tRaw: number): number {
  const t = Math.max(0, Math.min(1, tRaw));
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * Compute 2.5D spherical gaze offset, elliptical foreshortening (1.0 -> 0.76),
 * and subtle 0.35x sclera circuit-vein parallax from a target vector (dx, dy).
 * Offset magnitude is strictly clamped to <= maxRatio * eyeballRadius (default 0.36R).
 */
export function computeEyeballGaze(
  dx: number,
  dy: number,
  eyeballRadius: number,
  maxRatio = EYEBALL_MAX_GAZE_RATIO,
  fullLookDist = Math.max(1, eyeballRadius * 4.2)
): EyeballGazeState {
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6 || eyeballRadius <= 0) {
    return {
      offsetX: 0,
      offsetY: 0,
      angle: 0,
      normDist: 0,
      foreshorten: 1,
      scleraParallaxX: 0,
      scleraParallaxY: 0,
    };
  }
  const normDist = Math.max(0, Math.min(1, dist / Math.max(1e-6, fullLookDist)));
  const maxOffset = Math.max(0, eyeballRadius * maxRatio);
  const mag = normDist * maxOffset;
  const angle = Math.atan2(dy, dx);
  const offsetX = Math.cos(angle) * mag;
  const offsetY = Math.sin(angle) * mag;
  const foreshorten = 1 - (1 - EYEBALL_MIN_FORESHORTEN) * normDist;
  return {
    offsetX,
    offsetY,
    angle,
    normDist,
    foreshorten,
    scleraParallaxX: offsetX * EYEBALL_SCLERA_PARALLAX,
    scleraParallaxY: offsetY * EYEBALL_SCLERA_PARALLAX,
  };
}

/**
 * Evaluate one step of slow idle gaze gliding using easeInOutCubic.
 * Clamps normalized gaze vector magnitude to <= 1.0.
 */
export function evalIdleGazeStep(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  elapsedSec: number,
  durationSec: number
): { x: number; y: number; progress: number; done: boolean } {
  const dur = Math.max(0.05, durationSec);
  const rawT = Math.max(0, Math.min(1, elapsedSec / dur));
  const k = easeInOutCubic(rawT);
  let x = fromX + (toX - fromX) * k;
  let y = fromY + (toY - fromY) * k;
  const mag = Math.hypot(x, y);
  if (mag > 1) {
    x /= mag;
    y /= mag;
  }
  return { x, y, progress: k, done: rawT >= 1 };
}

/**
 * Map Codex target mode strictly to anatomical blood vessel type & pulse flow direction:
 * - write / send / output -> Artery (coral-red #E05252 / #E11D48), pulses flow OUTWARD (eyeball -> node)
 * - read / receive / intake -> Vein (cyan-blue #4895C9 / #0284C7), pulses flow INWARD (node -> eyeball)
 */
export function getVesselFlowSpec(
  mode: "read" | "write" | "amber" | "error",
  isDarkTheme: boolean
): VesselFlowSpec {
  if (mode === "read") {
    return {
      kind: "vein",
      direction: "inward",
      color: isDarkTheme ? "#4895C9" : "#0284C7",
      glow: isDarkTheme ? "rgba(72, 149, 201, 0.36)" : "rgba(2, 132, 199, 0.28)",
      core: "#38BDF8",
    };
  }
  if (mode === "amber") {
    return {
      kind: "amber",
      direction: "outward",
      color: isDarkTheme ? "#FBBF24" : "#D97706",
      glow: isDarkTheme ? "rgba(251, 191, 36, 0.34)" : "rgba(217, 119, 6, 0.26)",
      core: "#FEF3C7",
    };
  }
  if (mode === "error") {
    return {
      kind: "error",
      direction: "outward",
      color: "#E11D48",
      glow: "rgba(225, 29, 72, 0.38)",
      core: "#FB7185",
    };
  }
  return {
    kind: "artery",
    direction: "outward",
    color: isDarkTheme ? "#E05252" : "#E11D48",
    glow: isDarkTheme ? "rgba(224, 82, 82, 0.36)" : "rgba(225, 29, 72, 0.28)",
    core: "#FB7185",
  };
}

export interface VesselSurgeSample {
  swell: number; // 1.0 .. 1.45 local peristaltic wall swelling multiplier
  surgeIntensity: number; // 0 .. 1 luminous liquid blood core intensity
}

function circularWaveDist(u: number, center: number): number {
  let d = Math.abs(u - center);
  if (d > 0.5) d = 1 - d;
  return d;
}

/**
 * Evaluate local peristaltic blood-surge swelling (1.0x -> 1.45x) and liquid core
 * intensity along a blood vessel at normalized position u in [0, 1] (0 = eyeball root, 1 = tip/node).
 * - artery (SEND/WRITE): cardiac double-peak rhythm (strong primary systolic pump + softer dicrotic ripple) moving OUTWARD (0 -> 1)
 * - vein (RECEIVE/READ): smooth continuous flowing return surge moving INWARD (1 -> 0)
 */
export function evalVesselBloodSurge(
  uRaw: number,
  phase: number,
  kind: "artery" | "vein"
): VesselSurgeSample {
  const u = Math.max(0, Math.min(1, uRaw));
  const cyc = ((phase % 1) + 1) % 1;

  if (kind === "artery") {
    // Outward systolic primary crest + softer trailing dicrotic ripple (0.18 cycle behind)
    const head1 = cyc;
    const head2 = (cyc - 0.18 + 1) % 1;
    const d1 = circularWaveDist(u, head1);
    const d2 = circularWaveDist(u, head2);
    const primary = Math.exp(-(d1 * d1) / (2 * 0.075 * 0.075));
    const dicrotic = 0.48 * Math.exp(-(d2 * d2) / (2 * 0.095 * 0.095));
    const surgeIntensity = Math.max(0, Math.min(1, primary + dicrotic * (1 - primary * 0.45)));
    return {
      swell: 1 + 0.45 * surgeIntensity,
      surgeIntensity,
    };
  }

  // Vein: smooth continuous inward return wave (1 -> 0)
  const headIn1 = 1 - cyc;
  const headIn2 = (headIn1 + 0.5) % 1;
  const d1 = circularWaveDist(u, headIn1);
  const d2 = circularWaveDist(u, headIn2);
  const wave1 = Math.exp(-(d1 * d1) / (2 * 0.135 * 0.135));
  const wave2 = 0.52 * Math.exp(-(d2 * d2) / (2 * 0.16 * 0.16));
  const surgeIntensity = Math.max(0, Math.min(1, wave1 + wave2 * (1 - wave1 * 0.5)));
  return {
    swell: 1 + 0.42 * surgeIntensity,
    surgeIntensity,
  };
}

/**
 * Evaluate delayed capillary fork filling (~120-180ms phase lag after main-trunk surge passes bifurcation).
 */
export function evalCapillaryDelayedFill(
  mainPhase: number,
  forkU: number,
  kind: "artery" | "vein",
  delayCycles = 0.15
): number {
  const shiftedPhase = kind === "artery" ? mainPhase - delayCycles : mainPhase + delayCycles * 0.6;
  return evalVesselBloodSurge(forkU, shiftedPhase, kind).surgeIntensity;
}

// ---- Two trailing vessels (1 artery + 1 vein), larger eyeball, blood-droplet routing ----

/** Porcelain eyeball radius in local units: 25 * 1.35 (clearly ~1.35x larger). */
export const EYEBALL_BASE_RADIUS = 25;
export const EYEBALL_SCALE_UP = 1.35;
export const EYEBALL_RADIUS = EYEBALL_BASE_RADIUS * EYEBALL_SCALE_UP;

export interface TrailingVesselSpec {
  anchorX: number;
  anchorY: number;
  segLen: number;
  baseWidth: number;
  vesselKind: "artery" | "vein";
  fanRad: number;
  phase: number;
}

/**
 * Strictly 2 trailing tail vessels emerging from one compact lower-left rear root:
 * index 0 = Artery Red (SEND / OUTPUT), index 1 = Vein Blue (RECEIVE / INTAKE).
 * Opposite fan angles keep the pair graceful and non-crossing; slightly thicker than the old 4-vessel set.
 */
export const TRAILING_VESSEL_SPECS: readonly TrailingVesselSpec[] = [];

export interface VesselTips {
  arteryTip: Point2D;
  veinTip: Point2D;
}

export type BloodDropletBehavior = "send" | "suck";

export interface BloodDropletRoute {
  from: Point2D;
  to: Point2D;
  vesselKind: "artery" | "vein";
  wall: string;
  core: string;
  rgb: string;
}

/**
 * Route Bot <-> Eyeball blood droplets to the live trailing vessel tips:
 * - send (SEND / OUTPUT): red arterial droplet leaves arteryTip -> Bot port
 * - suck (RECEIVE / INTAKE): blue venous droplet leaves Bot port -> veinTip
 * Falls back to the eyeball center only when a tip is not yet available.
 */
export function resolveBloodDropletRoute(
  behavior: BloodDropletBehavior,
  tips: VesselTips | null,
  brainPt: Point2D,
  botPt: Point2D
): BloodDropletRoute {
  if (behavior === "suck") {
    const vein = tips ? tips.veinTip : brainPt;
    return {
      from: { x: botPt.x, y: botPt.y },
      to: { x: vein.x, y: vein.y },
      vesselKind: "vein",
      wall: "#0284C7",
      core: "#38BDF8",
      rgb: "2, 132, 199",
    };
  }
  const artery = tips ? tips.arteryTip : brainPt;
  return {
    from: { x: artery.x, y: artery.y },
    to: { x: botPt.x, y: botPt.y },
    vesselKind: "artery",
    wall: "#E05252",
    core: "#FB7185",
    rgb: "224, 82, 82",
  };
}


// ---- Outer-side Bot <-> Bot PCB bus routing: nested interval lane coloring + port fan-out ----

export const PCB_MAX_LANES = 6;
export const PCB_LANE_GAP_MIN = 4;
export const PCB_LANE_GAP_MAX = 6;
export const PCB_PORT_SLOT_STEP = 5;

export interface PcbLaneEdgeInput {
  id: string;
  fromBotId: string;
  toBotId: string;
  y1: number;
  y2: number;
}

/**
 * Nested interval lane assignment for outer PCB buses.
 * Edges sorted by vertical span ascending (short -> inner lanes, long -> outer lanes),
 * ties broken deterministically by fromBotId, toBotId, id. Greedy interval coloring:
 * an edge takes the lowest lane whose already-placed intervals (expanded by padding)
 * do not overlap its own. Non-overlapping vertical segments may reuse an inner lane.
 */
export function assignNestedPcbLanes(
  edges: PcbLaneEdgeInput[],
  padding = 6,
  maxLanes = PCB_MAX_LANES
): Map<string, number> {
  const sorted = edges.slice().sort((a, b) => {
    const sa = Math.abs(a.y2 - a.y1);
    const sb = Math.abs(b.y2 - b.y1);
    if (Math.abs(sa - sb) > 1e-6) return sa - sb;
    if (a.fromBotId !== b.fromBotId) return a.fromBotId < b.fromBotId ? -1 : 1;
    if (a.toBotId !== b.toBotId) return a.toBotId < b.toBotId ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  const lanes: Array<Array<{ lo: number; hi: number }>> = [];
  const out = new Map<string, number>();
  for (const e of sorted) {
    const lo = Math.min(e.y1, e.y2) - padding;
    const hi = Math.max(e.y1, e.y2) + padding;
    let chosen = -1;
    for (let l = 0; l < lanes.length; l++) {
      if (lanes[l].every((iv) => hi < iv.lo || lo > iv.hi)) {
        chosen = l;
        break;
      }
    }
    if (chosen < 0) {
      if (lanes.length < Math.max(1, maxLanes)) {
        chosen = lanes.length;
        lanes.push([]);
      } else {
        let best = 0;
        let bestOv = Infinity;
        for (let l = 0; l < lanes.length; l++) {
          let ov = 0;
          for (const iv of lanes[l]) ov += Math.max(0, Math.min(hi, iv.hi) - Math.max(lo, iv.lo));
          if (ov < bestOv - 1e-6) {
            bestOv = ov;
            best = l;
          }
        }
        chosen = best;
      }
    }
    lanes[chosen].push({ lo, hi });
    out.set(e.id, chosen);
  }
  return out;
}

/**
 * Per-avatar port fan-out: when one Bot port carries k >= 2 PCB traces, stagger their
 * horizontal lead-out Y positions. Ordered by the opposite endpoint Y (upward targets on
 * upper slots, downward targets on lower slots), ties by opposite botId then edge id.
 * Returns per edge-endpoint offsets keyed by edgeId + "|from" / "|to".
 */
export function assignPortSlotOffsets(
  edges: PcbLaneEdgeInput[],
  step = PCB_PORT_SLOT_STEP,
  maxSpan = 26
): Map<string, number> {
  const byBot = new Map<string, Array<{ key: string; otherY: number; otherId: string; id: string }>>();
  const add = (bot: string, item: { key: string; otherY: number; otherId: string; id: string }) => {
    const arr = byBot.get(bot) ?? [];
    arr.push(item);
    byBot.set(bot, arr);
  };
  for (const e of edges) {
    add(e.fromBotId, { key: e.id + "|from", otherY: e.y2, otherId: e.toBotId, id: e.id });
    add(e.toBotId, { key: e.id + "|to", otherY: e.y1, otherId: e.fromBotId, id: e.id });
  }
  const out = new Map<string, number>();
  for (const arr of byBot.values()) {
    const k = arr.length;
    if (k < 2) {
      for (const it of arr) out.set(it.key, 0);
      continue;
    }
    arr.sort((a, b) => {
      if (Math.abs(a.otherY - b.otherY) > 1e-6) return a.otherY - b.otherY;
      if (a.otherId !== b.otherId) return a.otherId < b.otherId ? -1 : 1;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
    const effStep = Math.min(step, maxSpan / (k - 1));
    arr.forEach((it, i) => out.set(it.key, (i - (k - 1) / 2) * effStep));
  }
  return out;
}

/**
 * Place lane bus X positions inside the real outer corridor between the outermost port and canvas edge.
 * Lanes are evenly distributed with a real gap and never collapse onto one clamped x.
 */
export function computePcbLaneBusX(
  portOuterX: number,
  laneIdx: number,
  laneCount: number,
  isLeftDock: boolean,
  width: number
): number {
  const edgePad = 4;
  const n = Math.max(1, laneCount);
  const lane = Math.max(0, Math.min(n - 1, laneIdx));
  const limit = isLeftDock ? edgePad : width - edgePad;
  const avail = Math.max(0, (limit - portOuterX) * (isLeftDock ? -1 : 1));
  const gap = avail / (n + 1);
  const x = portOuterX + (isLeftDock ? -1 : 1) * gap * (lane + 1);
  return Math.max(edgePad, Math.min(width - edgePad, x));
}


/** Innermost lane no overlapping live trace holds. Existing traces keep their own lane. */
export function allocateInnermostPcbLane(
  held: Array<{ lane: number; y1: number; y2: number }>,
  y1: number,
  y2: number,
  padding = 6,
  maxLanes = PCB_MAX_LANES
): number {
  const lo = Math.min(y1, y2) - padding;
  const hi = Math.max(y1, y2) + padding;
  const used = new Set(held.filter((h) => !(hi < Math.min(h.y1, h.y2) - padding || lo > Math.max(h.y1, h.y2) + padding)).map((h) => h.lane));
  for (let l = 0; l < maxLanes; l++) if (!used.has(l)) return l;
  return maxLanes - 1;
}

/** Fixed lane positions: lane 0 hugs the avatar, later lanes step outward, independent of how many are live. */
export function computeFixedPcbLaneBusX(portOuterX: number, laneIdx: number, isLeftDock: boolean, width: number): number {
  const edgePad = 4;
  const dir = isLeftDock ? -1 : 1;
  const limit = isLeftDock ? edgePad : width - edgePad;
  const avail = Math.max(0, (limit - portOuterX) * dir);
  const first = Math.min(9, avail * 0.3);
  const gap = Math.max(0, Math.min(7, (avail - first) / (PCB_MAX_LANES - 1)));
  const lane = Math.max(0, Math.min(PCB_MAX_LANES - 1, laneIdx));
  return Math.max(edgePad, Math.min(width - edgePad, portOuterX + dir * (first + gap * lane)));
}

/** First free port slot: 0, then alternating above and below. */
export function allocatePortSlot(held: number[], step = PCB_PORT_SLOT_STEP): number {
  for (let i = 0; i < 16; i++) {
    const k = Math.ceil(i / 2) * (i % 2 ? 1 : -1);
    const v = k * step || 0;
    if (!held.includes(v)) return v;
  }
  return 0;
}

/** Lift a trace colour for dark backgrounds: keep hue, lightness >= 64%, saturation >= 85% unless grey. */
export function liftDarkTraceRgb(rgb: string): string {
  const [r, g, b] = rgb.split(",").map((v) => Number(v) / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let l = (mx + mn) / 2;
  let s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  const h = d === 0 ? 0 : mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  l = Math.max(l, 0.64);
  if (s >= 0.3) s = Math.max(s, 0.85);
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h % 2) - 1)), m = l - c / 2;
  const seg = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(h) % 6];
  return seg.map((v) => Math.round((v + m) * 255)).join(", ");
}

/** Transfer packet reaches the destination early and the trace holds until it has arrived. */
export function pcbTransferFrame(elapsed: number, durationMs: number, travelMs = 400, renewed = false): { alpha: number; progress: number; arrival: number } {
  const fadeIn = renewed ? 1 : Math.min(1, elapsed / 90);
  const fadeOut = Math.min(1, Math.max(0, (durationMs - elapsed) / 420));
  const t = Math.max(0, Math.min(1, (elapsed - 60) / travelMs));
  const progress = t * (1.35 - 0.35 * t);
  const arrival = elapsed - 60 - travelMs;
  return { alpha: Math.min(fadeIn, fadeOut), progress: t >= 1 ? 1 : progress, arrival: arrival < 0 ? -1 : Math.min(1, arrival / 450) };
}

// ---- Pupil dilation driven by workload ----

export const PUPIL_RATIO_IDLE = 0.17;
export const PUPIL_RATIO_LIGHT = 0.30;
export const PUPIL_RATIO_MEDIUM = 0.54;
export const PUPIL_RATIO_HEAVY = 0.80;
export const PUPIL_DILATE_TAU_S = 0.28;
export const PUPIL_CONSTRICT_TAU_S = 0.65;

/**
 * Target pupil radius as a fraction of iris radius for normalized workload 0..1.
 * Piecewise-linear through 4 tiers: idle 0.17 -> light 0.30 -> medium 0.54 -> heavy 0.80
 * (~4.7x radius / ~22x area dynamic range so workload changes are unmistakable at a glance).
 */
export function computePupilRatioForWorkload(workload: number): number {
  const w = Math.max(0, Math.min(1, Number.isFinite(workload) ? workload : 0));
  const tiers = [PUPIL_RATIO_IDLE, PUPIL_RATIO_LIGHT, PUPIL_RATIO_MEDIUM, PUPIL_RATIO_HEAVY];
  const seg = Math.min(2, Math.floor(w * 3));
  const t = w * 3 - seg;
  return tiers[seg] + (tiers[seg + 1] - tiers[seg]) * t;
}

/**
 * Combine active target count, context load and in-flight blood-droplet transfers into workload 0..1.
 */
export function computeEyeballWorkload(
  activeTargets: number,
  contextLoad: number,
  dropletFlow: boolean,
  working: boolean
): number {
  if (!working && activeTargets <= 0 && !dropletFlow) return 0;
  const byCount = activeTargets <= 0 ? 0.08 : activeTargets === 1 ? 0.24 : activeTargets === 2 ? 0.48 : activeTargets === 3 ? 0.68 : 0.82;
  const ctx = Math.max(0, Math.min(1, contextLoad)) * 0.32;
  const drops = dropletFlow ? 0.12 : 0;
  return Math.max(0.06, Math.min(1, byCount * 0.68 + ctx + drops));
}

/** Asymmetric pupil reflex damping: dilates fast (tau 0.35s), constricts slowly (tau 0.9s). */
export function stepPupilRatio(current: number, target: number, dt: number): number {
  const tau = target > current ? PUPIL_DILATE_TAU_S : PUPIL_CONSTRICT_TAU_S;
  const k = 1 - Math.exp(-Math.max(0, dt) / tau);
  return current + (target - current) * k;
}


// ---- Elastic drag-follow camera physics (click eyeball to toggle smooth trailing follow) ----

export interface ElasticCameraStep {
  dx: number;
  dy: number;
  vx: number;
  vy: number;
  moving: boolean;
}

/**
 * Second-order spring-damper camera follow with a soft deadzone.
 * Produces a gentle rubber-band / cinematic trailing drag feel instead of a rigid lock:
 * - Within `deadzonePx` of viewport center, pull tapers to 0 so idle breathing never shakes the camera.
 * - Beyond the deadzone, the eyeball leads ahead and smoothly drags the camera behind it.
 */
export function stepElasticCameraFollow(
  errX: number,
  errY: number,
  vx: number,
  vy: number,
  dt: number,
  opts?: { deadzonePx?: number; stiffness?: number; damping?: number; maxSpeed?: number }
): ElasticCameraStep {
  const safeDt = Math.max(0.001, Math.min(0.05, Number.isFinite(dt) ? dt : 0.016));
  const deadzone = opts?.deadzonePx ?? 22;
  const stiffness = opts?.stiffness ?? 6.8;
  const damping = opts?.damping ?? 4.8;
  const maxSpeed = opts?.maxSpeed ?? 960;

  const dist = Math.hypot(errX, errY);
  let pullX = 0;
  let pullY = 0;
  if (dist > deadzone) {
    const excess = dist - deadzone;
    // Soft quadratic ramp over the first 28px past deadzone for a natural elastic tether
    const soft = excess < 28 ? (excess * excess) / 28 : excess;
    pullX = (errX / dist) * soft;
    pullY = (errY / dist) * soft;
  }

  let nextVx = vx + (pullX * stiffness - vx * damping) * safeDt;
  let nextVy = vy + (pullY * stiffness - vy * damping) * safeDt;

  const spd = Math.hypot(nextVx, nextVy);
  if (spd > maxSpeed) {
    const k = maxSpeed / spd;
    nextVx *= k;
    nextVy *= k;
  }

  let dx = nextVx * safeDt;
  let dy = nextVy * safeDt;

  // Never overshoot the remaining error in a single frame
  const stepDist = Math.hypot(dx, dy);
  if (dist > 0.001 && stepDist > dist) {
    const clamp = dist / stepDist;
    dx *= clamp;
    dy *= clamp;
  }

  const moving = Math.hypot(dx, dy) > 0.08 || Math.hypot(nextVx, nextVy) > 0.6 || dist > deadzone + 1;
  if (!moving) {
    return { dx: 0, dy: 0, vx: 0, vy: 0, moving: false };
  }
  return { dx, dy, vx: nextVx, vy: nextVy, moving: true };
}

// ==== ORGANIC EYEBALL BIOMECHANICS (gaze-leads-body, curved spring locomotion, saccades, circuit power-supply, curiosity) ====

export function clampDt(dt: number): number {
  if (!Number.isFinite(dt) || dt <= 0) return 0.016;
  return Math.max(0.001, Math.min(0.05, dt));
}

/** Multi-harmonic non-repeating buoyancy drift, each axis roughly in [-1.75, 1.75]. */
export function evalBuoyancyDrift(tSec: number, seed = 0): { x: number; y: number } {
  const t = Number.isFinite(tSec) ? tSec : 0;
  const x = Math.sin(t * 0.73 + seed) + 0.5 * Math.sin(t * 1.31 + seed * 1.7) + 0.25 * Math.cos(t * 0.41 + seed * 0.3);
  const y = Math.sin(t * 0.67 + 1.3 + seed * 0.8) + 0.5 * Math.sin(t * 1.19 + 0.4 + seed) + 0.25 * Math.cos(t * 0.43 + 2.1 + seed * 0.5);
  return { x, y };
}

/** Double-peak cardiac rhythm (systolic + dicrotic) in [0, 1], replacing a flat single sine. */
export function evalHeartbeatDoublePeak(phase: number): number {
  const c = ((phase % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) / (Math.PI * 2);
  const sys = Math.exp(-((c - 0.16) * (c - 0.16)) / (2 * 0.07 * 0.07));
  const dic = 0.42 * Math.exp(-((c - 0.40) * (c - 0.40)) / (2 * 0.09 * 0.09));
  return Math.max(0, Math.min(1, sys + dic));
}

export interface OrganicBodyState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Seconds remaining of gaze-leads-body anticipation (body holds thrust). */
  anticipation: number;
  /** +1 / -1 lateral arc side for the current trip. */
  arcSign: number;
  /** Trip progress anchor (where the current trip started). */
  tripStartX: number;
  tripStartY: number;
}

export interface OrganicBodyParams {
  targetX: number;
  targetY: number;
  dt: number;
  /** Scale factor (render scale) so speeds scale with zoom. */
  s: number;
  /** 0..1 thrust multiplier (0 during anticipation). */
  thrust?: number;
  omega?: number;
  zeta?: number;
  maxSpeed?: number;
  arcGain?: number;
}

/**
 * Continuous velocity-preserving 2nd-order spring-damper with lateral arc steering.
 * Never resets velocity on target change; mid-flight retargets curve smoothly.
 */
export function stepOrganicBody(b: OrganicBodyState, p: OrganicBodyParams): void {
  const dt = clampDt(p.dt);
  const s = Math.max(0.05, p.s || 1);
  const omega = p.omega ?? 5.2;
  const zeta = p.zeta ?? 0.86;
  const maxSpeed = (p.maxSpeed ?? 560) * s;
  const arcGain = p.arcGain ?? 0.55;
  const thrust = p.thrust ?? 1;

  const ex = p.targetX - b.x;
  const ey = p.targetY - b.y;
  const dist = Math.hypot(ex, ey);

  let ax = omega * omega * ex * thrust - 2 * zeta * omega * b.vx;
  let ay = omega * omega * ey * thrust - 2 * zeta * omega * b.vy;

  // Lateral arc curvature: push perpendicular to the start->target line, fading near arrival.
  const tripLen = Math.hypot(p.targetX - b.tripStartX, p.targetY - b.tripStartY);
  if (tripLen > 24 * s && dist > 1e-3) {
    const ux = (p.targetX - b.tripStartX) / tripLen;
    const uy = (p.targetY - b.tripStartY) / tripLen;
    const prog = Math.max(0, Math.min(1, 1 - dist / tripLen));
    const envelope = Math.sin(prog * Math.PI); // 0 at ends, peak mid-trip
    const speed = Math.hypot(b.vx, b.vy);
    const lateral = b.arcSign * arcGain * envelope * (speed * 2.2 + omega * omega * tripLen * 0.035);
    ax += -uy * lateral;
    ay += ux * lateral;
  }

  b.vx += ax * dt;
  b.vy += ay * dt;
  const spd = Math.hypot(b.vx, b.vy);
  if (spd > maxSpeed) {
    b.vx *= maxSpeed / spd;
    b.vy *= maxSpeed / spd;
  }
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  if (b.anticipation > 0) b.anticipation = Math.max(0, b.anticipation - dt);
}

/** Gaze-leads-body anticipation duration for a new trip (seconds), 90..150ms scaled by trip length. */
export function computeAnticipationSec(tripDist: number, s: number): number {
  const n = Math.max(0, Math.min(1, tripDist / (420 * Math.max(0.05, s))));
  return 0.09 + 0.06 * n;
}

/** Ballistic saccade progress: fast ease-out with slight overshoot then settle (returns ~0..1.0). */
export function evalSaccadeProgress(tRaw: number): number {
  const t = Math.max(0, Math.min(1, tRaw));
  // Main ballistic rise (ease-out quint) reaching ~1.06, then small corrective return.
  const rise = 1 - Math.pow(1 - Math.min(1, t / 0.78), 4);
  const over = 0.06 * Math.sin(Math.min(1, t / 0.78) * Math.PI);
  const settle = t > 0.78 ? (t - 0.78) / 0.22 : 0;
  const v = rise * 1.0 + over * (1 - settle);
  return t >= 1 ? 1 : v;
}

export function saccadeDurationSec(amplitudeNorm: number): number {
  const a = Math.max(0, Math.min(1.5, amplitudeNorm));
  return 0.07 + 0.06 * Math.min(1, a / 0.9); // 70..130 ms
}

/** Physiological fixation micro-motion: tiny drift + tremor, normalized gaze units. */
export function evalFixationMicroMotion(tSec: number, seed = 0): { x: number; y: number } {
  const t = tSec;
  return {
    x: 0.010 * Math.sin(t * 2.3 + seed) + 0.005 * Math.sin(t * 11.7 + seed * 2.1) + 0.003 * Math.sin(t * 37.1),
    y: 0.010 * Math.cos(t * 1.9 + seed * 1.3) + 0.005 * Math.sin(t * 13.1 + seed) + 0.003 * Math.cos(t * 41.3),
  };
}

export interface CircuitPowerState {
  /** Whether a synchronized inward electrical supply wave is currently sweeping sclera PCB veins (0 -> 1). */
  active: boolean;
  /** Normalized wavefront position along each sclera PCB trace: 0 = outer limb, 1 = iris rim. */
  progress: number;
  /** Current surge intensity (0.55 calm .. 1.35 overload). */
  strength: number;
  /** Remaining chained rapid follow-up surges (e.g. double-pulse power delivery). */
  burstRemaining: number;
  /** Countdown (sec) until next automatic power-supply wave. */
  nextIn: number;
  /** Decaying 0..1 iris-rim power intake glow when a supply wave reaches the iris. */
  irisIntake: number;
  /** Continuous wrapping 0..1 background current phase along PCB traces. */
  flowPhase: number;
  /** Current wave sweep duration in seconds. */
  duration: number;
}

export function createCircuitPowerState(firstIn = 1.4): CircuitPowerState {
  return {
    active: false,
    progress: 0,
    strength: 0.85,
    burstRemaining: 0,
    nextIn: firstIn,
    irisIntake: 0,
    flowPhase: 0,
    duration: 0.52,
  };
}

export function triggerCircuitSurge(
  p: CircuitPowerState,
  opts?: { strength?: number; doublePulse?: boolean }
): void {
  const wantStrength = Math.max(0.45, Math.min(1.4, opts?.strength ?? 0.95));
  if (!p.active) {
    p.active = true;
    p.progress = 0;
    p.strength = wantStrength;
    p.burstRemaining = opts?.doublePulse ? 1 : 0;
  } else {
    // Boost ongoing wave and queue a follow-up pulse instead of dropping the trigger
    p.strength = Math.max(p.strength, wantStrength);
    if (opts?.doublePulse || p.progress > 0.45) {
      p.burstRemaining = Math.min(2, p.burstRemaining + 1);
    }
  }
}

/**
 * Advance sclera PCB circuit-vein electrical power-supply state.
 * Sends continuous micro-currents plus event/periodic high-voltage supply waves
 * from the outer sclera limb (u=0) straight into the iris core (u=1).
 */
export function stepCircuitPower(
  p: CircuitPowerState,
  dtRaw: number,
  rand: () => number,
  opts?: { working?: boolean; intense?: boolean; alert?: boolean }
): void {
  const dt = clampDt(dtRaw);
  const working = Boolean(opts?.working);
  const intense = Boolean(opts?.intense);
  const alert = Boolean(opts?.alert);

  const baseFlowRate = alert ? 1.45 : intense ? 1.15 : working ? 0.78 : 0.38;
  p.flowPhase = (p.flowPhase + dt * baseFlowRate) % 1;
  p.duration = alert ? 0.28 : intense ? 0.34 : working ? 0.42 : 0.58;
  p.irisIntake *= Math.exp(-dt * 4.4);
  if (p.irisIntake < 0.004) p.irisIntake = 0;

  if (!p.active) {
    p.nextIn -= dt;
    if (p.nextIn <= 0) {
      triggerCircuitSurge(p, {
        strength: alert ? 1.3 : intense ? 1.15 : working ? 0.98 : 0.76,
        doublePulse: alert || intense || rand() < (working ? 0.34 : 0.2),
      });
    }
    return;
  }

  p.progress += dt / Math.max(0.14, p.duration);
  if (p.progress >= 0.72) {
    const arrive = Math.min(1, (p.progress - 0.72) / 0.28);
    const intakePeak = Math.min(1, p.strength * (0.65 + 0.35 * Math.sin(arrive * Math.PI)));
    if (intakePeak > p.irisIntake) p.irisIntake = intakePeak;
  }
  if (p.progress >= 1) {
    if (p.burstRemaining > 0) {
      p.burstRemaining -= 1;
      p.progress = 0;
      p.strength = Math.max(0.65, p.strength * 0.92);
    } else {
      p.active = false;
      p.progress = 0;
      const lo = alert ? 0.35 : intense ? 0.55 : working ? 0.9 : 1.9;
      const hi = alert ? 0.75 : intense ? 1.1 : working ? 1.75 : 3.6;
      p.nextIn = lo + rand() * (hi - lo);
    }
  }
}

export type CuriosityPhase = "wander" | "spot" | "glance" | "approach" | "inspect" | "driftAway";

export interface CuriosityState {
  phase: CuriosityPhase;
  elapsed: number;
  duration: number;
  targetX: number;
  targetY: number;
  spotId: string;
  surgeRequested: boolean;
}

export function createCuriosityState(): CuriosityState {
  return { phase: "wander", elapsed: 0, duration: 2.4, targetX: 0, targetY: 0, spotId: "", surgeRequested: false };
}

export interface CuriosityCandidate {
  id: string;
  x: number;
  y: number;
}

/**
 * Idle curiosity cycle: wander -> spot nearby real node -> saccade glance -> gentle approach
 * -> brief inspection -> circuit recharge surge & drift away -> wander.
 * Mutates state; picks targets inside safe bounds. Deterministic given rand.
 */
export function stepCuriosity(
  c: CuriosityState,
  dtRaw: number,
  bodyX: number,
  bodyY: number,
  candidates: CuriosityCandidate[],
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  rand: () => number,
  s: number
): void {
  const dt = clampDt(dtRaw);
  c.elapsed += dt;
  c.surgeRequested = false;
  const clampX = (v: number) => Math.max(bounds.minX, Math.min(bounds.maxX, v));
  const clampY = (v: number) => Math.max(bounds.minY, Math.min(bounds.maxY, v));
  const pickWander = () => {
    const ang = rand() * Math.PI * 2;
    const r = (60 + rand() * 120) * s;
    c.targetX = clampX(bodyX + Math.cos(ang) * r);
    c.targetY = clampY(bodyY + Math.sin(ang) * r);
  };

  switch (c.phase) {
    case "wander": {
      if (c.elapsed === dt) pickWander();
      if (c.elapsed >= c.duration) {
        // Look for a nearby real node to get curious about
        let best: CuriosityCandidate | null = null;
        let bestD = Infinity;
        const start = candidates.length > 0 ? Math.floor(rand() * candidates.length) : 0;
        for (let i = 0; i < candidates.length; i++) {
          const cand = candidates[(start + i) % candidates.length];
          const d = Math.hypot(cand.x - bodyX, cand.y - bodyY);
          if (d > 50 * s && d < 380 * s && d < bestD) {
            best = cand;
            bestD = d;
          }
        }
        c.elapsed = 0;
        if (best && rand() < 0.75) {
          c.phase = "spot";
          c.spotId = best.id;
          c.duration = 0.25;
        } else {
          pickWander();
          c.duration = 2.2 + rand() * 2.0;
        }
      }
      break;
    }
    case "spot":
      if (c.elapsed >= c.duration) {
        c.phase = "glance";
        c.elapsed = 0;
        c.duration = 0.7 + rand() * 0.5;
      }
      break;
    case "glance":
      if (c.elapsed >= c.duration) {
        c.phase = "approach";
        c.elapsed = 0;
        c.duration = 1.6 + rand() * 0.8;
      }
      break;
    case "approach":
      if (c.elapsed >= c.duration) {
        c.phase = "inspect";
        c.elapsed = 0;
        c.duration = 1.2 + rand() * 1.0;
      }
      break;
    case "inspect":
      if (c.elapsed >= c.duration) {
        c.phase = "driftAway";
        c.elapsed = 0;
        c.duration = 1.8 + rand() * 1.0;
        c.surgeRequested = true;
        const away = Math.atan2(bodyY - c.targetY, bodyX - c.targetX) + (rand() - 0.5) * 1.2;
        const r = (90 + rand() * 90) * s;
        c.targetX = clampX(bodyX + Math.cos(away) * r);
        c.targetY = clampY(bodyY + Math.sin(away) * r);
      }
      break;
    case "driftAway":
      if (c.elapsed >= c.duration) {
        c.phase = "wander";
        c.elapsed = 0;
        c.duration = 2.0 + rand() * 2.0;
        c.spotId = "";
        pickWander();
      }
      break;
  }
}

/** Elastic springy vessel retraction: returns next reach & velocity (underdamped, slight soft rebound near end). */
export function stepElasticRetraction(reach: number, vel: number, dtRaw: number): { reach: number; vel: number } {
  const dt = clampDt(dtRaw);
  const omega = 7.5;
  const zeta = 0.62;
  const a = -omega * omega * reach - 2 * zeta * omega * vel;
  let v = vel + a * dt;
  let r = reach + v * dt;
  if (r < 0) {
    r = 0;
    v = 0;
  }
  return { reach: r, vel: v };
}

/**
 * Estimate rigid camera transform (uniform scale k about origin + translation) between two frames
 * from persistent node screen positions, using per-axis medians (robust to a few moving nodes).
 * prev/next are parallel arrays. Returns null if fewer than 2 matches.
 */
export function estimateCameraShift(
  prevX: ArrayLike<number>,
  prevY: ArrayLike<number>,
  nextX: ArrayLike<number>,
  nextY: ArrayLike<number>,
  n: number,
  k: number,
  scratchX: number[],
  scratchY: number[]
): { tx: number; ty: number; inliers: number } | null {
  if (n < 2) return null;
  scratchX.length = 0;
  scratchY.length = 0;
  for (let i = 0; i < n; i++) {
    scratchX.push(nextX[i] - k * prevX[i]);
    scratchY.push(nextY[i] - k * prevY[i]);
  }
  scratchX.sort((a, b) => a - b);
  scratchY.sort((a, b) => a - b);
  const mid = n >> 1;
  const tx = n % 2 ? scratchX[mid] : (scratchX[mid - 1] + scratchX[mid]) * 0.5;
  const ty = n % 2 ? scratchY[mid] : (scratchY[mid - 1] + scratchY[mid]) * 0.5;
  let inliers = 0;
  for (let i = 0; i < n; i++) {
    if (Math.hypot(nextX[i] - k * prevX[i] - tx, nextY[i] - k * prevY[i] - ty) < 1.5) inliers++;
  }
  return { tx, ty, inliers };
}

/**
 * Asymmetric travelling electric current packet along a sclera PCB circuit-vein.
 * u in [0, 1] runs from outer sclera perimeter (0) inward toward the iris/pupil core (1).
 * phase in [0, 1) is the leading-edge position of the primary charge packet.
 * Returns normalized energy in [0, 1] with a sharp bright leading edge and smooth trailing tail.
 */
export function evalCircuitVeinCurrent(
  u: number,
  phase: number,
  surge: number,
  packetCount: 1 | 2 = 1
): number {
  let best = 0;
  const count = packetCount === 2 ? 2 : 1;
  for (let p = 0; p < count; p++) {
    const head = (phase + p * 0.5) % 1;
    // Distance behind the moving head along inward direction (u <= head means trailing behind head)
    let behind = head - u;
    if (behind < -0.5) behind += 1;
    else if (behind > 0.5) behind -= 1;
    // Sharp leading front (ahead of head: sigma=0.022), smooth glowing electric tail (behind head: sigma=0.095)
    const sigma = behind >= 0 ? 0.095 : 0.022;
    const v = Math.exp(-(behind * behind) / (2 * sigma * sigma));
    if (v > best) best = v;
  }
  const boost = Math.max(0, Math.min(1, surge));
  return Math.min(1, best * (0.85 + 0.45 * boost) + boost * 0.22);
}

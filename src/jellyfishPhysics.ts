import { kernel, floats } from "./pulseKernel";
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
  return kernel().pull(tRaw);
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
  const n = cluster.length;
  const data = floats(Math.max(5, 2 * (allCoords.size + n)));
  let k = 0;
  for (const c of cluster) { data[k++] = c.pt.x; data[k++] = c.pt.y; }
  const ids = n > 3 ? new Set(cluster.map(c => c.nodeId)) : undefined;
  allCoords.forEach((pt, id) => {
    if (ids ? ids.has(id) : id === cluster[0]?.nodeId || id === cluster[1]?.nodeId || id === cluster[2]?.nodeId) return;
    data[k++] = pt.x; data[k++] = pt.y;
  });
  kernel().centroid(n, k / 2, gs, width, height);
  return { cx: data[0], cy: data[1], rawCx: data[2], rawCy: data[3], repulsionMag: data[4] };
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
  const v = floats(20);
  kernel().trace(pFrom.x, pFrom.y + (routing?.fromDy ?? 0), pTo.x, pTo.y + (routing?.toDy ?? 0),
    laneIdx, +isLeftDock, width, routing?.busX ?? NaN);
  const pts: Point2D[] = [];
  for (let i = 0; i < 12; i += 2)pts.push({ x: v[i], y: v[i + 1] });
  return {    pts, busX: v[4], chamfer: v[18], stubFromX: v[2], stubToX: v[8],
    laneIdx: v[19], totalLen: v[17], segLens: [v[12], v[13], v[14], v[15], v[16]]  };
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
  return kernel().ease(tRaw);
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
  const r = floats(7);
  kernel().gaze(dx, dy, eyeballRadius, maxRatio, fullLookDist);
  return { offsetX: r[0], offsetY: r[1], angle: r[2], normDist: r[3], foreshorten: r[4], scleraParallaxX: r[5], scleraParallaxY: r[6] };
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
  const r = floats(3);
  const done = !!kernel().idle_gaze(fromX, fromY, toX, toY, elapsedSec, durationSec);
  return { x: r[0], y: r[1], progress: r[2], done };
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
  const surgeIntensity = kernel().blood(uRaw, phase, +(kind === "vein"));
  return { swell: 1 + (kind === "vein" ? 0.42 : 0.45) * surgeIntensity, surgeIntensity };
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
  return kernel().bus(portOuterX, laneIdx, laneCount, +isLeftDock, width, 0);
}


/** Innermost lane no overlapping live trace holds. Existing traces keep their own lane. */
export function allocateInnermostPcbLane(
  held: Array<{ lane: number; y1: number; y2: number }>,
  y1: number,
  y2: number,
  padding = 6,
  maxLanes = PCB_MAX_LANES
): number {
  const v = floats(3 * held.length);
  let i = 0;
  for (const h of held) { v[i++] = h.lane; v[i++] = h.y1; v[i++] = h.y2; }
  return kernel().inner_lane(held.length, y1, y2, padding, maxLanes);
}

/** Fixed lane positions: lane 0 hugs the avatar, later lanes step outward, independent of how many are live. */
export function computeFixedPcbLaneBusX(portOuterX: number, laneIdx: number, isLeftDock: boolean, width: number): number {
  return kernel().bus(portOuterX, laneIdx, PCB_MAX_LANES, +isLeftDock, width, 1);
}

/** First free port slot: 0, then alternating above and below. */
export function allocatePortSlot(held: number[], step = PCB_PORT_SLOT_STEP): number {
  floats(held.length).set(held);
  return kernel().port(held.length, step);
}

/** Lift a trace colour for dark backgrounds: keep hue, lightness >= 64%, saturation >= 85% unless grey. */
export function liftDarkTraceRgb(rgb: string): string {
  const [r, g, b] = rgb.split(",");
  const value = kernel().lift(+r, +g, +b);
  return [value >>> 16, (value >> 8) & 255, value & 255].join(", ");
}

/** Transfer packet reaches the destination early and the trace holds until it has arrived. */
export function pcbTransferFrame(elapsed: number, durationMs: number, travelMs = 400, renewed = false): { alpha: number; progress: number; arrival: number } {
  const v = floats(3);
  kernel().transfer(elapsed, durationMs, travelMs, +renewed);
  return { alpha: v[0], progress: v[1], arrival: v[2] };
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
  return kernel().pupil(workload);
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
  return kernel().workload(activeTargets, contextLoad, +dropletFlow, +working);
}

/** Asymmetric pupil reflex damping: dilates fast (tau 0.35s), constricts slowly (tau 0.9s). */
export function stepPupilRatio(current: number, target: number, dt: number): number {
  return kernel().pupil_step(current, target, dt);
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
  const v = floats(4);
  const moving = !!kernel().camera(errX, errY, vx, vy, dt, opts?.deadzonePx ?? 22, opts?.stiffness ?? 6.8, opts?.damping ?? 4.8, opts?.maxSpeed ?? 960);
  return { dx: v[0], dy: v[1], vx: v[2], vy: v[3], moving };
}

// ==== ORGANIC EYEBALL BIOMECHANICS (gaze-leads-body, curved spring locomotion, saccades, circuit power-supply, curiosity) ====

export function clampDt(dt: number): number {
  return kernel().frame_dt(dt);
}

/** Multi-harmonic non-repeating buoyancy drift, each axis roughly in [-1.75, 1.75]. */
export function evalBuoyancyDrift(tSec: number, seed = 0): { x: number; y: number } {
  const v = floats(2); kernel().drift(tSec, seed); return { x: v[0], y: v[1] };
}

/** Double-peak cardiac rhythm (systolic + dicrotic) in [0, 1], replacing a flat single sine. */
export function evalHeartbeatDoublePeak(phase: number): number {
  return kernel().heartbeat(phase);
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
  const v = floats(5);
  kernel().body(b.x, b.y, b.vx, b.vy, b.anticipation, b.arcSign, b.tripStartX, b.tripStartY,
    p.targetX, p.targetY, p.dt, p.s, p.thrust ?? 1, p.omega ?? 5.2, p.zeta ?? 0.86, p.maxSpeed ?? 560, p.arcGain ?? 0.55);
  b.x = v[0]; b.y = v[1]; b.vx = v[2]; b.vy = v[3]; b.anticipation = v[4];
}

/** Gaze-leads-body anticipation duration for a new trip (seconds), 90..150ms scaled by trip length. */
export function computeAnticipationSec(tripDist: number, s: number): number {
  return kernel().anticipation(tripDist, s);
}

/** Curved gaze shift, followed by a small landing adjustment. */
export function evalSaccadePoint(progress: number, onset: number, x: number, y: number, tx: number, ty: number) {
  const v = floats(2);
  kernel().eye_glance(progress, onset, x, y, tx, ty);
  return { x: v[0], y: v[1] };
}

export function saccadeDurationSec(amplitudeNorm: number): number {
  return kernel().saccade_time(amplitudeNorm);
}

/** Physiological fixation micro-motion: tiny drift + tremor, normalized gaze units. */
export function evalFixationMicroMotion(tSec: number, seed = 0): { x: number; y: number } {
  const v = floats(2); kernel().fixation(tSec, seed); return { x: v[0], y: v[1] };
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
const phases: CuriosityPhase[] = ["wander", "spot", "glance", "approach", "inspect", "driftAway"];

export function stepCuriosity(
  c: CuriosityState,
  dtRaw: number,
  bodyX: number,
  bodyY: number,
  candidates: CuriosityCandidate[] | (() => CuriosityCandidate[]),
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  rand: () => number,
  s: number
): void {
  const dt = clampDt(dtRaw);
  c.elapsed += dt;
  c.surgeRequested = false;
  if (c.elapsed < c.duration && !(c.phase === "wander" && c.elapsed === dt)) return;

  const advance = (phase: number, spot: boolean, a: number, b = 0, d = 0) => {
    const row = floats(4);
    kernel().curiosity(phase, +spot, bodyX, bodyY, c.targetX, c.targetY, s,
      bounds.minX, bounds.minY, bounds.maxX, bounds.maxY, a, b, d);
    c.targetX = row[2];
    c.targetY = row[3];
    if (phase >= 0) {
      c.phase = phases[row[0]];
      c.duration = row[1];
      c.elapsed = 0;
      c.surgeRequested = c.phase === "driftAway";
      if (phase === 5) c.spotId = "";
    }
  };
  if (c.phase === "wander" && c.elapsed === dt) advance(-1, false, rand(), rand());
  if (c.elapsed < c.duration) return;
  const phase = phases.indexOf(c.phase);
  if (phase === 0) {
    const list = typeof candidates === "function" ? candidates() : candidates;
    const points = floats(list.length * 2);
    for (let i = 0; i < list.length; i++) { points[2 * i] = list[i].x; points[2 * i + 1] = list[i].y; }
    const best = list.length ? kernel().seek(list.length, rand(), bodyX, bodyY, s) : -1;
    if (best >= 0 && rand() < 0.75) {
      c.spotId = list[best].id;
      advance(phase, true, 0);
      return;
    }
  }
  if (phase === 0 || phase >= 4) advance(phase, false, rand(), rand(), rand());
  else advance(phase, false, rand());
}

/** Elastic springy vessel retraction: returns next reach & velocity (underdamped, slight soft rebound near end). */
export function stepElasticRetraction(reach: number, vel: number, dtRaw: number): { reach: number; vel: number } {
  const v = floats(2); kernel().retract(reach, vel, dtRaw); return { reach: v[0], vel: v[1] };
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
): { tx: number; ty: number; inliers: number } | null {
  if (n < 2) return null;
  const data = floats(n * 6);
  for (let i = 0; i < n; i++) {
    const j = i * 4;
    data[j] = prevX[i]; data[j + 1] = prevY[i]; data[j + 2] = nextX[i]; data[j + 3] = nextY[i];
  }
  const inliers = kernel().shift(n, k);
  return { tx: data[0], ty: data[1], inliers };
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
  return kernel().charge(u, phase, surge, packetCount);
}

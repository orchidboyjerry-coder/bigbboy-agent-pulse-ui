import { kernel, floats } from "./pulseKernel";
import { drawContactLight, drawVessel, vesselCurve, vesselWidth, vesselGroupReach, drawTouchFlash, VESSEL_RETRACT_MS, VESSEL_STAGGER_MS, VesselStyle } from "./livingVessel";
import { getRuntimeStrings, getStrings, getExtStrings } from "./i18n";
import { cx as codexLabel } from "./codexI18n";
import { chooseZoneStation, pushOutOfZones, EyeballZones } from "./graphLayout";
import {
  computeEyeballGaze,
  computeMultiNodeCentroid,
  EYEBALL_MAX_GAZE_RATIO,
  EYEBALL_IDLE_GAZE_MIN_R,
  EYEBALL_IDLE_GAZE_MAX_R,
  EYEBALL_PUPIL_CORNEA_SHIFT,
  computeEyeballWorkload,
  computePupilRatioForWorkload,
  stepPupilRatio,
  EYEBALL_RADIUS,
  EYEBALL_SCALE_UP,
  VesselTips,
  EyeballGazeState,
  getVesselFlowSpec,
  clampDt,
  evalBuoyancyDrift,
  evalHeartbeatDoublePeak,
  stepOrganicBody,
  computeAnticipationSec,
  evalSaccadePoint,
  saccadeDurationSec,
  evalFixationMicroMotion,
  createCuriosityState,
  stepCuriosity,
  estimateCameraShift,
  OrganicBodyState,
  CuriosityState,
  CuriosityCandidate,
} from "./jellyfishPhysics";

export interface ScreenPoint {
  x: number;
  y: number;
}

export type CodexTargetMode = "read" | "write" | "amber" | "error";

export interface CodexJellyfishTargetInput {
  query: string;
  mode: CodexTargetMode;
  dashed?: boolean;
  label?: string;
  protectedHit?: boolean;
}

export interface CodexJellyfishSignal {
  /** A native dispatch owns its targets independently of file-tail activity. */
  taskId?: string;
  threadId?: string;
  observerName?: string;
  terminal?: boolean;
  activityOnly?: boolean;
  replayOnly?: boolean;
  state: "reading" | "thinking" | "writing" | "command" | "waiting" | "error" | "complete" | "cancelled";
  targets: CodexJellyfishTargetInput[];
  contextLoad?: number; // 0..1
  label?: string;
  alertReason?: string;
  protectedHit?: boolean;
  isTest?: boolean;
  /** True only when the scheduler deliberately starts a new sample. */
  demoRound?: boolean;
  ttlMs?: number;
  cwd?: string;
  isExternalRepo?: boolean;
}

export interface CodexJellyfishHoverInfo {
  title: string;
  stateLabel: string;
  detail: string;
  alertReason: string;
  contextLoadPct: number;
  targets: Array<{ label: string; mode: CodexTargetMode; dashed: boolean }>;
  isTest: boolean;
}

export interface CodexHistoryEntry {
  taskId?: string;
  ts: number;
  state: CodexJellyfishSignal["state"];
  label: string;
  alertReason: string;
  contextLoad: number;
  cwd: string;
  protectedHit: boolean;
  isTest: boolean;
  targets: Array<{
    query: string;
    nodeId: string;
    label: string;
    mode: CodexTargetMode;
    dashed: boolean;
    protectedHit: boolean;
  }>;
}

export interface CodexJellyfishInspectSnapshot {
  observerName?: string;
  visible: boolean;
  brainPt: ScreenPoint | null;
  state: CodexJellyfishSignal["state"];
  stateLabel: string;
  detail: string;
  alertReason: string;
  hasAlert: boolean;
  cwd: string;
  contextLoadPct: number;
  isTest: boolean;
  targets: Array<{
    nodeId: string;
    query: string;
    label: string;
    mode: CodexTargetMode;
    dashed: boolean;
    protectedHit: boolean;
  }>;
  history: CodexHistoryEntry[];
  replaying: boolean;
  replayPaused: boolean;
  replayProgress: number;
}

interface ActiveTarget {
  taskId?: string;
  threadId?: string;
  query: string;
  mode: CodexTargetMode;
  dashed: boolean;
  label: string;
  protectedHit: boolean;
  expiresAt: number;
  observation: number;
  isTest: boolean;
}

interface ResolvedTarget {
  nodeId: string;
  pt: ScreenPoint;
  mode: CodexTargetMode;
  dashed: boolean;
  label: string;
  protectedHit: boolean;
  weight: number;
}

interface RetractingTentacle {
  nodeId: string;
  pt: ScreenPoint;
  mode: CodexTargetMode;
  dashed: boolean;
  reach: number;
  vel?: number;
  style?: VesselStyle;
  /** performance.now() when the retraction started (section 20: drawn retract). */
  retractAt?: number;
  order?: number;
  group?: number;
  /** Section 22: same seed and width as when the vessel was extended. */
  seed?: number;
  widthK?: number;
}

/** Section 18 eyeball-only states. */
export type EyeMood = "none" | "command" | "cancelled" | "think" | "wait" | "error" | "pending" | "summon" | "complete";

type CodexGateMode = "normal" | "handover" | "alert";
type MovePhase = "hover" | "orient" | "cast" | "latch" | "pull" | "settle";

interface Palette {
  bgCutout: string;
  read: string;
  readGlow: string;
  write: string;
  writeGlow: string;
  amber: string;
  amberGlow: string;
  red: string;
  redGlow: string;
  emerald: string;
  emeraldBright: string;
  accent: string;
  specCore: string;
  beadCore: string;
}

const PAL: Record<"dark" | "light", Palette> = {
  dark: {
    bgCutout: "rgba(6, 9, 18, 0.94)",
    read: "#4895C9",
    readGlow: "rgba(72, 149, 201, 0.36)",
    write: "#E05252",
    writeGlow: "rgba(224, 82, 82, 0.36)",
    amber: "#FBBF24",
    amberGlow: "rgba(251, 191, 36, 0.36)",
    red: "#E11D48",
    redGlow: "rgba(225, 29, 72, 0.42)",
    emerald: "#10B981",
    emeraldBright: "#34D399",
    accent: "#94A3B8",
    specCore: "rgba(248, 250, 252, 0.92)",
    beadCore: "#FFFFFF",
  },
  light: {
    bgCutout: "rgba(255, 255, 255, 0.96)",
    read: "#0284C7",
    readGlow: "rgba(2, 132, 199, 0.28)",
    write: "#E11D48",
    writeGlow: "rgba(225, 29, 72, 0.28)",
    amber: "#D97706",
    amberGlow: "rgba(217, 119, 6, 0.28)",
    red: "#DC2626",
    redGlow: "rgba(220, 38, 38, 0.32)",
    emerald: "#059669",
    emeraldBright: "#10B981",
    accent: "#475569",
    specCore: "rgba(255, 255, 255, 0.88)",
    beadCore: "#FFFFFF",
  },
};

// Local radius of the porcelain-white biomechanical eyeball sphere
const EYEBALL_R = EYEBALL_RADIUS;
const EYE_K = EYEBALL_SCALE_UP;

// Concept-matched 360-deg spherical PCB circuit-vein network (matches eyeball-concept.jpg):
// Defined in iris-centered spherical polar coordinates (angDeg: 0=right, 90=down, 180=left/vessel-root, -90=up;
// polarDeg: 26=iris rim -> 88=outer sclera limb).
// Generates 18 radial PCB trunks + 45-deg orthogonal/diagonal dogleg jogs + forked sub-branches + crisp hollow via pads,
// covering the entire porcelain sclera with coral-red (blood-root side) -> steel-blue -> emerald-teal gradients.
interface SphereTraceSpec {
  pts3d: Array<[number, number, number]>; // unit sphere points (x, y, z) where +z faces viewer (iris center)
  tone: "coral" | "steel" | "emerald";
  isBranch: boolean;
  phase: number;
  pad?: { pt: [number, number, number]; tone: "coral" | "steel" | "emerald" };
  midPad?: { pt: [number, number, number]; tone: "coral" | "steel" | "emerald" };
}

function polarToSphere(angDeg: number, polarDeg: number): [number, number, number] {
  const a = (angDeg * Math.PI) / 180;
  const p = (polarDeg * Math.PI) / 180;
  const sp = Math.sin(p);
  return [sp * Math.cos(a), sp * Math.sin(a), Math.cos(p)];
}

function densifyPolarPath(pts: Array<[number, number]>, stepDeg = 3.2): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [a0, p0] = pts[i];
    const [a1, p1] = pts[i + 1];
    const dist = Math.hypot((a1 - a0) * Math.sin(((p0 + p1) * 0.5 * Math.PI) / 180), p1 - p0);
    const steps = Math.max(1, Math.ceil(dist / stepDeg));
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      out.push(polarToSphere(a0 + (a1 - a0) * t, p0 + (p1 - p0) * t));
    }
  }
  const last = pts[pts.length - 1];
  out.push(polarToSphere(last[0], last[1]));
  return out;
}

const SPHERE_TRACES: SphereTraceSpec[] = (() => {
  const traces: SphereTraceSpec[] = [];
  // Deterministic PRNG for organic yet crisp PCB layout across all 360 degrees
  let seed = 20261226;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // 18 radial sectors covering 360 deg around the iris (vessel-entry side centered at 165 deg = lower-left/left)
  const sectorCount = 18;
  for (let i = 0; i < sectorCount; i++) {
    const baseAng = i * (360 / sectorCount) + (rand() - 0.5) * 4.5;
    // Angular distance from lower-left vessel entry (~160 deg)
    let dRoot = Math.abs(((baseAng - 160 + 540) % 360) - 180);
    const nearRoot = dRoot < 68;
    const tone: "coral" | "steel" | "emerald" =
      nearRoot
        ? (i % 3 === 0 ? "steel" : "coral")
        : i % 5 === 0
          ? "coral"
          : i % 2 === 0
            ? "steel"
            : "emerald";

    // Build crisp 45-degree PCB polyline wrapping from back hemisphere (118 deg) inward to tuck cleanly under iris rim (22..25 deg)
    const startPolar = 118 + (rand() - 0.5) * 6;
    const reachIris = i % 3 !== 2; // 2/3 tuck cleanly into iris rim, 1/3 terminate mid-sclera with a crisp hollow pad
    const endPolar = reachIris ? 22.5 + rand() * 2.8 : 40 + rand() * 14;
    const jogDir = i % 2 === 0 ? 1 : -1;
    const p1 = 68 + (rand() - 0.5) * 6;
    const p2 = p1 - (8 + rand() * 5);
    const jog1 = jogDir * (7 + rand() * 5);
    const pts: Array<[number, number]> = [
      [baseAng, startPolar],
      [baseAng, p1],
      [baseAng + jog1, p2],
    ];

    let curAng = baseAng + jog1;
    let curPolar = p2;
    if (curPolar - endPolar > 18) {
      const p3 = curPolar - (7 + rand() * 5);
      const p4 = p3 - (6 + rand() * 4);
      const jog2 = (rand() > 0.45 ? -jogDir : jogDir) * (6 + rand() * 4.5);
      pts.push([curAng, p3], [curAng + jog2, p4]);
      curAng += jog2;
      curPolar = p4;
    }
    pts.push([curAng, endPolar]);

    const pts3d = densifyPolarPath(pts);
    const endPt = pts3d[pts3d.length - 1];
    const trunkPadTone: "coral" | "steel" | "emerald" =
      tone === "coral" ? "coral" : i % 4 === 0 ? "coral" : tone;

    traces.push({
      pts3d,
      tone,
      isBranch: false,
      phase: (i * 0.137) % 1,
      pad: !reachIris ? { pt: endPt, tone: trunkPadTone } : undefined,
      midPad: reachIris && i % 3 === 0 ? { pt: pts3d[Math.floor(pts3d.length * 0.55)], tone: trunkPadTone } : undefined,
    });

    // Companion parallel PCB trace (offset by ~4.5 deg) for authentic circuit-board bus feel
    if (i % 2 === 0 || nearRoot) {
      const busOff = jogDir * (4.2 + rand() * 1.6);
      const compEnd = reachIris ? Math.max(29, endPolar + 8 + rand() * 8) : Math.max(36, endPolar - 4);
      const compPts: Array<[number, number]> = pts
        .map(([a, p]): [number, number] => [a + busOff, p])
        .filter(([, p]) => p >= compEnd);
      if (compPts.length >= 2) {
        compPts.push([compPts[compPts.length - 1][0], compEnd]);
        const comp3d = densifyPolarPath(compPts);
        const compTone: "coral" | "steel" | "emerald" =
          nearRoot && tone === "coral" ? "steel" : tone === "steel" ? "emerald" : "steel";
        traces.push({
          pts3d: comp3d,
          tone: compTone,
          isBranch: true,
          phase: (i * 0.137 + 0.08) % 1,
          pad: i % 4 === 0 ? { pt: comp3d[comp3d.length - 1], tone: compTone } : undefined,
        });
      }
    }

    // 45-degree PCB fork branch splitting off mid-trunk with a crisp hollow via pad
    const forkSide = -jogDir;
    const forkStartPolar = 58 + (rand() - 0.5) * 10;
    const forkAng0 = baseAng + (forkStartPolar < p2 ? jog1 : 0);
    const forkAng1 = forkAng0 + forkSide * (9 + rand() * 5);
    const forkMidPolar = forkStartPolar - (8 + rand() * 4);
    const forkEndPolar = Math.max(31, forkMidPolar - (7 + rand() * 8));
    const branchTone: "coral" | "steel" | "emerald" =
      nearRoot && i % 2 === 1 ? "coral" : i % 3 === 0 ? "emerald" : "steel";
    const branch3d = densifyPolarPath([
      [forkAng0, forkStartPolar],
      [forkAng1, forkMidPolar],
      [forkAng1, forkEndPolar],
    ]);
    traces.push({
      pts3d: branch3d,
      tone: branchTone,
      isBranch: true,
      phase: (i * 0.193 + 0.31) % 1,
      pad: { pt: branch3d[branch3d.length - 1], tone: nearRoot ? "coral" : branchTone },
    });
  }

  return traces;
})();

/**
 * Exact rigid-body shortest-arc 3D sphere rotation mapping north pole (0, 0, 1)
 * directly onto the iris center (gx, gy, sqrt(1 - gx^2 - gy^2)).
 * Guarantees sclera PCB veins stay 100% locked to the iris & pupil at every gaze angle.
 */
const boundMeshes = new WeakSet<object>();
const sphereSize = SPHERE_TRACES.reduce((n, t) => n + t.pts3d.length + Number(!!t.pad) + Number(!!t.midPad), 0);
function projectCircuits(gx: number, gy: number, time: number, surge: number, packets: number) {
  const engine = kernel();
  if (!boundMeshes.has(engine)) {
    const mesh = floats(sphereSize * 5);
    let i = 0;
    const put = (p: [number, number, number], u: number, phase: number) => {
      mesh[i++] = p[0]; mesh[i++] = p[1]; mesh[i++] = p[2]; mesh[i++] = u; mesh[i++] = phase;
    };
    for (const t of SPHERE_TRACES) {
      const n = t.pts3d.length;
      for (let j = 0; j < n; j++)put(t.pts3d[j], (j + 0.5) / Math.max(1, n - 1), t.phase);
      if (t.pad) put(t.pad.pt, 0.86, t.phase);
      if (t.midPad) put(t.midPad.pt, 0.46, t.phase);
    }
    engine.set_sphere(sphereSize);
    boundMeshes.add(engine);
  }
  const projected = floats(sphereSize * 4);
  engine.sphere_frame(gx, gy, time, surge, packets);
  return projected;
}


const IDLE_FADE_DELAY_MS = 15000;
const FADE_OUT_MS = 850;
const STALL_ALERT_MS = 25000;

function modePriority(m: CodexTargetMode): number {
  if (m === "error") return 4;
  if (m === "write") return 3;
  if (m === "amber") return 2;
  return 1;
}

function basenameOf(p: string): string {
  const norm = p.replace(/\\/g, "/");
  const idx = norm.lastIndexOf("/");
  const base = idx >= 0 ? norm.slice(idx + 1) : norm;
  return base.replace(/\.md$/i, "");
}

/**
 * Sample-accurate distance hit-test along a rendered tentacle polyline.
 * Clamps normalized curve parameter t to [minT, maxT] (default maxT = 0.90)
 * so clicks near the target Obsidian node are never stolen by the tentacle.
 */
export function hitTestTentacleCurve(
  mx: number,
  my: number,
  pts: ReadonlyArray<ScreenPoint>,
  maxDist: number,
  minT = 0.12,
  maxT = 0.90
): number | null {
  if (pts.length < 2) return null;
  const points = floats(pts.length * 2);
  for (let i = 0; i < pts.length; i++) {
    points[2 * i] = pts[i].x;
    points[2 * i + 1] = pts[i].y;
  }
  const distance = kernel().curve_distance(pts.length, mx, my, maxDist, minT, maxT);
  return distance < 0 ? null : distance;
}

export class CodexJellyfishRenderer {
  private targets = new Map<string, ActiveTarget>();
  private state: CodexJellyfishSignal["state"] = "reading";
  // -1 means the runtime has supplied no measurement. Zero is a valid sample.
  private contextLoad = -1;
  private workUntil = 0;
  private observation = 0;
  private terminal = false;
  private manualFocus?: { node: string; detail: string; until: number };
  private blinkAt = 3.7;
  private aperture = 0;
  private detailLabel = "";
  private alertReason = "";
  private hasAlert = false;
  private consecutiveErrors = 0;
  private isTest = false;
  private observerName?: string;
  private active = false;
  private language = "auto";

  public setLanguage(lang?: string): void {
    this.language = lang || "auto";
  }
  private lastEventAt = 0;
  private idleSince = 0;
  private idlePatrolHold = false;
  private handoverUntil = 0;

  // Spatial physics state
  private x = 0;
  private y = 0;
  private vx = 0;
  private vy = 0;
  private motionEnergy = 0;
  private targetX = 0;
  private targetY = 0;
  private initializedPos = false;
  private followLocked = false;
  private isHovered = false;
  private radarExpand = 0;

  public setHovered(hovered: boolean): void {
    this.isHovered = hovered;
  }
  private followToastText = "";
  private followToastUntil = 0;
  private pendingDraw: {
    perfNow: number;
    nowMs: number;
    dt: number;
    isDarkTheme: boolean;
    width: number;
    height: number;
    s: number;
    alpha: number;
    beat: number;
    P: typeof PAL.dark;
    gateMode: CodexGateMode;
    finalGaze: ReturnType<typeof computeEyeballGaze>;
    drawX: number;
    drawY: number;
    grappleReach: number;
    grappleTaut: number;
    cluster: ResolvedTarget[];
    hasSend: boolean;
    hasReceive: boolean;
    isIdle: boolean;
    isWorking: boolean;
    bodyScaleX: number;
    bodyScaleY: number;
    stretchAngle: number;
    currentSurge: number;
  } | null = null;
  private lastPerfNow = NaN;
  private currentAlpha = 0;
  private appearAlpha = 0;
  private currentScale = 2.0;
  private lastResolved: ResolvedTarget[] = [];
  private lastTentacleCurves = new Map<string, ScreenPoint[]>();
  private activeEditorNodeId: string | null = null;

  // 6-stage biological locomotion state machine
  private movePhase: MovePhase = "hover";
  private pullStartX = 0;
  private pullStartY = 0;
  private pullEndX = 0;
  private pullEndY = 0;
  private overshootX = 0;
  private overshootY = 0;
  private grappleHookPt: ScreenPoint = { x: 0, y: 0 };
  private grappleHookMode: CodexTargetMode = "write";

  // Underwater inertia visuals: brake wake & return propulsion jet ring
  private brakeWakeProg = 0;
  private brakeWakeActive = false;
  private brakeWakeX = 0;
  private brakeWakeY = 0;
  private brakeWakeAngle = 0;
  private brakeWakeStrength = 0;
  private jetRingProg = 0;
  private jetRingActive = false;
  private jetRingX = 0;
  private jetRingY = 0;
  private jetRingStrength = 0;

  // 2.5D spherical eyeball gaze & slow lifelike idle looking state (NO whole-body rotation!)
  private gazeNormX = 0.52;
  private gazeNormY = -0.34;
  private idleGazeToX = 0.52;
  private idleGazeToY = -0.34;
  private idleGazeElapsed = 0;
  private idleGazeDuration = 2.1;
  private idleGazeSeed = 20261226;

  private focusNodeId = "";
  private focusFlash = 0;
  private heartbeatPhase = 0;
  private retracting: RetractingTentacle[] = [];

  // Organic biomechanics state
  private body: OrganicBodyState = { x: 0, y: 0, vx: 0, vy: 0, anticipation: 0, arcSign: 1, tripStartX: 0, tripStartY: 0 };
  private simTime = 0;
  private gazeTime = 0;
  private destX = 0;
  private destY = 0;
  private destInit = false;
  private buoyancyAmp = 0;
  private stretchAmt = 0;
  private stretchAngle = 0;
  private recoilX = 0;
  private recoilY = 0;
  private recoilVX = 0;
  private recoilVY = 0;
  private alertTremble = 0;
  private lastSeenState: CodexJellyfishSignal["state"] | "" = "";
  private lastSeenAlert = false;
  private lastSeenEventAt = 0;
  private saccadeActive = false;
  private saccadeT = 0;
  private saccadeDur = 0.1;
  private saccadeFromX = 0;
  private saccadeFromY = 0;
  private saccadeToX = 0;
  private saccadeToY = 0;
  private gazeGoalKey = "";
  private microSaccX = 0;
  private microSaccY = 0;
  private microNextIn = 0.6;
  private harvestAngle = NaN;
  private pausedBearing = NaN;
  private harvestSince = 0;
  // One pass per connection, independent of endpoint order and camera motion.
  private attention = { seen: new Set<string>(), current: "", elapsed: 0, task: "" };
  private patrolAttention = { seen: new Set<string>(), current: "", elapsed: 0 };
  private resetAttention(task = ""): void {
    this.attention = { seen: new Set<string>(), current: "", elapsed: 0, task };
  }
  private startledWide = 0;
  private circuitSurge = 0;
  private curiosity: CuriosityState = createCuriosityState();
  private followHoldX = 0;
  private followHoldY = 0;
  private followHoldSpotId = "";
  private externalRepo = false;
  private protectedSignal = false;
  private pendingNodeId: string | null = null;
  private summonPt: ScreenPoint | null = null;
  private completeAt = -1e9;
  private eyeMood: EyeMood = "none";
  /** Section 22: vessels actually drawn on the last frame (keyed by node). */
  private vesselDrawn = new Map<string, { style: VesselStyle; seed: number; widthK: number; born: number; reach: number; pt: ScreenPoint; touchedAt?: number }>();
  private errorFlashAt = new Map<string, number>();
  private curiosityCands: CuriosityCandidate[] = [];
  private camIds: string[] = [];
  private camPrevX: number[] = [];
  private camPrevY: number[] = [];
  private camNextX: number[] = [];
  private camNextY: number[] = [];
  private camScale = 0;
  private pendingNudgeX = 0;
  private pendingNudgeY = 0;
  private dropletBoostUntil: { send: number; receive: number } = { send: 0, receive: 0 };
  private pupilRatio = 0.17;
  private pupilScreenX = 0;
  private pupilScreenY = 0;
  private hasPupilScreenPt = false;
  private pupilTintRgb: [number, number, number] = [5, 8, 15];
  private pupilTintStrength = 0;
  private pupilTargetRgb: [number, number, number] | null = null;
  private pupilTintUntil = 0;

  // Inspector & replay timeline state
  private cwd = "";
  private history: CodexHistoryEntry[] = [];
  private beforeTimeline?: ReturnType<CodexJellyfishRenderer["liveState"]>;
  private replayActive = false;
  private replayPaused = false;
  private replayElapsedMs = 0;
  private replayDurationMs = 5000;
  private replayLastIndex = -1;

  private nextIdleRand(): number {
    this.idleGazeSeed = (Math.imul(this.idleGazeSeed, 1664525) + 1013904223) >>> 0;
    return this.idleGazeSeed / 4294967296;
  }

  private liveState() {
    const { targets, state, contextLoad, detailLabel, alertReason, hasAlert, isTest, observerName, active,
      lastEventAt, workUntil, observation, terminal, idleSince, externalRepo, protectedSignal, cwd, consecutiveErrors, completeAt } = this;
    return { targets, state, contextLoad, detailLabel, alertReason, hasAlert, isTest, observerName, active,
      lastEventAt, workUntil, observation, terminal, idleSince, externalRepo, protectedSignal, cwd, consecutiveErrors, completeAt, attention: this.attention };
  }

  public endTimelinePreview(): void {
    if (!this.beforeTimeline) return;
    Object.assign(this, this.beforeTimeline);
    this.beforeTimeline = undefined;
  }

  /** Live state can receive signals for hours without drawing a frame during a demo. */
  public expireTargets(nowMs: number): void {
    // A new error can pin its own observation, not every previous task's files.
    const holdingError = this.hasAlert && (this.state === "error" || this.protectedSignal);
    for (const [k, t] of this.targets) {
      if (t.expiresAt <= nowMs && (!holdingError || t.observation !== this.observation)) {
        this.targets.delete(k);
      }
    }
  }

  public ingestSignal(signal: CodexJellyfishSignal, nowMs = Date.now()): void {
    if (signal.replayOnly) {
      if (!this.beforeTimeline) {
        this.beforeTimeline = this.liveState();
        this.resetAttention();
      }
      this.targets = new Map();
      this.isTest = false;
    } else this.endTimelinePreview();
    const incomingTest = Boolean(signal.isTest);
    if (!incomingTest && this.isTest) {
      return;
    }

    if (incomingTest ? (!this.isTest || signal.demoRound) : (signal.taskId && signal.taskId !== this.attention.task)) {
      this.resetAttention(signal.taskId);
    }
    if (incomingTest) {
      for (const r of this.lastResolved) {
        if (signal.targets?.some(t => t.query === r.nodeId && t.mode === r.mode && !t.dashed)) continue;
        const d = this.vesselDrawn.get(r.nodeId);
        const reach = d ? d.reach : 0;
        const st = d?.style;
        if (reach > 0.1 && st) {
          this.retracting.push({
            nodeId: r.nodeId,
            pt: { x: r.pt.x, y: r.pt.y },
            mode: r.mode,
            dashed: r.dashed,
            reach,
            style: st,
            seed: d?.seed,
            widthK: d?.widthK,
            retractAt: performance.now(),
          });
          this.vesselDrawn.delete(r.nodeId);
        }
      }
      if (this.retracting.length > 8) {
        this.retracting = this.retracting.slice(-8);
      }
      for (const [k, v] of this.targets.entries()) {
        if (v.isTest) this.targets.delete(k);
      }
    }

    const prevState = this.state;
    this.isTest = incomingTest;
    this.observerName = signal.observerName;
    this.state = signal.state;
    this.externalRepo = Boolean(signal.isExternalRepo);
    this.manualFocus = undefined;
    this.protectedSignal = Boolean(signal.protectedHit);
    if ((signal.state === "complete" || signal.state === "cancelled") && prevState !== signal.state) {
      this.completeAt = NaN;
    }
    this.lastEventAt = nowMs;
    this.contextLoad = typeof signal.contextLoad === "number" && Number.isFinite(signal.contextLoad)
      ? Math.max(0, Math.min(1, signal.contextLoad)) : -1;
    this.detailLabel = signal.label || "";
    this.cwd = signal.cwd || "";

    if (signal.state === "error" || signal.protectedHit) {
      this.consecutiveErrors = Math.min(9, this.consecutiveErrors + 1);
      this.hasAlert = true;
      this.alertReason =
        signal.alertReason ||
        (signal.protectedHit ? getRuntimeStrings(this.language).jellyProtectedAlert : getRuntimeStrings(this.language).jellyErrorAlert);
      this.idleSince = 0;
    } else if (signal.state === "waiting") {
      this.hasAlert = true;
      this.alertReason = signal.alertReason || getRuntimeStrings(this.language).jellyWaitingAlert;
      this.idleSince = 0;
    } else if (signal.state === "complete" || signal.state === "cancelled") {
      this.consecutiveErrors = 0;
      this.hasAlert = false;
      this.alertReason = "";
      this.idleSince = nowMs;
    } else {
      this.consecutiveErrors = 0;
      this.hasAlert = false;
      this.alertReason = "";
      this.idleSince = 0;
      if (
        (prevState === "reading" || prevState === "thinking") &&
        (signal.state === "writing" || signal.state === "command")
      ) {
        this.handoverUntil = nowMs + 1600;
      }
    }

    // A new signal that left error (and is not a protected hit) releases old error / protected targets.
    if (signal.state !== "error" && !signal.protectedHit) {
      for (const [k, v] of this.targets.entries()) {
        if (v.mode === "error" || v.protectedHit) this.targets.delete(k);
      }
    }

    if (signal.taskId) {
      for (const [key, target] of this.targets) {
        if (target.threadId && signal.threadId && target.threadId !== signal.threadId) continue;
        if (target.taskId && (target.taskId !== signal.taskId || signal.terminal)) this.targets.delete(key);
      }
    }
    const terminal = signal.terminal || signal.state === "complete" || signal.state === "cancelled";
    const ttl = terminal ? 1400 : Math.max(3500, signal.ttlMs || 10000);
    this.terminal = Boolean(terminal);
    this.workUntil = nowMs + ttl;
    this.observation++;
    for (const t of signal.targets || []) {
      const q = (t.query || "").trim();
      if (!q) continue;
      const key = q.toLowerCase();
      // A new observation supersedes a previous action on the same path.
      // Retaining a higher-priority write after a read reverses the flow.
      this.targets.set(key, {
        taskId: signal.taskId,
        threadId: signal.threadId,
        query: q,
        mode: t.mode,
        dashed: Boolean(t.dashed),
        label: t.label || basenameOf(q),
        protectedHit: Boolean(t.protectedHit || signal.protectedHit),
        expiresAt: nowMs + ttl,
        observation: this.observation,
        isTest: incomingTest,
      });
    }

    this.active = true;

    // Record to 40-step ring buffer when not replaying
    if (!this.replayActive && !signal.activityOnly && !signal.replayOnly) {
      const hTargets = (signal.targets || [])
        .filter((t) => (t.query || "").trim().length > 0)
        .map((t) => ({
          query: t.query.trim(),
          nodeId: t.query.trim(),
          label: t.label || basenameOf(t.query),
          mode: t.mode,
          dashed: Boolean(t.dashed),
          protectedHit: Boolean(t.protectedHit || signal.protectedHit),
        }));
      this.history.push({
        ts: nowMs,
        taskId: signal.taskId,
        state: signal.state,
        label: signal.label || this.detailLabel || "",
        alertReason: this.alertReason || "",
        contextLoad: this.contextLoad,
        cwd: signal.cwd || this.cwd || "",
        protectedHit: Boolean(signal.protectedHit),
        isTest: incomingTest,
        targets: hTargets,
      });
      if (this.history.length > 40) {
        this.history.splice(0, this.history.length - 40);
      }
    }
  }

  private clearVesselFrame(): void {
    this.pendingDraw = null;
    this.lastTentacleCurves.clear();
    this.vesselDrawn.clear();
    this.errorFlashAt.clear();
    this.retracting.length = 0;
    this.lastResolved = [];
  }

  public clearTestSignals(): void {
    for (const [k, v] of this.targets.entries()) {
      if (v.isTest) this.targets.delete(k);
    }
    if (this.isTest) {
      this.resetAttention();
      this.lastEventAt = this.workUntil = 0;
      this.contextLoad = -1;
      this.active = false;
      this.isTest = false;
      this.hasAlert = false;
      this.alertReason = "";
      this.idleSince = 0;
      this.appearAlpha = 0;
      this.movePhase = "hover";
      this.clearVesselFrame();
      this.currentAlpha = 0;
    }
  }

  public clearAll(): void {
    this.resetAttention();
    this.lastEventAt = this.workUntil = 0;
    this.manualFocus = undefined;
    this.contextLoad = -1;
    this.targets.clear();
    this.active = false;
    this.isTest = false;
    this.hasAlert = false;
    this.alertReason = "";
    this.idleSince = 0;
    this.appearAlpha = 0;
    this.movePhase = "hover";
    this.clearVesselFrame();
    this.currentAlpha = 0;
  }

  public setFollowLocked(locked: boolean, silent = false): void {
    const changed = this.followLocked !== locked;
    this.followLocked = locked;
    if (changed && !silent) {
      const s = getStrings(this.language);
      this.followToastText = locked ? s.eyeballFollowLockedToast : s.eyeballFollowUnlockedToast;
      this.followToastUntil = Date.now() + 1100;
    }
  }

  /** Section 18: pending-confirmation (L2) node and the node being dragged toward the eyeball. */
  public setEyeContext(pendingNodeId: string | null, summonPt: ScreenPoint | null): void {
    this.pendingNodeId = pendingNodeId;
    this.summonPt = summonPt ? { x: summonPt.x, y: summonPt.y } : null;
  }

  public getEyeMood(): EyeMood {
    return this.eyeMood;
  }

  public isExternalRepoActive(): boolean {
    return this.externalRepo;
  }

  /** Bounding box of every graph node, expanded by 120px (screen space, moves with the camera). */
  private graphWanderBounds(coords: Map<string, ScreenPoint>): { minX: number; minY: number; maxX: number; maxY: number } {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const pt of coords.values()) {
      if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
      minX = Math.min(minX, pt.x); maxX = Math.max(maxX, pt.x);
      minY = Math.min(minY, pt.y); maxY = Math.max(maxY, pt.y);
    }
    if (!Number.isFinite(minX)) return { minX: -1e6, minY: -1e6, maxX: 1e6, maxY: 1e6 };
    return { minX: minX - 120, minY: minY - 120, maxX: maxX + 120, maxY: maxY + 120 };
  }

  public isFollowLocked(): boolean {
    return this.followLocked;
  }

  public setActiveEditorNode(nodeId: string | null): void {
    this.activeEditorNodeId = nodeId ? nodeId.replace(/\\/g, "/") : null;
  }

  public summonToNode(nodeId: string, _label: string, detailLabel: string): void {
    // Local navigation is not an observed Codex read or a replayable task.
    const now = Date.now();
    if (this.hasWork(now)) return;
    this.manualFocus = { node: nodeId, detail: detailLabel, until: now + 5500 };
    this.active = true;
    this.idleSince = now;
  }

  /** Shift eyeball screen coordinates in lockstep when camera pan shifts the Graph View canvas. */
  public nudgeScreenOffset(dx: number, dy: number): void {
    if (!this.initializedPos) return;
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    this.x += dx;
    this.y += dy;
    this.targetX += dx;
    this.targetY += dy;
    this.pullStartX += dx;
    this.pullStartY += dy;
    this.pullEndX += dx;
    this.pullEndY += dy;
    this.body.x += dx;
    this.body.y += dy;
    this.body.tripStartX += dx;
    this.body.tripStartY += dy;
    this.destX += dx;
    this.destY += dy;
    this.pendingNudgeX += dx;
    this.pendingNudgeY += dy;
    this.grappleHookPt.x += dx;
    this.grappleHookPt.y += dy;
    this.overshootX += dx;
    this.overshootY += dy;
    this.brakeWakeX += dx;
    this.brakeWakeY += dy;
    this.jetRingX += dx;
    this.jetRingY += dy;
    // Idle curiosity target is a screen-space point: it must ride the camera pan too,
    // otherwise the eyeball swims back toward the stale target while the follow camera
    // re-centers it (positive feedback loop -> endless drift).
    this.curiosity.targetX += dx;
    this.curiosity.targetY += dy;
    this.followHoldX += dx;
    this.followHoldY += dy;
    for (const r of this.retracting) {
      r.pt.x += dx;
      r.pt.y += dy;
    }
  }

  /** Apply a camera similarity transform (scale k about origin + translation) to every screen-space physics anchor. */
  private applyCameraTransform(k: number, tx: number, ty: number): void {
    const fx = (v: number) => k * v + tx;
    const fy = (v: number) => k * v + ty;
    this.x = fx(this.x);
    this.y = fy(this.y);
    this.body.x = fx(this.body.x);
    this.body.y = fy(this.body.y);
    this.body.tripStartX = fx(this.body.tripStartX);
    this.body.tripStartY = fy(this.body.tripStartY);
    this.body.vx *= k;
    this.body.vy *= k;
    this.targetX = fx(this.targetX);
    this.targetY = fy(this.targetY);
    this.destX = fx(this.destX);
    this.destY = fy(this.destY);
    this.pullStartX = fx(this.pullStartX);
    this.pullStartY = fy(this.pullStartY);
    this.pullEndX = fx(this.pullEndX);
    this.pullEndY = fy(this.pullEndY);
    this.overshootX = fx(this.overshootX);
    this.overshootY = fy(this.overshootY);
    this.grappleHookPt.x = fx(this.grappleHookPt.x);
    this.grappleHookPt.y = fy(this.grappleHookPt.y);
    this.brakeWakeX = fx(this.brakeWakeX);
    this.brakeWakeY = fy(this.brakeWakeY);
    this.jetRingX = fx(this.jetRingX);
    this.jetRingY = fy(this.jetRingY);
    this.curiosity.targetX = fx(this.curiosity.targetX);
    this.curiosity.targetY = fy(this.curiosity.targetY);
    this.followHoldX = fx(this.followHoldX);
    this.followHoldY = fy(this.followHoldY);
    this.recoilX *= k;
    this.recoilY *= k;
    for (const r of this.retracting) {
      r.pt.x = fx(r.pt.x);
      r.pt.y = fy(r.pt.y);
    }
  }

  /** Detect user pan/zoom of the graph canvas from persistent node positions and move the eyeball rigidly with it. */
  private compensateCamera(coords: Map<string, ScreenPoint>, gs: number): void {
    const n = this.camIds.length;
    let m = 0;
    for (let i = 0; i < n; i++) {
      const p = coords.get(this.camIds[i]);
      if (!p) continue;
      this.camPrevX[m] = this.camPrevX[i];
      this.camPrevY[m] = this.camPrevY[i];
      this.camNextX[m] = p.x;
      this.camNextY[m] = p.y;
      m++;
    }
    const k = this.camScale > 0 && gs > 0 ? gs / this.camScale : 1;
    if (this.initializedPos && m >= 2) {
      const est = estimateCameraShift(this.camPrevX, this.camPrevY, this.camNextX, this.camNextY, m, k);
      if (est && est.inliers >= Math.max(2, Math.ceil(m * 0.5))) {
        const tx = est.tx - this.pendingNudgeX;
        const ty = est.ty - this.pendingNudgeY;
        const scaleChanged = Math.abs(k - 1) > 0.0005;
        if (scaleChanged || Math.hypot(tx, ty) > 0.05) {
          this.applyCameraTransform(scaleChanged ? k : 1, tx, ty);
        }
      }
    }
    this.pendingNudgeX = 0;
    this.pendingNudgeY = 0;
    let c = 0;
    for (const [id, p] of coords) {
      if (c >= 12) break;
      this.camIds[c] = id;
      this.camPrevX[c] = p.x;
      this.camPrevY[c] = p.y;
      c++;
    }
    this.camIds.length = c;
    this.camScale = gs;
  }

  private beginSaccade(toX: number, toY: number): void {
    const amp = Math.hypot(toX - this.gazeNormX, toY - this.gazeNormY);
    if (amp < 0.012) {
      this.saccadeActive = false;
      return;
    }
    this.saccadeActive = true;
    this.saccadeT = 0;
    this.saccadeDur = saccadeDurationSec(amp);
    this.saccadeFromX = this.gazeNormX;
    this.saccadeFromY = this.gazeNormY;
    this.saccadeToX = toX;
    this.saccadeToY = toY;
    if (amp > 0.45) this.circuitSurge = Math.min(1, Math.max(this.circuitSurge, 0.55));
  }

  private advanceSaccade(dt: number): void {
    if (!this.saccadeActive) return;
    this.saccadeT += dt;
    const p = evalSaccadePoint(this.saccadeT / this.saccadeDur, this.gazeTime - this.saccadeT,
      this.saccadeFromX, this.saccadeFromY, this.saccadeToX, this.saccadeToY);
    this.gazeNormX = p.x;
    this.gazeNormY = p.y;
    if (this.saccadeT >= this.saccadeDur) {
      this.saccadeActive = false;
      this.gazeNormX = this.saccadeToX;
      this.gazeNormY = this.saccadeToY;
    }
  }

  /** Convert a screen-space look vector into a normalized gaze offset (single nonlinear mapping only). */
  private lookNorm(dx: number, dy: number, s: number): { x: number; y: number } {
    const g = computeEyeballGaze(dx, dy, EYEBALL_R * s);
    const maxOff = Math.max(1e-4, EYEBALL_R * s * EYEBALL_MAX_GAZE_RATIO);
    return { x: g.offsetX / maxOff, y: g.offsetY / maxOff };
  }

  /** A live turn may be reasoning, using a tool, or awaiting input without
   * a note target. Do not let ambient patrol impersonate any such turn. */
  public hasWork(nowMs = Date.now()): boolean {
    return this.active && (this.replayActive || !!this.beforeTimeline || nowMs < this.workUntil ||
      (this.hasAlert && !this.terminal && (this.state === "waiting" || this.state === "error" || this.protectedSignal)));
  }

  /** Idle auto-patrol: keep the eyeball present and gently roaming real nodes while nothing real is running. */
  public setIdlePatrolHold(hold: boolean): void {
    if (hold === this.idlePatrolHold && (!hold || this.active)) return;
    this.idlePatrolHold = hold;
    this.resetPatrolAttention();
    if (hold && !this.active) {
      this.active = true;
      this.appearAlpha = Math.max(this.appearAlpha, 0.05);
      if (this.idleSince === 0) this.idleSince = Date.now();
    }
  }

  private resetPatrolAttention(): void {
    this.patrolAttention.seen.clear();
    this.patrolAttention.current = "";
    this.patrolAttention.elapsed = 0;
  }

  public isIdlePatrolHolding(): boolean {
    return this.idlePatrolHold;
  }

  private idlePatrolPinned = false;
  /** Screen-space avoidance station (eyeball centre) chosen by the patrol director; null = legacy standoff. */
  private idlePatrolStation: { x: number; y: number } | null = null;
  private idlePatrolGazePt: { x: number; y: number } | null = null;

  /** Park the idle eyeball centre exactly at an avoidance station and look toward the inspected cluster. */
  private zones: EyeballZones | null = null;
  private zoneKey = "";
  private zoneAngle: number | null = null;
  private detourKey = "";
  private detourSide = 0;

  private galaxyZones: EyeballZones | null = null;
  private nodeRadii?: ReadonlyMap<string, number>;
  private reduceContacts = false;
  private readonly obstacleIds: string[] = [];
  private driftX = 0;
  private driftY = 0;

  /** Explicit circles remain supported for callers without rendered node metrics. */
  public setKeepOutZones(zones: EyeballZones | null, radii?: ReadonlyMap<string, number>, reduced = false): void {
    this.reduceContacts = reduced;
    this.galaxyZones = zones && zones.zones.length ? zones : null;
    this.nodeRadii = radii;
  }

  private resolveObstacles(coords: Map<string, ScreenPoint>, eyeR: number): void {
    const field = this.galaxyZones, radii = this.nodeRadii;
    this.driftX = this.driftY = 0;
    if (!radii) {
      this.zones = field;
    } else {
      // Use existing native sprite measurements. A system's outer orbit is
      // empty space between stars, not an opaque obstacle.
      const ids = this.obstacleIds, data = floats(Math.max(4, 4 * radii.size));
      ids.length = 0;
      for (const [id, r] of radii) {
        const pt = coords.get(id);
        if (!pt || !(r > 0) || !Number.isFinite(r + pt.x + pt.y)) continue;
        const i = ids.length * 4, owner = field?.owner.get(id);
        ids.push(id);
        data[i] = pt.x; data[i + 1] = pt.y; data[i + 2] = r;
        data[i + 3] = +(owner !== undefined && field?.zones[owner]?.key === id);
      }
      kernel().eye_field(ids.length, this.body.x, this.body.y, this.destX, this.destY, eyeR);
      this.driftX = data[1]; this.driftY = data[2];
      const zones: EyeballZones["zones"] = [], owner = new Map<string, number>();
      const core = field?.zones.find(z => z.key === "core");
      if (core) zones.push(core);
      for (let j = 0; j < data[0]; j++) {
        const id = ids[data[3 + j]], pt = coords.get(id)!;
        owner.set(id, zones.length);
        zones.push({ key: id, x: pt.x, y: pt.y, r: radii.get(id)! });
      }
      this.zones = zones.length ? { zones, owner } : null;
    }
    if (!this.zones) this.detourSide = 0;
  }

  private outsideZones(wantX: number, wantY: number, focusId: string | null, focus: ScreenPoint | null, eyeR: number, bounds: { minX: number; minY: number; maxX: number; maxY: number }): ScreenPoint {
    const zs = this.zones!;
    const clear = eyeR + 18;
    let idx = focusId ? zs.owner.get(focusId) : undefined;
    if (idx === undefined) {
      const hit = zs.zones.findIndex((z) => Math.hypot(wantX - z.x, wantY - z.y) < z.r + clear);
      if (hit < 0) return { x: wantX, y: wantY };
      idx = hit;
    }
    const z = zs.zones[idx];
    const key = z.key + "|" + (focusId || "");
    const prev = key === this.zoneKey ? this.zoneAngle : null;
    const f = focus ?? (this.initializedPos ? { x: this.body.x, y: this.body.y } : { x: wantX, y: wantY });
    const st = chooseZoneStation(zs.zones, idx, f, clear, this.followLocked ? null : bounds, prev);
    this.zoneKey = key;
    this.zoneAngle = st.angle;
    return pushOutOfZones(zs.zones, st.x, st.y, clear);
  }

  public setIdlePatrolStation(station: { x: number; y: number } | null, gaze: { x: number; y: number } | null = null): void {
    this.idlePatrolStation = station ? { x: station.x, y: station.y } : null;
    this.idlePatrolGazePt = gaze ? { x: gaze.x, y: gaze.y } : null;
  }

  /**
   * Energetic patrol director: pin the idle eyeball to a scheduled primary node.
   * "approach" glides toward it, "inspect" holds station. Pass null to release back to curiosity.
   */
  public pinIdlePatrolSpot(id: string | null, phase: "approach" | "inspect" = "inspect"): void {
    if (!id) {
      if (this.idlePatrolPinned) {
        this.idlePatrolPinned = false;
        this.curiosity.phase = "wander";
        this.curiosity.elapsed = 0;
        this.curiosity.duration = 1.2;
        this.curiosity.spotId = "";
      }
      return;
    }
    this.idlePatrolPinned = true;
    this.curiosity.spotId = id;
    this.curiosity.phase = phase;
    this.curiosity.elapsed = 0;
    this.curiosity.duration = 1e6;
  }

  /** Rendered screen-space sclera radius of the eyeball. */
  public getEyeballScreenRadius(): number {
    return EYEBALL_R * this.currentScale;
  }

  /** Node the idle eyeball is currently inspecting (for the soft scan ring). */
  public getIdlePatrolSpot(): { id: string; inspecting: boolean } | null {
    if (!this.idlePatrolHold || !this.curiosity.spotId) return null;
    const ph = this.curiosity.phase;
    if (ph === "approach" || ph === "inspect" || ph === "glance") {
      return { id: this.curiosity.spotId, inspecting: ph !== "glance" };
    }
    return null;
  }

  public isVisible(): boolean {
    return this.active && this.currentAlpha > 0.02;
  }

  /** R06 removed trailing vessels. Preserve the public tip query for older callers. */
  public getVesselTips(): VesselTips | null { return null; }

  /** Boost pupil workload reflex and tint the pupil to match the active blood droplet color. */
  public noteBloodDropletFlow(send: boolean, receive: boolean, nowMs = Date.now(), dropletRgb?: string | null): void {
    if (send) this.dropletBoostUntil.send = nowMs + 420;
    if (receive) this.dropletBoostUntil.receive = nowMs + 420;
    if (nowMs < this.v25TintUntil) return;
    if (dropletRgb) {
      const parts = dropletRgb.split(",").map((v) => Number(v.trim()));
      if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
        this.pupilTargetRgb = [
          Math.max(0, Math.min(255, parts[0])),
          Math.max(0, Math.min(255, parts[1])),
          Math.max(0, Math.min(255, parts[2])),
        ];
        this.pupilTintUntil = nowMs + 480;
      }
    } else if (send) {
      this.pupilTargetRgb = [220, 38, 38];
      this.pupilTintUntil = nowMs + 480;
    } else if (receive) {
      this.pupilTargetRgb = [14, 165, 233];
      this.pupilTintUntil = nowMs + 480;
    }
  }

  /** Camera feedback shares the same single caption as local patrol and agent status. */
  public followCaption(nowMs: number): string {
    return nowMs < this.followToastUntil ? this.followToastText : "";
  }

  public getBrainScreenPoint(): ScreenPoint | null {
    if (!this.active || !this.initializedPos || this.currentAlpha <= 0.02) return null;
    return { x: this.x, y: this.y };
  }

  /** Live screen-space center of the 2.5D shifted pupil where blood droplets depart and arrive. */
  public getPupilScreenPoint(): ScreenPoint | null {
    if (!this.active || !this.initializedPos || this.currentAlpha <= 0.02) return null;
    if (this.hasPupilScreenPt) return { x: this.pupilScreenX, y: this.pupilScreenY };
    return { x: this.x, y: this.y };
  }

  public takeBeam: (() => boolean) | null = null;

  public getHistoryLoads(): number[] {
    return this.history.map((h) => h.contextLoad);
  }

  /** Brief state tint on the pupil (Codex takeover / L2 hold). */
  public tintPupil(rgb: [number, number, number], holdMs: number, nowMs = Date.now()): void {
    this.pupilTargetRgb = rgb;
    this.pupilTintUntil = nowMs + holdMs;
    this.v25TintUntil = nowMs + holdMs;
    this.pupilTintRgb[0] = rgb[0];
    this.pupilTintRgb[1] = rgb[1];
    this.pupilTintRgb[2] = rgb[2];
  }
  private v25TintUntil = 0;

  public getHistoryCount(): number {
    return this.history.length;
  }

  public isReplaying(): boolean {
    return this.replayActive;
  }

  public isReplayPaused(): boolean {
    return this.replayPaused;
  }

  public getReplayProgress(): number {
    if (!this.replayActive || this.replayDurationMs <= 0) return 0;
    return Math.max(0, Math.min(1, this.replayElapsedMs / this.replayDurationMs));
  }

  public startReplay(): boolean {
    if (this.history.length === 0) return false;
    this.replayActive = true;
    this.replayPaused = false;
    this.replayElapsedMs = 0;
    this.replayLastIndex = -1;
    this.replayDurationMs = 5000;
    this.active = true;
    this.idleSince = 0;
    this.applyReplayStep(0, Date.now());
    return true;
  }

  public toggleReplayPause(): void {
    if (!this.replayActive) return;
    this.replayPaused = !this.replayPaused;
  }

  public seekReplay(fraction: number): void {
    if (!this.replayActive || this.history.length === 0) return;
    const f = Math.max(0, Math.min(1, fraction));
    this.replayElapsedMs = f * this.replayDurationMs;
    const idx = Math.min(this.history.length - 1, Math.floor(f * this.history.length));
    this.applyReplayStep(idx, Date.now());
  }

  public stopReplay(): void {
    this.replayActive = false;
    this.replayPaused = false;
    this.replayLastIndex = -1;
  }

  private applyReplayStep(idx: number, nowMs: number): void {
    if (idx < 0 || idx >= this.history.length) return;
    if (idx === this.replayLastIndex) return;
    this.replayLastIndex = idx;
    const entry = this.history[idx];
    this.targets.clear();
    this.state = entry.state;
    this.contextLoad = entry.contextLoad;
    this.detailLabel = getRuntimeStrings(this.language).jellyReplayLabel(idx + 1, this.history.length, entry.label);
    this.alertReason = entry.alertReason;
    this.hasAlert = Boolean(entry.alertReason || entry.protectedHit || entry.state === "error");
    this.cwd = entry.cwd;
    this.idleSince = 0;
    this.lastEventAt = nowMs;
    this.workUntil = nowMs + 8000;
    this.terminal = false;
    this.observation++;
    this.active = true;
    for (const t of entry.targets) {
      this.targets.set(t.query.toLowerCase(), {
        query: t.query,
        mode: t.mode,
        dashed: t.dashed,
        label: t.label,
        protectedHit: t.protectedHit,
        expiresAt: nowMs + 8000,
        observation: this.observation,
        isTest: entry.isTest,
      });
    }
  }

  public hitTestTentacle(mx: number, my: number): { nodeId: string; label: string; mode: CodexTargetMode; dashed: boolean } | null {
    if (!this.active || !this.initializedPos || this.currentAlpha < 0.08) return null;
    let best: { nodeId: string; label: string; mode: CodexTargetMode; dashed: boolean } | null = null;
    let bestDist = Math.max(10, 8 * this.currentScale);
    for (const r of this.lastResolved) {
      const curvePts = this.lastTentacleCurves.get(r.nodeId) || [
        { x: this.x, y: this.y },
        { x: r.pt.x, y: r.pt.y },
      ];
      const d = hitTestTentacleCurve(mx, my, curvePts, bestDist, 0.12, 0.90);
      if (d !== null && d < bestDist) {
        bestDist = d;
        best = { nodeId: r.nodeId, label: r.label, mode: r.mode, dashed: r.dashed };
      }
    }
    return best;
  }

  private localStatus(): string {
    if (this.hasWork()) return "";
    if (this.manualFocus) return this.manualFocus.detail;
    return this.idlePatrolHold ? getExtStrings(this.language).patrolBadge : getStrings(this.language).idle;
  }

  public getInspectSnapshot(): CodexJellyfishInspectSnapshot {
    const rt = getRuntimeStrings(this.language);
    const local = this.localStatus();
    const stateMap: Record<CodexJellyfishSignal["state"], string> = {
      reading: rt.jellyDetailReading,
      thinking: rt.jellyDetailThinking,
      writing: rt.jellyDetailWriting,
      command: rt.jellyDetailCommand,
      waiting: rt.jellyDetailWaiting,
      error: rt.jellyDetailError,
      complete: rt.jellyDetailComplete,
      cancelled: codexLabel(this.language, "cancelled"),
    };
    const mergedTargets: CodexJellyfishInspectSnapshot["targets"] = [];
    const seen = new Set<string>();
    for (const r of this.lastResolved) {
      seen.add(r.nodeId);
      mergedTargets.push({
        nodeId: r.nodeId,
        query: r.nodeId,
        label: r.label,
        mode: r.mode,
        dashed: r.dashed,
        protectedHit: r.protectedHit,
      });
    }
    for (const t of this.targets.values()) {
      if (t.observation === this.observation && !seen.has(t.query)) {
        mergedTargets.push({
          nodeId: t.query,
          query: t.query,
          label: t.label,
          mode: t.mode,
          dashed: t.dashed,
          protectedHit: t.protectedHit,
        });
      }
    }
    return {
      visible: this.isVisible(),
      brainPt: this.getBrainScreenPoint(),
      state: this.state,
      observerName: local ? undefined : this.observerName,
      stateLabel: local || stateMap[this.state] || this.state,
      detail: local ? "" : this.detailLabel,
      alertReason: this.alertReason,
      hasAlert: this.hasAlert,
      cwd: this.cwd,
      contextLoadPct: local || this.contextLoad < 0 ? -1 : Math.round(this.contextLoad * 100),
      isTest: this.isTest,
      targets: mergedTargets,
      history: this.history.slice(),
      replaying: this.replayActive,
      replayPaused: this.replayPaused,
      replayProgress: this.getReplayProgress(),
    };
  }

  public getActiveNodeIds(): string[] {
    if (!this.isVisible()) return [];
    return this.lastResolved.filter((r) => this.vesselStyleFor(r) !== null).map((r) => r.nodeId);
  }

  /** Only include tips actually drawn on this frame, never a queued target or a retracting vessel. */
  public getLinkedTips(): readonly string[] {
    if (!this.isVisible()) return [];
    return [...this.lastTentacleCurves.keys()].filter(id => (this.vesselDrawn.get(id)?.reach ?? 0) >= 0.8);
  }

  public getActiveWriteNodeIds(): string[] {
    if (!this.isVisible()) return [];
    return this.lastResolved.filter((r) => this.vesselStyleFor(r) === "write").map((r) => r.nodeId);
  }

  public hitTest(mx: number, my: number): CodexJellyfishHoverInfo | null {
    if (!this.isVisible() || !this.initializedPos) return null;
    const hitR = 42 * EYE_K * this.currentScale;
    if (Math.hypot(mx - this.x, my - this.y) > hitR) return null;
    const rt = getRuntimeStrings(this.language);
    const local = this.localStatus();
    const stateMap: Record<CodexJellyfishSignal["state"], string> = {
      reading: rt.jellyCardReading,
      thinking: rt.jellyCardThinking,
      writing: rt.jellyCardWriting,
      command: rt.jellyCardCommand,
      waiting: rt.jellyCardWaiting,
      error: rt.jellyCardError,
      complete: rt.jellyCardComplete,
      cancelled: codexLabel(this.language, "cancelled"),
    };
    return {
      title: local || this.observerName || rt.jellyCardTitle,
      stateLabel: local || stateMap[this.state] || rt.jellyCardRunning,
      detail: local ? "" : this.detailLabel || rt.jellyCardDefaultDetail,
      alertReason: this.hasAlert ? this.alertReason : "",
      contextLoadPct: local || this.contextLoad < 0 ? -1 : Math.round(this.contextLoad * 100),
      targets: this.lastResolved.map((r) => ({
        label: r.label,
        mode: r.mode,
        dashed: r.dashed,
      })),
      isTest: this.isTest,
    };
  }

  // Only build this frame-local fallback when an exact path misses. Keep
  // keys for requested aliases only; panning, renames and replacements need
  // no cache invalidation. Undefined = absent, null = more than one match.
  private resolveAliases(coords: Map<string, ScreenPoint>) {
    type Matches = Map<string, string | null | undefined>;
    const paths: Matches = new Map(), names: Matches = new Map();
    for (const t of this.targets.values()) {
      if ((this.isTest && !t.isTest) || t.observation !== this.observation) continue;
      const query = t.query.replace(/\\/g, "/").trim();
      if (coords.has(query) || coords.has(query + ".md")) continue;
      paths.set(query.toLowerCase(), undefined);
      if (!query.includes("/")) names.set(basenameOf(query).toLowerCase(), undefined);
    }
    const record = (table: Matches, key: string, id: string) => {
      if (table.has(key)) table.set(key, table.get(key) === undefined ? id : null);
    };
    for (const id of coords.keys()) {
      const key = id.toLowerCase();
      record(paths, key, id);
      if (key.endsWith(".md")) record(paths, key.slice(0,-3), id);
      if (names.size) record(names, basenameOf(id).toLowerCase(), id);
    }
    // A path match wins even when its basename occurs in several folders.
    for (const [key, id] of paths) {
      if (id === undefined && !key.includes("/")) paths.set(key, names.get(basenameOf(key)));
    }
    return paths;
  }

  /** Only confirmed file observations can carry a directional flow. */
  private vesselStyleFor(t: { mode: CodexTargetMode; dashed: boolean; protectedHit: boolean }): VesselStyle | null {
    if (this.pendingNodeId || this.protectedSignal || t.protectedHit || t.dashed) return null;
    if (this.state === "reading" && t.mode === "read") return "read";
    if (this.state === "writing" && t.mode === "write") return "write";
    return null;
  }

  private drawGrappleVessel(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    tx: number,
    ty: number,
    reach: number,
    taut: number,
    mode: CodexTargetMode,
    isDarkTheme: boolean,
    s: number,
    alpha: number,
    perfNow: number
  ): void {
    const r = Math.max(0, Math.min(1, reach));
    if (r <= 0.02) return;
    const spec = getVesselFlowSpec(mode, isDarkTheme);
    const kind: "artery" | "vein" = spec.kind === "vein" ? "vein" : "artery";

    const tipX = ox + (tx - ox) * r;
    const tipY = oy + (ty - oy) * r;
    const dx = tipX - ox;
    const dy = tipY - oy;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;

    const SEGS = 16;
    const pts: Array<{ x: number; y: number }> = [];
    const whipAmp = (1 - taut) * Math.min(18 * s, len * 0.14);
    for (let k = 0; k <= SEGS; k++) {
      const u = k / SEGS;
      const env = Math.sin(u * Math.PI);
      const off = Math.sin(u * Math.PI * 2.2 - perfNow * 0.006) * whipAmp * env;
      pts.push({ x: ox + dx * u + nx * off, y: oy + dy * u + ny * off });
    }

    drawVessel(ctx, {
      pts,
      style: kind === "vein" ? "read" : "grapple",
      dark: isDarkTheme,
      width: vesselWidth(EYEBALL_R * s),
      alpha: alpha * r,
      now: perfNow,
      palette: { wall: spec.color, glow: spec.color, core: spec.core },
      forks: r > 0.75 ? 2 : 0,
    });
  }

  /**
   * Render the crisp emerald double-ring target halo around the active gazed target node
   * (matches the upper-right green double-ring node in eyeball-concept.jpg, ZERO shadowBlur!)
   */
  private drawEmeraldTargetHalo(
    ctx: CanvasRenderingContext2D,
    pt: ScreenPoint,
    P: Palette,
    isDarkTheme: boolean,
    s: number,
    alpha: number,
    perfNow: number,
    isFocused: boolean,
    body?: number
  ): void {
    const pulse = 0.5 + 0.5 * Math.sin(perfNow * 0.0042);
    const innerR = Math.max((isFocused ? 8.8 : 7.1) * s, (body ?? 0) + (isFocused ? 4 : 2.8) * s) + pulse * 0.5 * s;
    const outerR = innerR + ((isFocused ? 2.7 : 2.3) + pulse * 0.4) * s;

    ctx.save();
    // Subtle translucent emerald aura band (zero shadowBlur)
    ctx.globalAlpha = (isFocused ? 0.24 : 0.14) * alpha;
    ctx.strokeStyle = P.emeraldBright;
    ctx.lineWidth = Math.max(2.2, 3.2 * s);
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, (outerR + innerR) * 0.5, 0, Math.PI * 2);
    ctx.stroke();

    // Crisp outer emerald ring
    ctx.globalAlpha = (isFocused ? 0.92 : 0.68) * alpha;
    ctx.strokeStyle = P.emerald;
    ctx.lineWidth = Math.max(1.1, 1.45 * s);
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, outerR, 0, Math.PI * 2);
    ctx.stroke();

    // Crisp inner luminous mint-emerald ring
    ctx.globalAlpha = (isFocused ? 0.96 : 0.72) * alpha;
    ctx.strokeStyle = isDarkTheme ? "#6EE7B7" : P.emeraldBright;
    ctx.lineWidth = Math.max(0.95, 1.2 * s);
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, innerR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Render the finalized minimalist porcelain-white 2.5D biomechanical eyeball:
   * - Matte porcelain-white radial 3D shading (#F8FAFC -> #E6EDF5 -> #BAC6D6)
   * - Tri-color 45-degree PCB circuit-board sclera veins with live animated pulses & via pad flashes
   * - Expressive emerald-cyan radial iris (#47657A -> #0F766E/#14B8A6/#34D399) + deep pupil (#070B12)
   * - True 2.5D spherical gaze offset (<= 0.36R) with elliptical foreshortening (1.0 -> 0.76)
   * - ZERO whole-body rotation, ZERO shadowBlur!
   */
  private drawBiomechanicalEyeball(
    ctx: CanvasRenderingContext2D,
    opts: {
      P: Palette;
      isDarkTheme: boolean;
      gateMode: CodexGateMode;
      hasSend: boolean;
      hasReceive: boolean;
      isIdle: boolean;
      gaze: EyeballGazeState;
      perfNow: number;
      alpha: number;
      beat: number;
      compactLod: boolean;
      pupilRatio: number;
      pupilTintRgb: [number, number, number];
      pupilTintStrength: number;
      currentSurge: number;
    }
  ): void {
    const {
      P,
      isDarkTheme,
      gateMode,
      hasSend,
      hasReceive,
      isIdle,
      gaze,
      perfNow,
      alpha,
      beat,
      compactLod,
      pupilRatio,
      pupilTintRgb,
      pupilTintStrength,
      currentSurge,
    } = opts;
    const R = EYEBALL_R;

    ctx.save();

    // 1. Subtle outer contact/halo rim so porcelain sphere pops cleanly on both dark & light themes
    ctx.globalAlpha = (isDarkTheme ? 0.22 : 0.16) * alpha;
    ctx.fillStyle = isDarkTheme ? "#94A3B8" : "#64748B";
    ctx.beginPath();
    ctx.arc(1.2, 1.8, R + 1.4, 0, Math.PI * 2);
    ctx.fill();

    // 2. Strong 3D cold-porcelain sphere shading (#F6FBFF highlight -> #D8E4EC midtone -> #6C8090 deep limb shadow)
    const sphereGrad = ctx.createRadialGradient(-R * 0.32, -R * 0.34, R * 0.05, 0, 0, R);
    sphereGrad.addColorStop(0.0, isDarkTheme ? "#F6FBFF" : "#FFFFFF");
    sphereGrad.addColorStop(0.38, isDarkTheme ? "#E8F0F6" : "#F4F7FA");
    sphereGrad.addColorStop(0.68, isDarkTheme ? "#D8E4EC" : "#E1E9F1");
    sphereGrad.addColorStop(0.88, isDarkTheme ? "#9EB3C2" : "#BAC8D6");
    sphereGrad.addColorStop(1.0, isDarkTheme ? "#6C8090" : "#8FA3B5");
    ctx.globalAlpha = 0.99 * alpha;
    ctx.fillStyle = sphereGrad;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, Math.PI * 2);
    ctx.fill();

    // 3. Clipped spherical interior: 360-deg concept-matched PCB sclera veins + 2.5D foreshortened iris
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, R - 0.5, 0, Math.PI * 2);
    ctx.clip();

    // 3a. 360-deg crisp 45-degree PCB circuit-board blood vessels rotated in true 3D with the gaze
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "miter";
    {
      // Traces, via holes and current are painted in the same local space as
      // the sphere. Device pixel ratio must not enlarge the pads on zoom-out.
      const ink = 1 / Math.max(1, this.currentScale);
      const traceSize = (v: number) => v * ink;
      const gx = Math.max(-0.92, Math.min(0.92, gaze.offsetX / Math.max(1e-3, R)));
      const gy = Math.max(-0.92, Math.min(0.92, gaze.offsetY / Math.max(1e-3, R)));
      const working = hasSend || hasReceive;
      const toneRgb = (tone: "coral" | "steel" | "emerald", u: number): string => {
        // u=0 at outer limb -> u=1 toward iris rim:
        // coral transitions red -> steel-blue -> emerald near iris; steel -> emerald near iris
        const coral = [214, 68, 68];
        const steel = [42, 118, 178];
        const emerald = [22, 166, 134];
        let r: number, g: number, b: number;
        if (tone === "coral") {
          if (u < 0.55) {
            const k = u / 0.55;
            r = coral[0] + (steel[0] - coral[0]) * k * 0.45;
            g = coral[1] + (steel[1] - coral[1]) * k * 0.45;
            b = coral[2] + (steel[2] - coral[2]) * k * 0.45;
          } else {
            const k = (u - 0.55) / 0.45;
            r = (coral[0] * 0.55 + steel[0] * 0.45) * (1 - k) + emerald[0] * k;
            g = (coral[1] * 0.55 + steel[1] * 0.45) * (1 - k) + emerald[1] * k;
            b = (coral[2] * 0.55 + steel[2] * 0.45) * (1 - k) + emerald[2] * k;
          }
        } else if (tone === "steel") {
          const k = Math.max(0, Math.min(1, (u - 0.35) / 0.65));
          r = steel[0] + (emerald[0] - steel[0]) * k;
          g = steel[1] + (emerald[1] - steel[1]) * k;
          b = steel[2] + (emerald[2] - steel[2]) * k;
        } else {
          r = emerald[0];
          g = emerald[1];
          b = emerald[2];
        }
        return "rgb(" + Math.round(r) + ", " + Math.round(g) + ", " + Math.round(b) + ")";
      };

      const padStroke = (tone: "coral" | "steel" | "emerald"): string =>
        isDarkTheme
          ? "rgba(112, 132, 148, 0.52)"
          : tone === "coral" ? "#D64444" : tone === "steel" ? "#2A76B2" : "#16A686";

      const mood = this.eyeMood;
      const ext = this.externalRepo && mood === "none";
      const isAlertMode = gateMode === "alert" && mood !== "wait";
      const surge = Math.max(0, Math.min(1, currentSurge));
      const packetCount: 1 | 2 = working || surge > 0.35 || isAlertMode ? 2 : 1;
      let pulseSpeed = isAlertMode
        ? 0.00145
        : working
          ? 0.00095 + surge * 0.00045
          : 0.00038 + surge * 0.00035;
      if (mood === "wait") pulseSpeed *= 0.4;
      if (mood === "error") pulseSpeed = 0.0019;
      const circuitDim = mood === "wait" ? 0.45 : 1;

      const currentArcColor = (tone: "coral" | "steel" | "emerald"): string => {
        if (mood === "error" || isAlertMode) return "#FF6B3D";
        if (mood === "wait") return isDarkTheme ? "#b7791f" : "#92600f";
        if (ext) return isDarkTheme ? "#fbbf24" : "#d97706";
        if (isDarkTheme) return tone === "steel" ? "#7DD3FC" : "#22D3A8";
        if (tone === "coral") return "#FF7A7A";
        if (tone === "steel") return "#38BDF8";
        return "#34D399";
      };

      const mesh = projectCircuits(gx, gy, perfNow * pulseSpeed, surge, packetCount);
      let cursor = 0;
      const drawPad = (tone: "coral" | "steel" | "emerald") => {
        const e = { x: mesh[cursor], y: mesh[cursor + 1], z: mesh[cursor + 2] }, charge = mesh[cursor + 3];
        cursor += 4;
        if (e.z <= 0.14) return;
        const limb = Math.max(0, Math.min(1, (e.z - 0.10) / 0.30));
        const lit = Math.max(0, Math.min(1, charge));
        const padR = traceSize(1.22 + lit * 0.52);
        if (lit > 0.25) {
          ctx.globalAlpha = Math.min(0.85, lit * 0.72) * limb * alpha;
          ctx.fillStyle = currentArcColor(tone);
          ctx.beginPath();
          ctx.arc(e.x * R, e.y * R, padR + traceSize(0.9), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = (0.90 + 0.10 * lit) * limb * alpha;
        ctx.fillStyle = lit > 0.55 ? "#FFFFFF" : "#F8FAFC";
        ctx.strokeStyle = lit > 0.45 ? currentArcColor(tone) : padStroke(tone);
        ctx.lineWidth = traceSize(0.75 + lit * 0.35);
        ctx.beginPath();
        ctx.arc(e.x * R, e.y * R, padR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      };

      for (let i = 0; i < SPHERE_TRACES.length; i++) {
        const tr = SPHERE_TRACES[i];
        const n = tr.pts3d.length;
        const offset = cursor;
        cursor += 4 * n;
        const baseWidthPx = tr.isBranch ? 0.72 : tr.tone === "coral" ? 0.96 : 0.88;
        const arcColor = currentArcColor(tr.tone);

        for (let k = 0; k < n - 1; k++) {
          const j = offset + k * 4;
          const u = (k + 0.5) / (n - 1);
          if (mesh[j + 2] <= 0.02 || mesh[j + 6] <= 0.02) continue;
          const limb = Math.max(0, Math.min(1, (Math.min(mesh[j + 2], mesh[j + 6]) - 0.02) / 0.24));
          const baseA = (isDarkTheme ? (tr.isBranch ? 0.44 : 0.56) : (tr.isBranch ? 0.76 : 0.88)) * limb * alpha * circuitDim;
          if (baseA < 0.02) continue;
          ctx.globalAlpha = baseA;
          ctx.strokeStyle = mood === "error" ? (isDarkTheme ? "#e0643a" : "#c2410c") : ext || mood === "wait" ? (isDarkTheme ? "#c08a2a" : "#a86f14") : isDarkTheme ? "rgba(110, 138, 158, 0.86)" : toneRgb(tr.tone, u);
          ctx.lineWidth = traceSize(isDarkTheme ? (tr.isBranch ? 0.65 : 0.75) : baseWidthPx);
          ctx.beginPath();
          ctx.moveTo(mesh[j] * R, mesh[j + 1] * R);
          ctx.lineTo(mesh[j + 4] * R, mesh[j + 5] * R);
          ctx.stroke();

          // Live electric current supply flowing inward from outer sclera toward the pupil core
          const charge = mesh[j + 3];
          if (charge > 0.14) {
            const energyAlpha = Math.min(0.98, charge * (working || isAlertMode ? 0.96 : 0.74)) * limb * alpha;
            ctx.globalAlpha = energyAlpha;
            ctx.strokeStyle = arcColor;
            ctx.lineWidth = traceSize(baseWidthPx + (compactLod ? 0.45 : 0.68) * charge);
            ctx.beginPath();
            ctx.moveTo(mesh[j] * R, mesh[j + 1] * R);
            ctx.lineTo(mesh[j + 4] * R, mesh[j + 5] * R);
            ctx.stroke();

            // Razor-thin hot white electric core right at the current packet crest
            if (charge > 0.56) {
              ctx.globalAlpha = Math.min(1, (charge - 0.42) * 1.65) * limb * alpha;
              ctx.strokeStyle = "#FFFFFF";
              ctx.lineWidth = traceSize(Math.max(0.42, baseWidthPx * 0.52));
              ctx.beginPath();
              ctx.moveTo(mesh[j] * R, mesh[j + 1] * R);
              ctx.lineTo(mesh[j + 4] * R, mesh[j + 5] * R);
              ctx.stroke();
            }
          }
        }
        if (tr.pad) drawPad(tr.pad.tone);
        if (tr.midPad) drawPad(tr.midPad.tone);
      }
    }
    ctx.restore();

    // Soft feathered emerald-cyan halo just outside the iris rim (matches concept art gentle bleed)
    {
      const irisEdge = R * 0.44;
      const halo = ctx.createRadialGradient(gaze.offsetX, gaze.offsetY, irisEdge * 0.88, gaze.offsetX, gaze.offsetY, irisEdge * 1.48);
      halo.addColorStop(0, "rgba(28, 184, 152, 0.24)");
      halo.addColorStop(0.5, "rgba(42, 138, 168, 0.10)");
      halo.addColorStop(1, "rgba(42, 138, 168, 0)");
      ctx.globalAlpha = alpha;
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(gaze.offsetX, gaze.offsetY, irisEdge * 1.48, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3b. Expressive Emerald-Cyan Iris + Deep Pupil with 2.5D Elliptical Foreshortening
    const irisR = R * 0.44;
    // Workload-driven pupil dilation (0.30 idle -> 0.68 heavy) + subtle physiological breathing micro-tremor (+-0.025)
    const pupilBreath = (Math.sin(this.simTime * 1.8) + 0.31 * Math.sin(this.simTime * 3.13)) * (isIdle ? 0.018 : 0.025);
    const moodP = this.eyeMood;
    let pupilTarget = pupilRatio + pupilBreath + 0.16 * this.startledWide;
    if (moodP === "wait") pupilTarget = 0.2;
    else if (moodP === "error") pupilTarget = 0.6;
    else if (moodP === "pending") pupilTarget = 0.15;
    else if (moodP === "summon") pupilTarget = 0.7;
    else if (moodP === "complete") pupilTarget = Math.min(pupilTarget, 0.36);
    // The mechanical aperture briefly contracts within its titanium bezel.
    // This leaves every sclera circuit and the tracked gaze point intact.
    pupilTarget *= 1 - 0.72 * this.aperture;
    const pupilR = irisR * Math.max(moodP === "pending" ? 0.1 : 0.14, Math.min(0.9, pupilTarget));
    const pupilLoad = Math.max(0, Math.min(1, (pupilRatio - 0.17) / 0.63));

    ctx.save();
    ctx.translate(gaze.offsetX, gaze.offsetY);

    // Apply spherical foreshortening along the gaze axis (1.0 -> 0.64)
    ctx.save();
    ctx.rotate(gaze.angle);
    ctx.scale(gaze.foreshorten, 1);
    // Project along the gaze axis without rolling the iris. Near centre,
    // tiny involuntary movements can change the angle by almost a half turn.
    ctx.rotate(-gaze.angle);

    // Dark titanium outer mechanical iris bezel ring (#1e2a36) with precision gear notches
    const bezelOuterR = irisR * 1.17;
    const bezelInnerR = irisR * 1.01;
    ctx.globalAlpha = 0.96 * alpha;
    ctx.fillStyle = "#1E2A36";
    ctx.beginPath();
    ctx.arc(0, 0, bezelOuterR, 0, Math.PI * 2);
    ctx.fill();

    // Fine metallic titanium ring lines + 24 gear notches
    ctx.globalAlpha = 0.72 * alpha;
    ctx.strokeStyle = "#647C8F";
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.arc(0, 0, bezelOuterR - 0.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, bezelInnerR + 0.8, 0, Math.PI * 2);
    ctx.stroke();
    if (!compactLod) {
      ctx.globalAlpha = 0.52 * alpha;
      ctx.strokeStyle = "#94B3C7";
      ctx.lineWidth = 0.65;
      ctx.beginPath();
      for (let g = 0; g < 24; g++) {
        const ga = (g / 24) * Math.PI * 2;
        ctx.moveTo(Math.cos(ga) * (bezelInnerR + 0.9), Math.sin(ga) * (bezelInnerR + 0.9));
        ctx.lineTo(Math.cos(ga) * (bezelOuterR - 0.7), Math.sin(ga) * (bezelOuterR - 0.7));
      }
      ctx.stroke();
    }

    // Rich jewel-like emerald-turquoise iris body
    const irisGrad = ctx.createRadialGradient(0, 0, pupilR * 0.82, 0, 0, irisR);
    const irisStops: Record<string, [string, string, string, string]> = {
      think: ["#BAE6FD", "#38BDF8", "#1D6FB8", "#1E3A5F"],
      wait: ["#B8862F", "#8A5E14", "#5E3F0C", "#3B2A0A"],
      error: ["#FCA5A5", "#EF4444", "#B91C1C", "#5F1D1D"],
      command: ["#E0E7FF", "#A5B4FC", "#6366F1", "#3730A3"],
      cancelled: ["#E2E8F0", "#94A3B8", "#64748B", "#334155"],
      pending: ["#FDE68A", "#FBBF24", "#B7791F", "#6B4A12"],
    };
    const st4 = irisStops[moodP] ?? ["#5EEAD4", "#14B8A6", "#0D7A70", "#3D627A"];
    irisGrad.addColorStop(0.0, st4[0]);
    irisGrad.addColorStop(0.28, st4[1]);
    irisGrad.addColorStop(0.70, st4[2]);
    irisGrad.addColorStop(1.0, st4[3]);
    ctx.globalAlpha = 0.99 * alpha;
    ctx.fillStyle = irisGrad;
    ctx.beginPath();
    ctx.arc(0, 0, irisR, 0, Math.PI * 2);
    ctx.fill();

    // Fine velvety radial emerald/mint iris fibers (high density matching concept art)
    const fiberCount = compactLod ? 22 : 44;
    ctx.lineCap = "round";
    for (let f = 0; f < fiberCount; f++) {
      const ang = (f / fiberCount) * Math.PI * 2;
      const rIn = pupilR * (1.02 + (f % 3) * 0.05);
      const rOut = irisR * (0.80 + (f % 3) * 0.07);
      ctx.globalAlpha = Math.min(1, (f % 3 === 0 ? 0.78 : 0.46) * (1 + 0.35 * pupilLoad)) * alpha;
      ctx.strokeStyle = moodP !== "none" && irisStops[moodP]
        ? (f % 4 === 0 ? st4[0] : f % 2 === 0 ? st4[1] : st4[2])
        : f % 4 === 0 ? "#5EFCE8" : f % 2 === 0 ? "#22D3A8" : "#0A5F58";
      ctx.lineWidth = f % 3 === 0 ? 0.72 : 0.48;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * rIn, Math.sin(ang) * rIn);
      ctx.lineTo(Math.cos(ang) * rOut, Math.sin(ang) * rOut);
      ctx.stroke();
    }

    // Luminous crystalline speckles inside the inner iris ring (concept-art emerald shimmer)
    if (!compactLod) {
      for (let sp = 0; sp < 14; sp++) {
        const a = sp * 2.39996;
        const rr = pupilR + (irisR - pupilR) * (0.22 + ((sp * 37) % 100) / 180);
        ctx.globalAlpha = (0.55 + 0.35 * Math.sin(perfNow * 0.003 + sp)) * alpha;
        ctx.fillStyle = moodP !== "none" && irisStops[moodP] ? st4[0] : sp % 2 === 0 ? "#D1FAE5" : "#5EEAD4";
        ctx.beginPath();
        ctx.arc(Math.cos(a) * rr, Math.sin(a) * rr, 0.55, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Subtle inner luminous collarette ring around pupil (always stays original emerald-cyan; zero color spill outside pupilR)
    const tintAmt = Math.max(0, Math.min(1, pupilTintStrength));
    const [tr, tg, tb] = pupilTintRgb;
    ctx.globalAlpha = (0.62 + 0.24 * beat) * alpha;
    // Section 22: the collarette follows the iris state colour.
    ctx.strokeStyle = moodP === "error" ? "#FECACA" : moodP === "wait" ? "#D9A441" : moodP === "pending" ? "#FDE68A" : moodP === "think" ? "#BAE6FD" : "#99F6E4";
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(0, 0, pupilR * 1.15, 0, Math.PI * 2);
    ctx.stroke();

    // Pupil with +0.08R corneal refraction forward shift; dynamically shifts color to match active blood droplets
    const pupilShift = R * EYEBALL_PUPIL_CORNEA_SHIFT * gaze.normDist;
    const pupilX = Math.cos(gaze.angle) * pupilShift;
    const pupilY = Math.sin(gaze.angle) * pupilShift;
    ctx.globalAlpha = 0.99 * alpha;
    if (tintAmt > 0.04) {
      const pGrad = ctx.createRadialGradient(pupilX, pupilY, pupilR * 0.08, pupilX, pupilY, pupilR);
      const cr = Math.round(5 + (Math.min(255, tr + 38) - 5) * tintAmt);
      const cg = Math.round(8 + (Math.min(255, tg + 38) - 8) * tintAmt);
      const cb = Math.round(15 + (Math.min(255, tb + 38) - 15) * tintAmt);
      const er = Math.round(5 + (tr * 0.58 - 5) * tintAmt);
      const eg = Math.round(8 + (tg * 0.58 - 8) * tintAmt);
      const eb = Math.round(15 + (tb * 0.58 - 15) * tintAmt);
      pGrad.addColorStop(0.0, `rgb(${cr}, ${cg}, ${cb})`);
      pGrad.addColorStop(0.62, `rgb(${Math.round(tr * tintAmt + 5 * (1 - tintAmt))}, ${Math.round(tg * tintAmt + 8 * (1 - tintAmt))}, ${Math.round(tb * tintAmt + 15 * (1 - tintAmt))})`);
      pGrad.addColorStop(1.0, `rgb(${er}, ${eg}, ${eb})`);
      ctx.fillStyle = pGrad;
    } else {
      ctx.fillStyle = "#05080F";
    }
    ctx.beginPath();
    ctx.arc(pupilX, pupilY, pupilR, 0, Math.PI * 2);
    ctx.fill();

    if (this.externalRepo && moodP !== "error" && moodP !== "pending" && moodP !== "wait") {
      ctx.globalAlpha = 0.95 * alpha;
      ctx.strokeStyle = isDarkTheme ? "#FBBF24" : "#D97706";
      ctx.lineWidth = 1.6;
      ctx.lineCap = "butt";
      ctx.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
        // Section 22: ticks stay inside the iris bezel ring, not out on the sclera.
        ctx.moveTo(Math.cos(a) * (bezelInnerR + 0.6), Math.sin(a) * (bezelInnerR + 0.6));
        ctx.lineTo(Math.cos(a) * (bezelOuterR - 0.4), Math.sin(a) * (bezelOuterR - 0.4));
      }
      ctx.stroke();
    }

    ctx.restore(); // end foreshortening

    if (moodP === "wait") {
      // Section 22: darken the upper half of the iris in screen space, independent of gaze rotation.
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, irisR, 0, Math.PI * 2);
      ctx.clip();
      ctx.globalAlpha = 0.42 * alpha;
      ctx.fillStyle = "#1C1206";
      ctx.fillRect(-irisR, -irisR, irisR * 2, irisR);
      ctx.restore();
    }

    // Crisp top-left corneal highlight dot (stays aligned to top-left light source)
    ctx.globalAlpha = 0.95 * alpha;
    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath();
    ctx.arc(-irisR * 0.34, -irisR * 0.34, 1.75 * EYE_K, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = 0.62 * alpha;
    ctx.beginPath();
    ctx.arc(irisR * 0.24, irisR * 0.28, 0.78 * EYE_K, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore(); // end iris translate

    // Subtle lower-right porcelain shading vignette inside sphere clip for 3D depth
    const shadeGrad = ctx.createRadialGradient(-R * 0.38, -R * 0.38, R * 0.55, 0, 0, R);
    shadeGrad.addColorStop(0.0, "rgba(255, 255, 255, 0.0)");
    shadeGrad.addColorStop(0.75, "rgba(148, 163, 184, 0.08)");
    shadeGrad.addColorStop(1.0, "rgba(100, 116, 139, 0.16)");
    ctx.globalAlpha = alpha;
    ctx.fillStyle = shadeGrad;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, Math.PI * 2);
    ctx.fill();


    // Crisp bottom-right ice-cyan rim bounce light (matches t_14.5.png porcelain bounce)
    const moodB = this.eyeMood;
    const keepOffIris = () => {
      if (!bounceRgb) return;
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, Math.PI * 2);
      ctx.arc(gaze.offsetX, gaze.offsetY, R * 0.44 * 1.2, 0, Math.PI * 2, true);
      ctx.clip("evenodd");
    };
    const bounceRgb = moodB === "error" ? "248, 113, 113" : moodB === "wait" ? "184, 134, 47" : moodB === "pending" ? "251, 191, 36" : null;
    if (isDarkTheme) {
      ctx.save();
      keepOffIris();
      const bounceGrad = ctx.createRadialGradient(R * 0.48, R * 0.48, R * 0.12, R * 0.34, R * 0.34, R * 0.92);
      bounceGrad.addColorStop(0.0, bounceRgb ? "rgba(" + bounceRgb + ", 0.55)" : "rgba(120, 220, 245, 0.55)");
      bounceGrad.addColorStop(0.45, bounceRgb ? "rgba(" + bounceRgb + ", 0.18)" : "rgba(120, 220, 245, 0.18)");
      bounceGrad.addColorStop(1.0, "rgba(120, 220, 245, 0.0)");
      ctx.globalAlpha = alpha;
      ctx.fillStyle = bounceGrad;
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Crisp top-left diagonal specular highlight streak on porcelain dome
    ctx.save();
    ctx.rotate(-0.62);
    ctx.globalAlpha = (isDarkTheme ? 0.58 : 0.42) * alpha;
    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath();
    ctx.ellipse(-R * 0.28, -R * 0.56, R * 0.26, R * 0.082, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Bottom-right ice-cyan / emerald environmental rim bounce glow
    if (isDarkTheme) {
      ctx.save();
      keepOffIris();
      ctx.globalAlpha = 0.62 * alpha;
      ctx.strokeStyle = bounceRgb ? "rgba(" + bounceRgb + ", 0.72)" : "rgba(94, 252, 232, 0.72)";
      ctx.lineWidth = 1.65;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(0, 0, R - 1.2, 0.18 * Math.PI, 0.62 * Math.PI);
      ctx.stroke();

      const bounceGrad = ctx.createRadialGradient(R * 0.42, R * 0.46, R * 0.05, R * 0.42, R * 0.46, R * 0.68);
      bounceGrad.addColorStop(0, bounceRgb ? "rgba(" + bounceRgb + ", 0.28)" : "rgba(94, 252, 232, 0.28)");
      bounceGrad.addColorStop(0.55, bounceRgb ? "rgba(" + bounceRgb + ", 0.10)" : "rgba(34, 211, 168, 0.10)");
      bounceGrad.addColorStop(1, bounceRgb ? "rgba(" + bounceRgb + ", 0)" : "rgba(34, 211, 168, 0)");
      ctx.globalAlpha = alpha;
      ctx.fillStyle = bounceGrad;
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore(); // end sphere clip

    // 4. Crisp subtle cool-gray / ice-cyan rim highlight around sphere circumference
    ctx.globalAlpha = (isDarkTheme ? 0.80 : 0.64) * alpha;
    ctx.strokeStyle = isDarkTheme ? "rgba(165, 225, 245, 0.72)" : "#94A3B8";
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, Math.PI * 2);
    ctx.stroke();

    // 4b. Precision Radar HUD Ring outside eyeball (36 fine ticks + 4 cardinal emerald bracket arcs + dashed segments)
    {
      const moodR = this.eyeMood;
      const extR = this.externalRepo && (moodR === "none" || moodR === "complete");
      const radarScale = 0.88 + 0.12 * this.radarExpand;
      let radarR = R * 1.18 * radarScale;
      if (moodR === "pending") radarR = R * 1.12;
      if (moodR === "summon") radarR = R * 1.35;
      const sweep = floats(2);
      kernel().eye_radar(this.simTime, +(moodR === "command"), +(moodR === "think"));
      const radarRot = sweep[0], marker = sweep[1];
      const amber = isDarkTheme ? "#FBBF24" : "#D97706";
      ctx.save();
      if (moodR === "wait") {
        // sparse amber dots
        ctx.globalAlpha = 0.9 * alpha;
        ctx.fillStyle = amber;
        for (let t = 0; t < 12; t++) {
          const ang = (t / 12) * Math.PI * 2 + radarRot;
          ctx.beginPath();
          ctx.arc(Math.cos(ang) * radarR, Math.sin(ang) * radarR, 1.1, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (moodR === "complete") {
        const k = Math.max(0, Math.min(1, (perfNow - this.completeAt) / 800));
        ctx.globalAlpha = (k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4) * alpha;
        ctx.strokeStyle = isDarkTheme ? "#34D399" : "#059669";
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, R * 1.2, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.rotate(radarRot);
        const ringCol = moodR === "summon" ? (isDarkTheme ? "#67E8F9" : "#06B6D4")
          : moodR === "pending" ? amber
          : extR ? amber
          : isDarkTheme ? "rgba(160, 215, 235, 0.75)" : "rgba(71, 85, 105, 0.65)";
        ctx.globalAlpha = (moodR === "summon" ? 0.95 : isDarkTheme ? 0.42 + 0.24 * this.radarExpand : 0.30 + 0.20 * this.radarExpand) * alpha;
        ctx.strokeStyle = ringCol;
        ctx.lineWidth = moodR === "summon" ? 1.6 : 0.85;
        ctx.setLineDash(moodR === "summon" ? [] : [5, 4]);
        ctx.beginPath();
        ctx.arc(0, 0, radarR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.globalAlpha = (isDarkTheme ? 0.48 + 0.24 * this.radarExpand : 0.34 + 0.20 * this.radarExpand) * alpha;
        ctx.strokeStyle = ringCol;
        ctx.lineWidth = 0.75;
        ctx.beginPath();
        for (let t = 0; t < 36; t++) {
          const ang = (t / 36) * Math.PI * 2;
          const isMajor = t % 9 === 0;
          const tLen = isMajor ? 4.2 : t % 3 === 0 ? 2.6 : 1.5;
          ctx.moveTo(Math.cos(ang) * (radarR + 1.2), Math.sin(ang) * (radarR + 1.2));
          ctx.lineTo(Math.cos(ang) * (radarR + 1.2 + tLen), Math.sin(ang) * (radarR + 1.2 + tLen));
        }
        ctx.stroke();

        ctx.globalAlpha = (moodR === "summon" ? 1 : 0.65 + 0.22 * this.radarExpand) * alpha;
        ctx.strokeStyle = moodR === "summon" ? (isDarkTheme ? "#67E8F9" : "#06B6D4") : moodR === "pending" || extR ? amber : "#22D3A8";
        ctx.lineWidth = moodR === "summon" ? 2 : 1.25;
        ctx.lineCap = "round";
        const arcSpan = 0.36;
        for (let c = 0; c < 4; c++) {
          const a0 = c * (Math.PI * 0.5) - arcSpan * 0.5;
          ctx.beginPath();
          ctx.arc(0, 0, radarR + 1.5, a0, a0 + arcSpan);
          ctx.stroke();
        }
        if (moodR === "command") {
          // Opposed escapements mark a live tool without implying file I/O.
          ctx.globalAlpha = 0.95 * alpha;
          ctx.strokeStyle = isDarkTheme ? "#C7D2FE" : "#4F46E5";
          ctx.lineWidth = 2.25;
          for (let i = 0; i < 2; i++) {
            const a = marker + i * Math.PI;
            ctx.beginPath();
            ctx.arc(0, 0, radarR + 2, a, a + 0.6);
            ctx.stroke();
          }
        } else if (moodR === "cancelled") {
          // A collapsing broken ring contrasts with the expanding success pulse.
          const rest = Math.max(0, 1 - (perfNow - this.completeAt) / 950);
          ctx.globalAlpha = rest * alpha;
          ctx.strokeStyle = isDarkTheme ? "#CBD5E1" : "#475569";
          ctx.lineWidth = 2;
          ctx.setLineDash([3, 4]);
          ctx.beginPath();
          ctx.arc(0, 0, R * (1.08 + rest * 0.52), 0, 2 * Math.PI);
          ctx.stroke();
        } else if (moodR === "think") {
          // One slower arc across the top for reasoning.
          ctx.globalAlpha = 0.95 * alpha;
          ctx.strokeStyle = isDarkTheme ? "#7DD3FC" : "#2563EB";
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(0, 0, radarR + 1.5, marker, marker + 0.9);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // 5. Alert / Handover status outer precision ring (only when alert or handover active)
    if (gateMode === "alert" && this.eyeMood !== "wait" && this.state !== "waiting") {
      ctx.globalAlpha = (0.55 + 0.38 * beat) * alpha;
      ctx.strokeStyle = P.red;
      ctx.lineWidth = 1.75;
      ctx.setLineDash([4.5, 3.5]);
      ctx.beginPath();
      ctx.arc(0, 0, R + 3.6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (gateMode === "handover") {
      ctx.globalAlpha = (0.45 + 0.35 * beat) * alpha;
      ctx.strokeStyle = P.emeraldBright;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, R + 3.0, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  private pickClusterAndCentroid(
    resolved: ResolvedTarget[],
    allCoords: Map<string, ScreenPoint>,
    width: number,
    height: number,
    gs: number
  ): { cluster: ResolvedTarget[]; cx: number; cy: number } {
    if (resolved.length === 0) {
      return {
        cluster: [],
        cx: this.initializedPos ? this.x : width * 0.5,
        cy: this.initializedPos ? this.y : Math.max(100, height * 0.38),
      };
    }

    // Use the same stable Rust ranker for work and demo. The old radius around
    // a single tip silently dropped valid files on the far side of the graph.
    const order = floats(resolved.length*3);
    for (let i=0; i<resolved.length; i++) {
      const {pt,weight}=resolved[i];
      order[i*3] = +(pt.x<0 || pt.y<0 || pt.x>width || pt.y>height);
      order[i*3+1] = weight;
      order[i*3+2] = i;
    }
    const count=kernel().ranked(resolved.length,0,5);
    const cluster: ResolvedTarget[] = [];
    for (let i=0;i<count;i++) cluster.push(resolved[order[i]]);
    const { cx, cy } = computeMultiNodeCentroid(cluster, allCoords, gs, width, height);
    return { cluster, cx, cy };
  }


  /**
   * Phase 1 (pre-render): advance eyeball physics, coordinates, gaze, and pupil screen point
   * BEFORE labels & blood-droplet pulses read getBrainScreenPoint()/getPupilScreenPoint() — zero 1-frame lag!
   */
  public step(opts: {
    /** Only the active patrol's visible vessels, in their actual draw order. */
    patrolNodeIds?: readonly string[];
    perfNow: number;
    nowMs: number;
    isDarkTheme: boolean;
    width: number;
    height: number;
    coords: Map<string, ScreenPoint>;
    graphScale: number;
  }): boolean {
    this.pendingDraw = null;
    if (!this.active) return false;
    if (!this.appearAlpha) this.harvestAngle = this.pausedBearing = NaN;
    const { perfNow, nowMs, isDarkTheme, width, height, coords, graphScale } = opts;

    // A terminal alert belongs to the finished task. The history retains it
    // when the pulse ends; a live approval request remains until resolved.
    if (this.hasAlert && !this.hasWork(nowMs)) {
      this.hasAlert = false;
      this.alertReason = "";
    }
    this.expireTargets(nowMs);

    if (!this.isTest && !this.terminal && !this.idleSince && !this.hasAlert && this.lastEventAt > 0) {
      if (nowMs - this.lastEventAt > STALL_ALERT_MS && this.state !== "complete" && this.state !== "cancelled") {
        this.hasAlert = true;
        this.alertReason = getRuntimeStrings(this.language).jellyStallAlert;
      }
    }

    if (!this.hasWork(nowMs)) {
      this.externalRepo = false;
      this.contextLoad = -1;
      if (!this.idleSince) this.idleSince = nowMs;
    }


    // The overlay freezes by repeating its frame timestamp. Keep handling
    // real signals and camera gestures, without inventing 16 ms per redraw.
    const elapsed = Number.isFinite(this.lastPerfNow) ? (perfNow - this.lastPerfNow) / 1000 : 0.016;
    const gazeDt = kernel().glance_dt(elapsed);
    const dt = gazeDt > 0 ? clampDt(gazeDt) : 0;
    this.lastPerfNow = perfNow;
    this.simTime += dt;
    this.gazeTime += gazeDt;
    const targetRadar = this.isHovered || this.followLocked ? 1 : 0;
    this.radarExpand += (targetRadar - this.radarExpand) * Math.min(1, dt * 8.5);

    if (this.replayActive && !this.replayPaused && this.history.length > 0) {
      this.replayElapsedMs += dt * 1000;
      if (this.replayElapsedMs >= this.replayDurationMs) {
        this.replayElapsedMs = this.replayDurationMs;
        this.applyReplayStep(this.history.length - 1, nowMs);
        this.replayActive = false;
        this.replayPaused = false;
      } else {
        const frac = this.replayElapsedMs / this.replayDurationMs;
        const idx = Math.min(this.history.length - 1, Math.floor(frac * this.history.length));
        this.applyReplayStep(idx, nowMs);
      }
    }

    this.appearAlpha = Math.min(1, this.appearAlpha + dt * 2.6);
    let fadeOut = 1;
    if (!this.hasAlert && this.idleSince > 0 && !this.idlePatrolHold) {
      const idleElapsed = nowMs - this.idleSince;
      if (idleElapsed >= IDLE_FADE_DELAY_MS + FADE_OUT_MS) {
        this.active = false;
        this.currentAlpha = 0;
        this.appearAlpha = 0;
        this.movePhase = "hover";
        this.clearVesselFrame();
        return false;
      }
      if (idleElapsed > IDLE_FADE_DELAY_MS) {
        fadeOut = Math.max(0, 1 - (idleElapsed - IDLE_FADE_DELAY_MS) / FADE_OUT_MS);
      }
    }
    const alpha = this.appearAlpha * fadeOut;
    this.currentAlpha = alpha;

    const resolvedMap = new Map<string, ResolvedTarget>();
    let aliases: Map<string, string | null | undefined> | undefined;
    for (const t of this.targets.values()) {
      if ((this.isTest && !t.isTest) || t.observation !== this.observation) continue;
      const q = t.query.replace(/\\/g, "/").trim();
      const nodeId = coords.has(q) ? q : coords.has(q + ".md") ? q + ".md" :
        (aliases ??= this.resolveAliases(coords)).get(q.toLowerCase());
      if (!nodeId) continue;
      const pt = coords.get(nodeId);
      if (!pt) continue;
      if (pt.x < -40 || pt.x > width + 40 || pt.y < -40 || pt.y > height + 40) continue;
      const existing = resolvedMap.get(nodeId);
      if (!existing || modePriority(t.mode) > modePriority(existing.mode)) {
        resolvedMap.set(nodeId, {
          nodeId,
          pt,
          mode: t.mode,
          dashed: t.dashed,
          label: t.label || basenameOf(nodeId),
          protectedHit: t.protectedHit,
          weight: t.mode === "write" ? 1.4 : t.mode === "amber" ? 1.2 : 1.0,
        });
      }
    }
    const allResolved = Array.from(resolvedMap.values());

    // True 1:1 linear graph zoom scale (wide range so zooming far out or in always scales smoothly)
    const gs = Math.max(0.08, Math.min(8.0, graphScale || 1));
    const s = Math.max(0.18, Math.min(14.0, 2.15 * gs));
    this.currentScale = s;

    // Pan/zoom immunity: move all physics anchors rigidly with the graph camera BEFORE comparing targets.
    this.compensateCamera(coords, gs);

    const { cluster, cx, cy } = this.pickClusterAndCentroid(allResolved, coords, width, height, gs);
    this.lastResolved = cluster;

    if (!Number.isFinite(this.completeAt)) this.completeAt = perfNow - Math.max(0, nowMs - this.lastEventAt);
    const onDuty = this.hasWork(nowMs);
    if (this.manualFocus && (nowMs >= this.manualFocus.until || onDuty)) this.manualFocus = undefined;
    const summoned = this.summonPt || (this.manualFocus && coords.get(this.manualFocus.node));
    const startled = onDuty && (this.state === "error" || this.protectedSignal || cluster.some((c) => c.protectedHit));
    const isWorking = onDuty && !startled && this.state !== "complete" && this.state !== "cancelled" && this.state !== "waiting";
    const isIdle = !isWorking;

    // Safe viewport bounds (clear of left/right avatar docks and top toolbar)
    const eyeR = EYEBALL_R * s;
    this.resolveObstacles(coords, eyeR);
    const boundMinX = Math.max(56, eyeR + 18);
    const boundMaxX = Math.min(width - 72, width - eyeR - 26);
    const boundMinY = Math.max(64, eyeR + 26);
    const boundMaxY = height - Math.max(48, eyeR + 18);

    // Destination selection
    let wantX = cx;
    let wantY = cy;
    let curiousGaze: ScreenPoint | null = null;
    if (cluster.length === 0 && onDuty && this.initializedPos) {
      // No observed file: never pick an unrelated note as a stand-in.
      wantX = this.body.x;
      wantY = this.body.y;
    } else if (cluster.length === 0) {
      if (!this.destInit) {
        this.curiosity.targetX = this.initializedPos ? this.x : cx;
        this.curiosity.targetY = this.initializedPos ? this.y : cy;
      }
      if (dt > 0 && !this.idlePatrolPinned) stepCuriosity(
        this.curiosity,
        dt,
        this.body.x,
        this.body.y,
        () => {
          this.curiosityCands.length = 0;
          let scanned = 0;
          for (const [id, pt] of coords) {
            if (scanned++ > 400) break;
            if (!this.followLocked && (pt.x < boundMinX - 40 || pt.x > boundMaxX + 40 || pt.y < boundMinY - 40 || pt.y > boundMaxY + 40)) continue;
            this.curiosityCands.push({ id, x: pt.x, y: pt.y });
            if (this.curiosityCands.length >= 48) break;
          }
          return this.curiosityCands;
        },
        this.followLocked
          ? this.graphWanderBounds(coords)
          : { minX: boundMinX, minY: boundMinY, maxX: Math.max(boundMinX, boundMaxX), maxY: Math.max(boundMinY, boundMaxY) },
        () => this.nextIdleRand(),
        Math.max(0.5, Math.min(2.2, s))
      );
      if (this.curiosity.surgeRequested) this.circuitSurge = Math.min(1, Math.max(this.circuitSurge, 0.58));
      const spot = this.curiosity.spotId ? coords.get(this.curiosity.spotId) : undefined;
      const station = this.idlePatrolPinned ? this.idlePatrolStation : null;
      if (station) {
        // Avoidance station: the eyeball centre goes straight to the chosen clear spot (no standoff),
        // including under follow lock, and the pupil looks at the inspected cluster centroid.
        wantX = station.x;
        wantY = station.y;
        curiousGaze = this.idlePatrolGazePt ?? spot ?? null;
      } else if (spot && (this.curiosity.phase === "spot" || this.curiosity.phase === "glance" || this.curiosity.phase === "approach" || this.curiosity.phase === "inspect")) {
        curiousGaze = spot;
        if (this.curiosity.phase === "approach" || this.curiosity.phase === "inspect") {
          // Gentle curious drift closer, keeping a comfortable standoff
          const dxs = spot.x - this.body.x;
          const dys = spot.y - this.body.y;
          const ds = Math.hypot(dxs, dys) || 1;
          const standoff = eyeR + 58 * gs;
          if (ds > standoff) {
            wantX = spot.x - (dxs / ds) * standoff;
            wantY = spot.y - (dys / ds) * standoff;
          } else {
            wantX = this.body.x;
            wantY = this.body.y;
          }
        } else {
          wantX = this.curiosity.targetX;
          wantY = this.curiosity.targetY;
        }
      } else {
        wantX = this.curiosity.targetX;
        wantY = this.curiosity.targetY;
      }
      if (station) {
        // Station already chosen above; follow lock keeps it (camera centres the eyeball).
      }
      // Section 21: follow lock only makes the camera track the eyeball; idle wandering is unchanged.
      if (!this.followLocked) {
        wantX = Math.max(boundMinX, Math.min(Math.max(boundMinX, boundMaxX), wantX));
        wantY = Math.max(boundMinY, Math.min(Math.max(boundMinY, boundMaxY), wantY));
      } else {
        // Section 22: while locked, wander stays within the whole graph extent plus ~120px.
        const gb = this.graphWanderBounds(coords);
        wantX = Math.max(gb.minX, Math.min(gb.maxX, wantX));
        wantY = Math.max(gb.minY, Math.min(gb.maxY, wantY));
      }
    }

    // The same endpoints drive each fixation and the slower body drift.
    // Never create a task or vessel for an inferred focus.
    const connected: { nodeId: string; pt: ScreenPoint }[] = isWorking
      ? cluster.filter(c => this.vesselStyleFor(c) !== null) : [];
    if (summoned && this.manualFocus) {
      wantX = summoned.x;
      wantY = summoned.y - eyeR - 52;
    }
    const patrolling = this.idlePatrolHold && !onDuty && !summoned;
    // A job or summons can preempt the director between frames. Release
    // the interrupted ambient glance, including its old dwell clock.
    if (!patrolling && this.patrolAttention.seen.size) this.resetPatrolAttention();
    if (patrolling && opts.patrolNodeIds) {
      for (const nodeId of opts.patrolNodeIds) {
        const pt = coords.get(nodeId);
        if (pt) connected.push({ nodeId, pt });
      }
    }
    const harvesting = connected.length > 0 && !startled && !summoned && !this.pendingNodeId;
    let fixation: { nodeId: string; pt: ScreenPoint } | undefined;
    const pass = patrolling ? this.patrolAttention : this.attention;
    for (const id of pass.seen) {
      if (!connected.some(c => c.nodeId === id)) pass.seen.delete(id);
    }
    if (harvesting) {
      const data = floats(Math.max(6, connected.length * 3));
      for (let i = 0; i < connected.length; i++) {
        data[2 * i] = connected[i].pt.x;
        data[2 * i + 1] = connected[i].pt.y;
        data[2 * connected.length + i] = +pass.seen.has(connected[i].nodeId);
      }
      const current = connected.findIndex(c => c.nodeId === pass.current);
      // Hold one approach bearing for the visible eye, even if work
      // alternates between disjoint notes. The centroid follows each group.
      if (Number.isFinite(this.pausedBearing)) this.harvestAngle = this.pausedBearing;
      if (!Number.isFinite(this.harvestAngle)) this.harvestSince = this.simTime;
      this.pausedBearing = NaN;
      kernel().eye_harvest(connected.length, eyeR, this.harvestAngle,
        this.initializedPos ? this.body.x : NaN, this.initializedPos ? this.body.y : NaN,
        gazeDt, current, pass.elapsed,
        !this.followLocked ? width : 0, height, +patrolling, this.simTime - this.harvestSince, this.gazeTime);
      wantX = data[0]; wantY = data[1];
      this.harvestAngle = data[2];
      fixation = connected[data[3]];
      pass.elapsed = data[4];
      if (data[5]) pass.seen.clear();
      pass.current = fixation?.nodeId ?? "";
      if (fixation) pass.seen.add(fixation.nodeId);
    } else {
      // Keep only the bearing across retraction or a temporary tool call.
      // Re-anchoring at the end of each partial arc can add up to full turns.
      if (Number.isFinite(this.harvestAngle)) this.pausedBearing = this.harvestAngle;
      this.harvestAngle = NaN;
      if (!connected.length) {
        pass.current = "";
        pass.elapsed = 0;
      }
      fixation = startled ? cluster.find(c => c.protectedHit || c.mode === "error") : undefined;
    }
    if (fixation && fixation.nodeId !== this.focusNodeId) this.focusFlash = 1;
    this.focusNodeId = fixation?.nodeId ?? "";
    this.focusFlash = Math.max(0, this.focusFlash - dt * 2.4);

    // Galaxy avoidance and a camera transform can otherwise push even a
    // working eye far offscreen while all of its active nodes remain visible.
    const keepInView = !this.followLocked && (cluster.length ? cluster : connected).some(({pt}) =>
      pt.x >= 0 && pt.y >= 0 && pt.x <= width && pt.y <= height);
    let startX = harvesting ? wantX : cx;
    let startY = harvesting ? wantY : cy;
    if (this.zones && harvesting) {
      // Project the moving goal along a keep-out rim, instead of pinning the
      // entire batch to one stationary bearing.
      const out = pushOutOfZones(this.zones.zones, wantX, wantY, eyeR + 18);
      startX = wantX = out.x;
      startY = wantY = out.y;
    } else if (this.zones) {
      let focusId: string | null = null;
      let focus: ScreenPoint | null = null;
      if (cluster.length > 0) {
        focusId = cluster[0].nodeId;
        let fx = 0, fy = 0, n = 0;
        const own = this.zones.owner.get(focusId);
        for (const c of cluster) {
          if (this.zones.owner.get(c.nodeId) !== own) continue;
          fx += c.pt.x; fy += c.pt.y; n++;
        }
        focus = n ? { x: fx / n, y: fy / n } : cluster[0].pt;
      } else {
        const sid = this.curiosity.spotId || (this.followLocked ? this.followHoldSpotId : "");
        const sp = sid ? coords.get(sid) : undefined;
        const engaged = this.idlePatrolPinned || this.followLocked || this.curiosity.phase === "approach" || this.curiosity.phase === "inspect";
        if (sp && engaged) {
          focusId = sid;
          focus = this.idlePatrolPinned && this.idlePatrolGazePt ? this.idlePatrolGazePt : sp;
        }
      }
      const out = this.outsideZones(wantX, wantY, focusId, focus, eyeR, { minX: boundMinX, minY: boundMinY, maxX: Math.max(boundMinX, boundMaxX), maxY: Math.max(boundMinY, boundMaxY) });
      wantX = out.x;
      wantY = out.y;
      startX = wantX;
      startY = wantY;
    }

    if (keepInView) {
      wantX = kernel().eye_axis(wantX, eyeR, width);
      wantY = kernel().eye_axis(wantY, eyeR, height);
      startX = kernel().eye_axis(startX, eyeR, width);
      startY = kernel().eye_axis(startY, eyeR, height);
    }
    if (!this.initializedPos) {
      this.x = startX;
      this.y = startY;
      this.targetX = startX;
      this.targetY = startY;
      this.vx = 0;
      this.vy = 0;
      this.body.x = startX;
      this.body.y = startY;
      this.body.vx = 0;
      this.body.vy = 0;
      this.body.tripStartX = startX;
      this.body.tripStartY = startY;
      this.destX = startX;
      this.destY = startY;
      this.destInit = true;
      this.initializedPos = true;
    }

    // Continuous destination tracking (no debounce freeze, no phase reset)
    const destShift = Math.hypot(wantX - this.destX, wantY - this.destY);
    if (destShift > 3 * s) {
      const bodyDist = Math.hypot(wantX - this.body.x, wantY - this.body.y);
      const speedNow = Math.hypot(this.body.vx, this.body.vy);
      if (destShift > 30 * s && bodyDist > 30 * s) {
        // New trip: gaze leads body. Only hold thrust when nearly at rest (never hard-brake mid-flight).
        this.body.tripStartX = this.body.x;
        this.body.tripStartY = this.body.y;
        this.body.arcSign = this.nextIdleRand() < 0.5 ? -1 : 1;
        if (speedNow < 40 * s && this.body.anticipation <= 0) {
          this.body.anticipation = computeAnticipationSec(bodyDist, s);
        }
        if (bodyDist > 120 * s) this.circuitSurge = Math.min(1, Math.max(this.circuitSurge, 0.78));
      }
      this.destX = wantX;
      this.destY = wantY;
      this.targetX = wantX;
      this.targetY = wantY;
    } else {
      // Follow slow node drift continuously
      this.destX = wantX;
      this.destY = wantY;
      this.targetX = wantX;
      this.targetY = wantY;
    }

    // State-change reactions: recoil micro-kick, startled response
    const newEvent = this.lastEventAt !== this.lastSeenEventAt;
    if (this.lastSeenState !== "" && (this.state !== this.lastSeenState || (newEvent && (this.state === "writing" || this.state === "command")))) {
      const gx = Math.cos(Math.atan2(this.gazeNormY, this.gazeNormX || 1e-4));
      const gy = Math.sin(Math.atan2(this.gazeNormY, this.gazeNormX || 1e-4));
      if (startled && !this.lastSeenAlert) {
        this.recoilVX -= gx * 150 * s;
        this.recoilVY -= gy * 150 * s;
        this.alertTremble = 1;
        this.startledWide = 1;
        this.circuitSurge = 1;
      } else if ((this.state === "writing" || this.state === "command") && newEvent) {
        this.recoilVX -= gx * 55 * s;
        this.recoilVY -= gy * 55 * s;
        this.circuitSurge = Math.min(1, Math.max(this.circuitSurge, 0.92));
      } else if (this.state === "complete" || this.state === "waiting") {
        this.circuitSurge = Math.min(1, Math.max(this.circuitSurge, 0.45));
      }
    }
    this.lastSeenState = this.state;
    this.lastSeenAlert = startled;
    this.lastSeenEventAt = this.lastEventAt;

    // Anticipate occlusion before contact. Keep the chosen side of each
    // obstructing system even if a moving destination crosses its centre.
    let steerX = this.destX, steerY = this.destY;
    if (this.zones) {
      const zs = this.zones.zones, pack = floats(Math.max(4, 3 * zs.length));
      let i = 0, previous = -1;
      for (const z of zs) {
        if (this.detourSide && z.key === this.detourKey) previous = i / 3;
        pack[i++] = z.x; pack[i++] = z.y; pack[i++] = z.r;
      }
      kernel().eye_route(zs.length, this.body.x, this.body.y, steerX, steerY,
        this.body.vx, this.body.vy, eyeR, previous, this.detourSide,
        this.followLocked ? 0 : width, height);
      steerX = pack[0]; steerY = pack[1];
      this.detourKey = zs[pack[2]]?.key ?? "";
      this.detourSide = pack[3];
    }
    if (!this.detourSide && steerX === this.destX && steerY === this.destY) {
      steerX += this.driftX;
      steerY += this.driftY;
    }
    // Body integration: continuous spring-damper, velocity preserved across retargets
    const anticipating = !this.detourSide && this.body.anticipation > 0;
    const thrust = anticipating ? 0.0 : 1;
    const thinkingSlow = onDuty && this.state === "thinking" ? 0.78 : 1;
    if (dt > 0) stepOrganicBody(this.body, {
      targetX: steerX,
      targetY: steerY,
      dt,
      s,
      thrust,
      omega: harvesting ? 4.1 : (cluster.length === 0 ? 2.4 : 3.6) * thinkingSlow,
      zeta: 0.88,
      // Pan and zoom have already been compensated. Limit flight in screen
      // space so a close-up cannot accelerate the eye across the whole view.
      maxSpeed: (this.detourSide ? 240 : harvesting || cluster.length ? 202 : 148) / s,
      arcGain: this.detourSide ? 0 : harvesting ? 0.12 : 0.5,
    });
    if (anticipating) {
      // Gentle hold: bleed a little speed without snapping to zero
      const hold = Math.exp(-dt * 3.0);
      this.body.vx *= hold;
      this.body.vy *= hold;
    }

    // Recoil spring (returns smoothly)
    {
      const rw = 16;
      this.recoilVX += (-rw * rw * this.recoilX - 2 * 0.55 * rw * this.recoilVX) * dt;
      this.recoilVY += (-rw * rw * this.recoilY - 2 * 0.55 * rw * this.recoilVY) * dt;
      this.recoilX += this.recoilVX * dt;
      this.recoilY += this.recoilVY * dt;
    }
    this.alertTremble = Math.max(0, this.alertTremble - dt * 1.6);
    this.startledWide = Math.max(0, this.startledWide - dt * 0.7);

    if (dt > 0 && this.zones) {
      const out = pushOutOfZones(this.zones.zones, this.body.x, this.body.y, eyeR + 12);
      const ox = out.x - this.body.x, oy = out.y - this.body.y;
      const od = Math.hypot(ox, oy);
      if (od > 0.01) {
        const nx = ox / od, ny = oy / od;
        const lim = Math.max(1, 180 * dt);
        const kk = od > lim ? lim / od : 1;
        this.body.x += ox * kk;
        this.body.y += oy * kk;
        const into = this.body.vx * nx + this.body.vy * ny;
        if (into < 0) {
          this.body.vx -= into * nx;
          this.body.vy -= into * ny;
        }
        // Slide around the zone toward the destination.
        const tx = -ny, ty = nx;
        const side = (steerX - this.body.x) * tx + (steerY - this.body.y) * ty >= 0 ? 1 : -1;
        const along = (this.body.vx * tx + this.body.vy * ty) * side;
        const want = Math.min(160 * Math.min(1.2, Math.max(0.6, s)), Math.hypot(this.destX - this.body.x, this.destY - this.body.y) * 2);
        if (along < want) {
          this.body.vx += tx * side * (want - along) * Math.min(1, dt * 6);
          this.body.vy += ty * side * (want - along) * Math.min(1, dt * 6);
        }
      }
    }
    if (keepInView) {
      const safeX = kernel().eye_axis(this.body.x, eyeR, width);
      const safeY = kernel().eye_axis(this.body.y, eyeR, height);
      if ((this.body.x - safeX) * this.body.vx > 0) this.body.vx = 0;
      if ((this.body.y - safeY) * this.body.vy > 0) this.body.vy = 0;
      this.body.x = safeX;
      this.body.y = safeY;
    }
    this.x = this.body.x;
    this.y = this.body.y;
    this.vx = this.body.vx;
    this.vy = this.body.vy;
    const speed = Math.hypot(this.vx, this.vy);
    this.motionEnergy += (Math.min(1, speed / (260 * s)) - this.motionEnergy) * (1 - Math.exp(-dt * 6));
    this.movePhase = speed > 28 * s ? "pull" : "hover";

    // Buoyancy: multi-harmonic drift, amplitude eased continuously (no bobAmp jump)
    const ampTarget = (cluster.length === 0 ? 2.8 : this.state === "thinking" ? 3.2 : 2.2) * s * (1 - 0.65 * Math.min(1, speed / (300 * s)));
    this.buoyancyAmp += (ampTarget - this.buoyancyAmp) * (1 - Math.exp(-dt * 2.2));
    const buoy = evalBuoyancyDrift(this.simTime);
    const buoyScale = this.buoyancyAmp / 1.75;
    let drawX = this.x + buoy.x * buoyScale * 0.55 + this.recoilX;
    let drawY = this.y + buoy.y * buoyScale + this.recoilY;
    if (summoned && this.eyeMood === "summon") {
      const lx = summoned.x - drawX, ly = summoned.y - drawY;
      const ld = Math.hypot(lx, ly) || 1;
      drawX += (lx / ld) * 5 * s;
      drawY += (ly / ld) * 5 * s;
    }
    if (this.alertTremble > 0) {
      drawX += Math.sin(this.simTime * 62) * 1.6 * s * this.alertTremble;
      drawY += Math.cos(this.simTime * 71) * 1.2 * s * this.alertTremble;
    }

    // Velocity-aligned squash & stretch (smoothed)
    const stretchTarget = Math.min(0.055, speed / (5200 * s));
    this.stretchAmt += (stretchTarget - this.stretchAmt) * (1 - Math.exp(-dt * 8));
    if (speed > 6 * s) {
      const wantAng = Math.atan2(this.vy, this.vx);
      let da = wantAng - this.stretchAngle;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      // axis is undirected: fold to nearest equivalent
      if (da > Math.PI / 2) da -= Math.PI;
      if (da < -Math.PI / 2) da += Math.PI;
      this.stretchAngle += da * (1 - Math.exp(-dt * 10));
    }
    const bodyScaleX = 1 + this.stretchAmt;
    const bodyScaleY = 1 - this.stretchAmt * 0.8;
    const grappleReach = 0;
    const grappleTaut = 0;

    // Section 22: extend / retract is decided by whether a vessel is drawn, not by whether the node is a target.
    for (const [id, d] of this.vesselDrawn) {
      const c = cluster.find((x) => x.nodeId === id);
      const stillDrawn = !!c && this.vesselStyleFor(c) !== null;
      if (stillDrawn) continue;
      const pt = coords.get(id) ?? d.pt;
      if (d.reach > 0.02) {
        this.retracting.push({ nodeId: id, pt: { x: pt.x, y: pt.y }, mode: "read", dashed: false, reach: d.reach, style: d.style, seed: d.seed, widthK: d.widthK, retractAt: perfNow });
      }
      this.vesselDrawn.delete(id);
    }
    if (this.retracting.length) {
      const fresh = this.retracting.filter((r) => r.retractAt === perfNow);
      fresh.forEach((r, k) => { r.order = k; r.group = fresh.length; });
    }
    for (let i = this.retracting.length - 1; i >= 0; i--) {
      const rt = this.retracting[i];
      const grp = rt.group ?? 1;
      const total = VESSEL_RETRACT_MS + Math.max(0, grp - 1) * VESSEL_STAGGER_MS;
      if (rt.retractAt === undefined || perfNow - rt.retractAt >= total) this.retracting.splice(i, 1);
    }

    const hasSend =
      cluster.some((c) => this.vesselStyleFor(c) === "write") ||
      nowMs < this.dropletBoostUntil.send;
    const hasReceive = cluster.some((c) => this.vesselStyleFor(c) === "read") || nowMs < this.dropletBoostUntil.receive;

    // ---- Smooth saccades and fixation micro-motion ----
    let goalX = this.gazeNormX;
    let goalY = this.gazeNormY;
    let goalKey = this.gazeGoalKey;
    if (fixation) {
      const ft = fixation;
      const ln = this.lookNorm(ft.pt.x - drawX, ft.pt.y - drawY, s);
      goalX = ln.x;
      goalY = ln.y;
      goalKey = "t:" + ft.nodeId;
    } else if (harvesting || onDuty) {
      // Ease back to centre. Buoyancy and micro-motion continue during rest.
      goalX = goalY = 0;
      goalKey = "rest";
    } else if (curiousGaze && (this.curiosity.phase === "glance" || this.curiosity.phase === "approach" || this.curiosity.phase === "inspect" || this.curiosity.phase === "spot")) {
      const ln = this.lookNorm(curiousGaze.x - drawX, curiousGaze.y - drawY, s);
      goalX = ln.x;
      goalY = ln.y;
      goalKey = "c:" + this.curiosity.spotId;
    } else if (this.activeEditorNodeId && coords.has(this.activeEditorNodeId)) {
      const edPt = coords.get(this.activeEditorNodeId)!;
      const ln = this.lookNorm(edPt.x - drawX, edPt.y - drawY, s);
      goalX = ln.x;
      goalY = ln.y;
      goalKey = "ed:" + this.activeEditorNodeId;
    } else {
      // idle wander gaze: occasional saccade to a new direction
      this.idleGazeElapsed += dt;
      if (this.idleGazeElapsed >= this.idleGazeDuration) {
        const ang = this.nextIdleRand() * Math.PI * 2;
        const minNorm = EYEBALL_IDLE_GAZE_MIN_R / EYEBALL_MAX_GAZE_RATIO;
        const maxNorm = EYEBALL_IDLE_GAZE_MAX_R / EYEBALL_MAX_GAZE_RATIO;
        const mag = minNorm + this.nextIdleRand() * (maxNorm - minNorm);
        this.idleGazeToX = Math.cos(ang) * mag;
        this.idleGazeToY = Math.sin(ang) * mag;
        this.idleGazeElapsed = 0;
        this.idleGazeDuration = 1.4 + this.nextIdleRand() * 2.2;
        goalKey = "i:" + this.simTime.toFixed(3);
      }
      goalX = this.idleGazeToX;
      goalY = this.idleGazeToY;
      if (!goalKey.startsWith("i:")) goalKey = "i:init";
    }

    // Route every mood through the same smooth gaze controller. A change of
    // mode must not teleport the pupil or overwrite the physical point.
    const pending = this.pendingNodeId ? coords.get(this.pendingNodeId) : undefined;
    let mood: EyeMood = "none";
    if (startled || (onDuty && cluster.some(c => c.mode === "error"))) mood = "error";
    else if (pending) mood = "pending";
    else if (onDuty && this.state === "waiting") mood = "wait";
    else if (summoned) mood = "summon";
    else if (onDuty && this.state === "thinking") mood = "think";
    else if (onDuty && this.state === "command") mood = "command";
    else if (onDuty && this.state === "cancelled" && perfNow - this.completeAt < 950) mood = "cancelled";
    else if (onDuty && this.state === "complete" && perfNow - this.completeAt < 800) mood = "complete";
    this.eyeMood = mood;
    const point = mood === "pending" ? pending : mood === "summon" ? summoned : null;
    if (point) {
      const dir = this.lookNorm(point.x - drawX, point.y - drawY, s);
      goalX = dir.x;
      goalY = dir.y;
      goalKey = mood;
    } else if (mood === "think") {
      goalX = 0.34 + 0.08 * Math.sin(this.simTime * 0.7);
      goalY = -0.5 + 0.05 * Math.sin(this.simTime * 0.5);
      goalKey = mood;
    } else if (mood === "wait") {
      goalX = 0;
      goalY = 0.28;
      goalKey = mood;
    }

    const goalMoved = Math.hypot(goalX - this.gazeNormX, goalY - this.gazeNormY);
    if (goalKey !== this.gazeGoalKey) {
      this.gazeGoalKey = goalKey;
      this.beginSaccade(goalX, goalY);
    } else if (this.saccadeActive) {
      // Follow moving endpoints through the landing without restarting it.
      const k = 1 - Math.exp(-gazeDt * 14);
      this.saccadeToX += (goalX - this.saccadeToX) * k;
      this.saccadeToY += (goalY - this.saccadeToY) * k;
    } else if (harvesting || goalMoved > 0.001) {
      const k = 1 - Math.exp(-gazeDt * (harvesting ? 14 : 6));
      this.gazeNormX += (goalX - this.gazeNormX) * k;
      this.gazeNormY += (goalY - this.gazeNormY) * k;
    }
    this.advanceSaccade(gazeDt);

    // Micro-saccades during fixation
    let microX = 0;
    let microY = 0;
    if (!this.saccadeActive) {
      this.microNextIn -= dt;
      if (this.microNextIn <= 0) {
        const a = this.nextIdleRand() * Math.PI * 2;
        const m = 0.012 + this.nextIdleRand() * 0.022;
        this.microSaccX = Math.cos(a) * m;
        this.microSaccY = Math.sin(a) * m;
        this.microNextIn = 0.35 + this.nextIdleRand() * 0.9;
      }
      const mk = Math.exp(-dt * 5);
      this.microSaccX *= mk;
      this.microSaccY *= mk;
      const fm = evalFixationMicroMotion(this.simTime);
      microX = this.microSaccX + fm.x;
      microY = this.microSaccY + fm.y;
    }

    // Sclera PCB circuit-vein electric current supply surge decay + live workload floor
    const surgeFloor = startled ? 0.85 : isWorking ? 0.28 + 0.35 * Math.max(0, this.contextLoad) : 0;
    this.circuitSurge = Math.max(surgeFloor, this.circuitSurge * Math.exp(-dt * 2.4));

    // Build final gaze directly from normalized offset (no second compression)
    let gxN = this.gazeNormX + microX;
    let gyN = this.gazeNormY + microY;
    const gMag = Math.hypot(gxN, gyN);
    if (gMag > 1) {
      gxN /= gMag;
      gyN /= gMag;
    }
    const maxOffLocal = EYEBALL_R * EYEBALL_MAX_GAZE_RATIO;

    const normDist = Math.min(1, Math.hypot(gxN, gyN));
    if (this.simTime > this.blinkAt + 0.238) this.blinkAt = this.simTime + 3.3 + 3.2 * this.nextIdleRand();
    this.aperture = startled || this.eyeMood === "wait" ? 0 : kernel().eye_lid(this.simTime - this.blinkAt);
    const finalGaze: EyeballGazeState = {
      offsetX: gxN * maxOffLocal,
      offsetY: gyN * maxOffLocal,
      angle: Math.atan2(gyN, gxN),
      normDist,
      foreshorten: 1 - (1 - 0.64) * normDist,
      scleraParallaxX: gxN * maxOffLocal * 0.55,
      scleraParallaxY: gyN * maxOffLocal * 0.55,
    };

    // Trailing vessels removed: eyeball flies cleanly with only active node-connection vessels.

    this.heartbeatPhase += dt * (this.eyeMood === "think" ? 2.35 : this.eyeMood === "command" ? 4.35 : isWorking ? 3.8 : 1.7);
    const beat = evalHeartbeatDoublePeak(this.heartbeatPhase);

    const P = isDarkTheme ? PAL.dark : PAL.light;
    const gateMode: CodexGateMode =
      this.hasAlert || (onDuty && this.state === "error")
        ? "alert"
        : nowMs < this.handoverUntil
          ? "handover"
          : "normal";

    // Pre-compute pupil screen coordinates during step() so crossPulse reads current-frame pupil!
    const heartScalePre = 0.985 + 0.03 * beat;
    const scaleXPre = s * heartScalePre * bodyScaleX;
    const scaleYPre = s * heartScalePre * bodyScaleY;
    const pShiftPre = EYEBALL_R * EYEBALL_PUPIL_CORNEA_SHIFT * finalGaze.normDist;
    const pLocalXPre = finalGaze.offsetX + Math.cos(finalGaze.angle) * pShiftPre * finalGaze.foreshorten;
    const pLocalYPre = finalGaze.offsetY + Math.sin(finalGaze.angle) * pShiftPre * finalGaze.foreshorten;
    {
      const c0 = Math.cos(this.stretchAngle);
      const s0 = Math.sin(this.stretchAngle);
      const rx0 = pLocalXPre * c0 + pLocalYPre * s0;
      const ry0 = -pLocalXPre * s0 + pLocalYPre * c0;
      const sx0 = rx0 * scaleXPre;
      const sy0 = ry0 * scaleYPre;
      this.pupilScreenX = drawX + sx0 * c0 - sy0 * s0;
      this.pupilScreenY = drawY + sx0 * s0 + sy0 * c0;
    }
    this.hasPupilScreenPt = true;

    this.pendingDraw = {
      perfNow,
      nowMs,
      dt,
      isDarkTheme,
      width,
      height,
      s,
      alpha,
      beat,
      P,
      gateMode,
      finalGaze,
      drawX,
      drawY,
      grappleReach,
      grappleTaut,
      cluster,
      hasSend,
      hasReceive,
      isIdle,
      isWorking,
      bodyScaleX,
      bodyScaleY,
      stretchAngle: this.stretchAngle,
      currentSurge: this.circuitSurge,
    };
    return true;
  }

  /**
   * Phase 2 (topmost draw): paint the eyeball & vessels strictly above all map elements.
   */
  public draw(ctx: CanvasRenderingContext2D): boolean {
    const frame = this.pendingDraw;
    if (!frame || !this.active) return false;
    const {
      perfNow,
      nowMs,
      dt,
      isDarkTheme,
      s,
      alpha,
      beat,
      P,
      gateMode,
      finalGaze,
      drawX,
      drawY,
      grappleReach,
      grappleTaut,
      cluster,
      hasSend,
      hasReceive,
      isIdle,
      isWorking,
      bodyScaleX,
      bodyScaleY,
      stretchAngle,
      currentSurge,
    } = frame;

    ctx.save();

    // 0. Underwater Inertia Ripples (brake wake & return jet ring)
    if (this.brakeWakeActive) {
      this.brakeWakeProg += dt * 1.95;
      if (this.brakeWakeProg >= 1) {
        this.brakeWakeActive = false;
      } else {
        const bp = this.brakeWakeProg;
        const ease = 1 - Math.pow(1 - bp, 2.4);
        const wSpec = getVesselFlowSpec(this.grappleHookMode, isDarkTheme);
        ctx.save();
        ctx.lineCap = "round";
        for (let ring = 0; ring < 2; ring++) {
          const rDelay = ring * 0.16;
          const rp = Math.max(0, Math.min(1, (bp - rDelay) / (1 - rDelay)));
          if (rp <= 0) continue;
          const fade = (1 - rp) * (1 - rp) * this.brakeWakeStrength * (ring === 0 ? 0.68 : 0.40) * alpha;
          const rad = (16 + ease * 24 + ring * 7) * s;
          const spread = 0.6 + rp * 0.22;
          ctx.globalAlpha = fade;
          ctx.strokeStyle = wSpec.color;
          ctx.lineWidth = Math.max(1.0, (2.0 - ring * 0.6) * s * (1 - rp * 0.45));
          ctx.beginPath();
          ctx.arc(
            this.brakeWakeX - Math.cos(this.brakeWakeAngle) * (10 * s),
            this.brakeWakeY - Math.sin(this.brakeWakeAngle) * (10 * s),
            rad,
            this.brakeWakeAngle - spread,
            this.brakeWakeAngle + spread
          );
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    if (this.jetRingActive) {
      this.jetRingProg += dt * 2.1;
      if (this.jetRingProg >= 1) {
        this.jetRingActive = false;
      } else {
        const jp = this.jetRingProg;
        const fade = (1 - jp) * (1 - jp) * this.jetRingStrength * 0.58 * alpha;
        const rad = (10 + jp * 24) * s;
        ctx.save();
        ctx.globalAlpha = fade;
        ctx.strokeStyle = P.emeraldBright;
        ctx.lineWidth = Math.max(1.0, 1.8 * s * (1 - jp * 0.5));
        ctx.beginPath();
        ctx.arc(this.jetRingX, this.jetRingY, rad, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 1. Grapple blood vessel during cast/latch/pull
    if (
      grappleReach > 0.02 &&
      (this.movePhase === "cast" || this.movePhase === "latch" || this.movePhase === "pull")
    ) {
      this.drawGrappleVessel(
        ctx,
        drawX - 16 * s,
        drawY + 12 * s,
        this.grappleHookPt.x,
        this.grappleHookPt.y,
        grappleReach,
        grappleTaut,
        this.grappleHookMode,
        isDarkTheme,
        s,
        alpha,
        perfNow
      );
    }

    // 2. Active node-grabbing blood vessels (strictly split: Artery Red = SEND/WRITE outward, Vein Blue = RECEIVE/READ inward)
    //    Section 17: only write / read vessels here. Thinking, waiting, error / protected hit and
    //    pending confirmation are expressed by the eyeball itself (section 18), never by a vessel.
    this.lastTentacleCurves.clear();
    const drawnCount = cluster.filter((t) => this.vesselStyleFor(t) !== null).length;
    // Retracting vessels: drawn shrinking back along the same curve toward the root.
    for (const rt of this.retracting) {
      if (!rt.style || rt.retractAt === undefined) continue;
      const grp = rt.group ?? 1;
      const order = Math.max(0, grp - 1 - (rt.order ?? 0));
      const u = (perfNow - rt.retractAt - order * VESSEL_STAGGER_MS) / VESSEL_RETRACT_MS;
      const g = vesselGroupReach(0, 1, 0, Math.max(0, u) * VESSEL_RETRACT_MS, rt.reach);
      if (g.reach <= 0.01) continue;
      const dxr = rt.pt.x - drawX, dyr = rt.pt.y - drawY;
      const dr = Math.hypot(dxr, dyr) || 1;
      const o0 = { x: drawX + (dxr / dr) * (EYEBALL_R * 0.78 * s), y: drawY + (dyr / dr) * (EYEBALL_R * 0.78 * s) };
      const fl = Math.hypot(rt.pt.x - o0.x, rt.pt.y - o0.y) || 1;
      const body = this.nodeRadii?.get(rt.nodeId);
      const tr = body == null ? Math.min(11 * s, fl * 0.18) : Math.min(body + 1.5, fl);
      const e0 = { x: rt.pt.x - ((rt.pt.x - o0.x) / fl) * tr, y: rt.pt.y - ((rt.pt.y - o0.y) / fl) * tr };
      drawVessel(ctx, {
        pts: vesselCurve(o0, e0, rt.style, perfNow, rt.seed ?? 0, g.reach, 24),
        style: rt.style,
        dark: isDarkTheme,
        width: vesselWidth(EYEBALL_R * s) * (rt.widthK ?? 0.95),
        alpha: alpha * g.alpha,
        now: perfNow,
        seed: rt.seed ?? 0,
        reach: g.reach,
      });
    }
    let vIdx = 0;
    for (let idx = 0; idx < cluster.length; idx++) {
      const target = cluster[idx];
      const style = this.vesselStyleFor(target);
      const body = this.nodeRadii?.get(target.nodeId);
      const isErrorNode = target.protectedHit || target.mode === "error" || this.state === "error";
      if (isErrorNode) {
        // Error node outer ring flashes red twice.
        if (!this.errorFlashAt.has(target.nodeId)) this.errorFlashAt.set(target.nodeId, perfNow);
        const age = perfNow - (this.errorFlashAt.get(target.nodeId) ?? perfNow);
        if (age < 900) {
          const pulse = Math.max(0, Math.sin((age / 900) * Math.PI * 4));
          ctx.save();
          ctx.setLineDash([]);
          ctx.globalAlpha = (0.35 + 0.65 * pulse) * alpha;
          ctx.strokeStyle = P.red;
          ctx.lineWidth = Math.max(1.5, 2.2 * s);
          ctx.beginPath();
          ctx.arc(target.pt.x, target.pt.y, Math.max(12 * s, (body ?? 0) + 4 * s) + pulse * 4 * s, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }
      if (!style) continue;
      let rec = this.vesselDrawn.get(target.nodeId);
      if (!rec) {
        rec = { style, seed: idx, widthK: 0.95, born: perfNow, reach: 0, pt: { x: target.pt.x, y: target.pt.y } };
        this.vesselDrawn.set(target.nodeId, rec);
        // A vessel coming back while its old one retracts: drop the old retraction.
        this.retracting = this.retracting.filter((r) => r.nodeId !== target.nodeId);
      }
      rec.style = style;
      rec.pt.x = target.pt.x; rec.pt.y = target.pt.y;
      const born = rec.born;
      const order = vIdx++;
      const g = vesselGroupReach(order, drawnCount, perfNow - born, -1);
      const reach = g.reach;
      if (reach <= 0.01) continue;
      rec.reach = reach;
      if (reach >= 0.999) rec.touchedAt ??= perfNow;
      const vNow = !this.takeBeam || this.takeBeam() ? perfNow : 0;

      const isFocused = target.nodeId === this.focusNodeId;
      // Follow the pupil rather than permanently highlighting whichever
      // target happened to be first when the batch was created.
      const widthTarget = isFocused ? 1.06 + 0.12 * this.focusFlash : 0.95;
      rec.widthK += (widthTarget - rec.widthK) * (1 - Math.exp(-Math.min(0.08, dt) * 22));

      // Vessel emerges cleanly from the eyeball's posterior/side vessel rim toward the node
      const dirToNodeX = target.pt.x - drawX;
      const dirToNodeY = target.pt.y - drawY;
      const dNode = Math.hypot(dirToNodeX, dirToNodeY) || 1;
      const ox = drawX + (dirToNodeX / dNode) * (EYEBALL_R * 0.78 * s);
      const oy = drawY + (dirToNodeY / dNode) * (EYEBALL_R * 0.78 * s);

      const fullDx = target.pt.x - ox;
      const fullDy = target.pt.y - oy;
      const fullLen = Math.hypot(fullDx, fullDy) || 1;
      const trim = body == null ? Math.min(11 * s, fullLen * 0.18) : Math.min(body + 1.5, fullLen);
      const endX = target.pt.x - (fullDx / fullLen) * trim;
      const endY = target.pt.y - (fullDy / fullLen) * trim;

      const pts = vesselCurve({ x: ox, y: oy }, { x: endX, y: endY }, style, vNow, rec.seed, reach, 24);
      this.lastTentacleCurves.set(target.nodeId, pts);
      drawVessel(ctx, {
        pts,
        style,
        dark: isDarkTheme,
        width: vesselWidth(EYEBALL_R * s) * rec.widthK,
        alpha: alpha * g.alpha,
        now: vNow,
        seed: rec.seed,
        reach,
        concurrent: drawnCount,
      });
      const touch = rec.touchedAt;
      if (touch !== undefined && perfNow - touch < 320) {
        const hue = style === "read" ? (isDarkTheme ? "#7dd3fc" : "#0284c7") : (isDarkTheme ? "#ff9aa8" : "#d01c45");
        const radius = body ?? 11 * s;
        drawTouchFlash(ctx, target.pt, radius, perfNow - touch, hue, alpha);
        drawContactLight(ctx, target.pt, radius, perfNow - touch, hue, alpha, this.reduceContacts);
      }
      this.drawEmeraldTargetHalo(ctx, target.pt, P, isDarkTheme, s, alpha * reach, perfNow, isFocused, body);
    }
    for (const id of this.errorFlashAt.keys()) {
      if (!cluster.some((c) => c.nodeId === id)) this.errorFlashAt.delete(id);
    }

    // 3. Trailing vessels removed; keep only active node-connection vessels and the eyeball.

    // Workload-driven pupil reflex (asymmetric damping: dilate tau 0.35s, constrict tau 0.9s)
    {
      const dropletFlow = nowMs < this.dropletBoostUntil.send || nowMs < this.dropletBoostUntil.receive;
      const workload = computeEyeballWorkload(drawnCount, Math.max(0, this.contextLoad), dropletFlow, isWorking);
      this.pupilRatio = stepPupilRatio(this.pupilRatio, computePupilRatioForWorkload(workload), dt);

      // Smoothly transition pupil tint color to match active blood droplet (fast attack, smooth fade back to obsidian)
      const tintActive = nowMs < this.pupilTintUntil && this.pupilTargetRgb !== null;
      const targetStrength = tintActive ? 0.92 : 0;
      const tintTau = tintActive ? (nowMs < this.v25TintUntil ? 0.05 : 0.14) : 0.45;
      const tintK = 1 - Math.exp(-Math.max(0, dt) / tintTau);
      this.pupilTintStrength += (targetStrength - this.pupilTintStrength) * tintK;
      if (this.pupilTargetRgb) {
        const colK = 1 - Math.exp(-Math.max(0, dt) / 0.12);
        this.pupilTintRgb[0] += (this.pupilTargetRgb[0] - this.pupilTintRgb[0]) * colK;
        this.pupilTintRgb[1] += (this.pupilTargetRgb[1] - this.pupilTintRgb[1]) * colK;
        this.pupilTintRgb[2] += (this.pupilTargetRgb[2] - this.pupilTintRgb[2]) * colK;
      }
    }

    // 4. Draw the upright Porcelain-White 2.5D Biomechanical Eyeball (ZERO whole-body rotation!)
    const heartScale = 0.985 + 0.03 * beat;
    const scaleX = s * heartScale * bodyScaleX;
    const scaleY = s * heartScale * bodyScaleY;
    const pShiftLocal = EYEBALL_R * EYEBALL_PUPIL_CORNEA_SHIFT * finalGaze.normDist;
    const pLocalX = finalGaze.offsetX + Math.cos(finalGaze.angle) * pShiftLocal * finalGaze.foreshorten;
    const pLocalY = finalGaze.offsetY + Math.sin(finalGaze.angle) * pShiftLocal * finalGaze.foreshorten;
    // Velocity-aligned squash: rotate into velocity axis, scale, rotate back
    const stC = Math.cos(stretchAngle);
    const stS = Math.sin(stretchAngle);
    const prx = pLocalX * stC + pLocalY * stS;
    const pry = -pLocalX * stS + pLocalY * stC;
    const psx = prx * scaleX;
    const psy = pry * scaleY;
    this.pupilScreenX = drawX + psx * stC - psy * stS;
    this.pupilScreenY = drawY + psx * stS + psy * stC;
    this.hasPupilScreenPt = true;

    ctx.save();
    ctx.translate(drawX, drawY);
    ctx.rotate(stretchAngle);
    ctx.scale(scaleX, scaleY);
    ctx.rotate(-stretchAngle);

    this.drawBiomechanicalEyeball(ctx, {
      P,
      isDarkTheme,
      gateMode,
      hasSend,
      hasReceive,
      isIdle,
      gaze: finalGaze,
      perfNow,
      alpha,
      beat,
      compactLod: s < 1.05,
      pupilRatio: this.pupilRatio,
      pupilTintRgb: this.pupilTintRgb,
      pupilTintStrength: this.pupilTintStrength,
      currentSurge,
    });

    if (this.followLocked) {
      ctx.save();
      const br = EYEBALL_R + 8;
      const arm = Math.max(6, EYEBALL_R * 0.32);
      ctx.strokeStyle = isDarkTheme ? "#38bdf8" : "#2563eb";
      ctx.lineWidth = 2;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.globalAlpha = 0.95 * alpha;
      ctx.beginPath();
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          ctx.moveTo(sx * br, sy * (br - arm));
          ctx.lineTo(sx * br, sy * br);
          ctx.lineTo(sx * (br - arm), sy * br);
        }
      }
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();

    ctx.restore();
    return true;
  }

  public render(
    ctx: CanvasRenderingContext2D,
    opts: {
      perfNow: number;
      nowMs: number;
      isDarkTheme: boolean;
      width: number;
      height: number;
      coords: Map<string, ScreenPoint>;
      graphScale: number;
    }
  ): boolean {
    if (!this.step(opts)) return false;
    return this.draw(ctx);
  }
}

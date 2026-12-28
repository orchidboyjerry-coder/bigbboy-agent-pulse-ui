import { drawVessel, vesselCurve, vesselWidth, vesselExtendEase, vesselRetractRemain, vesselRetractAlpha, VESSEL_EXTEND_MS, VESSEL_RETRACT_MS } from "./livingVessel";
import {
  AgentActivityState,
  AgentProfile,
  BeamDirection,
  BotSession,
  ConstellationSettings,
  MissingLinkCandidate,
  basenameOf,
  hexToRgbString,
} from "./types";
import { ScreenPoint } from "./graphLayout";
import { allocateInnermostPcbLane, allocatePortSlot, computeFixedPcbLaneBusX, computePcbTraceGeometry, liftDarkTraceRgb, pcbTransferFrame } from "./jellyfishPhysics";
import { NodeTelemetrySnapshot } from "./nodeTelemetry";
import { BeamBudget, rgbOf, v25Palette } from "./v25Model";

const GROW_MS = 280;
const EXIT_MS = 380;
const RIPPLE_MS = 380;
const HANDOFF_MS = 2600;

interface BeamState {
  key: string;
  botId: string;
  bot: AgentProfile;
  nodeId: string;
  nodeLabel: string;
  state: AgentActivityState;
  direction: BeamDirection;
  isError: boolean;
  isStalled: boolean;
  isProtectedAlert: boolean;
  isTest: boolean;
  phase: "growing" | "active" | "exiting";
  startedAt: number;
  exitedAt: number;
  rippled: boolean;
  targetIdx: number;
  targetTotal: number;
  tributaryNodeIds: string[];
}

interface NodeRipple {
  nodeId: string;
  color: string;
  rgb: string;
  startedAt: number;
  maxRadius: number;
  durationMs: number;
  isTest: boolean;
}

interface NodeAfterglow {
  nodeId: string;
  color: string;
  rgb: string;
  startedAt: number;
  expiresAt: number;
  isProtectedAlert: boolean;
  isTest: boolean;
}

interface HandoffArc {
  fromBotId: string;
  toBotId: string;
  color: string;
  rgb: string;
  startedAt: number;
  durationMs: number;
  isTest: boolean;
  laneIdx: number;
  routed: boolean;
  renewed?: boolean;
  fromDy: number;
  toDy: number;
}

export interface ClickablePill {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  nodeId: string;
}

export interface ClickableRadar {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  nodeId: string;
}

export interface ClickableMissingLink {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  candidate: MissingLinkCandidate;
  cx: number;
  cy: number;
}

export interface RenderContextInput {
  perfNow: number;
  nowMs: number;
  isDarkTheme: boolean;
  width: number;
  height: number;
  settings: ConstellationSettings;
  sessions: Map<string, BotSession>;
  coords: Map<string, ScreenPoint>;
  spotlightBotId: string | null;
  repairModeOpen?: boolean;
  heatMap: Map<string, number>;
  orphanIds: Set<string>;
  missingLinks: MissingLinkCandidate[];
  missingNodes?: Map<string, number>;
  nodeRadii?: Map<string, number>;
  resolveTargetNodeIds: (session: BotSession, coords: Map<string, ScreenPoint>) => string[];
  getBotAnchorPoint: (botId: string) => ScreenPoint | null;
  getBotHandoffAnchorPoint: (botId: string) => ScreenPoint | null;
  getOneHopNeighbors: (nodePath: string) => string[];
  veilCtx?: CanvasRenderingContext2D | null;
  getNodeTelemetry?: (nodeId: string) => NodeTelemetrySnapshot | null;
  humanFocusNodeId?: string | null;
  graphScale?: number;
  conflictLabel?: string;
  codexScreenPt?: ScreenPoint | null;
  codexEyeR?: number;
  codexWriteNodeIds?: string[];
  nativeLinks?: Array<[string, string]>;
  beamBudget?: BeamBudget;
}

function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - clamped, 3);
}

function cubicPoint(
  p0: ScreenPoint,
  p1: ScreenPoint,
  p2: ScreenPoint,
  p3: ScreenPoint,
  t: number
): ScreenPoint {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  return {
    x: mt2 * mt * p0.x + 3 * mt2 * t * p1.x + 3 * mt * t2 * p2.x + t2 * t * p3.x,
    y: mt2 * mt * p0.y + 3 * mt2 * t * p1.y + 3 * mt * t2 * p2.y + t2 * t * p3.y,
  };
}

export class BeamRenderer {
  private beamStates = new Map<string, BeamState>();
  private veilCanvas: HTMLCanvasElement | null = null;
  private veilCtx: CanvasRenderingContext2D | null = null;
  private veilAlpha = 0;
  private smoothAnchors: Map<string, { x: number; y: number }> = new Map();
  private activeWriteSourceKeys: Set<string> = new Set();
  private writeZapPulses: Array<{ originId: string; rgb: string; startedAt: number; seed: number; eye?: boolean }> = [];
  private nodeBounceUntil: Map<string, number> = new Map();
  private ripples: NodeRipple[] = [];

  public triggerRepairRipple(nodeIds: string[], perfNow: number): void {
    const unique = Array.from(new Set(nodeIds)).slice(0, 24);
    for (const nodeId of unique) {
      this.ripples.push({
        nodeId,
        color: "#22d3a8",
        rgb: "34, 211, 168",
        startedAt: perfNow,
        maxRadius: 46,
        durationMs: 400,
        isTest: false,
      });
    }
  }
  private afterglows = new Map<string, NodeAfterglow>();
  private handoffArcs: HandoffArc[] = [];

  public clickablePills: ClickablePill[] = [];
  public clickableRadars: ClickableRadar[] = [];
  public clickableMissingLinks: ClickableMissingLink[] = [];

  public addHandoffArc(
    fromBotId: string,
    toBotId: string,
    color: string,
    rgb: string,
    isTest: boolean
  ): void {
    // Same unordered Bot pair already has an active PCB trace: reuse it and restart its pulse (no duplicate overlapping line)
    const existing = this.handoffArcs.find(
      (a) =>
        (a.fromBotId === fromBotId && a.toBotId === toBotId) ||
        (a.fromBotId === toBotId && a.toBotId === fromBotId)
    );
    if (existing) {
      const now = performance.now();
      // Let an in-flight packet finish; only restart once it has arrived.
      if (now - existing.startedAt > 700) { existing.startedAt = now; existing.renewed = true; }
      existing.color = color;
      existing.rgb = rgb;
      existing.isTest = isTest;
      return;
    }
    this.handoffArcs.push({
      fromBotId,
      toBotId,
      color,
      rgb,
      startedAt: performance.now(),
      durationMs: HANDOFF_MS,
      isTest,
      laneIdx: 0,
      routed: false,
      fromDy: 0,
      toDy: 0,
    });
    if (this.handoffArcs.length > 16) this.handoffArcs.shift();
  }

  /** Dispatch/handoff from the Phase 2 tracker shares the same PCB trace; a live pair is not duplicated or restarted. */
  public addDispatchTrace(fromBotId: string, toBotId: string, color: string, rgb: string, isTest = false): void {
    const now = performance.now();
    const live = this.handoffArcs.some((a) => now - a.startedAt < a.durationMs &&
      ((a.fromBotId === fromBotId && a.toBotId === toBotId) || (a.fromBotId === toBotId && a.toBotId === fromBotId)));
    if (!live) this.addHandoffArc(fromBotId, toBotId, color, rgb, isTest);
  }

  /** Avatars keep their order for as long as any circuit trace is live. */
  public shouldHoldAvatarLayout(perfNow: number): boolean {
    return this.handoffArcs.some((a) => perfNow - a.startedAt < a.durationMs);
  }

  public getHandoffEndpoints(perfNow: number): Set<string> {
    const out = new Set<string>();
    for (const a of this.handoffArcs) {
      if (perfNow - a.startedAt >= a.durationMs) continue;
      out.add(a.fromBotId);
      out.add(a.toBotId);
    }
    return out;
  }

  public clearTestVisuals(): void {
    for (const [k, b] of Array.from(this.beamStates.entries())) {
      if (b.isTest) this.beamStates.delete(k);
    }
    this.ripples = this.ripples.filter((r) => !r.isTest);
    for (const [k, a] of Array.from(this.afterglows.entries())) {
      if (a.isTest) this.afterglows.delete(k);
    }
    this.handoffArcs = this.handoffArcs.filter((h) => !h.isTest);
  }

  public getPrimaryLabeledNodeIds(spotlightBotId: string | null): Set<string> {
    const out = new Set<string>();
    for (const beam of this.beamStates.values()) {
      if (beam.phase === "exiting") continue;
      if (spotlightBotId && beam.botId !== spotlightBotId) continue;
      if (beam.nodeId) out.add(beam.nodeId);
    }
    return out;
  }

  public getActiveLinkedNodeIds(spotlightBotId: string | null): Set<string> {
    const out = new Set<string>();
    for (const beam of this.beamStates.values()) {
      if (beam.exitedAt !== null) continue;
      if (spotlightBotId && beam.botId !== spotlightBotId) continue;
      out.add(beam.nodeId);
    }
    return out;
  }

  public clearAll(): void {
    this.beamStates.clear();
    this.ripples = [];
    this.afterglows.clear();
    this.handoffArcs = [];
    this.clickablePills = [];
    this.clickableRadars = [];
    this.clickableMissingLinks = [];
    this.smoothAnchors.clear();
    this.activeWriteSourceKeys.clear();
    this.writeZapPulses = [];
    this.nodeBounceUntil.clear();
  }

  public render(ctx: CanvasRenderingContext2D, input: RenderContextInput): boolean {
    const {
      perfNow,
      nowMs,
      isDarkTheme,
      width,
      height,
      settings,
      sessions,
      coords,
      spotlightBotId,
      repairModeOpen,
      heatMap,
      orphanIds,
      missingLinks,
    } = input;

    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, width, height);
    this.clickablePills = [];
    this.clickableRadars = [];
    this.clickableMissingLinks = [];

    const P25 = v25Palette(isDarkTheme);
    const budget = input.beamBudget || new BeamBudget();
    const bodyR = (id: string) => Math.max(3, input.nodeRadii?.get(id) ?? 6);

    // 1. Optional Node Heatmap: warm halo outside the native node body
    if (settings.showHeatmap && heatMap.size > 0) {
      let maxHeat = 1;
      for (const v of heatMap.values()) {
        if (v > maxHeat) maxHeat = v;
      }
      const warm = rgbOf(P25.warn);
      ctx.save();
      for (const [nodeId, score] of heatMap.entries()) {
        const pt = coords.get(nodeId);
        if (!pt || score <= 0 || pt.x < -30 || pt.x > width + 30 || pt.y < -30 || pt.y > height + 30) continue;
        const norm = Math.max(0.2, Math.min(1, score / Math.max(2, maxHeat)));
        const r0 = bodyR(nodeId);
        const haloR = r0 + 6 + norm * 14;
        const halo = ctx.createRadialGradient(pt.x, pt.y, r0, pt.x, pt.y, haloR);
        halo.addColorStop(0, `rgba(${warm}, ${(0.25 + norm * 0.45).toFixed(3)})`);
        halo.addColorStop(1, `rgba(${warm}, 0)`);
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, haloR, 0, Math.PI * 2);
        ctx.arc(pt.x, pt.y, r0, 0, Math.PI * 2, true);
        ctx.fill("evenodd");
      }
      ctx.restore();
    }

    // 2. Optional Orphan Note Highlight: high-contrast coral dashed outer ring, outside repair/health rings
    if (settings.showOrphans && orphanIds.size > 0) {
      const coral = isDarkTheme ? "#ff5a36" : "#e8411c";
      ctx.save();
      for (const nodeId of orphanIds) {
        const pt = coords.get(nodeId);
        if (!pt || pt.x < -40 || pt.x > width + 40 || pt.y < -40 || pt.y > height + 40) continue;
        const nodeR = input.nodeRadii?.get(nodeId) ?? 0;
        const r = Math.max(22, nodeR + 10);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
        ctx.setLineDash([]);
        ctx.lineWidth = 4.5;
        ctx.strokeStyle = isDarkTheme ? "rgba(9, 15, 24, 0.75)" : "rgba(255, 255, 255, 0.85)";
        ctx.stroke();
        ctx.setLineDash([5, 3.5]);
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = coral;
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 2b. Optional Toggleable Health Audit Overlay (default OFF -> zero clutter when off)
    if (settings.showHealthAudit && input.getNodeTelemetry) {
      ctx.save();
      ctx.lineWidth = 1.6;
      for (const [nodeId, pt] of coords.entries()) {
        if (pt.x < -14 || pt.x > width + 14 || pt.y < -14 || pt.y > height + 14) continue;
        const snap = input.getNodeTelemetry(nodeId);
        if (!snap) continue;
        let ringColor = "";
        if (snap.concurrentConflict || snap.hasSecretRisk || snap.isErrorHotspot) {
          ringColor = isDarkTheme ? "rgba(248, 113, 113, 0.88)" : "rgba(220, 38, 38, 0.85)";
        } else if (snap.brokenLinks > 0 || snap.tasksOverdue > 0) {
          ringColor = isDarkTheme ? "rgba(251, 191, 36, 0.84)" : "rgba(217, 119, 6, 0.82)";
        } else if (snap.isStale || snap.isEmptyStub) {
          ringColor = isDarkTheme ? "rgba(148, 163, 184, 0.52)" : "rgba(100, 116, 139, 0.5)";
        }
        if (!ringColor) continue;
        ctx.beginPath();
        ctx.setLineDash([]);
        ctx.strokeStyle = ringColor;
        ctx.arc(pt.x, pt.y, 11.8, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();
    }

    const graphScale = typeof input.graphScale === "number" ? input.graphScale : 1;
    const isZoomedOut = graphScale < 0.55;

    // 2b.5 Behavioral Perception & Real-Disk Audit Badges (AI Unread dot, Unpersisted Write, External Edit, Bloated, 0.9s Gold Link-Weld)
    if (input.getNodeTelemetry) {
      for (const [nodeId, pt] of coords.entries()) {
        if (pt.x < -16 || pt.x > width + 16 || pt.y < -16 || pt.y > height + 16) continue;
        const snap = input.getNodeTelemetry(nodeId);
        if (!snap) continue;

        // 0.9s Golden Link-Weld Shimmer when new [[wikilink]] is created
        if (snap.lastNewLinkAt && nowMs - snap.lastNewLinkAt < 900) {
          const frac = 1 - (nowMs - snap.lastNewLinkAt) / 900;
          ctx.save();
          ctx.beginPath();
          ctx.strokeStyle = `rgba(245, 158, 11, ${(0.95 * frac).toFixed(3)})`;
          ctx.lineWidth = 2.6;
          ctx.arc(pt.x, pt.y, 10 + (1 - frac) * 14, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        // AI Unread micro-dot (hidden when zoomed far out for Semantic Zoom cleanliness)
        if (snap.aiUnread && !isZoomedOut) {
          ctx.save();
          ctx.beginPath();
          ctx.fillStyle = isDarkTheme ? "#38bdf8" : "#0284c7";
          ctx.strokeStyle = isDarkTheme ? "#0f172a" : "#ffffff";
          ctx.lineWidth = 1.4;
          ctx.arc(pt.x + 7.5, pt.y - 7.5, 3.3, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }

        // Unpersisted write warning (Bot claimed write, disk unchanged after 6.5s)
        if (snap.unpersistedWrite) {
          ctx.save();
          ctx.beginPath();
          ctx.setLineDash([]);
          ctx.strokeStyle = isDarkTheme ? "rgba(251, 191, 36, 0.92)" : "rgba(217, 119, 6, 0.92)";
          ctx.lineWidth = 2.0;
          ctx.arc(pt.x, pt.y, 14.5, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        } else if (snap.ghostExternalEdit) {
          ctx.save();
          ctx.beginPath();
          ctx.setLineDash([]);
          ctx.strokeStyle = isDarkTheme ? "rgba(148, 163, 184, 0.72)" : "rgba(71, 85, 105, 0.65)";
          ctx.lineWidth = 1.5;
          ctx.arc(pt.x, pt.y, 13.8, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }

        // Bloated oversized node hint in Health Audit overlay
        if (settings.showHealthAudit && settings.auditShowBloated !== false && snap.isBloated) {
          ctx.save();
          ctx.beginPath();
          ctx.setLineDash([]);
          ctx.strokeStyle = isDarkTheme ? "rgba(125, 211, 252, 0.56)" : "rgba(2, 132, 199, 0.48)";
          ctx.lineWidth = 1.1;
          ctx.arc(pt.x, pt.y, 15.6, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }
      }
    }

    // 2c. Human-in-the-Loop Active Focus Ring (shows which note the user is currently editing)
    if (input.humanFocusNodeId) {
      const hpt = coords.get(input.humanFocusNodeId);
      if (hpt && hpt.x >= -16 && hpt.x <= width + 16 && hpt.y >= -16 && hpt.y <= height + 16) {
        const pulse = 0.5 + 0.5 * Math.sin(perfNow * 0.0036);
        ctx.save();
        ctx.strokeStyle = isDarkTheme
          ? `rgba(251, 191, 36, ${(0.72 + pulse * 0.24).toFixed(3)})`
          : `rgba(217, 119, 6, ${(0.78 + pulse * 0.2).toFixed(3)})`;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(hpt.x, hpt.y, 13.5 + pulse * 1.2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
    }

    // 3. Optional Implicit Missing-Link Suggestions (Read A -> Write B dashed bezier + clickable pill)
    if ((settings.showMissingLinks || (settings.showHealthAudit && settings.auditShowMissingLinks !== false)) && missingLinks.length > 0) {
      for (const cand of missingLinks.slice(0, 8)) {
        const pFrom = coords.get(cand.fromPath);
        const pTo = coords.get(cand.toPath);
        if (!pFrom || !pTo) continue;
        const midX = (pFrom.x + pTo.x) * 0.5;
        const midY = (pFrom.y + pTo.y) * 0.5;
        const dx = pTo.x - pFrom.x;
        const dy = pTo.y - pFrom.y;
        const dist = Math.hypot(dx, dy) || 1;
        const lift = Math.min(48, dist * 0.18);
        const ctrlX = midX - (dy / dist) * lift;
        const ctrlY = midY + (dx / dist) * lift;

        ctx.save();
        ctx.beginPath();
        ctx.setLineDash([5, 4]);
        ctx.lineWidth = 1.3;
        ctx.strokeStyle = `rgba(${rgbOf(P25.ok)}, 0.5)`;
        ctx.moveTo(pFrom.x, pFrom.y);
        ctx.quadraticCurveTo(ctrlX, ctrlY, pTo.x, pTo.y);
        ctx.stroke();

        // Clickable midpoint suggestion pill
        const label = `+ [[${basenameOf(cand.toPath).slice(0, 12)}]]`;
        ctx.font = "600 10px var(--font-interface, sans-serif)";
        const tw = ctx.measureText(label).width;
        const pw = tw + 12;
        const ph = 18;
        const px = (pFrom.x + 2 * ctrlX + pTo.x) * 0.25 - pw * 0.5;
        const py = (pFrom.y + 2 * ctrlY + pTo.y) * 0.25 - ph * 0.5;

        ctx.setLineDash([]);
        ctx.fillStyle = isDarkTheme ? "rgba(15, 23, 42, 0.88)" : "rgba(255, 255, 255, 0.92)";
        ctx.strokeStyle = `rgba(${rgbOf(P25.ok)}, 0.5)`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(px, py, pw, ph, 9);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = P25.ok;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(label, px + pw * 0.5, py + ph * 0.5 + 0.5);
        ctx.restore();

        this.clickableMissingLinks.push({
          x1: px,
          y1: py,
          x2: px + pw,
          y2: py + ph,
          candidate: cand,
          cx: px + pw * 0.5,
          cy: py + ph * 0.5,
        });
      }
    }

    // 3b. Missing-link mode: cyan/blue dashed highlight ring + count badge
    if (settings.showMissingLinks && input.missingNodes && input.missingNodes.size > 0) {
      const cyan = isDarkTheme ? "#22d3ee" : "#0284c7";
      ctx.save();
      for (const [nodeId, count] of input.missingNodes.entries()) {
        const pt = coords.get(nodeId);
        if (!pt || pt.x < -40 || pt.x > width + 40 || pt.y < -40 || pt.y > height + 40) continue;
        const nodeR = input.nodeRadii?.get(nodeId) ?? 0;
        const r = Math.max(19, nodeR + 8);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
        ctx.setLineDash([]);
        ctx.lineWidth = 4;
        ctx.strokeStyle = isDarkTheme ? "rgba(9, 15, 24, 0.7)" : "rgba(255, 255, 255, 0.85)";
        ctx.stroke();
        ctx.setLineDash([4, 3]);
        ctx.lineWidth = 2.2;
        ctx.strokeStyle = cyan;
        ctx.stroke();
        ctx.setLineDash([]);
        const bx = pt.x + r * 0.72;
        const by = pt.y - r * 0.72;
        ctx.beginPath();
        ctx.fillStyle = cyan;
        ctx.strokeStyle = isDarkTheme ? "#0b121c" : "#ffffff";
        ctx.lineWidth = 1.5;
        ctx.arc(bx, by, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = isDarkTheme ? "#06202a" : "#ffffff";
        ctx.font = "700 9px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(count > 9 ? "9+" : String(count), bx, by + 0.5);
      }
      ctx.restore();
    }

    // 4. Sync desired active beams from sessions
    //    Honest Obsidian Topology Rule:
    //    - If node B has a REAL Obsidian link to node A, do NOT draw an extra avatar beam or fake curve:
    //      pulse directly along Obsidian's native straight link B -- A.
    //    - If node C has NO real Obsidian link to any already-connected node, split out a separate
    //      direct beam from the Bot's avatar directly to C.
    const desiredKeys = new Set<string>();
    const neighborCache = new Map<string, Set<string>>();
    const hasNativeObsidianLink = (a: string, b: string): boolean => {
      let na = neighborCache.get(a);
      if (!na) {
        na = new Set(input.getOneHopNeighbors(a));
        neighborCache.set(a, na);
      }
      if (na.has(b)) return true;
      let nb = neighborCache.get(b);
      if (!nb) {
        nb = new Set(input.getOneHopNeighbors(b));
        neighborCache.set(b, nb);
      }
      return nb.has(a);
    };

    for (const session of sessions.values()) {
      const targetIds = input.resolveTargetNodeIds(session, coords);
      const allTouched: string[] = [];
      const seen = new Set<string>();
      for (const id of targetIds) {
        if (id && coords.has(id) && !seen.has(id)) {
          seen.add(id);
          allTouched.push(id);
        }
      }
      for (const cp of session.contextPaths ?? []) {
        if (cp && coords.has(cp) && !seen.has(cp)) {
          seen.add(cp);
          allTouched.push(cp);
        }
      }
      if (allTouched.length === 0) continue;

      const directNodes: string[] = [allTouched[0]];
      const nativeLinkedMap = new Map<string, string[]>();
      nativeLinkedMap.set(allTouched[0], []);

      for (let i = 1; i < allTouched.length; i++) {
        const cand = allTouched[i];
        let parentDirect: string | null = null;
        for (const dn of directNodes) {
          if (hasNativeObsidianLink(dn, cand)) {
            parentDirect = dn;
            break;
          }
        }
        if (parentDirect) {
          const list = nativeLinkedMap.get(parentDirect)!;
          if (list.length < 6) list.push(cand);
        } else {
          // No Obsidian link exists -> avatar splits out its own direct beam to this node
          directNodes.push(cand);
          nativeLinkedMap.set(cand, []);
        }
      }

      const targetTotal = directNodes.length;
      for (let dIdx = 0; dIdx < directNodes.length; dIdx++) {
        const primaryNodeId = directNodes[dIdx];
        const tributaryNodeIds = nativeLinkedMap.get(primaryNodeId) ?? [];
        const key = `${session.bot.id}::${primaryNodeId}`;
        desiredKeys.add(key);
        const existing = this.beamStates.get(key);
        if (existing) {
          existing.bot = session.bot;
          existing.state = session.state;
          existing.direction = session.direction;
          existing.isError = session.isError;
          existing.isStalled = session.isStalled;
          existing.isProtectedAlert = session.isProtectedAlert;
          existing.isTest = session.isTest;
          existing.targetIdx = dIdx;
          existing.targetTotal = targetTotal;
          existing.tributaryNodeIds = tributaryNodeIds;
          if (existing.phase === "exiting") {
            existing.phase = "growing";
            existing.startedAt = perfNow;
            existing.rippled = false;
          }
        } else {
          this.beamStates.set(key, {
            key,
            botId: session.bot.id,
            bot: session.bot,
            nodeId: primaryNodeId,
            nodeLabel: basenameOf(primaryNodeId),
            state: session.state,
            direction: session.direction,
            isError: session.isError,
            isStalled: session.isStalled,
            isProtectedAlert: session.isProtectedAlert,
            isTest: session.isTest,
            phase: "growing",
            startedAt: perfNow,
            exitedAt: 0,
            rippled: false,
            targetIdx: dIdx,
            targetTotal,
            tributaryNodeIds,
          });
        }
      }
    }

    for (const [key, beam] of Array.from(this.beamStates.entries())) {
      if (!desiredKeys.has(key) && beam.phase !== "exiting") {
        beam.phase = "exiting";
        beam.exitedAt = perfNow;
        if (settings.afterglowMinutes > 0) {
          this.afterglows.set(beam.nodeId, {
            nodeId: beam.nodeId,
            color: beam.isProtectedAlert ? "#dc2626" : beam.bot.color,
            rgb: beam.isProtectedAlert ? "220, 38, 38" : beam.bot.accentRgb,
            startedAt: nowMs,
            expiresAt: nowMs + settings.afterglowMinutes * 60 * 1000,
            isProtectedAlert: beam.isProtectedAlert,
            isTest: beam.isTest,
          });
        }
      }
      if (beam.phase === "exiting" && perfNow - beam.exitedAt >= EXIT_MS) {
        this.beamStates.delete(key);
      }
    }

    // 4.5 Three-tier Atmospheric Focus Veil: Primary A (100% crisp) > Called B/C/D (82% crisp) > Unlinked nodes (softly dimmed)
    const primaryPts: ScreenPoint[] = [];
    const tributaryPts: ScreenPoint[] = [];
    for (const beam of this.beamStates.values()) {
      if (beam.phase === "exiting") continue;
      if (spotlightBotId && beam.botId !== spotlightBotId) continue;
      const pA = coords.get(beam.nodeId);
      if (pA) primaryPts.push(pA);
      for (const tid of beam.tributaryNodeIds) {
        const pB = coords.get(tid);
        if (pB) tributaryPts.push(pB);
      }
    }
    const targetVeil = 0; // Keep graph canvas background 100% seamless with Obsidian window
    this.veilAlpha += (targetVeil - this.veilAlpha) * 0.16;
    if (input.veilCtx) {
      input.veilCtx.clearRect(0, 0, width, height);
    }
    if (this.veilAlpha > 0.01 && width > 4 && height > 4) {
      if (!this.veilCanvas) {
        this.veilCanvas = document.createElement("canvas");
        this.veilCtx = this.veilCanvas.getContext("2d");
      }
      const vw = Math.max(1, Math.round(width));
      const vh = Math.max(1, Math.round(height));
      if (this.veilCanvas.width !== vw || this.veilCanvas.height !== vh) {
        this.veilCanvas.width = vw;
        this.veilCanvas.height = vh;
      }
      const vctx = this.veilCtx;
      if (vctx) {
        vctx.clearRect(0, 0, vw, vh);
        vctx.globalCompositeOperation = "source-over";
        const veilOpacity = (isDarkTheme ? 0.52 : 0.46) * this.veilAlpha;
        vctx.fillStyle = isDarkTheme
          ? `rgba(11, 15, 25, ${veilOpacity.toFixed(3)})`
          : `rgba(214, 224, 235, ${veilOpacity.toFixed(3)})`;
        vctx.fillRect(0, 0, vw, vh);

        // Uniform atmospheric veil with ZERO wide circular halo cutouts:
        // Unconnected nodes (even immediate neighbors) stay cleanly dimmed;
        // ONLY the exact connected nodes are rendered bright & breathing on the top overlay canvas.

        vctx.globalCompositeOperation = "source-over";
        if (input.veilCtx) {
          input.veilCtx.drawImage(this.veilCanvas, 0, 0, width, height);
        } else {
          ctx.drawImage(this.veilCanvas, 0, 0, width, height);
        }
      }
    }

    // 4.8 Tributary Flow Curves: Called/Referenced nodes (B, C, D) -> Primary Node (A)
    for (const beam of this.beamStates.values()) {
      const pA = coords.get(beam.nodeId);
      if (!pA || beam.tributaryNodeIds.length === 0) continue;
      const isDimmed = Boolean(repairModeOpen) || (spotlightBotId !== null && spotlightBotId !== beam.botId);
      let fade = isDimmed ? 0.32 : 1;
      if (beam.phase === "exiting") {
        fade *= Math.max(0, 1 - (perfNow - beam.exitedAt) / EXIT_MS);
      } else if (beam.phase === "growing") {
        fade *= easeOutCubic((perfNow - beam.startedAt) / GROW_MS);
      }
      if (fade <= 0.02) continue;

      const rgb = rgbOf(beam.isError || beam.isProtectedAlert ? P25.err : beam.direction === "write" ? P25.write : P25.read);
      let drawnTributaries = 0;
      for (let ti = 0; ti < beam.tributaryNodeIds.length; ti++) {
        const pB = coords.get(beam.tributaryNodeIds[ti]);
        if (!pB) continue;
        const dx = pA.x - pB.x;
        const dy = pA.y - pB.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 6) continue;
        drawnTributaries++;

        // Highlight directly along Obsidian's OWN native straight graph edge (zero invented curves)
        const grad = ctx.createLinearGradient(pB.x, pB.y, pA.x, pA.y);
        grad.addColorStop(0, `rgba(${rgb}, ${((isDarkTheme ? 0.72 : 0.56) * fade).toFixed(3)})`);
        grad.addColorStop(0.55, `rgba(${rgb}, ${((isDarkTheme ? 0.92 : 0.86) * fade).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${rgb}, ${((isDarkTheme ? 1.0 : 0.98) * fade).toFixed(3)})`);

        ctx.save();
        ctx.lineCap = "round";

        // Subtle luminous aura hugging Obsidian's native straight link
        ctx.beginPath();
        ctx.moveTo(pB.x, pB.y);
        ctx.lineTo(pA.x, pA.y);
        ctx.strokeStyle = `rgba(${rgb}, ${((isDarkTheme ? 0.30 : 0.12) * fade).toFixed(3)})`;
        ctx.lineWidth = isDarkTheme ? 2.6 : 1.7;
        ctx.stroke();

        // Crisp luminous pulse right on top of Obsidian's native straight link
        ctx.beginPath();
        ctx.moveTo(pB.x, pB.y);
        ctx.lineTo(pA.x, pA.y);
        ctx.strokeStyle = grad;
        ctx.lineWidth = isDarkTheme ? 1.2 : 1.0;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(pB.x, pB.y, bodyR(beam.tributaryNodeIds[ti]) + 2.5, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${rgb}, ${(0.8 * fade).toFixed(3)})`;
        ctx.lineWidth = 1.3;
        ctx.stroke();
        ctx.restore();
      }


    }

    // 5. Render Tight Crisp Node Afterglow Rings (zero wide fog halo)
    for (const [nodeId, glow] of Array.from(this.afterglows.entries())) {
      if (nowMs >= glow.expiresAt) {
        this.afterglows.delete(nodeId);
        continue;
      }
      const pt = coords.get(nodeId);
      if (!pt) continue;
      const remain = Math.max(0, (glow.expiresAt - nowMs) / Math.max(1, glow.expiresAt - glow.startedAt));
      const alpha = remain * (isDarkTheme ? 0.62 : 0.54);
      const r = bodyR(nodeId) + (glow.isProtectedAlert ? 4 : 3);
      ctx.save();
      ctx.beginPath();
      ctx.strokeStyle = `rgba(${glow.rgb}, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 1.5;
      ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 6. Render Ripples
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const rip = this.ripples[i];
      const elapsed = perfNow - rip.startedAt;
      if (elapsed >= rip.durationMs) {
        this.ripples.splice(i, 1);
        continue;
      }
      const pt = coords.get(rip.nodeId);
      if (!pt) continue;
      const p = easeOutCubic(elapsed / rip.durationMs);
      const radius = bodyR(rip.nodeId) + 1 + p * rip.maxRadius;
      const alpha = (1 - p) * (isDarkTheme ? 0.65 : 0.55);
      ctx.save();
      ctx.beginPath();
      ctx.strokeStyle = `rgba(${rip.rgb}, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 1.6 * (1 - p * 0.5);
      ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 7. Render Beams (4-Step Anti-Overlap Router: Unified Direction + Global Lane Separation + Midpoint Repulsion + Overpass Casing)
    const nodeRingMap = new Map<string, { color: string; rgb: string; isAlert: boolean; dim: boolean; botName: string; anchor: ScreenPoint }[]>();
    const placedPills: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];

    interface RoutedBeam {
      beam: BeamState;
      anchor: ScreenPoint;
      target: ScreenPoint;
      isDimmed: boolean;
      progress: number;
      effAlpha: number;
      isAlertError: boolean;
      isAlertWarn: boolean;
      isThinking: boolean;
      isWriting: boolean;
      flowsFromNode: boolean;
      colorRgb: string;
      colorHex: string;
      p0: ScreenPoint;
      p1: ScreenPoint;
      p2: ScreenPoint;
      p3: ScreenPoint;
    }

    const routed: RoutedBeam[] = [];

    for (const beam of this.beamStates.values()) {
      const rawAnchor = input.getBotAnchorPoint(beam.botId);
      if (!rawAnchor) continue;
      const prevSmooth = this.smoothAnchors.get(beam.botId);
      const anchor: ScreenPoint = prevSmooth
        ? {
            x: prevSmooth.x + (rawAnchor.x - prevSmooth.x) * 0.28,
            y: prevSmooth.y + (rawAnchor.y - prevSmooth.y) * 0.28,
          }
        : { x: rawAnchor.x, y: rawAnchor.y };
      this.smoothAnchors.set(beam.botId, anchor);
      const target = coords.get(beam.nodeId);
      if (!target) continue;

      const isDimmed = Boolean(repairModeOpen) || Boolean(spotlightBotId && spotlightBotId !== beam.botId);
      const dimMult = isDimmed ? 0.32 : 1;

      const onScreen =
        target.x >= 8 && target.x <= width - 8 && target.y >= 8 && target.y <= height - 8;

      if (!onScreen) {
        if (settings.enableOffscreenRadar && !isDimmed) {
          this.drawOffscreenRadar(ctx, width, height, target, beam);
        }
        continue;
      }

      let progress = 1;
      let alpha = 1;
      if (beam.phase === "growing") {
        const rawP = (perfNow - beam.startedAt) / GROW_MS;
        progress = easeOutCubic(rawP);
        if (rawP >= 1) {
          beam.phase = "active";
          if (!beam.rippled) {
            beam.rippled = true;
            this.nodeBounceUntil.set(beam.nodeId, perfNow + 220);
            const isWriteFlash = beam.direction === "write" || beam.state === "writing";
            this.ripples.push({
              nodeId: beam.nodeId,
              color: beam.isProtectedAlert || beam.isError ? P25.err : isWriteFlash ? P25.write : P25.read,
              rgb: rgbOf(beam.isProtectedAlert || beam.isError ? P25.err : isWriteFlash ? P25.write : P25.read),
              startedAt: perfNow,
              maxRadius: beam.isProtectedAlert ? 20 : isWriteFlash ? 16 : 12,
              durationMs: RIPPLE_MS,
              isTest: beam.isTest,
            });
          }
        }
      } else if (beam.phase === "exiting") {
        alpha = Math.max(0, 1 - (perfNow - beam.exitedAt) / EXIT_MS);
      }

      const isAlertError = beam.isProtectedAlert || beam.isError || beam.state === "error";
      const isAlertWarn = !isAlertError && (beam.state === "waiting" || beam.isStalled);
      const isThinking = !isAlertError && !isAlertWarn && (beam.state === "thinking" || beam.state === "coding");
      const isWriting = !isAlertError && !isAlertWarn && !isThinking && (beam.direction === "write" || beam.state === "writing");

      const alertPulse = isAlertError || isAlertWarn ? 0.58 + 0.42 * Math.sin(perfNow * 0.0055) : 1;
      const effAlpha = alpha * dimMult * alertPulse;

      const colorHex = isAlertError
        ? P25.err
        : isAlertWarn
          ? P25.warn
          : isWriting
            ? P25.write
            : isThinking
              ? P25.write
              : P25.read;
      const colorRgb = rgbOf(colorHex);

      const flowsFromNode = !isWriting && beam.direction === "read";
      routed.push({
        beam,
        anchor,
        target,
        isDimmed,
        progress,
        effAlpha,
        isAlertError,
        isAlertWarn,
        isThinking,
        isWriting,
        flowsFromNode,
        colorRgb,
        colorHex,
        p0: { x: anchor.x, y: anchor.y },
        p1: { x: anchor.x, y: anchor.y },
        p2: { x: target.x, y: target.y },
        p3: { x: target.x, y: target.y },
      });
    }

    // Step 1 & 2: Deterministic top-to-bottom sort + Global Multi-Lane Fan-Out along chord normal
    routed.sort((a, b) => {
      if (Math.abs(a.anchor.y - b.anchor.y) > 2) return a.anchor.y - b.anchor.y;
      if (Math.abs(a.target.y - b.target.y) > 2) return a.target.y - b.target.y;
      return `${a.beam.botId}:${a.beam.nodeId}`.localeCompare(`${b.beam.botId}:${b.beam.nodeId}`);
    });

    const totalBeams = routed.length;
    for (let idx = 0; idx < totalBeams; idx++) {
      const rb = routed[idx];
      const dx = rb.p3.x - rb.p0.x;
      const dy = rb.p3.y - rb.p0.y;
      const dist = Math.max(1, Math.hypot(dx, dy));
      // Consistent normal orientation pointing vertically upward when chord runs right->left
      let nx = -dy / dist;
      let ny = dx / dist;
      if (ny > 0) {
        nx = -nx;
        ny = -ny;
      }
      const maxOffset = Math.min(96, dist * 0.24);
      const rawLane = (idx - (totalBeams - 1) * 0.5) * 24;
      const laneOffset = Math.max(-maxOffset, Math.min(maxOffset, rawLane));

      rb.p1 = {
        x: rb.p0.x + dx * 0.34 + nx * laneOffset * 0.85,
        y: rb.p0.y + dy * 0.14 + ny * laneOffset * 0.85,
      };
      rb.p2 = {
        x: rb.p0.x + dx * 0.68 + nx * laneOffset * 0.55,
        y: rb.p0.y + dy * 0.84 + ny * laneOffset * 0.55,
      };
    }

    // Step 3: 2-Pass Midpoint Repulsion (t = 0.35 / 0.50 / 0.65) to separate close parallel beams
    const sampleTs = [0.35, 0.5, 0.65];
    const minSep = 20;
    for (let iter = 0; iter < 2; iter++) {
      for (let i = 0; i < totalBeams; i++) {
        for (let j = i + 1; j < totalBeams; j++) {
          const a = routed[i];
          const b = routed[j];
          for (const t of sampleTs) {
            const pa = cubicPoint(a.p0, a.p1, a.p2, a.p3, t);
            const pb = cubicPoint(b.p0, b.p1, b.p2, b.p3, t);
            let vx = pb.x - pa.x;
            let vy = pb.y - pa.y;
            const d = Math.hypot(vx, vy);
            if (d < minSep) {
              if (d < 0.5) {
                vx = 0;
                vy = 1;
              } else {
                vx /= d;
                vy /= d;
              }
              const push = (minSep - d) * 0.42;
              const w1 = 1 - t;
              const w2 = t;
              a.p1.x -= vx * push * w1;
              a.p1.y -= vy * push * w1;
              a.p2.x -= vx * push * w2;
              a.p2.y -= vy * push * w2;
              b.p1.x += vx * push * w1;
              b.p1.y += vy * push * w1;
              b.p2.x += vx * push * w2;
              b.p2.y += vy * push * w2;
            }
          }
        }
      }
    }

    // Step 4: Draw Routed Beams bottom-to-top by avatar rank so higher-ranked (topmost) avatars ALWAYS layer above lower ones
    const casingStroke = isDarkTheme ? "rgba(9, 15, 24, 0.86)" : "rgba(214, 224, 235, 0.9)";

    const animated = new Set<RoutedBeam>();
    const mergedBots = new Set<string>();
    for (const rb of routed) {
      if (rb.beam.phase === "exiting" || rb.isDimmed) continue;
      if (budget.take()) animated.add(rb);
    }
    for (let ri = routed.length - 1; ri >= 0; ri--) {
      const rb = routed[ri];
      const isAnimated = animated.has(rb);
      if (!isAnimated && rb.beam.phase !== "exiting" && !rb.isDimmed) {
        if (mergedBots.has(rb.beam.botId)) continue;
        mergedBots.add(rb.beam.botId);
        rb.effAlpha *= 0.4;
      }
      const {
        beam,
        target,
        isDimmed,
        progress,
        effAlpha,
        isAlertError,
        isAlertWarn,
        isThinking,
        isWriting,
        flowsFromNode,
        colorRgb,
        colorHex,
        p0,
        p1,
        p2,
        p3,
      } = rb;

      ctx.save();
      ctx.lineCap = "round";
      const steps = Math.max(16, Math.round(32 * progress));

      const beamGrad = flowsFromNode
        ? ctx.createLinearGradient(p3.x, p3.y, p0.x, p0.y)
        : ctx.createLinearGradient(p0.x, p0.y, p3.x, p3.y);
      beamGrad.addColorStop(0, `rgba(${colorRgb}, ${((isDarkTheme ? 0.88 : 0.76) * effAlpha).toFixed(3)})`);
      beamGrad.addColorStop(0.5, `rgba(${colorRgb}, ${((isDarkTheme ? 0.95 : 0.91) * effAlpha).toFixed(3)})`);
      beamGrad.addColorStop(1, `rgba(${colorRgb}, ${((isDarkTheme ? 1.0 : 0.95) * effAlpha).toFixed(3)})`);

      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const rawU = i / steps;
        const t = flowsFromNode ? 1 - rawU * progress : rawU * progress;
        const pt = cubicPoint(p0, p1, p2, p3, t);
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }

      // Overpass bridge casing so crossing beams read as clean layered tracks instead of tangled color blobs
      if (effAlpha > 0.25) {
        ctx.strokeStyle = casingStroke;
        ctx.lineWidth = isDarkTheme
          ? (isAlertError || isAlertWarn ? 2.6 : isWriting ? 2.4 : 2.2)
          : (isAlertError || isAlertWarn ? 2.2 : isWriting ? 2.1 : 1.9);
        ctx.stroke();
      }

      // All active main beams strictly smooth luminous SOLID Bezier curves (dark 2.4px-2.8px, light 2.0px-2.4px, zero dashed lines, zero shadowBlur)
      const beamBreath = isThinking ? 0.86 + 0.14 * Math.sin(perfNow * 0.0038) : 1;
      const dashed = !isWriting && !isThinking && !isAlertError && !isAlertWarn;
      ctx.setLineDash(dashed ? [6, 5] : []);
      if (dashed) ctx.lineDashOffset = isAnimated ? perfNow * 0.02 : 0;

      // Soft outer luminous glow trail
      ctx.strokeStyle = `rgba(${colorRgb}, ${((isDarkTheme ? 0.28 : 0.085) * effAlpha * beamBreath).toFixed(3)})`;
      ctx.lineWidth = isDarkTheme
        ? (isAlertError || isAlertWarn ? 4.0 : 3.2)
        : (isAlertError || isAlertWarn ? 2.0 : isWriting ? 1.9 : 1.7);
      ctx.stroke();

      // Primary 2.4px-2.8px (dark) / 2.0px-2.4px (light) smooth luminous solid Bezier arc
      ctx.strokeStyle = beamGrad;
      ctx.lineWidth = isDarkTheme
        ? (isAlertError || isAlertWarn ? 1.5 : isWriting ? 1.4 : 1.25)
        : (isAlertError || isAlertWarn ? 1.4 : isWriting ? 1.3 : 1.15);
      ctx.stroke();

      // Fine bright specular inner core
      if (isDarkTheme) {
        ctx.strokeStyle = `rgba(240, 249, 255, ${(0.6 * effAlpha * beamBreath).toFixed(3)})`;
        ctx.lineWidth = 0.5;
        ctx.stroke();
      }

      // Traveling semantic photon beads (direction respects read: node->Bot vs write: Bot->node)
      ctx.setLineDash([]);
      if (isAnimated && progress > 0.45 && effAlpha > 0.12) {
        const speed = isAlertError || isAlertWarn
          ? 0.0011
          : isThinking
            ? 0.0009
            : isWriting
              ? 0.0022
              : 0.0019;
        const beadOffsets = isAlertError || isAlertWarn
          ? [0, -0.28, -0.56]
          : isWriting
            ? [0, -0.33, -0.66]
            : isThinking
              ? [0, -0.45]
              : [0, -0.5];
        beadOffsets.forEach((off, bIdx) => {
          const rawT = (perfNow * speed + beam.targetIdx * 0.31 + off) % 1;
          const frac = (rawT < 0 ? rawT + 1 : rawT) * progress;
          const beadT = flowsFromNode ? 1 - frac : frac;
          const bead = cubicPoint(p0, p1, p2, p3, beadT);
          const beadRgb = colorRgb;

          // Short fading comet tail along bezier path
          const tailStep = flowsFromNode ? 0.016 : -0.016;
          for (let ti = 3; ti >= 1; ti--) {
            const tt = Math.max(0, Math.min(1, beadT + tailStep * ti));
            const tp = cubicPoint(p0, p1, p2, p3, tt);
            const tAlpha = (0.42 - ti * 0.11) * effAlpha;
            ctx.beginPath();
            ctx.fillStyle = `rgba(${beadRgb}, ${Math.max(0, tAlpha).toFixed(3)})`;
            ctx.arc(tp.x, tp.y, Math.max(0.5, 1.3 - ti * 0.25), 0, Math.PI * 2);
            ctx.fill();
          }

          const beadR = isDarkTheme ? 1.8 : (bIdx === 1 ? 1.4 : 1.7);
          const haloR = isDarkTheme ? 4.5 : 3.6;
          const bHalo = ctx.createRadialGradient(bead.x, bead.y, 0.4, bead.x, bead.y, haloR);
          bHalo.addColorStop(0, `rgba(${beadRgb}, ${((isDarkTheme ? 0.84 : 0.72) * effAlpha).toFixed(3)})`);
          bHalo.addColorStop(1, `rgba(${beadRgb}, 0)`);
          ctx.fillStyle = bHalo;
          ctx.beginPath();
          ctx.arc(bead.x, bead.y, haloR, 0, Math.PI * 2);
          ctx.fill();

          ctx.beginPath();
          ctx.fillStyle = isDarkTheme
            ? `rgba(255, 255, 255, ${(0.98 * effAlpha).toFixed(3)})`
            : `rgba(${beadRgb}, ${(0.98 * effAlpha).toFixed(3)})`;
          ctx.arc(bead.x, bead.y, beadR, 0, Math.PI * 2);
          ctx.fill();
        });
      }
      ctx.restore();

      const rings = nodeRingMap.get(beam.nodeId) || [];
      rings.unshift({ color: colorHex, rgb: colorRgb, isAlert: beam.isProtectedAlert, dim: isDimmed, botName: beam.bot.name || beam.botId, anchor: rb.anchor });
      nodeRingMap.set(beam.nodeId, rings);

      // Unified node label pills are rendered centrally in nativeGraphOverlay.renderHarvestedNodeLabels()
      // (single anti-overlap pipeline for primary Bot + tributary + eyeball + blood-droplet nodes).
      void placedPills;
    }

    // Draw ONLY the exact connected nodes above the veil: vibrant living breathing core + tight crisp ring (zero wide halo)
    for (const [nodeId, rings] of nodeRingMap.entries()) {
      const pt = coords.get(nodeId);
      if (!pt || rings.length === 0) continue;
      const primary = rings[0];
      const breathe = 0.5 + 0.5 * Math.sin(perfNow * 0.0044 + pt.x * 0.02);
      const bounceEnd = this.nodeBounceUntil.get(nodeId) || 0;
      const bounceLeft = Math.max(0, bounceEnd - perfNow);
      const bounceScale = bounceLeft > 0 ? 1 + 0.18 * Math.sin((1 - bounceLeft / 220) * Math.PI) : 1;
      const coreR = (bodyR(nodeId) + 1) * bounceScale;
      const coreAlpha = primary.dim ? 0.25 : 1.0;

      ctx.save();
      void breathe;
      void coreAlpha;

      // Precision concentric rings (or Red-Amber Write-Conflict Shield Ring when concurrentConflict active)
      const nodeSnap = input.getNodeTelemetry ? input.getNodeTelemetry(nodeId) : null;
      if (nodeSnap?.concurrentConflict) {
        // Drawn by the v25 counter-rotating conflict arcs.
      } else if (rings.length >= 2) {
        const ringPulse = 1 + Math.sin(perfNow * 0.0044) * 0.05;
        const rad1 = (coreR + 5) * ringPulse;
        const rad2 = (coreR + 10) * ringPulse;
        const segCount = Math.min(rings.length, 3);
        const seg = (Math.PI * 2) / segCount;
        const cutoutGap = 0.16;
        ctx.beginPath();
        ctx.strokeStyle = isDarkTheme ? "rgba(9, 15, 24, 0.94)" : "rgba(255, 255, 255, 0.96)";
        ctx.lineWidth = 2.8;
        ctx.arc(pt.x, pt.y, rad1, 0, Math.PI * 2);
        ctx.stroke();
        rings.slice(0, segCount).forEach((ring, idx) => {
          ctx.beginPath();
          ctx.strokeStyle = `rgba(${ring.rgb}, ${(ring.dim ? 0.18 : 0.78).toFixed(3)})`;
          ctx.lineWidth = 1.35;
          ctx.arc(
            pt.x,
            pt.y,
            rad1,
            -Math.PI * 0.5 + idx * seg + cutoutGap * 0.5,
            -Math.PI * 0.5 + (idx + 1) * seg - cutoutGap * 0.5
          );
          ctx.stroke();
        });
        ctx.beginPath();
        ctx.strokeStyle = `rgba(${primary.rgb}, ${(primary.dim ? 0.1 : 0.28).toFixed(3)})`;
        ctx.lineWidth = 0.8;
        ctx.arc(pt.x, pt.y, rad2, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        const ringPulse = 1 + Math.sin(perfNow * 0.0044) * 0.035;
        const ring1R = (coreR + 4) * ringPulse;
        const ring2R = (coreR + 9) * ringPulse;
        ctx.beginPath();
        ctx.strokeStyle = `rgba(${primary.rgb}, ${(primary.dim ? 0.16 : 0.82).toFixed(3)})`;
        ctx.lineWidth = primary.isAlert ? 1.4 : 1.0;
        ctx.arc(pt.x, pt.y, ring1R, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.strokeStyle = `rgba(${primary.rgb}, ${(primary.dim ? 0.08 : 0.36).toFixed(3)})`;
        ctx.lineWidth = 1.0;
        ctx.arc(pt.x, pt.y, ring2R, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 7b. One-Shot 400ms Electric Discharge along 1-hop Obsidian edges when Eyeball or Bot starts outputting to a node
    {
      const currentWriteKeys = new Set<string>();
      const botZapRgb = isDarkTheme ? "92, 255, 226" : "5, 150, 105";
      const eyeZapRgb = isDarkTheme ? "255, 107, 139" : "225, 29, 72";

      for (const r of routed) {
        if (r.isWriting && r.effAlpha > 0.08) {
          const key = `bot:${r.beam.botId}:${r.beam.nodeId}`;
          currentWriteKeys.add(key);
          if (!this.activeWriteSourceKeys.has(key)) {
            this.writeZapPulses.push({
              originId: r.beam.nodeId,
              rgb: botZapRgb,
              startedAt: perfNow,
              seed: (Math.floor(perfNow) ^ r.beam.nodeId.length) & 0xffff,
            });
          }
        }
      }
      const codexWrites = input.codexWriteNodeIds || [];
      for (const cid of codexWrites) {
        const key = `codex:${cid}`;
        currentWriteKeys.add(key);
        if (!this.activeWriteSourceKeys.has(key)) {
          this.writeZapPulses.push({
            originId: cid,
            rgb: eyeZapRgb,
            eye: true,
            startedAt: perfNow,
            seed: (Math.floor(perfNow * 1.3) ^ cid.length) & 0xffff,
          });
        }
      }
      this.activeWriteSourceKeys = currentWriteKeys;

      // Prune completed (>1050ms) one-shot electric pulses (0-140ms strike + 140-300ms core fade w/ 220ms re-flash + 300-1050ms easeOutCubic afterglow)
      const ZAP_MS = 1050;
      this.writeZapPulses = this.writeZapPulses.filter((p) => perfNow - p.startedAt <= ZAP_MS);

      if (this.writeZapPulses.length > 0) {
        ctx.save();
        ctx.setLineDash([]);
        ctx.lineCap = "round";
        ctx.lineJoin = "round";

        for (const zap of this.writeZapPulses) {
          const originPt = coords.get(zap.originId);
          if (!originPt) continue;
          const elapsed = perfNow - zap.startedAt;
          if (elapsed < 0 || elapsed > ZAP_MS) continue;

          const nbs = new Set<string>(input.getOneHopNeighbors(zap.originId) || []);
          if (input.nativeLinks) {
            for (let i = 0; i < input.nativeLinks.length; i++) {
              const pair = input.nativeLinks[i];
              if (pair[0] === zap.originId) nbs.add(pair[1]);
              else if (pair[1] === zap.originId) nbs.add(pair[0]);
            }
          }
          if (nbs.size === 0) continue;

          // Stage 1 (0-140ms): high-voltage strike outward (easeOutQuint)
          const strikeRaw = Math.min(1, elapsed / 140);
          const strikeP = 1 - Math.pow(1 - strikeRaw, 5);

          // Restrained 18% secondary lightning re-flash centered at 220ms (sigma ~24ms)
          const reflash =
            elapsed >= 170 && elapsed <= 280
              ? 0.18 * Math.exp(-Math.pow((elapsed - 220) / 24, 2))
              : 0;

          // Stage 2 (140-300ms): pure-white 1.8px core retreats cleanly + subtle 220ms aftershock
          const coreEnv =
            elapsed <= 140
              ? 1
              : elapsed <= 300
                ? Math.min(1, Math.pow(1 - (elapsed - 140) / 160, 2.0) + reflash)
                : 0;

          // Stage 3 (300-1050ms): ionized phosphor afterglow (alpha 0.62 -> 0, width 2.0px -> 1.0px via easeOutCubic)
          let haloAlpha: number;
          let haloWidth: number;
          if (elapsed <= 140) {
            haloAlpha = isDarkTheme ? 0.48 : 0.58;
            haloWidth = 4.0;
          } else if (elapsed <= 300) {
            const p2 = (elapsed - 140) / 160;
            const baseA = (isDarkTheme ? 0.62 : 0.68) * (1 - 0.12 * p2) + reflash;
            haloAlpha = Math.min(0.85, baseA);
            haloWidth = 4.0 - 2.0 * p2;
          } else {
            const p3 = Math.min(1, (elapsed - 300) / (ZAP_MS - 300));
            const easeOutCubicRemain = Math.pow(1 - p3, 3);
            haloAlpha = (isDarkTheme ? 0.62 : 0.68) * easeOutCubicRemain;
            haloWidth = 1.0 + 1.0 * easeOutCubicRemain;
          }
          const coreAlpha = 0.96 * coreEnv;

          // Origin spark flash + phosphor afterimage
          if (elapsed < 560) {
            const oCore = elapsed < 140 ? 1 - elapsed / 140 : 0;
            const oGlow = Math.pow(1 - elapsed / 560, 2.4);
            void oCore;
            ctx.beginPath();
            ctx.arc(originPt.x, originPt.y, 7.8, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(${zap.rgb}, ${(0.72 * oGlow).toFixed(3)})`;
            ctx.lineWidth = 1.4;
            ctx.stroke();
          }

          // Micro-arc crackles during main discharge (<175ms), then settles smoothly into ionized afterglow
          const arcPhase = elapsed < 70 ? 1 : elapsed < 175 ? -1 : 0;

          let edgeIdx = 0;
          for (const nbId of nbs) {
            if (edgeIdx >= 42) break;
            const nbPt = coords.get(nbId);
            if (!nbPt) continue;
            const dx = nbPt.x - originPt.x;
            const dy = nbPt.y - originPt.y;
            const dist = Math.hypot(dx, dy);
            if (dist < 4) continue;

            const nx = -dy / dist;
            const ny = dx / dist;
            const endX = originPt.x + dx * strikeP;
            const endY = originPt.y + dy * strikeP;

            const buildArcPath = () => {
              ctx.beginPath();
              ctx.moveTo(originPt.x, originPt.y);
              if (arcPhase !== 0 && dist > 26 && strikeP > 0.45) {
                const sign1 = ((zap.seed + edgeIdx * 7) & 1) === 0 ? 1 : -1;
                const k1 = 1.2 * sign1 * arcPhase;
                const t1 = Math.min(0.36, strikeP * 0.5);
                ctx.lineTo(originPt.x + dx * t1 + nx * k1, originPt.y + dy * t1 + ny * k1);
                if (strikeP > 0.78) {
                  const k2 = -1.1 * sign1 * arcPhase;
                  const t2 = Math.min(0.70, strikeP * 0.85);
                  ctx.lineTo(originPt.x + dx * t2 + nx * k2, originPt.y + dy * t2 + ny * k2);
                }
              }
              ctx.lineTo(endX, endY);
            };

            if (zap.eye) {
              // Section 20: grow from the origin over 0.18s, retract along the same curve in the last 0.22s.
              let reach = vesselExtendEase(elapsed / VESSEL_EXTEND_MS);
              let capA = 1;
              if (elapsed > ZAP_MS - VESSEL_RETRACT_MS) {
                const ru = (elapsed - (ZAP_MS - VESSEL_RETRACT_MS)) / VESSEL_RETRACT_MS;
                reach *= vesselRetractRemain(ru);
                capA = vesselRetractAlpha(ru);
              }
              if (reach <= 0.005) continue;
              drawVessel(ctx, {
                pts: vesselCurve(originPt, nbPt, "capillary", perfNow, edgeIdx, reach, 10),
                style: "capillary", dark: isDarkTheme, width: vesselWidth(input.codexEyeR ?? 14),
                alpha: capA, now: perfNow, seed: edgeIdx, reach,
                core: isDarkTheme ? "#ff9aa8" : "#ffc0cc",
              });
            } else if (haloAlpha > 0.015) {
              buildArcPath();
              ctx.strokeStyle = `rgba(${zap.rgb}, ${haloAlpha.toFixed(3)})`;
              ctx.lineWidth = haloWidth;
              ctx.stroke();
            }

            // Layer 2: 1.8px pure-white high-voltage filament core
            if (!zap.eye && coreAlpha > 0.02) {
              buildArcPath();
              ctx.strokeStyle = `rgba(255, 255, 255, ${coreAlpha.toFixed(3)})`;
              ctx.lineWidth = 1.8;
              ctx.stroke();
            }

            // 125-1050ms: 1-hop neighbor spark hit + soft easeOutCubic phosphor afterimage
            if (elapsed >= 125) {
              const nbElapsed = elapsed - 125;
              const nbCore = nbElapsed < 130 ? Math.min(1, 1 - nbElapsed / 130 + reflash) : 0;
              const nbGlow = Math.pow(Math.max(0, 1 - nbElapsed / (ZAP_MS - 125)), 3);
              void nbCore;
              if (nbGlow > 0.02) {
                ctx.beginPath();
                ctx.arc(nbPt.x, nbPt.y, 5.8, 0, Math.PI * 2);
                ctx.strokeStyle = `rgba(${zap.rgb}, ${(0.68 * nbGlow).toFixed(3)})`;
                ctx.lineWidth = 1.25;
                ctx.stroke();
              }
            }
            edgeIdx++;
          }
        }
        ctx.restore();
      }
    }

    // 8. 45° PCB circuit traces between avatars, on the outer .t1p-anchor-right ports
    for (let i = this.handoffArcs.length - 1; i >= 0; i--) {
      if (perfNow - this.handoffArcs[i].startedAt >= this.handoffArcs[i].durationMs) {
        this.handoffArcs.splice(i, 1);
      }
    }
    const renderLegacyPcbTrunk = true;
    const pcbPlan = new Map<HandoffArc, { lane: number; busX: number; fromDy: number; toDy: number }>();
    if (renderLegacyPcbTrunk) {
    {
      const isLeftDockPlan = settings.dockSide === "left";
      const live: Array<{ arc: HandoffArc; id: string; from: ScreenPoint; to: ScreenPoint }> = [];
      this.handoffArcs.forEach((arc, idx) => {
        if (perfNow - arc.startedAt >= arc.durationMs) return;
        const f = input.getBotHandoffAnchorPoint(arc.fromBotId);
        const t = input.getBotHandoffAnchorPoint(arc.toBotId);
        if (!f || !t) return;
        live.push({ arc, id: String(idx), from: f, to: t });
      });
      for (const e of live) {
        if (e.arc.routed) continue;
        const held = live.filter((o) => o.arc.routed);
        e.arc.laneIdx = allocateInnermostPcbLane(held.map((o) => ({ lane: o.arc.laneIdx, y1: o.from.y, y2: o.to.y })), e.from.y, e.to.y);
        const portHeld = (id: string) => held.flatMap((o) => [
          ...(o.arc.fromBotId === id ? [o.arc.fromDy] : []),
          ...(o.arc.toBotId === id ? [o.arc.toDy] : []),
        ]);
        e.arc.fromDy = allocatePortSlot(portHeld(e.arc.fromBotId));
        e.arc.toDy = allocatePortSlot(portHeld(e.arc.toBotId));
        e.arc.routed = true;
      }
      for (const e of live) {
        const outerPortX = isLeftDockPlan ? Math.min(e.from.x, e.to.x) : Math.max(e.from.x, e.to.x);
        pcbPlan.set(e.arc, {
          lane: e.arc.laneIdx,
          busX: computeFixedPcbLaneBusX(outerPortX, e.arc.laneIdx, isLeftDockPlan, width),
          fromDy: e.arc.fromDy,
          toDy: e.arc.toDy,
        });
      }
    }
    for (let i = this.handoffArcs.length - 1; i >= 0; i--) {
      const arc = this.handoffArcs[i];
      const elapsed = Math.max(0, perfNow - arc.startedAt);
      if (elapsed >= arc.durationMs) {
        this.handoffArcs.splice(i, 1);
        continue;
      }
      const pFrom = input.getBotHandoffAnchorPoint(arc.fromBotId);
      const pTo = input.getBotHandoffAnchorPoint(arc.toBotId);
      if (!pFrom || !pTo) continue;

      const arcDim =
        repairModeOpen || (spotlightBotId && arc.fromBotId !== spotlightBotId && arc.toBotId !== spotlightBotId)
          ? 0.14
          : 1;
      const frame = pcbTransferFrame(elapsed, arc.durationMs, 400, arc.renewed);
      const dk = input.isDarkTheme;
      const alpha = frame.alpha * (dk ? 1 : 0.92) * arcDim;
      const rgb = dk ? liftDarkTraceRgb(arc.rgb) : arc.rgb;
      const isLeftDock = settings.dockSide === "left";
      const planned = pcbPlan.get(arc);
      const geom = computePcbTraceGeometry(
        pFrom,
        pTo,
        planned ? planned.lane : arc.laneIdx,
        isLeftDock,
        width,
        planned ? { busX: planned.busX, fromDy: planned.fromDy, toDy: planned.toDy } : undefined
      );
      const { pts, segLens, totalLen } = geom;

      ctx.save();
      ctx.setLineDash([]);
      ctx.lineCap = "butt";
      ctx.lineJoin = "miter";

      // 1) Dim unpowered rail
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k].x, pts[k].y);
      ctx.strokeStyle = `rgba(${rgb}, ${(alpha * (dk ? 0.45 : 0.25)).toFixed(3)})`;
      ctx.lineWidth = dk ? 1.2 : 1;
      ctx.stroke();

      // 2) One continuous laser-like surge: bright front, smooth fading tail, the trace behind stays powered
      const headD = frame.progress * totalLen;
      const arrivedMs = elapsed - 460;
      const flash = arrivedMs < 0 ? 0 : arrivedMs < 120 ? arrivedMs / 120 : Math.max(0, 1 - (arrivedMs - 120) / 600);
      const surgeFade = arrivedMs < 0 ? 1 : Math.max(0, 1 - arrivedMs / 120);
      const hot = input.isDarkTheme ? "255, 255, 255" : arc.rgb.split(",").map((c) => Math.round(Number(c) * 0.6)).join(", ");
      if (totalLen > 4 && headD > 0) {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        let acc = 0;
        for (let k = 0; k < segLens.length; k++) {
          const l = segLens[k];
          if (acc + l >= headD) {
            const f = l > 0.001 ? (headD - acc) / l : 0;
            ctx.lineTo(pts[k].x + (pts[k + 1].x - pts[k].x) * f, pts[k].y + (pts[k + 1].y - pts[k].y) * f);
            break;
          }
          ctx.lineTo(pts[k + 1].x, pts[k + 1].y);
          acc += l;
        }
        ctx.strokeStyle = `rgba(${rgb}, ${(alpha * ((dk ? 0.32 : 0.15) + 0.3 * flash)).toFixed(3)})`;
        ctx.lineWidth = dk ? 4.5 + 1.5 * flash : 3 + 2.5 * flash;
        ctx.stroke();
        ctx.strokeStyle = `rgba(${rgb}, ${(alpha * (dk ? 1 : 0.8 + 0.2 * flash)).toFixed(3)})`;
        ctx.lineWidth = dk ? 2 : 1.5;
        ctx.stroke();
        if (dk || flash > 0.02) {
          ctx.strokeStyle = dk ? `rgba(240, 249, 255, ${(alpha * (0.5 + 0.3 * flash)).toFixed(3)})` : `rgba(${hot}, ${(alpha * 0.7 * flash).toFixed(3)})`;
          ctx.lineWidth = dk ? 0.8 : 1;
          ctx.stroke();
        }

        if (surgeFade > 0.02) {
          const tailLen = Math.max(24, totalLen * 0.5);
          const start = Math.max(0, headD - tailLen);
          const energy = (d: number) => Math.max(0, 1 - (headD - d) / tailLen) * surgeFade;
          acc = 0;
          for (let k = 0; k < segLens.length; k++) {
            const l = segLens[k];
            const d0 = Math.max(acc, start);
            const d1 = Math.min(acc + l, headD);
            if (d1 - d0 > 0.05) {
              const ux = (pts[k + 1].x - pts[k].x) / l;
              const uy = (pts[k + 1].y - pts[k].y) / l;
              const x0 = pts[k].x + ux * (d0 - acc), y0 = pts[k].y + uy * (d0 - acc);
              const x1 = pts[k].x + ux * (d1 - acc), y1 = pts[k].y + uy * (d1 - acc);
              const e0 = energy(d0), e1 = energy(d1);
              ctx.beginPath();
              ctx.moveTo(x0, y0);
              ctx.lineTo(x1, y1);
              const glow = ctx.createLinearGradient(x0, y0, x1, y1);
              glow.addColorStop(0, `rgba(${rgb}, ${(alpha * (dk ? 0.6 : 0.35) * e0).toFixed(3)})`);
              glow.addColorStop(1, `rgba(${rgb}, ${(alpha * (dk ? 0.6 : 0.35) * e1).toFixed(3)})`);
              ctx.strokeStyle = glow;
              ctx.lineWidth = dk ? 6 : 5;
              ctx.stroke();
              const core = ctx.createLinearGradient(x0, y0, x1, y1);
              core.addColorStop(0, `rgba(${hot}, ${(alpha * e0).toFixed(3)})`);
              core.addColorStop(1, `rgba(${hot}, ${(alpha * e1).toFixed(3)})`);
              ctx.strokeStyle = core;
              ctx.lineWidth = dk ? 2 : 1.5;
              ctx.stroke();
            }
            acc += l;
          }
        }
      }

      // 5) Hollow PCB via-ring pads at both Bot ports (outer ring + dark drill hole)
      const holeFill = input.isDarkTheme ? "#0f172a" : "#e2e8f0";
      for (const endPt of [pFrom, pTo]) {
        ctx.beginPath();
        ctx.arc(endPt.x, endPt.y, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = dk ? `rgba(${rgb}, ${alpha.toFixed(3)})` : holeFill;
        ctx.fill();
        if (endPt === pTo && flash > 0.02) {
          ctx.fillStyle = `rgba(${hot}, ${(alpha * flash).toFixed(3)})`;
          ctx.fill();
        }
        ctx.strokeStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 1.45;
        ctx.stroke();
      }

      ctx.restore();
    }
    }

    const hasMotion =
      this.beamStates.size > 0 ||
      this.ripples.length > 0 ||
      this.afterglows.size > 0 ||
      this.handoffArcs.length > 0;
    return hasMotion;
  }

  private drawActiveTitlePill(
    ctx: CanvasRenderingContext2D,
    target: ScreenPoint,
    beam: BeamState,
    colorHex: string,
    alpha: number,
    isDarkTheme: boolean,
    placed: Array<{ x1: number; y1: number; x2: number; y2: number }>,
    snap?: NodeTelemetrySnapshot | null
  ): void {
    const text = beam.nodeLabel.length > 22 ? `${beam.nodeLabel.slice(0, 21)}…` : beam.nodeLabel;
    let deltaText = "";
    let deltaColor = "";
    if (snap && snap.deltaLines !== 0) {
      deltaText = snap.deltaLines > 0 ? `+${snap.deltaLines}` : `${snap.deltaLines}`;
      deltaColor = snap.deltaLines > 0 ? "#059669" : "#dc2626";
    } else if (snap && snap.deltaWords !== 0) {
      deltaText = snap.deltaWords > 0 ? `+${snap.deltaWords}w` : `${snap.deltaWords}w`;
      deltaColor = snap.deltaWords > 0 ? "#059669" : "#dc2626";
    }

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = "600 11px var(--font-interface, sans-serif)";
    const tw = ctx.measureText(text).width;
    let deltaW = 0;
    if (deltaText) {
      ctx.font = "700 10px var(--font-monospace, monospace)";
      deltaW = ctx.measureText(deltaText).width + 6;
      ctx.font = "600 11px var(--font-interface, sans-serif)";
    }
    const pw = tw + 22 + deltaW;
    const ph = 20;
    const canvasW = ctx.canvas.clientWidth || ctx.canvas.width || 1200;
    const canvasH = ctx.canvas.clientHeight || ctx.canvas.height || 800;
    let px = Math.max(12, Math.min(canvasW - 12 - pw, target.x - pw * 0.5));
    let py = Math.max(28, Math.min(canvasH - 32 - ph, target.y - 24 - ph * 0.5));

    for (let tries = 0; tries < 5; tries++) {
      const collides = placed.some(
        (b) => !(px + pw < b.x1 - 4 || px > b.x2 + 4 || py + ph < b.y1 - 3 || py > b.y2 + 3)
      );
      if (!collides) break;
      py -= 23;
    }

    const roleRgb = hexToRgbString(colorHex);
    ctx.fillStyle = isDarkTheme ? "rgba(9, 15, 24, 0.86)" : "rgba(255, 255, 255, 0.96)";
    ctx.strokeStyle = snap?.concurrentConflict || snap?.hasSecretRisk
      ? "rgba(255, 107, 61, 0.78)"
      : isDarkTheme
        ? "rgba(160, 215, 235, 0.24)"
        : "rgba(51, 65, 85, 0.44)";
    ctx.lineWidth = snap?.concurrentConflict || snap?.hasSecretRisk ? 1.25 : 1;
    ctx.beginPath();
    ctx.roundRect(px, py, pw, ph, ph * 0.5);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.fillStyle = colorHex;
    ctx.arc(px + 9, py + ph * 0.5, 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = isDarkTheme ? "#f1f5f9" : "#0f172a";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(text, px + 16, py + ph * 0.5 + 0.5);

    if (deltaText) {
      ctx.font = "700 10px var(--font-monospace, monospace)";
      ctx.fillStyle = deltaColor;
      ctx.fillText(deltaText, px + 16 + tw + 5, py + ph * 0.5 + 0.5);
    }

    // 2px bottom task completion bar when the note contains checkboxes
    if (snap && snap.tasksTotal > 0) {
      const ratio = Math.max(0, Math.min(1, snap.tasksDone / snap.tasksTotal));
      const barX = px + 8;
      const barW = Math.max(8, pw - 16);
      const barY = py + ph - 2.5;
      ctx.fillStyle = isDarkTheme ? "rgba(148, 163, 184, 0.28)" : "rgba(148, 163, 184, 0.34)";
      ctx.fillRect(barX, barY, barW, 2);
      ctx.fillStyle = snap.tasksOverdue > 0 ? "#dc2626" : "#059669";
      ctx.fillRect(barX, barY, barW * ratio, 2);
    }

    ctx.restore();

    const box = { x1: px, y1: py, x2: px + pw, y2: py + ph };
    placed.push(box);
    this.clickablePills.push({ ...box, nodeId: beam.nodeId });
  }

  private drawOffscreenRadar(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    target: ScreenPoint,
    beam: BeamState
  ): void {
    const cx = width * 0.5;
    const cy = height * 0.5;
    const angle = Math.atan2(target.y - cy, target.x - cx);
    const rx = Math.max(24, Math.min(width - 24, cx + Math.cos(angle) * (width * 0.44)));
    const ry = Math.max(24, Math.min(height - 24, cy + Math.sin(angle) * (height * 0.44)));

    ctx.save();
    ctx.translate(rx, ry);
    ctx.rotate(angle);
    ctx.fillStyle = beam.isProtectedAlert ? "#dc2626" : beam.bot.color;
    ctx.beginPath();
    ctx.moveTo(8, 0);
    ctx.lineTo(-5, -5);
    ctx.lineTo(-5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    this.clickableRadars.push({
      x1: rx - 12,
      y1: ry - 12,
      x2: rx + 12,
      y2: ry + 12,
      nodeId: beam.nodeId,
    });
  }
}

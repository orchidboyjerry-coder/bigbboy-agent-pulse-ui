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
import { allocateStableLane, assignNestedPcbLanes, assignPortSlotOffsets, computePcbLaneBusX, computePcbTraceGeometry } from "./jellyfishPhysics";
import { NodeTelemetrySnapshot } from "./nodeTelemetry";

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
  resolveTargetNodeIds: (session: BotSession, coords: Map<string, ScreenPoint>) => string[];
  getBotAnchorPoint: (botId: string) => ScreenPoint | null;
  getBotHandoffAnchorPoint: (botId: string) => ScreenPoint | null;
  getOneHopNeighbors: (nodePath: string) => string[];
  veilCtx?: CanvasRenderingContext2D | null;
  getNodeTelemetry?: (nodeId: string) => NodeTelemetrySnapshot | null;
  humanFocusNodeId?: string | null;
  graphScale?: number;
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
  private nodeBounceUntil: Map<string, number> = new Map();
  private ripples: NodeRipple[] = [];
  private afterglows = new Map<string, NodeAfterglow>();
  private handoffArcs: HandoffArc[] = [];
  private handoffLaneSeq = 0;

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
      existing.startedAt = performance.now();
      existing.color = color;
      existing.rgb = rgb;
      existing.isTest = isTest;
      return;
    }
    const laneIdx = allocateStableLane(
      this.handoffArcs.map((a) => a.laneIdx),
      this.handoffLaneSeq++
    );
    this.handoffArcs.push({
      fromBotId,
      toBotId,
      color,
      rgb,
      startedAt: performance.now(),
      durationMs: HANDOFF_MS,
      isTest,
      laneIdx,
    });
    if (this.handoffArcs.length > 16) this.handoffArcs.shift();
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

    ctx.clearRect(0, 0, width, height);
    this.clickablePills = [];
    this.clickableRadars = [];
    this.clickableMissingLinks = [];

    // 1. Optional 7-Day Node Heatmap Outer Rings (pure node rings, zero background zone blocks)
    if (settings.showHeatmap && heatMap.size > 0) {
      let maxHeat = 1;
      for (const v of heatMap.values()) {
        if (v > maxHeat) maxHeat = v;
      }
      for (const [nodeId, score] of heatMap.entries()) {
        const pt = coords.get(nodeId);
        if (!pt || pt.x < -20 || pt.x > width + 20 || pt.y < -20 || pt.y > height + 20) continue;
        const norm = Math.min(1, score / Math.max(2, maxHeat));
        const ringCount = norm >= 0.7 ? 3 : norm >= 0.35 ? 2 : 1;
        const baseRgb =
          ringCount === 3
            ? "234, 88, 12"
            : ringCount === 2
              ? "245, 158, 11"
              : isDarkTheme
                ? "148, 163, 184"
                : "100, 116, 139";

        ctx.save();
        for (let rIdx = 0; rIdx < ringCount; rIdx++) {
          const radius = 8.5 + rIdx * 3.5;
          const alpha = (isDarkTheme ? 0.78 : 0.72) - rIdx * 0.16;
          ctx.beginPath();
          ctx.strokeStyle = `rgba(${baseRgb}, ${Math.max(0.28, alpha).toFixed(3)})`;
          ctx.lineWidth = rIdx === 0 ? 1.45 : 1.05;
          ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // 2. Optional Orphan Note Audit Highlight Rings
    if (settings.showOrphans && orphanIds.size > 0) {
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = isDarkTheme ? "rgba(251, 191, 36, 0.72)" : "rgba(217, 119, 6, 0.75)";
      for (const nodeId of orphanIds) {
        const pt = coords.get(nodeId);
        if (!pt || pt.x < -12 || pt.x > width + 12 || pt.y < -12 || pt.y > height + 12) continue;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 10.5, 0, Math.PI * 2);
        ctx.stroke();
      }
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
        ctx.setLineDash([3.5, 3]);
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
          ctx.setLineDash([2.5, 2.5]);
          ctx.strokeStyle = isDarkTheme ? "rgba(251, 191, 36, 0.92)" : "rgba(217, 119, 6, 0.92)";
          ctx.lineWidth = 2.0;
          ctx.arc(pt.x, pt.y, 14.5, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        } else if (snap.ghostExternalEdit) {
          ctx.save();
          ctx.beginPath();
          ctx.setLineDash([4, 3]);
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
          ctx.setLineDash([2, 3]);
          ctx.strokeStyle = isDarkTheme ? "rgba(192, 132, 252, 0.78)" : "rgba(126, 34, 206, 0.68)";
          ctx.lineWidth = 1.7;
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
        ctx.lineWidth = 2.0;
        ctx.setLineDash([5, 3]);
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
        ctx.setLineDash([5, 5]);
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = isDarkTheme ? "rgba(56, 189, 248, 0.62)" : "rgba(2, 132, 199, 0.62)";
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
        ctx.strokeStyle = isDarkTheme ? "rgba(56, 189, 248, 0.55)" : "rgba(2, 132, 199, 0.45)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(px, py, pw, ph, 9);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = isDarkTheme ? "#7dd3fc" : "#0369a1";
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
      let fade = isDimmed ? 0.14 : 1;
      if (beam.phase === "exiting") {
        fade *= Math.max(0, 1 - (perfNow - beam.exitedAt) / EXIT_MS);
      } else if (beam.phase === "growing") {
        fade *= easeOutCubic((perfNow - beam.startedAt) / GROW_MS);
      }
      if (fade <= 0.02) continue;

      const rgb = beam.isError || beam.isProtectedAlert ? "239, 68, 68" : hexToRgbString(beam.bot.color);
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
        ctx.lineWidth = isDarkTheme ? 4.6 : 2.6;
        ctx.stroke();

        // Crisp luminous pulse right on top of Obsidian's native straight link
        ctx.beginPath();
        ctx.moveTo(pB.x, pB.y);
        ctx.lineTo(pA.x, pA.y);
        ctx.strokeStyle = grad;
        ctx.lineWidth = isDarkTheme ? 2.15 : 1.65;
        ctx.stroke();

        // Tight breathing node dot at linked node B (zero wide halo spilling onto neighbors)
        const bPulse = 1 + Math.sin(perfNow * 0.0046 + ti * 1.1) * 0.14;
        ctx.beginPath();
        ctx.arc(pB.x, pB.y, 4.4 * bPulse, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${rgb}, ${(0.94 * fade).toFixed(3)})`;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(pB.x, pB.y, 1.8 * bPulse, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${(0.85 * fade).toFixed(3)})`;
        ctx.fill();

        // Traveling micro-photon gliding strictly along Obsidian's straight edge from B into A
        const t = ((perfNow * 0.00078) + ti * 0.29) % 1;
        const pt: ScreenPoint = { x: pB.x + dx * t, y: pB.y + dy * t };
        const beadHalo = ctx.createRadialGradient(pt.x, pt.y, 0.4, pt.x, pt.y, 5.5);
        beadHalo.addColorStop(0, `rgba(${rgb}, ${(0.85 * fade).toFixed(3)})`);
        beadHalo.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = beadHalo;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 5.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 1.8, 0, Math.PI * 2);
        ctx.fillStyle = isDarkTheme
          ? `rgba(255, 255, 255, ${(0.95 * fade).toFixed(3)})`
          : `rgba(${rgb}, ${(0.95 * fade).toFixed(3)})`;
        ctx.fill();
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
      const r = glow.isProtectedAlert ? 9.5 : 8;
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
      const radius = 6 + p * rip.maxRadius;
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
    const nodeRingMap = new Map<string, { color: string; rgb: string; isAlert: boolean; dim: boolean }[]>();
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
      const dimMult = isDimmed ? 0.14 : 1;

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
              color: beam.isProtectedAlert || beam.isError ? "#dc2626" : isWriteFlash ? "#059669" : beam.bot.color,
              rgb: beam.isProtectedAlert || beam.isError ? "220, 38, 38" : isWriteFlash ? "5, 150, 105" : beam.bot.accentRgb,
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

      // Deeper high-contrast palette in light theme; vivid luminous palette in dark theme
      const colorRgb = isAlertError
        ? (isDarkTheme ? "248, 113, 113" : "220, 38, 38")
        : isAlertWarn
          ? (isDarkTheme ? "251, 191, 36" : "217, 119, 6")
          : isWriting
            ? (isDarkTheme ? "52, 211, 153" : "5, 150, 105")
            : isThinking
              ? beam.bot.accentRgb
              : (isDarkTheme ? "103, 232, 249" : "2, 132, 199");
      const colorHex = isAlertError
        ? (isDarkTheme ? "#f87171" : "#dc2626")
        : isAlertWarn
          ? (isDarkTheme ? "#fbbf24" : "#d97706")
          : isWriting
            ? (isDarkTheme ? "#34d399" : "#059669")
            : isThinking
              ? beam.bot.color
              : (isDarkTheme ? "#67e8f9" : "#0284c7");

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
    const casingStroke = isDarkTheme ? "rgba(15, 23, 42, 0.84)" : "rgba(214, 224, 235, 0.9)";

    for (let ri = routed.length - 1; ri >= 0; ri--) {
      const rb = routed[ri];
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
      beamGrad.addColorStop(0, `rgba(${colorRgb}, ${((isDarkTheme ? 0.72 : 0.38) * effAlpha).toFixed(3)})`);
      beamGrad.addColorStop(0.5, `rgba(${colorRgb}, ${((isDarkTheme ? 0.88 : 0.52) * effAlpha).toFixed(3)})`);
      beamGrad.addColorStop(1, `rgba(${colorRgb}, ${((isDarkTheme ? 0.98 : 0.56) * effAlpha).toFixed(3)})`);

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
          ? (isAlertError || isAlertWarn ? 4.8 : isWriting ? 4.4 : 4.0)
          : (isAlertError || isAlertWarn ? 3.8 : isWriting ? 3.6 : 3.2);
        ctx.stroke();
      }

      if (isThinking) {
        const thinkBreath = 0.85 + 0.15 * Math.sin(perfNow * 0.0038);
        ctx.setLineDash([8, 6]);
        ctx.lineDashOffset = -(perfNow * 0.026);
        if (isDarkTheme) {
          ctx.strokeStyle = `rgba(${colorRgb}, ${(0.28 * effAlpha * thinkBreath).toFixed(3)})`;
          ctx.lineWidth = 4.4;
          ctx.stroke();
        }
        ctx.strokeStyle = `rgba(${colorRgb}, ${((isDarkTheme ? 0.88 : 0.56) * effAlpha * thinkBreath).toFixed(3)})`;
        ctx.lineWidth = isDarkTheme ? 1.95 : 1.35;
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        ctx.strokeStyle = `rgba(${colorRgb}, ${((isDarkTheme ? 0.28 : 0.075) * effAlpha).toFixed(3)})`;
        ctx.lineWidth = isDarkTheme
          ? (isAlertError || isAlertWarn ? 5.8 : isWriting ? 5.2 : 4.6)
          : (isAlertError || isAlertWarn ? 3.4 : isWriting ? 3.2 : 2.8);
        ctx.stroke();

        if (isAlertWarn) {
          ctx.setLineDash([8, 6]);
          ctx.lineDashOffset = -(perfNow * 0.018);
        }
        ctx.strokeStyle = beamGrad;
        ctx.lineWidth = isDarkTheme
          ? (isAlertError || isAlertWarn ? 2.35 : isWriting ? 2.15 : 1.9)
          : (isAlertError || isAlertWarn ? 1.55 : isWriting ? 1.35 : 1.15);
        ctx.stroke();

        if (isDarkTheme) {
          ctx.strokeStyle = `rgba(240, 249, 255, ${(0.40 * effAlpha).toFixed(3)})`;
          ctx.lineWidth = 0.85;
          ctx.stroke();
        }
        if (isAlertWarn) {
          ctx.setLineDash([]);
        }
      }

      // Traveling semantic photon beads (direction respects read: node->Bot vs write: Bot->node)
      if (progress > 0.45 && effAlpha > 0.12) {
        const speed = isAlertError || isAlertWarn
          ? 0.00062
          : isThinking
            ? 0.00042
            : isWriting
              ? 0.00112
              : 0.00092;
        const beadOffsets = isAlertError || isAlertWarn
          ? [0, -0.18]
          : isWriting
            ? [0, -0.11]
            : isThinking
              ? [0, -0.35]
              : [0];
        beadOffsets.forEach((off, bIdx) => {
          const rawT = (perfNow * speed + beam.targetIdx * 0.31 + off) % 1;
          const frac = (rawT < 0 ? rawT + 1 : rawT) * progress;
          const beadT = flowsFromNode ? 1 - frac : frac;
          const bead = cubicPoint(p0, p1, p2, p3, beadT);
          const beadRgb = isWriting && bIdx === 1 ? "217, 119, 6" : colorRgb;
          const beadR = bIdx === 1 ? 2.4 : 3.4;
          const bHalo = ctx.createRadialGradient(bead.x, bead.y, 0.5, bead.x, bead.y, bIdx === 1 ? 5.5 : 7.5);
          bHalo.addColorStop(0, `rgba(${beadRgb}, ${((isDarkTheme ? 0.88 : 0.78) * effAlpha).toFixed(3)})`);
          bHalo.addColorStop(1, `rgba(${beadRgb}, 0)`);
          ctx.fillStyle = bHalo;
          ctx.beginPath();
          ctx.arc(bead.x, bead.y, bIdx === 1 ? 5.5 : 7.5, 0, Math.PI * 2);
          ctx.fill();

          ctx.beginPath();
          ctx.fillStyle = isDarkTheme
            ? `rgba(255, 255, 255, ${(0.96 * effAlpha).toFixed(3)})`
            : `rgba(${beadRgb}, ${(0.98 * effAlpha).toFixed(3)})`;
          ctx.arc(bead.x, bead.y, beadR, 0, Math.PI * 2);
          ctx.fill();
        });
      }
      ctx.restore();

      const rings = nodeRingMap.get(beam.nodeId) || [];
      rings.unshift({ color: colorHex, rgb: colorRgb, isAlert: beam.isProtectedAlert, dim: isDimmed });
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
      const coreR = (7.6 + breathe * 1.8) * bounceScale;
      const coreAlpha = primary.dim ? 0.25 : 1.0;

      ctx.save();
      // Crisp high-contrast cutout border separating the active node sharply from the dimmed background
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, coreR + 2.2, 0, Math.PI * 2);
      ctx.fillStyle = isDarkTheme
        ? `rgba(15, 23, 42, ${(primary.dim ? 0.25 : 0.96).toFixed(3)})`
        : `rgba(255, 255, 255, ${(primary.dim ? 0.3 : 0.98).toFixed(3)})`;
      ctx.fill();

      // Living high-saturation connected node core
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, coreR, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${primary.rgb}, ${coreAlpha.toFixed(3)})`;
      ctx.fill();

      // Bright breathing inner core spark
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, coreR * (0.38 + breathe * 0.1), 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 255, 255, ${((primary.dim ? 0.18 : 0.82) + breathe * 0.16).toFixed(3)})`;
      ctx.fill();

      // Tight, bold concentric ring (auto dual-color split ring when 2+ Bots collide on same node)
      const nodeSnap = input.getNodeTelemetry ? input.getNodeTelemetry(nodeId) : null;
      if (rings.length >= 2) {
        const ringPulse = 1 + Math.sin(perfNow * 0.0044) * 0.09;
        const rad = (coreR + 3.6) * ringPulse;
        const segCount = Math.min(rings.length, 3);
        const seg = (Math.PI * 2) / segCount;
        const cutoutGap = 0.16; // Crisp 2px visual notch separating colliding Bot colors
        ctx.beginPath();
        ctx.strokeStyle = isDarkTheme ? "rgba(15, 23, 42, 0.94)" : "rgba(255, 255, 255, 0.96)";
        ctx.lineWidth = 3.2;
        ctx.arc(pt.x, pt.y, rad, 0, Math.PI * 2);
        ctx.stroke();
        rings.slice(0, segCount).forEach((ring, idx) => {
          ctx.beginPath();
          ctx.strokeStyle = `rgba(${ring.rgb}, ${(ring.dim ? 0.18 : 0.68).toFixed(3)})`;
          ctx.lineWidth = 1.7;
          ctx.arc(
            pt.x,
            pt.y,
            rad,
            -Math.PI * 0.5 + idx * seg + cutoutGap * 0.5,
            -Math.PI * 0.5 + (idx + 1) * seg - cutoutGap * 0.5
          );
          ctx.stroke();
        });
        if (nodeSnap?.concurrentConflict) {
          ctx.beginPath();
          ctx.fillStyle = "#dc2626";
          ctx.arc(pt.x + rad * 0.78, pt.y - rad * 0.78, 3.6, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        rings.forEach((ring, idx) => {
          const ringPulse = 1 + Math.sin(perfNow * 0.0044 + idx * 0.9) * 0.09;
          const rad = (coreR + 3.4 + idx * 3.8) * ringPulse;
          ctx.beginPath();
          ctx.strokeStyle = `rgba(${ring.rgb}, ${(ring.dim ? 0.16 : 0.58 + breathe * 0.14).toFixed(3)})`;
          ctx.lineWidth = ring.isAlert ? 1.8 : 1.5;
          ctx.arc(pt.x, pt.y, rad, 0, Math.PI * 2);
          ctx.stroke();
        });
      }
      ctx.restore();
    }

    // 8. Render Inter-Agent Handoff as Precision 45° PCB Circuit Traces (with Via Pads & Signal Pulses)
    // Nested interval lane coloring (short span -> inner lane, long span -> outer lane) + per-avatar port fan-out
    const pcbPlan = new Map<HandoffArc, { lane: number; busX: number; fromDy: number; toDy: number }>();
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
      const edgeInputs = live.map((e) => ({
        id: e.id,
        fromBotId: e.arc.fromBotId,
        toBotId: e.arc.toBotId,
        y1: e.from.y,
        y2: e.to.y,
      }));
      const lanes = assignNestedPcbLanes(edgeInputs);
      const slots = assignPortSlotOffsets(edgeInputs);
      let laneCount = 1;
      for (const l of lanes.values()) laneCount = Math.max(laneCount, l + 1);
      for (const e of live) {
        const lane = lanes.get(e.id) ?? 0;
        const outerPortX = isLeftDockPlan ? Math.min(e.from.x, e.to.x) : Math.max(e.from.x, e.to.x);
        pcbPlan.set(e.arc, {
          lane,
          busX: computePcbLaneBusX(outerPortX, lane, laneCount, isLeftDockPlan, width),
          fromDy: slots.get(e.id + "|from") ?? 0,
          toDy: slots.get(e.id + "|to") ?? 0,
        });
      }
    }
    for (let i = this.handoffArcs.length - 1; i >= 0; i--) {
      const arc = this.handoffArcs[i];
      const elapsed = perfNow - arc.startedAt;
      if (elapsed >= arc.durationMs) {
        this.handoffArcs.splice(i, 1);
        continue;
      }
      const pFrom = input.getBotHandoffAnchorPoint(arc.fromBotId);
      const pTo = input.getBotHandoffAnchorPoint(arc.toBotId);
      if (!pFrom || !pTo) continue;

      const p = elapsed / arc.durationMs;
      const arcDim =
        repairModeOpen || (spotlightBotId && arc.fromBotId !== spotlightBotId && arc.toBotId !== spotlightBotId)
          ? 0.14
          : 1;
      const alpha = Math.sin(p * Math.PI) * 0.92 * arcDim;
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

      const samplePoly = (distAlong: number): { x: number; y: number } => {
        const clamped = Math.max(0, Math.min(totalLen, distAlong));
        let acc = 0;
        for (let sIdx = 0; sIdx < segLens.length; sIdx++) {
          const l = segLens[sIdx];
          if (acc + l >= clamped || sIdx === segLens.length - 1) {
            const frac = l > 0.001 ? (clamped - acc) / l : 0;
            return {
              x: pts[sIdx].x + (pts[sIdx + 1].x - pts[sIdx].x) * frac,
              y: pts[sIdx].y + (pts[sIdx + 1].y - pts[sIdx].y) * frac,
            };
          }
          acc += l;
        }
        return pts[pts.length - 1];
      };

      ctx.save();
      ctx.setLineDash([]);
      ctx.lineCap = "round";
      ctx.lineJoin = "miter";

      // 1) Soft translucent copper glow rail (zero shadowBlur for 60fps perf)
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k].x, pts[k].y);
      ctx.strokeStyle = `rgba(${arc.rgb}, ${(alpha * 0.22).toFixed(3)})`;
      ctx.lineWidth = 3.2;
      ctx.stroke();

      // 2) Razor-sharp solid PCB circuit trace
      ctx.strokeStyle = `rgba(${arc.rgb}, ${(alpha * 0.86).toFixed(3)})`;
      ctx.lineWidth = 1.35;
      ctx.stroke();

      // 3) High-speed luminous electric signal packet racing along the 45° circuit trace
      if (totalLen > 4) {
        const pulseProg = (p * 1.45) % 1;
        const headD = pulseProg * totalLen;
        const tailD = Math.max(0, headD - Math.min(18, totalLen * 0.28));
        const pTail = samplePoly(tailD);
        const pHead = samplePoly(headD);
        const steps = 6;
        ctx.beginPath();
        ctx.moveTo(pTail.x, pTail.y);
        for (let st = 1; st <= steps; st++) {
          const pt = samplePoly(tailD + ((headD - tailD) * st) / steps);
          ctx.lineTo(pt.x, pt.y);
        }
        const isEmerald = /059669|10b981|047857|34d399/i.test(arc.color);
        const coreRgb = input.isDarkTheme ? "255, 255, 255" : isEmerald ? "4, 120, 87" : "3, 105, 161";
        ctx.strokeStyle = `rgba(${coreRgb}, ${(alpha * 0.95).toFixed(3)})`;
        ctx.lineWidth = 2.0;
        ctx.stroke();

        // Bright leading spark dot (white in dark theme, deep crisp cyan/emerald in light theme)
        ctx.beginPath();
        ctx.arc(pHead.x, pHead.y, 2.1, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${coreRgb}, ${alpha.toFixed(3)})`;
        ctx.fill();
      }

      // 4) Micro corner via dots at the two 45° bus junctions
      ctx.fillStyle = `rgba(${arc.rgb}, ${(alpha * 0.9).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(pts[2].x, pts[2].y, 1.45, 0, Math.PI * 2);
      ctx.arc(pts[3].x, pts[3].y, 1.45, 0, Math.PI * 2);
      ctx.fill();

      // 5) Hollow PCB via-ring pads at both Bot ports (outer ring + dark drill hole)
      const holeFill = input.isDarkTheme ? "#0f172a" : "#e2e8f0";
      for (const endPt of [pFrom, pTo]) {
        ctx.beginPath();
        ctx.arc(endPt.x, endPt.y, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = holeFill;
        ctx.fill();
        ctx.strokeStyle = `rgba(${arc.rgb}, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 1.45;
        ctx.stroke();
      }

      // 6) Crisp arrival flash ring at destination pad near pulse completion
      if (p > 0.65) {
        const rf = Math.min(1, (p - 0.65) / 0.35);
        ctx.beginPath();
        ctx.arc(pTo.x, pTo.y, 3.5 + rf * 5.5, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${arc.rgb}, ${((1 - rf) * alpha * 0.85).toFixed(3)})`;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      ctx.restore();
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
    let px = target.x - pw * 0.5;
    let py = target.y - 28;

    for (let tries = 0; tries < 5; tries++) {
      const collides = placed.some(
        (b) => !(px + pw < b.x1 - 4 || px > b.x2 + 4 || py + ph < b.y1 - 3 || py > b.y2 + 3)
      );
      if (!collides) break;
      py -= 23;
    }

    ctx.fillStyle = isDarkTheme ? "rgba(15, 23, 42, 0.9)" : "rgba(255, 255, 255, 0.96)";
    ctx.strokeStyle = snap?.concurrentConflict || snap?.hasSecretRisk
      ? "rgba(220, 38, 38, 0.85)"
      : isDarkTheme
        ? "rgba(148, 163, 184, 0.45)"
        : "rgba(51, 65, 85, 0.44)";
    ctx.lineWidth = snap?.concurrentConflict || snap?.hasSecretRisk ? 1.5 : 1;
    ctx.beginPath();
    ctx.roundRect(px, py, pw, ph, 10);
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

import { kernel, floats } from "./pulseKernel";
import { drawContactLight, drawVessel, vesselCurve, vesselWidth, vesselExtendEase, vesselRetractRemain, vesselRetractAlpha, VESSEL_EXTEND_MS, VESSEL_RETRACT_MS } from "./livingVessel";
import {
  AgentActivityState,
  AgentProfile,
  BeamDirection,
  BotSession,
  ConstellationSettings,
  MissingLinkCandidate,
  basenameOf,
} from "./types";
import { ScreenPoint } from "./graphLayout";
import { allocateInnermostPcbLane, allocatePortSlot, computeFixedPcbLaneBusX, computePcbTraceGeometry, liftDarkTraceRgb, pcbTransferFrame } from "./jellyfishPhysics";
import { NodeTelemetrySnapshot } from "./nodeTelemetry";
import { BeamBudget, MAX_ANIMATED_BEAMS, rgbOf, v25Palette } from "./v25Model";

const GROW_MS = 280;
const EXIT_MS = 380;
const RIPPLE_MS = 380;
const HANDOFF_MS = 2600;

interface RenderedLink {
  botId: string;
  nodeId: string;
  isContext: boolean;
  arcX: number;
  arcY: number;
  state: AgentActivityState;
  direction: BeamDirection;
  isError: boolean;
  isStalled: boolean;
  isProtectedAlert: boolean;
  isTest: boolean;
}

interface BeamState extends RenderedLink {
  key: string;
  bot: AgentProfile;
  routeBend?: number;
  lastRouteAt?: number;
  curve?: Float64Array;
  phase: "growing" | "active" | "exiting";
  startedAt: number;
  exitedAt: number;
  rippled: boolean;
  targetIdx: number;
  tributaryNodeIds: string[];
  roles: Map<string, number>;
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
  demo?: boolean;
  heatMap: Map<string, number>;
  orphanIds: Set<string>;
  missingLinks: MissingLinkCandidate[];
  missingNodes?: Map<string, number>;
  nodeRadii?: Map<string, number>;
  reducedMotion?: boolean;
  resolveTargetNodeIds: (session: BotSession, coords: Map<string, ScreenPoint>) => string[];
  getBotAnchorPoint: (botId: string) => ScreenPoint | null;
  getBotHandoffAnchorPoint: (botId: string) => ScreenPoint | null;
  getOneHopNeighbors: (nodePath: string) => string[];
  hasNativeLink?: (a: string, b: string) => boolean;
  getNodeTelemetry?: (nodeId: string) => NodeTelemetrySnapshot | null;
  humanFocusNodeId?: string | null;
  graphScale?: number;
  conflictLabel?: string;
  codexScreenPt?: ScreenPoint | null;
  codexEyeR?: number;
  codexWriteNodeIds?: string[];
  codexVesselNodeIds?: string[];
  beamBudget?: BeamBudget;
}

const BEAM_STRIDE = 106; // row layout in rust/src/beam.rs
function easeOutCubic(t: number) { return kernel().ease_out(t); }

export class BeamRenderer {
  private beamStates = new Map<string, BeamState>();
  private smoothAnchors = new Map<string, ScreenPoint & { at: number; pulse: number; breath: number }>();
  private renderedLinks: RenderedLink[] = [];

  /** Borrowed until the next render. Excludes closing lines and radar-only targets. */
  public getRenderedLinks(): readonly RenderedLink[] { return this.renderedLinks; }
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
    this.renderedLinks = this.renderedLinks.filter(link => !link.isTest);
    for (const [k, b] of this.beamStates) {
      if (b.isTest) this.beamStates.delete(k);
    }
    this.ripples = this.ripples.filter((r) => !r.isTest);
    for (const [k, a] of this.afterglows) {
      if (a.isTest) this.afterglows.delete(k);
    }
    this.handoffArcs = this.handoffArcs.filter((h) => !h.isTest);
  }

  public getActiveLinkedNodeIds(spotlightBotId: string | null): Set<string> {
    const out = new Set<string>();
    for (const beam of this.beamStates.values()) {
      if (beam.phase === "exiting") continue;
      if (spotlightBotId && beam.botId !== spotlightBotId) continue;
      out.add(beam.nodeId);
      for (const id of beam.tributaryNodeIds) out.add(id);
    }
    return out;
  }

  public clearAll(): void {
    this.beamStates.clear();
    this.renderedLinks.length = 0;
    this.ripples = [];
    this.afterglows.clear();
    this.handoffArcs = [];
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
    this.clickableRadars = [];
    this.clickableMissingLinks = [];

    this.renderedLinks.length = 0;
    for (const [id, expiry] of this.nodeBounceUntil) if (perfNow >= expiry) this.nodeBounceUntil.delete(id);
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
    const neighbors = (id: string) => {
      let found = neighborCache.get(id);
      if (!found) {
        found = new Set(input.getOneHopNeighbors(id));
        neighborCache.set(id, found);
      }
      return found;
    };
    const hasNativeObsidianLink = input.hasNativeLink ?? ((a: string, b: string) => neighbors(a).has(b) || neighbors(b).has(a));
    // Keep an existing root when a packet merely permutes the same notes.
    // Never retain a removed target, or infer a target from screen proximity.
    const existingRoots = new Map<string, string[]>();
    for (const beam of this.beamStates.values()) {
      if (beam.phase === "exiting") continue;
      let roots = existingRoots.get(beam.botId);
      if (!roots) existingRoots.set(beam.botId, roots = []);
      roots.push(beam.nodeId);
    }

    for (const session of sessions.values()) {
      const roles = new Map<string, number>();
      const reads = new Set(session.readTargets), writes = new Set(session.writeTargets);
      const addTarget = (id: string, context: boolean) => {
        if (!id || !coords.has(id) || roles.has(id)) return;
        roles.set(id, kernel().beam_role(+writes.has(id), +reads.has(id), +context, +(session.direction === "write")));
      };
      for (const id of input.resolveTargetNodeIds(session, coords)) addTarget(id, false);
      for (const id of session.contextPaths ?? []) addTarget(id, true);
      if (!roles.size) continue;
      const allTouched = [...new Set([
        ...(existingRoots.get(session.bot.id) || []).filter(id => roles.has(id)), ...roles.keys(),
      ])];

      const directNodes: string[] = [allTouched[0]];
      const nativeLinkedMap = new Map<string, string[]>();
      nativeLinkedMap.set(allTouched[0], []);

      for (let i = 1; i < allTouched.length; i++) {
        const cand = allTouched[i];
        let parentDirect: string | null = null;
        for (const dn of directNodes) {
          if (!input.demo && !session.isTest && hasNativeObsidianLink(dn, cand)) {
            parentDirect = dn;
            break;
          }
        }
        if (parentDirect) {
          const list = nativeLinkedMap.get(parentDirect)!;
          list.push(cand);
        } else {
          // No Obsidian link exists -> avatar splits out its own direct beam to this node
          directNodes.push(cand);
          nativeLinkedMap.set(cand, []);
        }
      }

      for (let dIdx = 0; dIdx < directNodes.length; dIdx++) {
        const primaryNodeId = directNodes[dIdx];
        const tributaryNodeIds = nativeLinkedMap.get(primaryNodeId) ?? [];
        const role = roles.get(primaryNodeId);
        const direction = role === 1 ? "write" : "read";
        const key = `${session.bot.id}::${primaryNodeId}`;
        desiredKeys.add(key);
        const existing = this.beamStates.get(key);
        if (existing) {
          existing.bot = session.bot;
          existing.state = session.state;
          if (role !== 2) existing.direction = direction;
          existing.isContext = role === 2;
          existing.roles = roles;
          existing.isError = session.isError;
          existing.isStalled = session.isStalled;
          existing.isProtectedAlert = session.isProtectedAlert;
          existing.isTest = session.isTest;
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
            arcX: 0, arcY: 0,
            state: session.state,
            direction,
            isContext: role === 2,
            roles,
            isError: session.isError,
            isStalled: session.isStalled,
            isProtectedAlert: session.isProtectedAlert,
            isTest: session.isTest,
            phase: "growing",
            startedAt: perfNow,
            exitedAt: 0,
            rippled: false,
            targetIdx: dIdx,
            tributaryNodeIds,
          });
        }
      }
    }

    for (const [key, beam] of this.beamStates) {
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

    // 4.8 Tributary Flow Curves: Called/Referenced nodes (B, C, D) -> Primary Node (A)
    for (const beam of this.beamStates.values()) {
      const pA = coords.get(beam.nodeId);
      if (input.demo || beam.isTest || !pA || beam.tributaryNodeIds.length === 0) continue;
      const isDimmed = Boolean(repairModeOpen) || (spotlightBotId !== null && spotlightBotId !== beam.botId);
      let fade = isDimmed ? 0.32 : 1;
      if (beam.phase === "exiting") {
        fade *= Math.max(0, 1 - (perfNow - beam.exitedAt) / EXIT_MS);
      } else if (beam.phase === "growing") {
        fade *= easeOutCubic((perfNow - beam.startedAt) / GROW_MS);
      }
      if (fade <= 0.02) continue;

      for (const nodeId of beam.tributaryNodeIds) {
        const pB = coords.get(nodeId);
        if (!pB || (beam.phase === "exiting" && !hasNativeObsidianLink(beam.nodeId, nodeId))) continue;
        const dx = pA.x - pB.x;
        const dy = pA.y - pB.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 6) continue;
        const role = beam.roles.get(nodeId);
        const rgb = rgbOf(beam.isError || beam.isProtectedAlert ? P25.err : role === 1 ? P25.write : P25.read);
        if (beam.phase !== "exiting" && pB.x >= 8 && pB.x <= width - 8 && pB.y >= 8 && pB.y <= height - 8) {
          this.renderedLinks.push({
            arcX: (pA.x + pB.x) / 2, arcY: (pA.y + pB.y) / 2,
            nodeId, botId: beam.botId, state: beam.state, direction: role === 1 ? "write" : "read", isContext: role === 2,
            isError: beam.isError, isProtectedAlert: beam.isProtectedAlert, isStalled: beam.isStalled, isTest: beam.isTest,
          });
        }

        // Highlight directly along Obsidian's OWN native straight graph edge (zero invented curves)
        const grad = role === 1 ? ctx.createLinearGradient(pA.x, pA.y, pB.x, pB.y) : ctx.createLinearGradient(pB.x, pB.y, pA.x, pA.y);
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
        ctx.arc(pB.x, pB.y, bodyR(nodeId) + 2.5, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${rgb}, ${(0.8 * fade).toFixed(3)})`;
        ctx.lineWidth = 1.3;
        ctx.stroke();
        ctx.restore();
      }


    }

    // 5. Do not spend a canvas state pair per historical node. Preserve
    // draw order and alpha for overlapping rings and retain offscreen TTLs.
    let paintingGlows = false;
    for (const [nodeId, glow] of this.afterglows) {
      if (nowMs >= glow.expiresAt) {
        this.afterglows.delete(nodeId);
        continue;
      }
      const pt = coords.get(nodeId);
      if (!pt) continue;
      const r = bodyR(nodeId) + (glow.isProtectedAlert ? 4 : 3), extent = r + 2;
      if (pt.x < -extent || pt.y < -extent || pt.x > width + extent || pt.y > height + extent) continue;
      if (!paintingGlows) {
        ctx.save();
        ctx.lineWidth = 1.5;
        paintingGlows = true;
      }
      const remain = Math.max(0, (glow.expiresAt - nowMs) / Math.max(1, glow.expiresAt - glow.startedAt));
      const alpha = remain * (isDarkTheme ? 0.62 : 0.54);
      ctx.beginPath();
      ctx.strokeStyle = `rgba(${glow.rgb}, ${alpha.toFixed(3)})`;
      ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (paintingGlows) ctx.restore();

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
      drawContactLight(ctx, pt, bodyR(rip.nodeId), elapsed, rip.color, isDarkTheme ? 1 : 0.75, input.reducedMotion);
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
      breath: number;
      p3: ScreenPoint;
    }

    const routed: RoutedBeam[] = [];

    // Exactly one DOM sample and one integration step per Bot and frame,
    // independent of the number of its live, offscreen or fading links.
    const previousAnchors = this.smoothAnchors;
    this.smoothAnchors = new Map();
    for (const beam of this.beamStates.values()) {
      let anchor = this.smoothAnchors.get(beam.botId);
      if (!anchor) {
        const rawAnchor = input.getBotAnchorPoint(beam.botId);
        if (!rawAnchor) continue;
        const prev = previousAnchors.get(beam.botId);
        const smooth = floats(4);
        kernel().anchor(prev?.x ?? 0, prev?.y ?? 0, rawAnchor.x, rawAnchor.y, +!!prev, perfNow, perfNow - (prev?.at ?? perfNow));
        anchor = { x: smooth[0], y: smooth[1], at: perfNow, pulse: smooth[2], breath: smooth[3] };
        this.smoothAnchors.set(beam.botId, anchor);
      }
      const { pulse, breath } = anchor;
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
          if (!beam.rippled && !beam.isContext) {
            beam.rippled = true;
            this.nodeBounceUntil.set(beam.nodeId, perfNow + 220);
            const isWriteFlash = beam.direction === "write";
            const color = beam.isProtectedAlert || beam.isError ? P25.err
              : beam.state === "waiting" || beam.isStalled ? P25.warn : isWriteFlash ? P25.write : P25.read;
            this.ripples.push({
              nodeId: beam.nodeId,
              color,
              rgb: rgbOf(color),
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
      const isWriting = !beam.isContext && !isAlertError && !isAlertWarn && !isThinking && beam.direction === "write";

      const alertPulse = isAlertError || isAlertWarn ? pulse : 1;
      const effAlpha = alpha * dimMult * alertPulse * (beam.isContext && !isAlertError && !isAlertWarn ? 0.68 : 1);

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
        p0: anchor, p3: target, breath,
      });
    }

    // Preserve insertion order within an avatar. Moving targets no longer
    // steal each other's lane, photon phase or last animation slot.
    routed.sort((a, b) => a.anchor.y - b.anchor.y || a.beam.botId.localeCompare(b.beam.botId));

    // Route, repel and sample all beams in a single call.
    const eye = input.codexScreenPt;
    const vessels = input.codexVesselNodeIds;
    const tail = routed.length * BEAM_STRIDE;
    const geometry = floats(tail + (vessels?.length ?? 0) * 2);
    let tips = 0;
    if (eye && vessels && routed.length) {
      for (const id of vessels) {
        const tip = coords.get(id);
        if (!tip) continue;
        geometry[tail + tips * 2] = tip.x;
        geometry[tail + tips * 2 + 1] = tip.y;
        tips++;
      }
    }
    for (let i = 0; i < routed.length; i++) {
      const row = routed[i], k = i * BEAM_STRIDE;
      geometry[k] = row.anchor.x; geometry[k + 1] = row.anchor.y;
      geometry[k + 6] = row.target.x; geometry[k + 7] = row.target.y;
      geometry[k + 8] = row.progress; geometry[k + 9] = +row.flowsFromNode;
      geometry[k + 10] = row.beam.targetIdx;
      geometry[k + 11] = row.isAlertError || row.isAlertWarn ? 1 : row.isThinking ? 2 : row.isWriting ? 3 : 0;
      geometry[k + 12] = +!!row.beam.curve;
      const body = input.nodeRadii?.get(row.beam.nodeId);
      geometry[k + 13] = body == null ? 0 : -(body + 1.5);
      if (row.beam.curve) geometry.set(row.beam.curve, k + 14);
      geometry[k + 104] = row.beam.routeBend ?? NaN;
      geometry[k + 105] = perfNow - (row.beam.lastRouteAt ?? perfNow);
    }
    kernel().beam_paths(routed.length, perfNow, eye?.x ?? 0, eye?.y ?? 0, eye ? input.codexEyeR ?? 14 : 0, tips);

    // Step 4: Draw Routed Beams bottom-to-top by avatar rank so higher-ranked (topmost) avatars ALWAYS layer above lower ones
    const casingStroke = isDarkTheme ? "rgba(9, 15, 24, 0.86)" : "rgba(214, 224, 235, 0.9)";

    const animated = new Set<RoutedBeam>();
    // Reserve motion for the eye, without ever dropping connected targets
    // when the shared animated-beam budget runs out.
    const botLimit = MAX_ANIMATED_BEAMS - Math.min(2, tips);
    for (const rb of routed) {
      if (rb.beam.phase === "exiting" || rb.isDimmed || rb.beam.isContext) continue;
      if (budget.count() >= botLimit) break;
      if (budget.take()) animated.add(rb);
    }
    for (let ri = routed.length - 1; ri >= 0; ri--) {
      const rb = routed[ri];
      const offset = ri * BEAM_STRIDE;
      (rb.beam.curve ??= new Float64Array(8)).set(geometry.subarray(offset, offset + 8));
      rb.beam.routeBend = geometry[offset + 104];
      rb.beam.lastRouteAt = perfNow;
      // Keep the eye readable even when both actors share a destination.
      // Do not dim safety warnings or a deliberately spotlighted Bot.
      if (tips && !rb.isAlertError && !rb.isAlertWarn && rb.beam.botId !== spotlightBotId) {
        rb.effAlpha *= vessels?.includes(rb.beam.nodeId) ? 0.52 : 0.72;
      }
      const isAnimated = animated.has(rb);
      if (!isAnimated && !rb.beam.isContext && rb.beam.phase !== "exiting" && !rb.isDimmed &&
          !rb.isAlertError && !rb.isAlertWarn) rb.effAlpha *= 0.55;
      const {
        beam,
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
        breath,
        p3,
      } = rb;

      ctx.save();
      ctx.lineCap = "round";
      const k = ri * BEAM_STRIDE, steps = geometry[k + 12];

      const beamGrad = flowsFromNode
        ? ctx.createLinearGradient(p3.x, p3.y, p0.x, p0.y)
        : ctx.createLinearGradient(p0.x, p0.y, p3.x, p3.y);
      beamGrad.addColorStop(0, `rgba(${colorRgb}, ${((isDarkTheme ? 0.88 : 0.76) * effAlpha).toFixed(3)})`);
      beamGrad.addColorStop(0.5, `rgba(${colorRgb}, ${((isDarkTheme ? 0.95 : 0.91) * effAlpha).toFixed(3)})`);
      beamGrad.addColorStop(1, `rgba(${colorRgb}, ${((isDarkTheme ? 1.0 : 0.95) * effAlpha).toFixed(3)})`);

      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const j = k + 14 + 2 * i;
        if (!i) ctx.moveTo(geometry[j], geometry[j + 1]);
        else ctx.lineTo(geometry[j], geometry[j + 1]);
      }

      // Overpass bridge casing so crossing beams read as clean layered tracks instead of tangled color blobs
      if (effAlpha > 0.25) {
        ctx.strokeStyle = casingStroke;
        ctx.lineWidth = isDarkTheme
          ? (isAlertError || isAlertWarn ? 2.6 : isWriting ? 2.4 : 2.2)
          : (isAlertError || isAlertWarn ? 2.2 : isWriting ? 2.1 : 1.9);
        ctx.stroke();
      }

      // Keep the read/write distinction and direction of travel on the same curve.
      const beamBreath = isThinking ? breath : 1;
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
        for (let bIdx = 0; bIdx < geometry[k + 13]; bIdx++) {
          const j = k + 80 + bIdx * 8;
          const bead = { x: geometry[j], y: geometry[j + 1] };
          const beadRgb = colorRgb;

          // Short fading comet tail along bezier path
          for (let ti = 3; ti >= 1; ti--) {
            const pos = j + 2 * ti;
            const tAlpha = (0.42 - ti * 0.11) * effAlpha;
            ctx.beginPath();
            ctx.fillStyle = `rgba(${beadRgb}, ${Math.max(0, tAlpha).toFixed(3)})`;
            ctx.arc(geometry[pos], geometry[pos + 1], Math.max(0.5, 1.3 - ti * 0.25), 0, Math.PI * 2);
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
        }
      }
      ctx.restore();

      if (beam.phase !== "exiting" && progress > 0.005) {
        const midpoint = k + 14 + 2 * (steps >> 1);
        beam.arcX = geometry[midpoint];
        beam.arcY = geometry[midpoint + 1];
        this.renderedLinks.push(beam);
      }
      const rings = nodeRingMap.get(beam.nodeId) || [];
      rings.unshift({ color: colorHex, rgb: colorRgb, isAlert: beam.isProtectedAlert, dim: isDimmed, botName: beam.bot.name || beam.botId, anchor: rb.anchor });
      nodeRingMap.set(beam.nodeId, rings);
    }

    // Draw ONLY the exact connected nodes: vibrant living breathing core + tight crisp ring (zero wide halo)
    for (const [nodeId, rings] of nodeRingMap.entries()) {
      const pt = coords.get(nodeId);
      if (!pt || rings.length === 0) continue;
      const primary = rings[0];
      const bounceEnd = this.nodeBounceUntil.get(nodeId) || 0;
      const bounceLeft = Math.max(0, bounceEnd - perfNow);
      const bounceScale = bounceLeft > 0 ? 1 + 0.18 * Math.sin((1 - bounceLeft / 220) * Math.PI) : 1;
      const coreR = (bodyR(nodeId) + 1) * bounceScale;

      ctx.save();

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
        // The shared endpoint layer owns the action. A faint, single outer
        // ring preserves the avatar colour and the existing arrival bounce.
        const ring2R = (coreR + 8.5) * ringPulse;
        ctx.beginPath();
        ctx.strokeStyle = `rgba(${primary.rgb}, ${(primary.dim ? 0.09 : 0.38).toFixed(3)})`;
        ctx.lineWidth = 1.0;
        ctx.arc(pt.x, pt.y, ring2R, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Only Obsidian sprites show note-to-note edges in demo mode. Keep
    // direct Bot-to-note routes, including when two notes happen to link.
    if (input.demo) {
      this.writeZapPulses.length = 0;
    } else {
      const currentWriteKeys = new Set<string>();
      const botZapRgb = isDarkTheme ? "92, 255, 226" : "5, 150, 105";
      const eyeZapRgb = isDarkTheme ? "255, 107, 139" : "225, 29, 72";

      for (const link of this.renderedLinks) {
        if (!link.isTest && !link.isContext && link.direction === "write" && !link.isError &&
            !link.isStalled && !link.isProtectedAlert && !["thinking", "coding", "waiting", "error"].includes(link.state)) {
          const key = `bot:${link.botId}:${link.nodeId}`;
          currentWriteKeys.add(key);
          if (!this.activeWriteSourceKeys.has(key)) {
            this.writeZapPulses.push({
              originId: link.nodeId,
              rgb: botZapRgb,
              startedAt: perfNow,
              seed: (Math.floor(perfNow) ^ link.nodeId.length) & 0xffff,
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

          const nbs = neighbors(zap.originId);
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
            if (!nbPt || (input.hasNativeLink && !input.hasNativeLink(zap.originId, nbId))) continue;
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

  private drawOffscreenRadar(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    target: ScreenPoint,
    beam: BeamState
  ): void {
    const v = floats(3);
    kernel().offscreen(width, height, target.x, target.y);
    const [angle, rx, ry] = v;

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

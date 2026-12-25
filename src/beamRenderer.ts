import {
  AgentProfile,
  BeamDirection,
  BotSession,
  ConstellationSettings,
  MissingLinkCandidate,
  basenameOf,
} from "./types";
import { ScreenPoint } from "./graphLayout";

const GROW_MS = 280;
const EXIT_MS = 380;
const RIPPLE_MS = 380;
const ONE_HOP_RIPPLE_MS = 520;
const HANDOFF_MS = 2600;

interface BeamState {
  key: string;
  botId: string;
  bot: AgentProfile;
  nodeId: string;
  nodeLabel: string;
  direction: BeamDirection;
  isError: boolean;
  isProtectedAlert: boolean;
  isTest: boolean;
  phase: "growing" | "active" | "exiting";
  startedAt: number;
  exitedAt: number;
  rippled: boolean;
  targetIdx: number;
  targetTotal: number;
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
  heatMap: Map<string, number>;
  orphanIds: Set<string>;
  missingLinks: MissingLinkCandidate[];
  resolveTargetNodeIds: (session: BotSession, coords: Map<string, ScreenPoint>) => string[];
  getBotAnchorPoint: (botId: string) => ScreenPoint | null;
  getOneHopNeighbors: (nodePath: string) => string[];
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
  private ripples: NodeRipple[] = [];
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
    this.handoffArcs.push({
      fromBotId,
      toBotId,
      color,
      rgb,
      startedAt: performance.now(),
      durationMs: HANDOFF_MS,
      isTest,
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

  public clearAll(): void {
    this.beamStates.clear();
    this.ripples = [];
    this.afterglows.clear();
    this.handoffArcs = [];
    this.clickablePills = [];
    this.clickableRadars = [];
    this.clickableMissingLinks = [];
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
        if (!pt) continue;
        const norm = Math.min(1, score / Math.max(2, maxHeat));
        const radius = 11 + norm * 14;
        const alpha = (isDarkTheme ? 0.24 : 0.2) + norm * 0.34;
        const grad = ctx.createRadialGradient(pt.x, pt.y, 4, pt.x, pt.y, radius);
        grad.addColorStop(0, `rgba(245, 158, 11, ${alpha.toFixed(3)})`);
        grad.addColorStop(0.65, `rgba(234, 88, 12, ${(alpha * 0.52).toFixed(3)})`);
        grad.addColorStop(1, "rgba(234, 88, 12, 0)");
        ctx.save();
        ctx.beginPath();
        ctx.fillStyle = grad;
        ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
        ctx.fill();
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

    // 3. Optional Implicit Missing-Link Suggestions (Read A -> Write B dashed bezier + clickable pill)
    if (settings.showMissingLinks && missingLinks.length > 0) {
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
    const desiredKeys = new Set<string>();
    for (const session of sessions.values()) {
      const targetIds = input.resolveTargetNodeIds(session, coords);
      targetIds.forEach((nodeId, idx) => {
        const key = `${session.bot.id}::${nodeId}`;
        desiredKeys.add(key);
        const existing = this.beamStates.get(key);
        if (existing) {
          existing.bot = session.bot;
          existing.direction = session.direction;
          existing.isError = session.isError;
          existing.isProtectedAlert = session.isProtectedAlert;
          existing.isTest = session.isTest;
          existing.targetIdx = idx;
          existing.targetTotal = targetIds.length;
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
            nodeId,
            nodeLabel: basenameOf(nodeId),
            direction: session.direction,
            isError: session.isError,
            isProtectedAlert: session.isProtectedAlert,
            isTest: session.isTest,
            phase: "growing",
            startedAt: perfNow,
            exitedAt: 0,
            rippled: false,
            targetIdx: idx,
            targetTotal: targetIds.length,
          });
        }
      });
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

    // 5. Render Node Afterglows
    for (const [nodeId, glow] of Array.from(this.afterglows.entries())) {
      if (nowMs >= glow.expiresAt) {
        this.afterglows.delete(nodeId);
        continue;
      }
      const pt = coords.get(nodeId);
      if (!pt) continue;
      const remain = Math.max(0, (glow.expiresAt - nowMs) / Math.max(1, glow.expiresAt - glow.startedAt));
      const alpha = remain * (isDarkTheme ? 0.42 : 0.34);
      const r = glow.isProtectedAlert ? 18 : 14;
      const grad = ctx.createRadialGradient(pt.x, pt.y, 3, pt.x, pt.y, r);
      grad.addColorStop(0, `rgba(${glow.rgb}, ${alpha.toFixed(3)})`);
      grad.addColorStop(1, `rgba(${glow.rgb}, 0)`);
      ctx.save();
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
      ctx.fill();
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

    // 7. Render Beams + Concentric Multi-Bot Node Rings + Active Title Pills + Offscreen Radar
    const nodeRingMap = new Map<string, { color: string; rgb: string; isAlert: boolean; dim: boolean }[]>();
    const placedPills: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];

    for (const beam of this.beamStates.values()) {
      const anchor = input.getBotAnchorPoint(beam.botId);
      const target = coords.get(beam.nodeId);
      if (!anchor || !target) continue;

      const isDimmed = Boolean(spotlightBotId && spotlightBotId !== beam.botId);
      const dimMult = isDimmed ? 0.18 : 1;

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
            this.ripples.push({
              nodeId: beam.nodeId,
              color: beam.isProtectedAlert ? "#dc2626" : beam.bot.color,
              rgb: beam.isProtectedAlert ? "220, 38, 38" : beam.bot.accentRgb,
              startedAt: perfNow,
              maxRadius: beam.isProtectedAlert ? 26 : 18,
              durationMs: RIPPLE_MS,
              isTest: beam.isTest,
            });
            if (settings.enableOneHopRipple && beam.direction === "write") {
              for (const nb of input.getOneHopNeighbors(beam.nodeId)) {
                this.ripples.push({
                  nodeId: nb,
                  color: beam.bot.color,
                  rgb: beam.bot.accentRgb,
                  startedAt: perfNow + 60,
                  maxRadius: 13,
                  durationMs: ONE_HOP_RIPPLE_MS,
                  isTest: beam.isTest,
                });
              }
            }
          }
        }
      } else if (beam.phase === "exiting") {
        alpha = Math.max(0, 1 - (perfNow - beam.exitedAt) / EXIT_MS);
      }

      const effAlpha = alpha * dimMult;
      const colorRgb = beam.isProtectedAlert || beam.isError ? "220, 38, 38" : beam.bot.accentRgb;
      const colorHex = beam.isProtectedAlert || beam.isError ? "#dc2626" : beam.bot.color;

      const p0 = beam.direction === "read" ? target : anchor;
      const p3 = beam.direction === "read" ? anchor : target;
      const dx = p3.x - p0.x;
      const dy = p3.y - p0.y;
      const spread = (beam.targetIdx - (beam.targetTotal - 1) * 0.5) * 26;
      const p1: ScreenPoint = { x: p0.x + dx * 0.36, y: p0.y + dy * 0.14 + spread };
      const p2: ScreenPoint = { x: p0.x + dx * 0.68, y: p0.y + dy * 0.86 - spread * 0.4 };

      // Soft outer glow + crisp core beam
      ctx.save();
      ctx.lineCap = "round";
      const steps = Math.max(12, Math.round(28 * progress));

      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const t = (i / steps) * progress;
        const pt = cubicPoint(p0, p1, p2, p3, t);
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.strokeStyle = `rgba(${colorRgb}, ${((isDarkTheme ? 0.28 : 0.22) * effAlpha).toFixed(3)})`;
      ctx.lineWidth = beam.isProtectedAlert ? 6.5 : 5;
      ctx.stroke();

      ctx.strokeStyle = `rgba(${colorRgb}, ${((isDarkTheme ? 0.88 : 0.78) * effAlpha).toFixed(3)})`;
      ctx.lineWidth = beam.isProtectedAlert ? 2.2 : 1.7;
      ctx.stroke();

      // Traveling energy photon bead
      if (progress > 0.5 && effAlpha > 0.12) {
        const beadT = ((perfNow * 0.0011 + beam.targetIdx * 0.31) % 1) * progress;
        const bead = cubicPoint(p0, p1, p2, p3, beadT);
        ctx.beginPath();
        ctx.fillStyle = `rgba(${colorRgb}, ${(0.95 * effAlpha).toFixed(3)})`;
        ctx.arc(bead.x, bead.y, 3.1, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Collect concentric node rings
      const rings = nodeRingMap.get(beam.nodeId) || [];
      rings.push({ color: colorHex, rgb: colorRgb, isAlert: beam.isProtectedAlert, dim: isDimmed });
      nodeRingMap.set(beam.nodeId, rings);

      // Active node floating title pill (with anti-overlap)
      if (settings.showNodeLabelsOnActive && effAlpha > 0.25 && beam.phase !== "exiting") {
        this.drawActiveTitlePill(
          ctx,
          target,
          beam,
          colorHex,
          effAlpha,
          isDarkTheme,
          placedPills
        );
      }
    }

    // Draw concentric rings around touched nodes
    for (const [nodeId, rings] of nodeRingMap.entries()) {
      const pt = coords.get(nodeId);
      if (!pt) continue;
      rings.forEach((ring, idx) => {
        const pulse = 1 + Math.sin(perfNow * 0.006 + idx) * 0.12;
        const rad = (9 + idx * 4.5) * pulse;
        ctx.save();
        ctx.beginPath();
        ctx.strokeStyle = `rgba(${ring.rgb}, ${(ring.dim ? 0.22 : 0.88).toFixed(3)})`;
        ctx.lineWidth = ring.isAlert ? 2.4 : 1.8;
        ctx.arc(pt.x, pt.y, rad, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      });
    }

    // 8. Render Inter-Agent Handoff Arcs
    for (let i = this.handoffArcs.length - 1; i >= 0; i--) {
      const arc = this.handoffArcs[i];
      const elapsed = perfNow - arc.startedAt;
      if (elapsed >= arc.durationMs) {
        this.handoffArcs.splice(i, 1);
        continue;
      }
      const pFrom = input.getBotAnchorPoint(arc.fromBotId);
      const pTo = input.getBotAnchorPoint(arc.toBotId);
      if (!pFrom || !pTo) continue;

      const p = elapsed / arc.durationMs;
      const alpha = Math.sin(p * Math.PI) * 0.85;
      const ctrlX = Math.min(pFrom.x, pTo.x) - 46;
      const ctrlY = (pFrom.y + pTo.y) * 0.5;

      ctx.save();
      ctx.beginPath();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = `rgba(${arc.rgb}, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 1.8;
      ctx.moveTo(pFrom.x, pFrom.y);
      ctx.quadraticCurveTo(ctrlX, ctrlY, pTo.x, pTo.y);
      ctx.stroke();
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
    placed: Array<{ x1: number; y1: number; x2: number; y2: number }>
  ): void {
    const text = beam.nodeLabel.length > 22 ? `${beam.nodeLabel.slice(0, 21)}…` : beam.nodeLabel;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = "600 11px var(--font-interface, sans-serif)";
    const tw = ctx.measureText(text).width;
    const pw = tw + 22;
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

    ctx.fillStyle = isDarkTheme ? "rgba(15, 23, 42, 0.88)" : "rgba(255, 255, 255, 0.94)";
    ctx.strokeStyle = isDarkTheme ? "rgba(148, 163, 184, 0.35)" : "rgba(100, 116, 139, 0.28)";
    ctx.lineWidth = 1;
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

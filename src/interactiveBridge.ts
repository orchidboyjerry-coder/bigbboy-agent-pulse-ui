import { App, Notice, TFile } from "obsidian";
import type { CodexHistoryEntry, CodexJellyfishInspectSnapshot, ScreenPoint } from "./codexJellyfish";
import { ActivityRecord, AgentProfile, BotSession, basenameOf, isPathProtected, normalizePathSlash } from "./types";
import { getRuntimeStrings } from "./i18n";
import { resolveBloodDropletRoute, VesselTips } from "./jellyfishPhysics";

export type CrossPulseKind = "dispatch" | "handoff" | "conflict" | "scan" | "heal" | "shield";
export type BubbleBehavior = "send" | "suck";

export interface CrossEnginePulse {
  id: string;
  botId: string;
  kind: CrossPulseKind;
  behavior: BubbleBehavior;
  label: string;
  createdAt: number;
  durationMs: number;
  color: string;
  rgb: string;
  /** Map-fixed graph node IDs or world coordinates (pinned to Obsidian map, NEVER avatar dock screen coords) */
  fromNodeId?: string;
  toNodeId?: string;
  fromWorld?: ScreenPoint;
  toWorld?: ScreenPoint;
  pathLocked?: boolean;
}

export interface PlanActualDiff {
  planned: string[];
  actual: string[];
  matched: string[];
  missed: string[];
  unplanned: string[];
  collisions: Array<{ nodeId: string; botId: string; botName: string; reason: string }>;
  protectedHits: string[];
}

export class CrossEnginePulseLayer {
  private pulses: CrossEnginePulse[] = [];
  private fallbackPairIdx = 0;

  public getActiveEndpointNodeIds(): string[] {
    const out = new Set<string>();
    for (const p of this.pulses) {
      if (p.fromNodeId) out.add(p.fromNodeId);
      if (p.toNodeId) out.add(p.toNodeId);
    }
    return Array.from(out);
  }
  private seq = 0;

  public push(
    botId: string,
    kind: CrossPulseKind,
    label: string,
    durationMs = 2600,
    behavior?: BubbleBehavior
  ): void {
    const palette =
      kind === "dispatch"
        ? { color: "#0284c7", rgb: "2, 132, 199" }
        : kind === "handoff"
          ? { color: "#059669", rgb: "5, 150, 105" }
          : { color: "#dc2626", rgb: "220, 38, 38" };
    // Avoid spamming identical pulse within 700ms
    const now = Date.now();
    const dup = this.pulses.find(
      (p) => p.botId === botId && p.kind === kind && now - p.createdAt < 700
    );
    if (dup) {
      dup.createdAt = now;
      dup.label = label;
      return;
    }
    this.pulses.push({
      id: `cp-${++this.seq}`,
      botId,
      kind,
      behavior: behavior ?? (kind === "conflict" || kind === "scan" ? "suck" : kind === "dispatch" ? (this.seq % 2 === 0 ? "send" : "suck") : "send"),
      label,
      createdAt: now,
      durationMs,
      color: palette.color,
      rgb: palette.rgb,
    });
    if (this.pulses.length > 16) {
      this.pulses.splice(0, this.pulses.length - 16);
    }
  }

  public clear(): void {
    this.pulses = [];
  }

  public hasActive(nowMs: number): boolean {
    this.pulses = this.pulses.filter((p) => nowMs - p.createdAt < p.durationMs);
    return this.pulses.length > 0;
  }

  public render(
    ctx: CanvasRenderingContext2D,
    opts: {
      nowMs: number;
      perfNow: number;
      isDarkTheme: boolean;
      brainPt: ScreenPoint | null;
      vesselTips?: VesselTips | null;
      onDropletFlow?: (send: boolean, receive: boolean, activeRgb?: string | null) => void;
      getBotAnchorPoint: (botId: string) => ScreenPoint | null;
      getBotTargetNodeId?: (botId: string) => string | null;
      codexNodeIds?: string[];
      screenToWorld?: (pt: ScreenPoint) => ScreenPoint | null;
      worldToScreen?: (pt: ScreenPoint) => ScreenPoint | null;
      graphScale?: number;
      collisions: Array<{ nodeId: string; botId: string; botName: string; reason: string }>;
      coords: Map<string, ScreenPoint>;
      spotlightBotId?: string | null;
      repairModeOpen?: boolean;
    }
  ): boolean {
    const {
      nowMs,
      perfNow,
      isDarkTheme,
      brainPt,
      vesselTips,
      onDropletFlow,
      getBotTargetNodeId,
      codexNodeIds,
      screenToWorld,
      worldToScreen,
      graphScale,
      collisions,
      coords,
      spotlightBotId,
      repairModeOpen,
    } = opts;
    const mapScale = Math.max(0.25, Math.min(2.6, graphScale ?? 1));
    let dropletSend = false;
    let dropletReceive = false;
    let latestDropletRgb: string | null = null;
    let latestDropletCreatedAt = -1;
    this.pulses = this.pulses.filter((p) => nowMs - p.createdAt < p.durationMs);
    let drew = false;

    // 1. Render Map-Fixed Blood Droplet Paths (pinned to Obsidian graph nodes/world coords — NEVER pupil <-> avatar dock lines!)
    if (this.pulses.length > 0 && coords.size > 0) {
      const allNodeIds = Array.from(coords.keys());
      ctx.save();
      for (const p of this.pulses) {
        // Lock map endpoints ONCE when the pulse first renders so it stays fixed on the map under pan/zoom/eyeball movement
        if (!p.pathLocked) {
          const codexNode = (codexNodeIds || []).find((id) => coords.has(id)) || null;
          const botNode = getBotTargetNodeId?.(p.botId) || null;
          let nodeA: string | null = codexNode;
          let nodeB: string | null = botNode && botNode !== nodeA && coords.has(botNode) ? botNode : null;

          // If Codex has no active node ID, pick nearest map node to brainPt (or first visible node)
          if (!nodeA && brainPt) {
            let bestId: string | null = null;
            let bestD = Infinity;
            for (const id of allNodeIds) {
              const pt = coords.get(id)!;
              const d = Math.hypot(pt.x - brainPt.x, pt.y - brainPt.y);
              if (d < bestD) {
                bestD = d;
                bestId = id;
              }
            }
            nodeA = bestId;
          }
          if (!nodeA && allNodeIds.length > 0) nodeA = allNodeIds[0];

          // Pick a distinct second map node at comfortable map distance, cycling top candidates so rapid pulses don't stack
          if (!nodeB && nodeA && allNodeIds.length > 1) {
            const ptA = coords.get(nodeA)!;
            const activePairs = new Set<string>();
            for (const op of this.pulses) {
              if (op.pathLocked && op.fromNodeId && op.toNodeId) {
                activePairs.add(`${op.fromNodeId}::${op.toNodeId}`);
                activePairs.add(`${op.toNodeId}::${op.fromNodeId}`);
              }
            }
            const ranked: Array<{ id: string; score: number }> = [];
            for (const id of allNodeIds) {
              if (id === nodeA) continue;
              const pt = coords.get(id)!;
              const d = Math.hypot(pt.x - ptA.x, pt.y - ptA.y);
              const usedPenalty = activePairs.has(`${nodeA}::${id}`) ? 900 : 0;
              ranked.push({ id, score: Math.abs(d - 220 * mapScale) + usedPenalty });
            }
            ranked.sort((a, b) => a.score - b.score);
            const topCount = Math.min(5, ranked.length);
            nodeB = ranked[this.fallbackPairIdx % topCount]?.id || ranked[0]?.id || null;
            this.fallbackPairIdx = (this.fallbackPairIdx + 1) % 1024;
          }

          if (nodeA && nodeB) {
            const isSuckInit = p.behavior === "suck";
            p.fromNodeId = isSuckInit ? nodeB : nodeA;
            p.toNodeId = isSuckInit ? nodeA : nodeB;
            const sFrom = coords.get(p.fromNodeId);
            const sTo = coords.get(p.toNodeId);
            if (sFrom && screenToWorld) p.fromWorld = screenToWorld(sFrom) || undefined;
            if (sTo && screenToWorld) p.toWorld = screenToWorld(sTo) || undefined;
            p.pathLocked = true;
          }
        }

        const from =
          (p.fromNodeId ? coords.get(p.fromNodeId) : undefined) ||
          (p.fromWorld && worldToScreen ? worldToScreen(p.fromWorld) : null);
        const to =
          (p.toNodeId ? coords.get(p.toNodeId) : undefined) ||
          (p.toWorld && worldToScreen ? worldToScreen(p.toWorld) : null);
        if (!from || !to) continue;

        const t = Math.max(0, Math.min(1, (nowMs - p.createdAt) / p.durationMs));
        const isRepairPulse = p.kind === "scan" || p.kind === "heal" || p.kind === "shield";
        const dimMult =
          (repairModeOpen && !isRepairPulse) || (spotlightBotId && p.botId !== spotlightBotId)
            ? 0.14
            : 1;
        const fade = (t < 0.08 ? t / 0.08 : t > 0.94 ? (1 - t) / 0.06 : 1) * dimMult;
        if (fade <= 0.01) continue;

        // Blood-droplet colors strictly follow arterial SEND (red) vs venous SUCK (blue)
        const isSuck = p.behavior === "suck";
        const route = resolveBloodDropletRoute(p.behavior, vesselTips ?? null, from, to);
        const isFromJelly = !isSuck;
        if (isSuck) dropletReceive = true;
        else dropletSend = true;
        if (p.createdAt >= latestDropletCreatedAt) {
          latestDropletCreatedAt = p.createdAt;
          latestDropletRgb = route.rgb;
        }
        const dropRgb = route.rgb;
        const dropCore = route.core;
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const dist = Math.max(1, Math.hypot(dx, dy));
        const ux = dx / dist;
        const uy = dy / dist;
        const nx = -uy;
        const ny = ux;

        // Organic map-fixed cubic-Bezier path scaling 1:1 with Obsidian map zoom
        const arcDir = isFromJelly ? -1 : 1;
        const arcSpan = Math.min(148 * mapScale, Math.max(36 * mapScale, dist * 0.34));
        const cp1x = from.x + ux * (dist * 0.24) + nx * (arcSpan * arcDir);
        const cp1y = from.y + uy * (dist * 0.24) + ny * (arcSpan * arcDir) - 18 * mapScale;
        const cp2x = from.x + ux * (dist * 0.78) + nx * (arcSpan * 0.62 * arcDir);
        const cp2y = from.y + uy * (dist * 0.78) + ny * (arcSpan * 0.62 * arcDir) - 8 * mapScale;

        // Midpoint for floating pill label (cubic Bezier at t=0.5)
        const cx = 0.125 * from.x + 0.375 * cp1x + 0.375 * cp2x + 0.125 * to.x;
        const cy = 0.125 * from.y + 0.375 * cp1y + 0.375 * cp2y + 0.125 * to.y;

        // Pure underwater bubble stream (ZERO stiff solid line!) with crystal-clear source -> destination continuity:
        // Both endpoints glow throughout the transfer, and a dense, continuous train of 18 bubbles bridges from -> to!

        const pulseWave = 0.5 + 0.5 * Math.sin(perfNow * 0.0085);

        // 2a) Subtle 1px breathing rings on both map endpoints scaled 1:1 with mapScale (red send / blue receive)
        const breathR = (7.5 + pulseWave * 3.5) * mapScale;
        ctx.beginPath();
        ctx.arc(from.x, from.y, breathR, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${dropRgb}, ${((0.42 + pulseWave * 0.24) * fade).toFixed(3)})`;
        ctx.lineWidth = Math.max(0.75, 1.0 * Math.min(1.4, mapScale));
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(to.x, to.y, breathR * 1.08, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${dropRgb}, ${((0.46 + pulseWave * 0.24) * fade).toFixed(3)})`;
        ctx.lineWidth = Math.max(0.75, 1.0 * Math.min(1.4, mapScale));
        ctx.stroke();

        // 2b) Source Emitter Port Glow — scaled 1:1 with mapScale
        if (!isFromJelly) {
          const srcGlowR = (12 + pulseWave * 4) * mapScale;
          const srcGrad = ctx.createRadialGradient(from.x, from.y, 1.2 * mapScale, from.x, from.y, srcGlowR);
          srcGrad.addColorStop(0, `rgba(255, 255, 255, ${(0.72 * fade).toFixed(3)})`);
          srcGrad.addColorStop(0.42, `rgba(${dropRgb}, ${(0.45 * fade).toFixed(3)})`);
          srcGrad.addColorStop(1, `rgba(${dropRgb}, 0)`);
          ctx.beginPath();
          ctx.arc(from.x, from.y, srcGlowR, 0, Math.PI * 2);
          ctx.fillStyle = srcGrad;
          ctx.fill();

          const emitRingPhase = (perfNow * 0.0018) % 1;
          ctx.beginPath();
          ctx.arc(from.x, from.y, (4 + emitRingPhase * 11) * mapScale, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(${dropRgb}, ${((1 - emitRingPhase) * 0.52 * fade).toFixed(3)})`;
          ctx.lineWidth = Math.max(0.8, 1.25 * mapScale);
          ctx.stroke();
        }

        // 2c) Target Receiver Port Glow — scaled 1:1 with mapScale
        if (!isSuck) {
          const dstGlowR = (12 + pulseWave * 4) * mapScale;
          const dstGrad = ctx.createRadialGradient(to.x, to.y, 1.2 * mapScale, to.x, to.y, dstGlowR);
          dstGrad.addColorStop(0, `rgba(255, 255, 255, ${(0.62 * fade).toFixed(3)})`);
          dstGrad.addColorStop(0.45, `rgba(${dropRgb}, ${(0.38 * fade).toFixed(3)})`);
          dstGrad.addColorStop(1, `rgba(${dropRgb}, 0)`);
          ctx.beginPath();
          ctx.arc(to.x, to.y, dstGlowR, 0, Math.PI * 2);
          ctx.fillStyle = dstGrad;
          ctx.fill();

          const recvRingPhase = (perfNow * 0.0022) % 1;
          ctx.beginPath();
          ctx.arc(to.x, to.y, (5 + recvRingPhase * 10) * mapScale, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(${dropRgb}, ${((1 - recvRingPhase) * 0.55 * fade).toFixed(3)})`;
          ctx.lineWidth = Math.max(0.8, 1.15 * mapScale);
          ctx.stroke();
        }

        // Pure moving bubbles ONLY — zero lines, zero bands, zero static dots!

        // 3) Dense, continuous train of 18 luminous underwater bubbles bridging from -> to:
        //    SEND = easeOut (gentle push -> glide & slow), born tiny (1.4px) -> grows plump (up to 7.8px)
        //    SUCK = easeIn  (float -> accelerate fast into intake), born plump (6.6px) -> stretches along tangent into teardrop & shrinks (2.0px)
        const bubbleCount = 18;
        for (let bi = 0; bi < bubbleCount; bi++) {
          // Staggered across 0..0.46, each bubble travels 0->1 in 0.52 of total duration so ALL 18 finish cleanly into destination!
          const lag = bi * 0.026;
          const rawU = (t - lag) / 0.52;
          if (rawU <= 0.002 || rawU >= 1.0) continue;

          // Distinct easing curve per behavior
          const u = isSuck
            ? rawU * rawU * (0.30 + 0.70 * rawU)   // easeIn: accelerates strongly as it gets sucked into receiver
            : 1 - Math.pow(1 - rawU, 2.05);        // easeOut: pushed out smoothly, decelerates gracefully into target

          const inv = 1 - u;
          const qx = inv * inv * inv * from.x + 3 * inv * inv * u * cp1x + 3 * inv * u * u * cp2x + u * u * u * to.x;
          const qy = inv * inv * inv * from.y + 3 * inv * inv * u * cp1y + 3 * inv * u * u * cp2y + u * u * u * to.y;

          // Tangent angle for suction teardrop stretch
          const tx = 3 * inv * inv * (cp1x - from.x) + 6 * inv * u * (cp2x - cp1x) + 3 * u * u * (to.x - cp2x);
          const ty = 3 * inv * inv * (cp1y - from.y) + 6 * inv * u * (cp2y - cp1y) + 3 * u * u * (to.y - cp2y);
          const tanAngle = Math.atan2(ty, tx);

          // Organic underwater buoyancy drift (calms cleanly at both source & destination ports!)
          const endPin = Math.sin(u * Math.PI);
          const wobbleAmp = (isSuck ? (1 - rawU) * 3.0 : 3.0) * endPin * mapScale;
          const wobble = Math.sin(perfNow * 0.005 + bi * 1.7 + u * 5.4) * wobbleAmp;
          const bx = qx + nx * wobble;
          const by = qy + ny * wobble - endPin * 2.6 * mapScale;

          const baseMaxR = (bi % 4 === 0 ? 7.4 : bi % 4 === 1 ? 5.2 : bi % 4 === 2 ? 3.8 : 2.6) * mapScale;
          let rad = baseMaxR;
          let stretchX = 1.0;
          let stretchY = 1.0;
          const bAlpha = fade * (0.94 - (bi / bubbleCount) * 0.34);

          if (!isSuck) {
            // SEND: born tiny right at source port -> swells smoothly along curved path -> pops into destination port
            const growth = 0.22 + 0.78 * Math.pow(rawU, 0.70);
            const endPop = rawU > 0.93 ? Math.max(0.32, 1 - (rawU - 0.93) / 0.08) : 1;
            rad = Math.max(0.9, baseMaxR * growth * endPop);
          } else {
            // SUCK: emerges plump at source, elongates along tangent into a sleek water droplet & narrows into receiver port
            const appear = Math.min(1, rawU * 5.5);
            const shrink = rawU < 0.24 ? 1.0 : 1.0 - 0.66 * Math.pow((rawU - 0.24) / 0.76, 1.3);
            const pull = rawU < 0.20 ? 0 : Math.pow((rawU - 0.20) / 0.80, 1.35);
            rad = Math.max(1.1, (baseMaxR * 0.92) * shrink * (0.5 + 0.5 * appear));
            stretchX = 1.0 + 0.95 * pull;
            stretchY = Math.max(0.62, 1.0 - 0.30 * pull);
          }

          ctx.save();
          ctx.translate(bx, by);
          // Orient the teardrop along its flight tangent: rounded head leads, tapered tail trails.
          ctx.rotate(tanAngle);
          ctx.scale(stretchX, stretchY);

          const headR = rad;
          const tailLen = rad * 2.35;
          const traceDrop = () => {
            ctx.beginPath();
            ctx.moveTo(-tailLen, 0);
            ctx.bezierCurveTo(-tailLen * 0.42, -headR * 0.18, -headR * 0.15, -headR * 1.02, headR * 0.42, -headR * 0.9);
            ctx.bezierCurveTo(headR * 1.28, -headR * 0.72, headR * 1.28, headR * 0.72, headR * 0.42, headR * 0.9);
            ctx.bezierCurveTo(-headR * 0.15, headR * 1.02, -tailLen * 0.42, headR * 0.18, -tailLen, 0);
            ctx.closePath();
          };

          // Soft luminous halo hugging the droplet (radial gradient, ZERO shadowBlur)
          const glow = ctx.createRadialGradient(headR * 0.3, 0, headR * 0.2, headR * 0.1, 0, tailLen * 1.15);
          glow.addColorStop(0, `rgba(${dropRgb}, ${(0.40 * bAlpha).toFixed(3)})`);
          glow.addColorStop(0.55, `rgba(${dropRgb}, ${(0.14 * bAlpha).toFixed(3)})`);
          glow.addColorStop(1, `rgba(${dropRgb}, 0)`);
          ctx.beginPath();
          ctx.ellipse(-tailLen * 0.15, 0, tailLen * 1.2, headR * 1.9, 0, 0, Math.PI * 2);
          ctx.fillStyle = glow;
          ctx.globalAlpha = 1;
          ctx.fill();

          // Liquid blood-droplet body: saturated wall color with a brighter core toward the head
          const bGrad = ctx.createRadialGradient(headR * 0.35, -headR * 0.15, headR * 0.08, headR * 0.1, 0, tailLen);
          bGrad.addColorStop(0, dropCore);
          bGrad.addColorStop(0.45, route.wall);
          bGrad.addColorStop(1, route.wall);
          ctx.globalAlpha = Math.min(1, bAlpha);
          traceDrop();
          ctx.fillStyle = bGrad;
          ctx.fill();

          // Crisp rim
          ctx.globalAlpha = 0.7 * bAlpha;
          ctx.strokeStyle = route.wall;
          ctx.lineWidth = 0.8;
          ctx.stroke();

          // Crisp inner liquid highlight near the leading head
          ctx.globalAlpha = 0.92 * bAlpha;
          ctx.fillStyle = "#FFFFFF";
          ctx.beginPath();
          ctx.ellipse(headR * 0.42, -headR * 0.34, Math.max(0.6, headR * 0.3), Math.max(0.4, headR * 0.17), -0.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
          ctx.restore();
          ctx.restore();
        }

        // 4) Arrival feedback at destination:
        //    SEND -> outward expanding translucent water ripple
        //    SUCK -> inward contracting intake suction ring + receiver absorption flash
        if (t > 0.64) {
          const rt = Math.min(1, (t - 0.64) / 0.36);
          if (!isSuck) {
            ctx.beginPath();
            ctx.arc(to.x, to.y, (5 + rt * 18) * mapScale, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(${dropRgb}, ${((1 - rt) * 0.65 * fade).toFixed(3)})`;
            ctx.lineWidth = Math.max(0.75, 1.5 * (1 - rt * 0.5) * mapScale);
            ctx.stroke();
          } else {
            const inR = Math.max(1.5, (1 - rt) * 20 * mapScale);
            ctx.beginPath();
            ctx.arc(to.x, to.y, inR, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(${dropRgb}, ${(Math.sin(rt * Math.PI) * 0.78 * fade).toFixed(3)})`;
            ctx.lineWidth = Math.max(0.8, 1.8 * mapScale);
            ctx.stroke();
            const flashAlpha = Math.sin(rt * Math.PI) * 0.62 * fade;
            const flashR = 12 * mapScale;
            const fg = ctx.createRadialGradient(to.x, to.y, 0.5 * mapScale, to.x, to.y, flashR);
            fg.addColorStop(0, `rgba(255, 255, 255, ${(flashAlpha * 0.95).toFixed(3)})`);
            fg.addColorStop(0.5, `rgba(${dropRgb}, ${(flashAlpha * 0.62).toFixed(3)})`);
            fg.addColorStop(1, `rgba(${dropRgb}, 0)`);
            ctx.beginPath();
            ctx.arc(to.x, to.y, flashR, 0, Math.PI * 2);
            ctx.fillStyle = fg;
            ctx.fill();
          }
        }

        // Compact floating pill label near curve midpoint
        if (p.label) {
          const lx = cx;
          const ly = cy;
          ctx.font = "600 11px var(--font-interface, system-ui, sans-serif)";
          const tw = ctx.measureText(p.label).width;
          const pw = tw + 14;
          const ph = 20;
          ctx.globalAlpha = 0.92 * fade;
          ctx.fillStyle = isDarkTheme ? "rgba(12, 18, 30, 0.88)" : "rgba(255, 255, 255, 0.92)";
          ctx.strokeStyle = route.wall;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.roundRect(lx - pw / 2, ly - ph / 2, pw, ph, 10);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = isDarkTheme ? "#f1f5f9" : "#0f172a";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(p.label, lx, ly + 0.5);
        }
        drew = true;
      }
      ctx.restore();
    }
    if (onDropletFlow && (dropletSend || dropletReceive)) onDropletFlow(dropletSend, dropletReceive, latestDropletRgb);

    // 2. Render live Collision / Redline warning rings on contested nodes
    if (collisions.length > 0) {
      ctx.save();
      const pulse = 0.5 + 0.5 * Math.sin(perfNow * 0.011);
      for (const col of collisions) {
        const pt = coords.get(col.nodeId);
        if (!pt) continue;
        const r1 = 15 + pulse * 6;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, r1, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(220, 38, 38, ${(0.55 + pulse * 0.4).toFixed(2)})`;
        ctx.lineWidth = 2.6;
        ctx.setLineDash([5, 4]);
        ctx.lineDashOffset = -(perfNow * 0.04);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 10, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(245, 158, 11, 0.92)";
        ctx.lineWidth = 1.8;
        ctx.stroke();

        // Compact collision badge above node
        const tag = `⚠ ${col.reason}`;
        ctx.font = "700 10.5px var(--font-interface, system-ui, sans-serif)";
        const tw = ctx.measureText(tag).width;
        const pw = tw + 12;
        const ph = 18;
        const tx = pt.x;
        const ty = pt.y - 24;
        ctx.fillStyle = "rgba(220, 38, 38, 0.92)";
        ctx.beginPath();
        ctx.roundRect(tx - pw / 2, ty - ph / 2, pw, ph, 9);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(tag, tx, ty + 0.5);
        drew = true;
      }
      ctx.restore();
    }

    return drew;
  }
}

export function computePlanVsActual(
  sessions: Map<string, BotSession>,
  codexSnap: CodexJellyfishInspectSnapshot | null,
  resolveVaultPath: (raw: string) => string,
  language?: string
): PlanActualDiff {
  const rt = getRuntimeStrings(language);
  const plannedSet = new Set<string>();
  const botWriteOwners = new Map<string, { botId: string; botName: string }>();

  for (const s of sessions.values()) {
    const targets = [
      ...(s.writeTargets || []),
      ...(s.outputPath ? [s.outputPath] : []),
      ...(s.targetQueries || []),
    ];
    for (const raw of targets) {
      const p = resolveVaultPath(raw);
      if (!p) continue;
      plannedSet.add(p);
      if (s.direction === "write" || s.state === "writing" || s.state === "coding") {
        botWriteOwners.set(p, { botId: s.bot.id, botName: s.bot.name || s.bot.id });
      }
    }
  }

  const actualSet = new Set<string>();
  const protectedHits: string[] = [];
  const collisions: PlanActualDiff["collisions"] = [];

  if (codexSnap) {
    const allCodexTargets = [
      ...codexSnap.targets,
      ...codexSnap.history.flatMap((h) => h.targets),
    ];
    for (const t of allCodexTargets) {
      const p = resolveVaultPath(t.nodeId || t.query);
      if (!p) continue;
      if (t.mode === "write" || t.mode === "error") {
        actualSet.add(p);
      }
      if (t.protectedHit && !protectedHits.includes(p)) {
        protectedHits.push(p);
        collisions.push({
          nodeId: p,
          botId: "codex",
          botName: "Codex",
          reason: rt.protectedHitReason,
        });
      }
    }

    // Live write collision: Bot currently writing AND Codex currently writing same node
    for (const t of codexSnap.targets) {
      if (t.mode !== "write") continue;
      const p = resolveVaultPath(t.nodeId || t.query);
      const botOwner = botWriteOwners.get(p);
      if (botOwner && !collisions.some((c) => c.nodeId === p && c.botId === botOwner.botId)) {
        collisions.push({
          nodeId: p,
          botId: botOwner.botId,
          botName: botOwner.botName,
          reason: rt.collisionReason(botOwner.botName),
        });
      }
    }
  }

  const planned = Array.from(plannedSet);
  const actual = Array.from(actualSet);
  const matched = actual.filter((p) => plannedSet.has(p));
  const missed = planned.filter((p) => !actualSet.has(p));
  const unplanned = actual.filter((p) => !plannedSet.has(p));

  return { planned, actual, matched, missed, unplanned, collisions, protectedHits };
}

export function buildDuplicateBasenameSet(paths: string[]): Set<string> {
  const counts = new Map<string, number>();
  for (const p of paths) {
    if (!p) continue;
    const b = basenameOf(p).toLowerCase();
    counts.set(b, (counts.get(b) || 0) + 1);
  }
  const dups = new Set<string>();
  for (const [b, c] of counts.entries()) {
    if (c > 1) dups.add(b);
  }
  return dups;
}

export function formatReportLink(filePath: string, dupBasenames: Set<string>): string {
  const clean = normalizePathSlash(filePath);
  const base = basenameOf(clean);
  if (!clean || !base) return `[[${base || clean}]]`;
  const noExt = clean.replace(/\.md$/i, "");
  if (dupBasenames.has(base.toLowerCase()) && noExt.includes("/")) {
    return `[[${noExt}|${base}]]`;
  }
  return `[[${base}]]`;
}

export async function dispatchNodesToBot(
  app: App,
  bot: AgentProfile,
  nodePaths: string[],
  actionHint?: string,
  language?: string
): Promise<string> {
  const rt = getRuntimeStrings(language);
  const hint = actionHint || rt.defaultActionHint;
  const unique = Array.from(new Set(nodePaths.filter(Boolean)));
  const wikilinks = unique.map((p) => `- [[${basenameOf(p)}]] (\`${p}\`)`).join("\n");
  const payloadText = [
    rt.dispatchPrompt(bot.name, bot.id, hint),
    wikilinks,
  ].join("\n");

  try {
    await navigator.clipboard.writeText(payloadText);
  } catch {
    // clipboard may fail in restricted context; still write queue
  }

  try {
    const queuePath = `${app.vault.configDir}/plugins/bigbboy-agent-pulse-ui/dispatch-queue.jsonl`;
    const line =
      JSON.stringify({
        ts: Date.now(),
        bot_id: bot.id,
        bot_name: bot.name,
        action: hint,
        paths: unique,
        text: payloadText,
      }) + "\n";
    const adapter = app.vault.adapter;
    const exists = await adapter.exists(queuePath);
    if (exists) {
      const prev = await adapter.read(queuePath);
      await adapter.write(queuePath, prev + line);
    } else {
      await adapter.write(queuePath, line);
    }
  } catch {
    // best-effort local queue
  }

  new Notice(rt.dispatchNotice(unique.length, bot.name), 4200);
  return payloadText;
}

export function buildRoundBattleReportMarkdown(opts: {
  agents: AgentProfile[];
  sessions: Map<string, BotSession>;
  trail: ActivityRecord[];
  codexSnap: CodexJellyfishInspectSnapshot | null;
  diff: PlanActualDiff;
  language?: string;
  allVaultPaths?: string[];
}): string {
  const { agents, sessions, trail, codexSnap, diff, language, allVaultPaths } = opts;
  const rt = getRuntimeStrings(language);
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  const sep = language === "zh" || language === "ja" ? "、" : ", ";

  const collectedPaths: string[] = [
    ...(allVaultPaths || []),
    ...diff.matched,
    ...diff.missed,
    ...diff.unplanned,
    ...diff.collisions.map((c) => c.nodeId),
  ];
  const dupBasenames = buildDuplicateBasenameSet(collectedPaths);
  const linkOf = (p: string) => formatReportLink(p, dupBasenames);

  const lines: string[] = [
    "---",
    `record_id: "battle-report-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}-${Math.random().toString(36).slice(2, 6)}"`,
    "type: agent-pulse-battle-report",
    "tags: [agent-pulse/report]",
    `generated_at: "${stamp}"`,
    `bots_active: ${sessions.size}`,
    `codex_history_steps: ${codexSnap?.history.length || 0}`,
    `collisions: ${diff.collisions.length}`,
    "---",
    "",
    rt.reportTitle(stamp),
    "",
    rt.reportSecBots,
  ];

  const recentByBot = new Map<string, ActivityRecord[]>();
  for (const r of trail.slice(0, 40)) {
    const arr = recentByBot.get(r.botId) || [];
    arr.push(r);
    recentByBot.set(r.botId, arr);
  }

  if (sessions.size === 0 && recentByBot.size === 0) {
    lines.push(rt.reportNoBots);
  } else {
    const botIds = new Set<string>([...sessions.keys(), ...recentByBot.keys()]);
    for (const id of botIds) {
      const prof = agents.find((a) => a.id === id);
      const sess = sessions.get(id);
      const recs = recentByBot.get(id) || [];
      const name = prof?.name || sess?.bot.name || id;
      const notes = Array.from(
        new Set([
          ...(sess?.readTargets || []),
          ...(sess?.writeTargets || []),
          ...recs.map((r) => r.notePath).filter(Boolean),
        ])
      ).slice(0, 8);
      const noteLinks = notes.map((p) => linkOf(p)).join(sep) || rt.reportNoNotes;
      lines.push(rt.reportBotRow(name, sess ? sess.state : rt.reportBotDone, noteLinks));
    }
  }

  lines.push("", rt.reportSecCodex);
  if (!codexSnap || codexSnap.history.length === 0) {
    lines.push(rt.reportNoCodex);
  } else {
    const recentHist: CodexHistoryEntry[] = codexSnap.history.slice(-12);
    for (const h of recentHist) {
      const d = new Date(h.ts);
      const tStr = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
      const tList = h.targets
        .map((t) => {
          const mLabel =
            t.mode === "read"
              ? rt.reportModeRead
              : t.mode === "write"
                ? rt.reportModeWrite
                : t.mode === "amber"
                  ? rt.reportModeAmber
                  : rt.reportModeError;
          return `${mLabel} ${linkOf(t.nodeId || t.query)}`;
        })
        .join(sep);
      lines.push(`- \`${tStr}\` [${h.state}] ${h.label || rt.reportActionDefault}${tList ? ` → ${tList}` : ""}`);
      if (h.alertReason) {
        lines.push(rt.reportAlertPrefix(h.alertReason));
      }
    }
  }

  lines.push("", rt.reportSecDiff);
  lines.push(rt.reportMatched(diff.matched.length, diff.matched.map((p) => linkOf(p)).join(sep) || rt.reportNone));
  lines.push(rt.reportMissed(diff.missed.length, diff.missed.slice(0, 10).map((p) => linkOf(p)).join(sep) || rt.reportNone));
  lines.push(rt.reportUnplanned(diff.unplanned.length, diff.unplanned.slice(0, 10).map((p) => linkOf(p)).join(sep) || rt.reportNone));
  if (diff.collisions.length > 0) {
    lines.push(rt.reportRiskAlerts(diff.collisions.length));
    for (const c of diff.collisions) {
      lines.push(`  - ${linkOf(c.nodeId)}: ${c.reason}`);
    }
  } else {
    lines.push(rt.reportRiskClean);
  }

  return lines.join("\n") + "\n";
}

export async function saveRoundBattleReportToVault(
  app: App,
  markdown: string,
  opts?: { folder?: string; language?: string; protectedPaths?: string[] }
): Promise<TFile | null> {
  const rt = getRuntimeStrings(opts?.language);
  const protectedPaths = opts?.protectedPaths || [];
  const rawFolder = (opts?.folder ?? "Agent-Pulse-Reports").trim();
  const folder = normalizePathSlash(rawFolder);
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const baseStem = `${rt.reportFilePrefix}-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  let stem = baseStem;
  let fullPath = folder ? `${folder}/${stem}.md` : `${stem}.md`;

  if (isPathProtected(fullPath, protectedPaths)) {
    new Notice(rt.reportFailedNotice("protected path"), 4500);
    return null;
  }

  try {
    if (folder && !(await app.vault.adapter.exists(folder))) {
      await app.vault.createFolder(folder);
    }
    let suffix = 2;
    while (await app.vault.adapter.exists(fullPath)) {
      stem = `${baseStem}-${suffix}`;
      fullPath = folder ? `${folder}/${stem}.md` : `${stem}.md`;
      suffix++;
    }
    if (isPathProtected(fullPath, protectedPaths)) {
      new Notice(rt.reportFailedNotice("protected path"), 4500);
      return null;
    }
    const created = await app.vault.create(fullPath, markdown);

    // Anti-orphan index update: append [[stem]] to reportFolder/索引.md (respecting isPathProtected)
    const indexPath = folder ? `${folder}/${rt.reportIndexFile}` : rt.reportIndexFile;
    if (!isPathProtected(indexPath, protectedPaths)) {
      try {
        const entryLine = `- [[${stem}]]`;
        const existingIdx = app.vault.getAbstractFileByPath(indexPath);
        if (existingIdx instanceof TFile) {
          const cur = await app.vault.read(existingIdx);
          if (!cur.includes(entryLine)) {
            const sepNl = cur.endsWith("\n") ? "" : "\n";
            await app.vault.modify(existingIdx, `${cur}${sepNl}${entryLine}\n`);
          }
        } else {
          await app.vault.create(indexPath, `---\ntype: agent-pulse-report-index\n---\n\n# Agent Pulse Reports\n\n${entryLine}\n`);
        }
      } catch {
        // Non-fatal index append failure
      }
    }

    void app.workspace.getLeaf(false).openFile(created);
    new Notice(rt.reportCreatedNotice(fullPath), 4500);
    return created;
  } catch (err) {
    new Notice(rt.reportFailedNotice(String(err)), 4500);
    return null;
  }
}

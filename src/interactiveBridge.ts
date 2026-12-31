import { kernel, words, floats, plan, putText, eraseText } from "./pulseKernel";
import { drawVessel, vesselCurve, vesselWidth, trimEnds, vesselExtendEase, vesselRetractRemain, vesselRetractAlpha, VESSEL_EXTEND_MS, VESSEL_RETRACT_MS, VesselStyle } from "./livingVessel";
import { redactExportText } from "./v24Guard";
import { App, Notice, TFile } from "obsidian";
import type { CodexHistoryEntry, CodexJellyfishInspectSnapshot, ScreenPoint } from "./codexJellyfish";
import { ActivityRecord, AgentProfile, BotSession, basenameOf, normalizePathSlash } from "./types";
import { getRuntimeStrings } from "./i18n";
import { cx } from "./codexI18n";
import { checkedNotePath } from "./types";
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
  nodeId?: string;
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

  public getActiveEndpointNodeIds(): string[] {
    const out = new Set<string>();
    for (const p of this.pulses) {
      if (p.nodeId) out.add(p.nodeId);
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
    behavior?: BubbleBehavior,
    nodeId?: string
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
      (p) => p.botId === botId && p.kind === kind && (p.nodeId || "") === (nodeId || "") && now - p.createdAt < 700
    );
    if (dup) {
      dup.createdAt = now;
      dup.label = label;
      if (nodeId) dup.nodeId = nodeId;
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
      nodeId,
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
      eyeR?: number;
      vesselTips?: VesselTips | null;
      onDropletFlow?: (send: boolean, receive: boolean, activeRgb?: string | null) => void;
      getBotAnchorPoint: (botId: string) => ScreenPoint | null;
      getBotTargetNodeId?: (botId: string) => string | null;
      codexNodeIds?: string[];
      harvestNodes?: ReadonlySet<string>;
      screenToWorld?: (pt: ScreenPoint) => ScreenPoint | null;
      worldToScreen?: (pt: ScreenPoint) => ScreenPoint | null;
      graphScale?: number;
      collisions: Array<{ nodeId: string; botId: string; botName: string; reason: string }>;
      coords: Map<string, ScreenPoint>;
      spotlightBotId?: string | null;
      repairModeOpen?: boolean;
      /** Unified pill collision boxes (node title labels etc.); capsule pills are shifted clear and registered here. */
      avoidBoxes?: Array<{ x1: number; y1: number; x2: number; y2: number }>;
      takeBeam?: () => boolean;
      onEndpoint?: (id: string, kind: CrossPulseKind) => void;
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
      ctx.save();
      for (const p of this.pulses) {
        // Lock real map endpoints ONCE when the pulse first renders; NEVER fabricate bystander nodes
        if (!p.pathLocked) {
          const explicitNode = p.nodeId && coords.has(p.nodeId) ? p.nodeId : null;
          const codexNode =
            (codexNodeIds || []).find((id) => coords.has(id) && id !== explicitNode) ||
            (codexNodeIds || []).find((id) => coords.has(id)) ||
            null;
          const rawBotNode = getBotTargetNodeId?.(p.botId) || null;
          const botNode = rawBotNode && coords.has(rawBotNode) ? rawBotNode : null;

          let nodeA: string | null = explicitNode || codexNode;
          let nodeB: string | null = null;
          if (explicitNode) {
            nodeB = (botNode && botNode !== explicitNode ? botNode : null) ||
              (codexNode && codexNode !== explicitNode ? codexNode : null);
          } else {
            nodeB = botNode && botNode !== nodeA ? botNode : null;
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
          } else if (explicitNode) {
            // Single real node (e.g. direct drag-drop dispatch or summon confirmation): anchor on explicitNode
            p.toNodeId = explicitNode;
            const sTo = coords.get(explicitNode);
            if (sTo && screenToWorld) p.toWorld = screenToWorld(sTo) || undefined;
            p.pathLocked = true;
          }
        }

        const to =
          (p.toNodeId ? coords.get(p.toNodeId) : undefined) ||
          (p.toWorld && worldToScreen ? worldToScreen(p.toWorld) : null);
        const from =
          (p.fromNodeId ? coords.get(p.fromNodeId) : undefined) ||
          (p.fromWorld && worldToScreen ? worldToScreen(p.fromWorld) : null) ||
          (p.nodeId && to ? (p.botId === "codex" ? brainPt : opts.getBotAnchorPoint(p.botId)) : null);
        if (!from || !to) continue;
        if (p.fromNodeId && p.toNodeId && (opts.harvestNodes?.has(p.fromNodeId) || opts.harvestNodes?.has(p.toNodeId))) continue;

        const t = Math.max(0, Math.min(1, (nowMs - p.createdAt) / p.durationMs));
        const isRepairPulse = p.kind === "scan" || p.kind === "heal" || p.kind === "shield";
        const dimMult =
          (repairModeOpen && !isRepairPulse) || (spotlightBotId && p.botId !== spotlightBotId)
            ? 0.14
            : 1;
        const fade = (t < 0.08 ? t / 0.08 : t > 0.94 ? (1 - t) / 0.06 : 1) * dimMult;
        // Node-to-node capillaries retract instead of fading, so the end fade must not cut them off.
        const capillaryPulse = !!opts.eyeR && !!(p.fromNodeId || p.fromWorld) && !(brainPt && from === brainPt);
        if (capillaryPulse ? dimMult <= 0.01 : fade <= 0.01) continue;
        if (opts.takeBeam && !opts.takeBeam()) continue;
        if (p.fromNodeId) opts.onEndpoint?.(p.fromNodeId,p.kind);
        if (p.toNodeId) opts.onEndpoint?.(p.toNodeId,p.kind);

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
          ctx.arc(from.x, from.y, srcGlowR * 0.6, 0, Math.PI * 2, true);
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
          ctx.arc(to.x, to.y, dstGlowR * 0.6, 0, Math.PI * 2, true);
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
        const eyeR = opts.eyeR ?? 14;
        const fromEye = !!brainPt && from === brainPt;
        const useVessel = !!opts.eyeR && (fromEye || !!(p.fromNodeId || p.fromWorld));
        // Section 17: from the eye only the heal vessel remains; summon / error pulses draw no vessel.
        const style: VesselStyle = fromEye ? "heal" : "capillary";
        const eyeVesselOk = !fromEye || p.kind === "heal";
        const ends = fromEye ? trimEnds(brainPt!, from === brainPt ? to : from, eyeR * 0.8, 6) : trimEnds(from, to, 5, 5);
        if (useVessel && ends && eyeVesselOk) {
          const elapsedP = nowMs - p.createdAt;
          let reach = Math.max(0.02, Math.min(1, t * 5));
          let vesselAlpha = fade;
          if (!fromEye) {
            // Section 22: node-to-node capillaries extend over 0.18s and retract over the last 0.22s instead of fading.
            reach = Math.max(0.001, vesselExtendEase(elapsedP / VESSEL_EXTEND_MS));
            vesselAlpha = dimMult;
            const rStart = p.durationMs - VESSEL_RETRACT_MS;
            if (elapsedP > rStart) {
              const ru = (elapsedP - rStart) / VESSEL_RETRACT_MS;
              reach *= vesselRetractRemain(ru);
              vesselAlpha *= vesselRetractAlpha(ru);
            }
          }
          drawVessel(ctx, {
            pts: vesselCurve(ends[0], ends[1], style, perfNow, p.botId.length, reach, fromEye ? 24 : 14),
            style, dark: isDarkTheme, width: vesselWidth(eyeR), alpha: vesselAlpha, now: perfNow, seed: p.botId.length, reach,
            core: fromEye ? undefined : route.core,
          });
        }
        for (let bi = 0; bi < (useVessel ? 0 : bubbleCount); bi++) {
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
            ctx.arc(to.x, to.y, flashR * 0.6, 0, Math.PI * 2, true);
            ctx.fillStyle = fg;
            ctx.fill();
          }
        }

        // Compact floating pill label near curve midpoint
        if (p.label) {
          const lx = cx;
          let ly = cy;
          ctx.font = "600 11px var(--font-interface, system-ui, sans-serif)";
          const tw = ctx.measureText(p.label).width;
          const pw = tw + 14;
          const ph = 20;
          if (opts.avoidBoxes) {
            const avoid = opts.avoidBoxes;
            const hits = (y: number) => avoid.some((b) => !(lx + pw / 2 < b.x1 - 4 || lx - pw / 2 > b.x2 + 4 || y + ph / 2 < b.y1 - 3 || y - ph / 2 > b.y2 + 3));
            if (hits(ly)) {
              const step = ph + 6;
              for (let k = 1; k <= 6 && hits(ly); k++) {
                if (!hits(cy - k * step)) ly = cy - k * step;
                else if (!hits(cy + k * step)) ly = cy + k * step;
              }
            }
            avoid.push({ x1: lx - pw / 2, y1: ly - ph / 2, x2: lx + pw / 2, y2: ly + ph / 2 });
          }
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
        // Compact zero-wide-halo conflict shield: tight pulsing crimson ring + inner amber guard + opposing brackets
        const r1 = 12.5 + pulse * 3.2;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, r1, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(220, 38, 38, ${(0.62 + pulse * 0.34).toFixed(2)})`;
        ctx.lineWidth = 2.1;
        ctx.setLineDash([]);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 9.2, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(245, 158, 11, 0.94)";
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Crisp left/right shield brackets
        const br = r1 + 2.5;
        ctx.strokeStyle = "rgba(220, 38, 38, 0.95)";
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, br, -Math.PI * 0.28, Math.PI * 0.28);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, br, Math.PI * 0.72, Math.PI * 1.28);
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
  const positions = new Map<string, number>();
  const ids: string[] = [];
  const index = (path: string) => {
    let id = positions.get(path);
    if (id === undefined) { id = ids.length; positions.set(path, id); ids.push(path); }
    return id;
  };
  type Owner = { botId: string; botName: string };
  const owners = new Map<number, Map<string, Owner>>();
  const rows: number[] = [];
  let ownerId = 0;
  for (const s of sessions.values()) {
    ownerId++;
    if (s.state === "unknown" || s.state === "idle") continue;
    const writes = new Set((s.writeTargets || []).map(resolveVaultPath).filter(Boolean));
    if (s.outputPath) writes.add(resolveVaultPath(s.outputPath));
    const reads = new Set((s.readTargets || []).map(resolveVaultPath).filter(Boolean));
    const declared = new Set([...writes,...reads,...(s.targetQueries || []).map(resolveVaultPath)]);
    for (const path of declared) {
      if (!path) continue;
      const write = kernel().beam_role(+writes.has(path), +reads.has(path), 0,
          +(!writes.size && s.direction === "write")) === 1;
      const id = index(path);
      rows.push(id, write ? ownerId : 0);
      if (write) {
        let group = owners.get(id);
        if (!group) owners.set(id, group = new Map());
        group.set(s.bot.id, { botId: s.bot.id, botName: s.bot.name || s.bot.id });
      }
    }
  }
  const split = rows.length / 2;
  for (const target of codexSnap?.targets || []) {
    if(target.dashed && !target.protectedHit) continue;
    const path = resolveVaultPath(target.nodeId || target.query); if (!path) continue;
    rows.push(index(path), +(target.mode === "write") | ((+(target.mode === "error")) << 1) | (+!!target.protectedHit << 2));
  }
  const planned: string[] = [], actual: string[] = [], matched: string[] = [], missed: string[] = [], unplanned: string[] = [], protectedHits: string[] = [];
  const collisions: PlanActualDiff["collisions"] = [];
  const result = { planned, actual, matched, missed, unplanned, collisions, protectedHits };
  if (!rows.length) return result;
  words(rows.length).set(rows);
  kernel().plan_actual(ids.length, split, rows.length / 2 - split);
  const flags = words(rows.length);
  for (let i = 0; i < ids.length; i++) {
    if (flags[i] & 1) planned.push(ids[i]);
    if (flags[i] & 64) missed.push(ids[i]);
  }
  for (const [i, group] of owners) {
    if (!(flags[i] & 8)) continue;
    const list = Array.from(group.values());
    collisions.push({      nodeId: ids[i], botId: list.map(o => o.botId).join("+"), botName: list.map(o => o.botName).join(" × "),
      reason: rt.botCollisionReason(list[0].botName, list.slice(1).map(o => o.botName).join(", "))    });
  }
  for (let j = 2 * split; j < rows.length; j += 2) {
    const i = rows[j], mode = rows[j + 1], path = ids[i];
    if (mode & 3 && flags[i] & 2) {
      actual.push(path);
      if (flags[i] & 32) matched.push(path);
      if (flags[i] & 128) unplanned.push(path);
      flags[i] &= ~2;
    }
    if (mode & 4 && flags[i] & 4) {
      protectedHits.push(path);
      collisions.push({ nodeId: path, botId: "codex", botName: "Codex", reason: rt.protectedHitReason });
      flags[i] &= ~4;
    }
  }
  for (let j = 2 * split; j < rows.length; j += 2) {
    const i = rows[j];
    if (!(rows[j + 1] & 1) || !(flags[i] & 16)) continue;
    for (const owner of owners.get(i)?.values() || []) {
      if (!collisions.some(c => c.nodeId === ids[i] && c.botId === owner.botId))
        collisions.push({ nodeId: ids[i], ...owner, reason: rt.collisionReason(owner.botName) });
    }
    flags[i] &= ~16;
  }
  return result;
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
  return plan<string>("report-link", [base, clean, dupBasenames.has(base.toLowerCase())]);
}

export function appendCappedJsonl(prev: string, line: string, maxLines = 200): string {
  const next = line.trim();
  const keep = Math.min(prev.length, Math.max(0, Math.floor(maxLines) - (next ? 1 : 0)));
  const data: string[] = [];
  if (keep) {
    words(2 * keep); putText(prev);
    try {
      const n = kernel().queue_rows(prev.length, keep);
      const offsets = words(2 * keep);
      for (let i = n - 1; i >= 0; i--)data.push(prev.slice(offsets[2 * i], offsets[2 * i + 1]));
    } finally { eraseText(prev.length); }
  }
  if (next && maxLines > 0) data.push(next);
  return data.length ? data.join("\n") + "\n" : "";
}

export async function dispatchNodesToBot(
  app: App,
  bot: AgentProfile,
  nodePaths: string[],
  actionHint?: string,
  language?: string
): Promise<string | null> {
  const rt = getRuntimeStrings(language);
  const hint = actionHint || rt.defaultActionHint;
  const unique = Array.from(new Set(nodePaths.filter(Boolean)));
  const payloadText = plan<string>("dispatch-text", [rt.dispatchPrompt(bot.name, bot.id, hint),
  unique.map(p => [basenameOf(p), p])]);

  let copied = false;
  let queued = false;
  try {
    await navigator.clipboard.writeText(payloadText);
    copied = true;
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
    const prev = exists ? await adapter.read(queuePath) : "";
    await adapter.write(queuePath, appendCappedJsonl(prev, line, 200));
    queued = true;
  } catch {
    // best-effort local queue
  }

  new Notice([bot.name, cx(language, copied ? "copied" : "copyFail"),
    cx(language, queued ? "queued" : "queueFail")].join(" · "), 4200);
  return copied || queued ? payloadText : null;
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

/** Both report commands use create-only writes. Even if another client wins
 * a race after exists(), the host must never modify the competing note. */
export async function createFreshReport(app: App, markdown:string, base:string, rawFolder?:string,
    language?:string, protectedPaths:string[]=[]): Promise<TFile|null> {
  const folder=normalizePathSlash(rawFolder ?? "Agent-Pulse-Reports");
  const pathFor=(stem:string)=>checkedNotePath(folder,stem,protectedPaths,code=>new Error(cx(language,code)));
  try {
    let destination=pathFor(base);
    if (folder && !(await app.vault.adapter.exists(folder))) await app.vault.createFolder(folder);
    for(let i=2;await app.vault.adapter.exists(destination);i++) destination=pathFor(base+"-"+i);
    return await app.vault.create(destination,redactExportText(markdown));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    new Notice(getRuntimeStrings(language).reportFailedNotice(redactExportText(message)),4500);
    return null;
  }
}

export async function saveRoundBattleReportToVault(
  app: App,
  markdown: string,
  opts?: { folder?: string; language?: string; protectedPaths?: string[] }
): Promise<TFile | null> {
  const rt = getRuntimeStrings(opts?.language);
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const baseStem = `${rt.reportFilePrefix}-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const created=await createFreshReport(app,markdown,baseStem,opts?.folder,opts?.language,opts?.protectedPaths);
  if(created) {
    void app.workspace.getLeaf(false).openFile(created);
    new Notice(rt.reportCreatedNotice(created.path),4500);
  }
  return created;
}

// ============================================================
// Wave 2: Tri-party Relay Collaboration, Physical Feedback & Unified Timeline
// ============================================================

export type RelayDirection = "bot-to-codex" | "codex-to-bot";

export interface TriPartyRelayEvent {
  taskId?: string;
  id: string;
  nodeId: string;
  direction: RelayDirection;
  botId: string;
  botName: string;
  botAction: string;
  codexMode: string;
  createdAt: number;
  sparkUntilMs: number;
}

export class TriPartyRelayTracker {
  private lastBotTouch = new Map<string, { botId: string; botName: string; action: string; ts: number; taskId?: string }>();
  private lastCodexTouch = new Map<string, { mode: string; ts: number; taskId?: string }>();
  private relays: TriPartyRelayEvent[] = [];
  private seq = 0;
  private readonly windowMs: number;

  constructor(windowMs = 120_000) {
    this.windowMs = windowMs;
  }

  public recordBotTouch(
    nodeId: string,
    botId: string,
    botName: string,
    action: string,
    nowMs = Date.now(),
    taskId?: string
  ): TriPartyRelayEvent | null {
    const clean = normalizePathSlash(nodeId);
    if (!clean || !botId || botId === "local-edit") return null;
    this.lastBotTouch.set(clean, { botId, botName: botName || botId, action, ts: nowMs, taskId });
    const prevCodex = this.lastCodexTouch.get(clean);
    const route = kernel().relay(nowMs, prevCodex?.ts ?? NaN, this.windowMs, +(!!taskId && taskId === prevCodex?.taskId));
    if (prevCodex && route) {
      return this.emitRelay(clean, "codex-to-bot", botId, botName || botId, action, prevCodex.mode, nowMs,
        route === 2 ? taskId : undefined);
    }
    return null;
  }

  public recordCodexTouch(
    nodeId: string,
    mode: string,
    nowMs = Date.now(),
    taskId?: string
  ): TriPartyRelayEvent | null {
    const clean = normalizePathSlash(nodeId);
    if (!clean) return null;
    this.lastCodexTouch.set(clean, { mode, ts: nowMs, taskId });
    const prevBot = this.lastBotTouch.get(clean);
    const route = kernel().relay(nowMs, prevBot?.ts ?? NaN, this.windowMs, +(!!taskId && taskId === prevBot?.taskId));
    if (prevBot && route) {
      return this.emitRelay(clean, "bot-to-codex", prevBot.botId, prevBot.botName, prevBot.action, mode, nowMs,
        route === 2 ? taskId : undefined);
    }
    return null;
  }

  private emitRelay(
    nodeId: string,
    direction: RelayDirection,
    botId: string,
    botName: string,
    botAction: string,
    codexMode: string,
    nowMs: number,
    taskId?: string
  ): TriPartyRelayEvent | null {
    const stamps = floats(this.relays.length);
    for (let i = 0; i < this.relays.length; i++) {
      const r = this.relays[i];
      stamps[i] = r.nodeId === nodeId && r.direction === direction && r.botId === botId && r.taskId === taskId ? r.createdAt : -Infinity;
    }
    const dup = this.relays[kernel().relay_match(this.relays.length, nowMs)];
    if (dup) {
      dup.createdAt = nowMs;
      dup.sparkUntilMs = nowMs + 3200;
      return dup;
    }
    const ev: TriPartyRelayEvent = {
      taskId,
      id: `relay-${++this.seq}`,
      nodeId,
      direction,
      botId,
      botName,
      botAction,
      codexMode,
      createdAt: nowMs,
      sparkUntilMs: nowMs + 3200,
    };
    this.relays.unshift(ev);
    if (this.relays.length > 60) this.relays.length = 60;
    return ev;
  }

  public getRecentRelaysForNode(nodeId: string, nowMs = Date.now(), maxAgeMs = 300_000): TriPartyRelayEvent[] {
    const clean = normalizePathSlash(nodeId).toLowerCase();
    return this.relays.filter(
      (r) => r.nodeId.toLowerCase() === clean && nowMs - r.createdAt <= maxAgeMs
    );
  }

  public getAllRelays(): TriPartyRelayEvent[] {
    return this.relays.slice();
  }

  public handleNoteDeleted(rawPath: string): void {
    const clean = normalizePathSlash(rawPath);
    const lower = clean.toLowerCase();
    this.lastBotTouch.delete(clean);
    this.lastCodexTouch.delete(clean);
    this.relays = this.relays.filter((r) => r.nodeId.toLowerCase() !== lower);
  }

  public handleNoteRenamed(oldPath: string, newPath: string): void {
    const oldClean = normalizePathSlash(oldPath);
    const newClean = normalizePathSlash(newPath);
    if (!oldClean || !newClean || oldClean === newClean) return;
    const b = this.lastBotTouch.get(oldClean);
    if (b) {
      this.lastBotTouch.set(newClean, b);
      this.lastBotTouch.delete(oldClean);
    }
    const c = this.lastCodexTouch.get(oldClean);
    if (c) {
      this.lastCodexTouch.set(newClean, c);
      this.lastCodexTouch.delete(oldClean);
    }
    const oldLower = oldClean.toLowerCase();
    for (const r of this.relays) {
      if (r.nodeId.toLowerCase() === oldLower) r.nodeId = newClean;
    }
  }

  public renderSparks(
    ctx: CanvasRenderingContext2D,
    coords: Map<string, ScreenPoint>,
    perfNow: number,
    nowMs: number,
    isDarkTheme: boolean
  ): boolean {
    let drew = false;
    ctx.save();
    for (const r of this.relays) {
      if (nowMs >= r.sparkUntilMs) continue;
      const pt = coords.get(r.nodeId);
      if (!pt) continue;
      const duration = Math.max(1, r.sparkUntilMs - r.createdAt);
      const t = Math.max(0, Math.min(1, (nowMs - r.createdAt) / duration));
      const fade = 1 - t * t;
      const spin = perfNow * 0.0065;
      const rOuter = 11 + t * 6.5;
      const rInner = 8.5 + Math.sin(t * Math.PI) * 2.5;

      // Dual-tone compact relay ring (emerald Bot + cyan Codex, zero blurry halo)
      ctx.globalAlpha = 0.88 * fade;
      ctx.strokeStyle = isDarkTheme ? "#34d399" : "#059669";
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, rOuter, spin, spin + Math.PI * 0.85);
      ctx.stroke();

      ctx.strokeStyle = isDarkTheme ? "#38bdf8" : "#0284c7";
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, rOuter, spin + Math.PI, spin + Math.PI * 1.85);
      ctx.stroke();

      // 4 crisp relay spark ticks
      ctx.lineWidth = 1.6;
      for (let k = 0; k < 4; k++) {
        const ang = spin * 1.4 + (k * Math.PI) / 2;
        const x1 = pt.x + Math.cos(ang) * rInner;
        const y1 = pt.y + Math.sin(ang) * rInner;
        const x2 = pt.x + Math.cos(ang) * (rOuter + 3.2);
        const y2 = pt.y + Math.sin(ang) * (rOuter + 3.2);
        ctx.strokeStyle = k % 2 === 0 ? (isDarkTheme ? "#6ee7b7" : "#059669") : (isDarkTheme ? "#7dd3fc" : "#0284c7");
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
      drew = true;
    }
    ctx.restore();
    return drew;
  }
}

export type PhysicalFeedbackKind = "read" | "write" | "error";

export function classifyPhysicalFeedback(action: string): PhysicalFeedbackKind {
  return plan<PhysicalFeedbackKind>("feedback", (action || "").toLowerCase().trim());
}

interface NodeFeedbackImpulse {
  nodeId: string;
  kind: PhysicalFeedbackKind;
  createdAt: number;
  durationMs: number;
}

export class NodePhysicalFeedbackLayer {
  private impulses: NodeFeedbackImpulse[] = [];

  public trigger(nodeId: string, actionOrKind: string, nowMs = Date.now()): PhysicalFeedbackKind {
    const clean = normalizePathSlash(nodeId);
    const kind = classifyPhysicalFeedback(actionOrKind);
    if (!clean) return kind;
    const durationMs = kind === "error" ? 1350 : kind === "write" ? 1150 : 900;
    // Deduplicate rapid same-node same-kind triggers within 180ms
    const dup = this.impulses.find(
      (i) => i.nodeId === clean && i.kind === kind && nowMs - i.createdAt < 180
    );
    if (dup) {
      dup.createdAt = nowMs;
      return kind;
    }
    this.impulses.push({ nodeId: clean, kind, createdAt: nowMs, durationMs });
    if (this.impulses.length > 48) {
      this.impulses.splice(0, this.impulses.length - 48);
    }
    return kind;
  }

  public clear(): void {
    this.impulses = [];
  }

  public render(
    ctx: CanvasRenderingContext2D,
    coords: Map<string, ScreenPoint>,
    _perfNow: number,
    nowMs: number,
    isDarkTheme: boolean
  ): boolean {
    if (this.impulses.length === 0) return false;
    this.impulses = this.impulses.filter((i) => nowMs - i.createdAt < i.durationMs);
    if (this.impulses.length === 0) return false;

    let drew = false;
    ctx.save();
    for (const imp of this.impulses) {
      const pt = coords.get(imp.nodeId);
      if (!pt) continue;
      const t = Math.max(0, Math.min(1, (nowMs - imp.createdAt) / imp.durationMs));
      const fade = 1 - t;

      if (imp.kind === "read") {
        // Gentle subtle read pulse: thin rotating dashed cyan current ring
        const r = 9.0 + Math.sin(t * Math.PI) * 3.0;
        ctx.globalAlpha = 0.58 * fade;
        ctx.strokeStyle = isDarkTheme ? "#38bdf8" : "#0284c7";
        ctx.lineWidth = 1.1;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        drew = true;
      } else if (imp.kind === "write") {
        // Crisp damped micro-bounce + snappy emerald landing ring
        const bounce = Math.sin(t * Math.PI * 2.5) * Math.exp(-t * 3.2);
        const r = 9.5 + Math.abs(bounce) * 5.5 + t * 3.5;
        ctx.globalAlpha = 0.85 * fade;
        ctx.strokeStyle = isDarkTheme ? "#34d399" : "#059669";
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
        ctx.stroke();
        // Snappy inner landing dot ring
        ctx.globalAlpha = 0.65 * Math.max(0, 1 - t * 1.6);
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 6.5 + t * 2.0, 0, Math.PI * 2);
        ctx.stroke();
        drew = true;
      } else {
        // Delete / Error: brief high-contrast crimson flash + 4 compact alert ticks
        const flash = 0.5 + 0.5 * Math.cos(t * Math.PI * 4);
        const r = 10.5 + t * 4.5;
        ctx.globalAlpha = (0.45 + 0.5 * flash) * fade;
        ctx.strokeStyle = "#dc2626";
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
        ctx.stroke();
        for (let k = 0; k < 4; k++) {
          const ang = (k * Math.PI) / 2 + Math.PI / 4;
          ctx.beginPath();
          ctx.moveTo(pt.x + Math.cos(ang) * (r - 2), pt.y + Math.sin(ang) * (r - 2));
          ctx.lineTo(pt.x + Math.cos(ang) * (r + 3.5), pt.y + Math.sin(ang) * (r + 3.5));
          ctx.stroke();
        }
        drew = true;
      }
    }
    ctx.restore();
    return drew;
  }
}

export function getNodeConflicts(
  diff: PlanActualDiff | null,
  nodeId: string
): PlanActualDiff["collisions"] {
  if (!diff || !nodeId) return [];
  const clean = normalizePathSlash(nodeId).toLowerCase();
  return diff.collisions.filter((c) => normalizePathSlash(c.nodeId).toLowerCase() === clean);
}

export interface UnifiedTimelineEntry {
  ts: number;
  source: "bot" | "codex" | "relay" | "conflict";
  label: string;
  nodeIds: string[];
  botId?: string;
  botRecord?: ActivityRecord;
  codexEntry?: CodexHistoryEntry;
  relayEvent?: TriPartyRelayEvent;
}

export function mergeUnifiedTimeline(opts: {
  botRecords: ReadonlyArray<ActivityRecord>;
  codexHistory: ReadonlyArray<CodexHistoryEntry>;
  relays?: ReadonlyArray<TriPartyRelayEvent>;
  filterTaskId?: string;
  maxItems?: number;
}): UnifiedTimelineEntry[] {
  const out: UnifiedTimelineEntry[] = [];
  for (const r of opts.botRecords) {
    if (opts.filterTaskId && r.taskId !== opts.filterTaskId) continue;
    out.push({
      ts: r.ts,
      source: "bot",
      label: r.notePath || r.botName,
      nodeIds: r.notePath ? [normalizePathSlash(r.notePath)] : [],
      botId: r.botId,
      botRecord: r,
    });
  }
  for (const c of opts.codexHistory) {
    if (opts.filterTaskId && c.taskId !== opts.filterTaskId) continue;
    const ids = (c.targets || []).map((t) => normalizePathSlash(t.nodeId || t.query)).filter(Boolean);
    out.push({
      ts: c.ts,
      source: c.protectedHit || c.state === "error" ? "conflict" : "codex",
      label: c.label || c.state,
      nodeIds: ids,
      codexEntry: c,
    });
  }
  for (const rel of opts.relays || []) {
    if (opts.filterTaskId && rel.taskId !== opts.filterTaskId) continue;
    out.push({
      ts: rel.createdAt,
      source: "relay",
      label: `${rel.botName} ↔ Codex`,
      nodeIds: [normalizePathSlash(rel.nodeId)],
      botId: rel.botId,
      relayEvent: rel,
    });
  }
  const v = floats(out.length);
  for (let i = 0; i < out.length; i++)v[i] = out[i].ts;
  const count = kernel().replay_order(out.length, Math.max(0, opts.maxItems ?? 120));
  const sorted = floats(out.length);
  return Array.from({ length: count }, (_, i) => out[sorted[i]]);
}

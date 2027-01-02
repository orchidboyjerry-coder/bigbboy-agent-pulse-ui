import { ink, blend } from "./theme";
import { floats, kernel } from "./pulseKernel";
export interface Flow {phase:number;power:number}
export class VesselClock implements Flow {
  phase=0;
  power=0;
  hz=0;
  private energy=0;
  private last?:number;
  private signals=0;
  signal(count=1){this.signals+=count}
  step(now:number,active:boolean,reduced:boolean){
    const frame=floats(4);
    kernel().flow_step(this.phase,this.energy,now-(this.last??now),this.signals,+active,+reduced);
    this.phase=frame[0];this.energy=frame[1];this.power=frame[2];this.hz=frame[3];
    this.signals=0;this.last=now;
  }
}

type Pt = { x: number; y: number };

/** Section 17: vessels stay only for real traffic between the eyeball and nodes. */
export type VesselStyle = "patrol" | "write" | "read" | "heal" | "error" | "capillary" | "grapple" | "search";

interface Palette { wall: string; glow: string; core: string }

export function vesselPalette(style: VesselStyle, dark: boolean): Palette {
  const role = style === "error" ? "red" : style === "heal" ? "green" : style === "write" || style === "grapple" ? "artery" : "vein";
  return {
    wall: ink(role),
    glow: blend(role, "bright", dark ? .14 : .08),
    core: blend(role, "bright", dark ? .52 : .62),
  };
}

/** Section 19: ~60% of the old width (old: eyeR * 0.22 clamped 4..9). */
export function vesselWidth(eyeR: number): number {
  return kernel().vessel_width(eyeR);
}

export const VESSEL_EXTEND_MS = 180;
export const VESSEL_RETRACT_MS = 220;
export const VESSEL_STAGGER_MS = 30;

/** Extend: 0.18s, quadratic ease-out (fast then slow). */
export function vesselExtendEase(u: number): number {
  return kernel().growth(u);
}

/** Retract: remaining reach over 0.22s, slow -> fast -> stop (smoothstep). */
export function vesselRetractRemain(u: number): number {
  return kernel().shrink(u);
}

/** Opacity while retracting: stays opaque, fades only in the last 20%. */
export function vesselRetractAlpha(u: number): number {
  return kernel().fade(u);
}

/**
 * Reach of vessel i out of n that extend together (stagger 0.03s each).
 * extendMs: time since the group started extending. retractMs: time since the group started
 * retracting (<0 while not retracting). heldReach: reach when retraction began.
 * Retraction runs in reverse order.
 */
export function vesselGroupReach(i: number, n: number, extendMs: number, retractMs: number, heldReach = 1): { reach: number; alpha: number; retracting: boolean } {
  const v = floats(2); kernel().reach(i, n, extendMs, retractMs, heldReach);
  return { reach: v[0], alpha: v[1], retracting: retractMs >= 0 };
}


export function vesselCurve(a: Pt, b: Pt, style: VesselStyle, now: number, seed = 0, reach = 1, segs = 24): Pt[] {
  const v = floats(2 * (Math.max(2, Math.ceil(segs)) + 1));
  const count = kernel().vessel_curve(a.x, a.y, b.x, b.y, style === "capillary" ? 1 : style === "grapple" ? 2 : 0, now, seed, reach, segs);
  const pts: Pt[] = [];
  for (let i = 0; i < count; i++)pts.push({ x: v[2 * i], y: v[2 * i + 1] });
  return pts;
}

export interface VesselOpts {
  pts: Pt[];
  style: VesselStyle;
  dark: boolean;
  width: number;
  alpha: number;
  now: number;
  flow?: Flow;
  seed?: number;
  core?: string;
  palette?: Palette;
  forks?: number;
  reach?: number;
  /** Number of vessels extending at the same time; 3 or more leaves one fork each. */
  concurrent?: number;
}

export function drawVessel(ctx: CanvasRenderingContext2D, o: VesselOpts): void {
  const { pts, style, alpha, now } = o;
  const n = pts.length - 1;
  if (n < 1 || alpha <= 0.01) return;
  const seed = o.seed ?? 0;
  const pal = o.palette ?? vesselPalette(style, o.dark);
  const core = o.core ?? pal.core;
  const reach = Math.max(0, Math.min(1, o.reach ?? 1));
  if (reach <= 0.005) return;
  const scale = style === "capillary" ? 0.5 : 1;
  const W = o.width * scale;
  const inward = style === "read" || style === "patrol" || style === "search";
  const period = style === "patrol" ? 1480 : 800; // Local checks flow more slowly than file I/O.
  const phase=(o.flow?.phase??now/period)+seed*.19;
  const power=o.flow?.power??(now?0.6:0);
  const profile = floats(n * 7);
  kernel().vessel_profile(n,W,alpha,style==="search"?4:inward?1:style==="heal"?2:style==="capillary"?3:0,phase,reach,power);
  const surgeAt = (u: number, ph: number): number => {
    // Heartbeat bulge travelling along the vessel.
    const c = inward ? 1 - ((ph % 1) + 1) % 1 : ((ph % 1) + 1) % 1;
    const d = Math.abs(u - c);
    const dd = Math.min(d, 1 - d);
    return Math.exp(-(dd * dd) / 0.012);
  };

  ctx.save();
  ctx.setLineDash([]);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  for (let k = 0; k < n; k++) {
    const idx = k * 7, w = profile[idx];
    const p0 = pts[k], p1 = pts[k + 1];
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.globalAlpha = profile[idx + 1];
    ctx.strokeStyle = pal.glow;
    ctx.lineWidth = w * 1.95;
    ctx.stroke();
    ctx.globalAlpha = profile[idx + 2];
    ctx.strokeStyle = pal.wall;
    ctx.lineWidth = w;
    ctx.stroke();
    ctx.globalAlpha = profile[idx + 3];
    ctx.strokeStyle = core;
    ctx.lineWidth = profile[idx + 4];
    ctx.stroke();
    if (profile[idx + 5] > 0) {
      ctx.globalAlpha = profile[idx + 5];
      ctx.strokeStyle = ink("bright");
      ctx.lineWidth = profile[idx + 6];
      ctx.stroke();
    }
  }

  const baseForks = o.forks ?? (style === "capillary" ? 0 : 2);
  const forkCount = (o.concurrent ?? 1) >= 3 ? Math.min(1, baseForks) : baseForks;
  if (forkCount > 0) {
    const at = [0.42, 0.68, 0.86, 0.55];
    for (let f = 0; f < forkCount; f++) {
      const fu = at[f % at.length];
      // Forks grow only after the tip has passed them; on retract they shrink first.
      const grown = Math.max(0, Math.min(1, (reach - fu) / 0.1));
      if (grown <= 0.02) continue;
      const idx = Math.max(1, Math.min(n - 1, Math.round((fu / reach) * n)));
      const p = pts[idx], q = pts[Math.min(n, idx + 1)], r = pts[Math.max(0, idx - 1)];
      const side = (f + seed) % 2 === 0 ? 1 : -1;
      const ang = Math.atan2(q.y - r.y, q.x - r.x) + side * (0.5 + 0.08 * Math.sin(now * 0.002 + f));
      const L = W * (3.4 - f * 0.45) * grown;
      const mx = p.x + Math.cos(ang + side * 0.35) * L * 0.55, my = p.y + Math.sin(ang + side * 0.35) * L * 0.55;
      const tx = p.x + Math.cos(ang) * L, ty = p.y + Math.sin(ang) * L;
      const fill = surgeAt(fu, phase - (inward ? -0.12 : 0.15));
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.quadraticCurveTo(mx, my, tx, ty);
      ctx.globalAlpha = 0.85 * alpha;
      ctx.strokeStyle = pal.wall;
      ctx.lineWidth = Math.max(0.7, W * 0.3 * (1 - fu * 0.4));
      ctx.stroke();
      ctx.globalAlpha = (0.25 + 0.7 * fill) * alpha;
      ctx.strokeStyle = core;
      ctx.lineWidth = Math.max(0.4, W * 0.12);
      ctx.stroke();
    }
  }

  // Bright tip while extending or retracting.
  if (reach < 0.999) {
    const tip = pts[n];
    ctx.globalAlpha = 0.95 * alpha;
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, Math.max(0.8, W * 0.8), 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.8 * alpha;
    ctx.fillStyle = ink("bright");
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, Math.max(0.4, W * 0.35), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** A single fading glint, driven by the existing contact clock. */
export function drawContactLight(ctx: CanvasRenderingContext2D, c: Pt, r: number, ageMs: number,
  color: string, alpha: number, reduced = false): void {
  if (reduced || ageMs < 0 || ageMs >= 320 || alpha <= 0 || !ctx.createRadialGradient) return;
  const power = 1 - kernel().ease_out(ageMs / 320);
  const extent = Math.max(8, Math.min(42, r + 5));
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.scale(2.6 + 1.2 * power, 0.105);
  const light = ctx.createRadialGradient(0, 0, 0, 0, 0, extent);
  light.addColorStop(0, ink("bright"));
  light.addColorStop(0.26, color);
  light.addColorStop(1, "transparent");
  ctx.fillStyle = light;
  ctx.globalAlpha = 0.95 * alpha * power;
  ctx.fillRect(-extent, -extent, extent * 2, extent * 2);
  ctx.restore();
}

/** Brief flash of the node outer ring right after a vessel tip touches it, then it settles. */
export function drawTouchFlash(ctx: CanvasRenderingContext2D, c: Pt, r: number, ageMs: number, color: string, alpha = 1): void {
  if (ageMs < 0 || ageMs > 320) return;
  const u = ageMs / 320;
  ctx.save();
  ctx.setLineDash([]);
  ctx.globalAlpha = (1 - u) * 0.9 * alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.2 + 1.6 * (1 - u);
  ctx.beginPath();
  ctx.arc(c.x, c.y, r + 2 + u * 5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/** Four fine vessels wrapping around a healed node. */
export function drawHealWrap(ctx: CanvasRenderingContext2D, c: Pt, r: number, from: Pt, dark: boolean, alpha: number, now: number): void {
  const pal = vesselPalette("heal", dark);
  const base = Math.atan2(from.y - c.y, from.x - c.x);
  ctx.save();
  ctx.lineCap = "round";
  ctx.setLineDash([]);
  for (let i = 0; i < 4; i++) {
    const dir = i % 2 ? 1 : -1;
    const rr = r + 2 + (i >> 1) * 3;
    const span = (1.4 + (i >> 1) * 0.6) * (0.9 + 0.1 * Math.sin(now * 0.006 + i));
    ctx.beginPath();
    ctx.arc(c.x, c.y, rr, base, base + dir * span, dir < 0);
    ctx.globalAlpha = 0.85 * alpha;
    ctx.strokeStyle = pal.wall;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.globalAlpha = 0.7 * alpha;
    ctx.strokeStyle = pal.core;
    ctx.lineWidth = 0.6;
    ctx.stroke();
  }
  ctx.restore();
}

export function trimEnds(a: Pt, b: Pt, ra: number, rb: number): [Pt, Pt] | null {
  const v = floats(4);
  if (!kernel().trim(a.x, a.y, b.x, b.y, ra, rb, 2)) return null;
  return [{ x: v[0], y: v[1] }, { x: v[2], y: v[3] }];
}

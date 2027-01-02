import { ink, blend } from "./theme";
import { floats, kernel } from "./pulseKernel";
export interface Flow {phase:number;power:number;hz?:number}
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
  /** Number of concurrent routes. */
  concurrent?: number;
}

export function drawVessel(ctx: CanvasRenderingContext2D,o:VesselOpts):void{
  const n=o.pts.length;
  if(n<2||o.alpha<=.005)return;
  const pal=o.palette??vesselPalette(o.style,o.dark);
  const inward=o.style==="read"||o.style==="patrol"||o.style==="search";
  const power=o.flow?.power??.42;
  const phase=(o.flow?.phase??o.now/1600)+(o.seed??0)*.17;
  const v=floats(n*6+12);
  for(let i=0;i<n;i++){v[2*i]=o.pts[i].x;v[2*i+1]=o.pts[i].y}
  const count=kernel().vessel_profile(n,power,phase,+inward,+(o.style==="search"),+(o.flow?.hz===0));
  const first=2*n,end=n*6;
  ctx.save();ctx.globalAlpha=.55*Math.min(1,o.alpha);ctx.fillStyle=pal.wall;
  ctx.beginPath();
  ctx.moveTo(v[first],v[first+1]);
  for(let i=first+4;i<end;i+=4)ctx.lineTo(v[i],v[i+1]);
  for(let i=end-2;i>first;i-=4)ctx.lineTo(v[i],v[i+1]);
  ctx.closePath();ctx.fill();
  for(let i=end;i<end+count*4;i+=4){
    ctx.globalAlpha=Math.min(1,o.alpha)*v[i+3]*(.46+.42*power);
    ctx.fillStyle=pal.core;ctx.beginPath();ctx.arc(v[i],v[i+1],v[i+2],0,Math.PI*2);ctx.fill();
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

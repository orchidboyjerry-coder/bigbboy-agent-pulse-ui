type Pt = { x: number; y: number };

/** Section 17: vessels stay only for real traffic between the eyeball and nodes. */
export type VesselStyle = "patrol" | "write" | "read" | "heal" | "capillary" | "grapple";

interface Palette { wall: string; glow: string; core: string }

export function vesselPalette(style: VesselStyle, dark: boolean): Palette {
  switch (style) {
    case "patrol": return dark ? { wall: "#a8324a", glow: "#c23a55", core: "#56e4d6" } : { wall: "#8a2234", glow: "#a8324a", core: "#22c7b8" };
    case "read": return dark ? { wall: "#3f8fc8", glow: "#4895c9", core: "#7dd3fc" } : { wall: "#0284c7", glow: "#0ea5e9", core: "#bae6fd" };
    case "heal": return dark ? { wall: "#1fae7f", glow: "#34d399", core: "#a7f3d0" } : { wall: "#059669", glow: "#10b981", core: "#d1fae5" };
    case "capillary": return dark ? { wall: "#b04a60", glow: "#c23a55", core: "#7ee8dc" } : { wall: "#9b3448", glow: "#a8324a", core: "#5eead4" };
    default: return dark ? { wall: "#d9454f", glow: "#e05252", core: "#ff9aa8" } : { wall: "#d01c45", glow: "#e11d48", core: "#ffc0cc" };
  }
}

/** Section 19: ~60% of the old width (old: eyeR * 0.22 clamped 4..9). */
export function vesselWidth(eyeR: number): number {
  return Math.max(2.4, Math.min(5.5, eyeR * 0.13));
}

export const VESSEL_EXTEND_MS = 180;
export const VESSEL_RETRACT_MS = 220;
export const VESSEL_STAGGER_MS = 30;

/** Extend: 0.18s, quadratic ease-out (fast then slow). */
export function vesselExtendEase(u: number): number {
  const t = Math.max(0, Math.min(1, u));
  return 1 - (1 - t) * (1 - t);
}

/** Retract: remaining reach over 0.22s, slow -> fast -> stop (smoothstep). */
export function vesselRetractRemain(u: number): number {
  const t = Math.max(0, Math.min(1, u));
  return 1 - t * t * (3 - 2 * t);
}

/** Opacity while retracting: stays opaque, fades only in the last 20%. */
export function vesselRetractAlpha(u: number): number {
  const t = Math.max(0, Math.min(1, u));
  return t <= 0.8 ? 1 : Math.max(0, (1 - t) / 0.2);
}

/**
 * Reach of vessel i out of n that extend together (stagger 0.03s each).
 * extendMs: time since the group started extending. retractMs: time since the group started
 * retracting (<0 while not retracting). heldReach: reach when retraction began.
 * Retraction runs in reverse order.
 */
export function vesselGroupReach(i: number, n: number, extendMs: number, retractMs: number, heldReach = 1): { reach: number; alpha: number; retracting: boolean } {
  if (retractMs >= 0) {
    const order = Math.max(0, n - 1 - i);
    const u = (retractMs - order * VESSEL_STAGGER_MS) / VESSEL_RETRACT_MS;
    return { reach: heldReach * vesselRetractRemain(u), alpha: vesselRetractAlpha(u), retracting: true };
  }
  const u = (extendMs - i * VESSEL_STAGGER_MS) / VESSEL_EXTEND_MS;
  return { reach: vesselExtendEase(u), alpha: 1, retracting: false };
}

const TAU = Math.PI * 2;

export function vesselCurve(a: Pt, b: Pt, style: VesselStyle, now: number, seed = 0, reach = 1, segs = 24): Pt[] {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  const side = seed % 2 === 0 ? 1 : -1;
  const sway = Math.sin((now / 3000) * TAU + seed * 1.3);
  const amp = style === "capillary" ? Math.min(6, len * 0.05) : style === "grapple" ? Math.min(8, len * 0.06) : Math.min(22, len * 0.14);
  const out: Pt[] = [];
  const rr = Math.max(0, Math.min(1, reach));
  const n = Math.max(2, Math.round(segs * rr));
  for (let k = 0; k <= n; k++) {
    const u = (k / n) * rr;
    const env = Math.sin(u * Math.PI);
    let off = side * amp * (0.75 + 0.25 * sway) * env;
    if (style !== "capillary") off += Math.sin(u * TAU - (now / 3000) * TAU + seed) * amp * 0.55 * env;
    out.push({ x: a.x + dx * u + nx * off, y: a.y + dy * u + ny * off });
  }
  return out;
}

export interface VesselOpts {
  pts: Pt[];
  style: VesselStyle;
  dark: boolean;
  width: number;
  alpha: number;
  now: number;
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
  const inward = style === "read";
  const period = 800; // heartbeat every 0.8s (section 19)
  const phase = now / period + seed * 0.27;
  const kind = inward ? "vein" : "artery";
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
    const u = ((k + 0.5) / n) * reach;
    let surge: number;
    if (style === "heal") {
      const c = phase % 1;
      const d = Math.abs(((u - c + 1.5) % 1) - 0.5);
      const d2 = Math.abs(((u - c + 1) % 1) - 0.5);
      surge = Math.max(Math.exp(-(d * d) / 0.012), 0.8 * Math.exp(-(d2 * d2) / 0.012));
    } else {
      surge = surgeAt(u, phase);
    }
    let taper = 1 - 0.6 * u;
    if (style === "capillary") taper = 1 - 0.25 * Math.abs(u - 0.5) * 2;
    const w = Math.max(0.9, W * taper * (1 + 0.4 * surge));
    const p0 = pts[k], p1 = pts[k + 1];
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.globalAlpha = (0.14 + 0.16 * surge) * alpha;
    ctx.strokeStyle = pal.glow;
    ctx.lineWidth = w * 1.6;
    ctx.stroke();
    ctx.globalAlpha = (0.88 + 0.1 * surge) * alpha;
    ctx.strokeStyle = pal.wall;
    ctx.lineWidth = w;
    ctx.stroke();
    ctx.globalAlpha = Math.min(1, (0.35 + 0.65 * surge) * alpha);
    ctx.strokeStyle = core;
    ctx.lineWidth = Math.max(0.6, w * (0.3 + 0.25 * surge));
    ctx.stroke();
    if (surge > 0.65) {
      ctx.globalAlpha = ((surge - 0.65) / 0.35) * 0.6 * alpha;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = Math.max(0.4, w * 0.14);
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
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, Math.max(0.4, W * 0.35), 0, Math.PI * 2);
    ctx.fill();
  }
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
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  if (d <= ra + rb + 2) return null;
  const ux = (b.x - a.x) / d, uy = (b.y - a.y) / d;
  return [{ x: a.x + ux * ra, y: a.y + uy * ra }, { x: b.x - ux * rb, y: b.y - uy * rb }];
}

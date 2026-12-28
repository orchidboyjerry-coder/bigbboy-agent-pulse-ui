/** v25 canvas marks. Every mark is drawn outside the native node body. */
import { NodeStatus, V25Palette, repairRipple, scoreColor } from "./v25Model";

type Pt = { x: number; y: number };
const TAU = Math.PI * 2;

function ring(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, width: number, a0 = 0, a1 = TAU): void {
  ctx.beginPath();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.arc(x, y, Math.max(0.5, r), a0, a1);
  ctx.stroke();
}

export function drawScoreRing(ctx: CanvasRenderingContext2D, p: Pt, r: number, score: number, pal: V25Palette, width = 4): void {
  ring(ctx, p.x, p.y, r, pal.track, width);
  ring(ctx, p.x, p.y, r, scoreColor(score, pal), width, -Math.PI / 2, -Math.PI / 2 + TAU * (score / 100));
}

export function drawNodeStatus(ctx: CanvasRenderingContext2D, s: NodeStatus, p: Pt, body: number, pal: V25Palette, t: number, recur: number): boolean {
  let moving = false;
  const has = (k: Parameters<NodeStatus["issues"]["has"]>[0]) => s.issues.has(k);
  const width = body < 4 ? 2 : 4;
  const r = body + 2 + width / 2;
  ctx.save();
  ctx.globalAlpha = 0.95;
  if (s.tier === "l3") {
    ctx.setLineDash(body < 5 ? [2, 2] : [3, 3]);
    ring(ctx, p.x, p.y, body + Math.min(4, 1.5 + body * 0.4), pal.off, body < 5 ? 1 : 1.5);
    ctx.restore();
    return false;
  }
  drawScoreRing(ctx, p, r, s.score, pal, width);
  const o = r + width / 2;
  if (has("brokenLinks") || has("brokenAttachments")) {
    ctx.strokeStyle = pal.err;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(p.x + o + 1, p.y);
    ctx.lineTo(p.x + o + 6, p.y);
    ctx.moveTo(p.x + o + 9, p.y + 1.5);
    ctx.lineTo(p.x + o + 13, p.y + 1.5);
    ctx.stroke();
  }
  if (has("yaml")) {
    const tx = p.x + o * 0.75 + 2, ty = p.y - o * 0.75 - 2;
    ctx.fillStyle = pal.warn;
    ctx.beginPath();
    ctx.moveTo(tx, ty - 4);
    ctx.lineTo(tx + 3.6, ty + 2.6);
    ctx.lineTo(tx - 3.6, ty + 2.6);
    ctx.closePath();
    ctx.fill();
  }
  if (has("writeConflict") || has("syncConflicts")) {
    const a = t * 0.003;
    ctx.lineCap = "round";
    ring(ctx, p.x, p.y, o + 3, pal.err, 2, a, a + 1.6);
    ring(ctx, p.x, p.y, o + 6.5, pal.warn, 2, -a, -a + 1.6);
    ctx.lineCap = "butt";
    moving = true;
  }
  if (recur > 0) {
    const rr = o + (moving ? 10 : 3.5);
    ctx.beginPath();
    ctx.strokeStyle = pal.err;
    ctx.lineWidth = 1.6;
    for (let i = 0; i <= 24; i++) {
      const u = i / 24;
      const ang = u * TAU * 1.15;
      const rad = rr + u * 3;
      const x = p.x + Math.cos(ang) * rad, y = p.y + Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    const bx = p.x + rr * 0.8, by = p.y - rr * 0.8;
    ctx.fillStyle = pal.err;
    ctx.beginPath();
    ctx.arc(bx, by, 6, 0, TAU);
    ctx.fill();
    ctx.fillStyle = pal.panel;
    ctx.font = "700 8px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(Math.min(9, recur)), bx, by + 0.5);
  }
  if (has("secrets")) {
    ctx.fillStyle = pal.err;
    ctx.fillRect(p.x - o - 6, p.y - o - 6, 4, 4);
  }
  ctx.restore();
  return moving;
}

export function drawL3Ring(ctx: CanvasRenderingContext2D, p: Pt, body: number, pal: V25Palette): void {
  ctx.save();
  ctx.globalAlpha = 0.7;
  ctx.setLineDash(body < 5 ? [2, 2] : [3, 3]);
  ring(ctx, p.x, p.y, body + Math.min(4, 1.5 + body * 0.4), pal.off, body < 5 ? 0.9 : 1.3);
  ctx.restore();
}

export function drawDashedLink(ctx: CanvasRenderingContext2D, a: Pt, b: Pt, ra: number, rb: number, color: string, alpha: number): void {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  if (d <= ra + rb + 2) return;
  const ux = (b.x - a.x) / d, uy = (b.y - a.y) / d;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(a.x + ux * ra, a.y + uy * ra);
  ctx.lineTo(b.x - ux * rb, b.y - uy * rb);
  ctx.stroke();
  ctx.restore();
}

export function drawRepairRipple(ctx: CanvasRenderingContext2D, p: Pt, body: number, elapsed: number, pal: V25Palette): boolean {
  const f = repairRipple(elapsed, body);
  if (!f) return false;
  ctx.save();
  ctx.globalAlpha = f.alpha;
  ring(ctx, p.x, p.y, f.r, pal.ok, f.width);
  ctx.restore();
  return true;
}

export function drawSnooze(ctx: CanvasRenderingContext2D, p: Pt, body: number, remaining: number, pal: V25Palette): void {
  ctx.save();
  ctx.globalAlpha = 0.8;
  ring(ctx, p.x, p.y, body + 4, pal.off, 1.6, -Math.PI / 2, -Math.PI / 2 + TAU * remaining);
  ctx.fillStyle = pal.off;
  ctx.font = "700 9px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("z", p.x + body + 8, p.y - body - 6);
  ctx.restore();
}

export function drawPendingRing(ctx: CanvasRenderingContext2D, c: Pt, horizon: number, n: { l1: number; l2: number; l3: number }, pal: V25Palette): void {
  const total = n.l1 + n.l2 + n.l3;
  if (total <= 0) return;
  const r = horizon * 1.45 + 4;
  const gap = 0.08;
  let a = -Math.PI / 2;
  ctx.save();
  ctx.globalAlpha = 0.95;
  for (const [v, col] of [[n.l1, pal.ok], [n.l2, pal.warn], [n.l3, pal.off]] as Array<[number, string]>) {
    if (v <= 0) continue;
    const span = (v / total) * TAU;
    ring(ctx, c.x, c.y, r, col, 4, a + Math.min(gap, span / 4), a + span - Math.min(gap, span / 4));
    a += span;
  }
  ctx.restore();
}

export function drawCoreHover(ctx: CanvasRenderingContext2D, c: Pt, horizon: number, color: string): void {
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.globalAlpha = 0.85;
  ring(ctx, c.x, c.y, horizon * 1.45 + 11, color, 1.5);
  ctx.restore();
}

export interface CoreParticle { from: string; at: number; kind: "recycle" | "secret"; delay: number }
export const PARTICLE_MS = 1600;
export function drawParticle(ctx: CanvasRenderingContext2D, from: Pt, to: Pt, u: number, kind: CoreParticle["kind"], pal: V25Palette): void {
  const e = u * u;
  const dx = to.x - from.x, dy = to.y - from.y;
  const swirl = Math.sin(u * Math.PI) * 0.12;
  const x = from.x + dx * e - dy * swirl;
  const y = from.y + dy * e + dx * swirl;
  ctx.save();
  ctx.globalAlpha = u > 0.85 ? (1 - u) / 0.15 : 0.95;
  if (kind === "secret") {
    ctx.fillStyle = pal.err;
    ctx.fillRect(x - 2.5, y - 2.5, 5, 5);
  } else {
    ctx.fillStyle = pal.write;
    ctx.beginPath();
    ctx.arc(x, y, 2.6, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

export function drawEyeArc(ctx: CanvasRenderingContext2D, c: Pt, R: number, frac: number, color: string, pal: V25Palette, alpha = 1): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineCap = "round";
  ring(ctx, c.x, c.y, R + 6, pal.track, 3);
  if (frac > 0) ring(ctx, c.x, c.y, R + 6, color, 3, -Math.PI / 2, -Math.PI / 2 + TAU * Math.min(1, frac));
  ctx.restore();
}

export function drawHealBeam(ctx: CanvasRenderingContext2D, from: Pt, to: Pt, R: number, body: number, u: number, pal: V25Palette, animate: boolean): void {
  const d = Math.hypot(to.x - from.x, to.y - from.y);
  if (d <= R + body) return;
  const ux = (to.x - from.x) / d, uy = (to.y - from.y) / d;
  const a = { x: from.x + ux * R, y: from.y + uy * R };
  const b = { x: to.x - ux * body, y: to.y - uy * body };
  ctx.save();
  ctx.globalAlpha = 1 - u * 0.6;
  ctx.strokeStyle = pal.ok;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  if (animate) {
    const k = (u * 2) % 1;
    ctx.fillStyle = pal.ok;
    ctx.beginPath();
    ctx.arc(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, 3.5, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

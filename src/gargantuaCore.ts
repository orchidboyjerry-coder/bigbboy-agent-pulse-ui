/**
 * Center black hole: a black core with a thin light ring and a wide blue halo, fixed at the
 * graph world's origin and drawn on the underlay canvas (behind the native graph + overlay).
 * Both 1024x1024 RGBA masters are inlined by esbuild as data URIs.
 */
import lightUrl from "../assets/lens-core-light.png";
import darkUrl from "../assets/lens-core-dark.png";

export const GARGANTUA_CORE_DATA_URI: string = lightUrl;
export const GARGANTUA_CORE_DARK_DATA_URI: string = darkUrl;

/** The core is round, so the clearance field has no tilt. */
export const GARGANTUA_TILT = 0;
/** Seconds per full turn of the ring's bright side. */
export const CORE_TURN_SECONDS = 20;
/** Black core radius as a fraction of the master width. */
const CORE_R = 62 / 1024;

export interface GargantuaFrame {
  cx: number;
  cy: number;
  /** Drawn image width in CSS px. */
  w: number;
  h: number;
  /** Event-horizon radius estimate (CSS px). */
  horizonR: number;
}

/** Fixed map coordinate of the core: the graph world's origin, never follows nodes. */
export const GARGANTUA_WORLD_ANCHOR = Object.freeze({ x: 0, y: 0 });

/** Clearance ellipse around the core, as fractions of the core's world width. */
export const GARGANTUA_CLEAR_X = 0.24;
export const GARGANTUA_CLEAR_Y = 0.24;
/** Repulsion fades out at this multiple of the clearance ellipse. */
export const GARGANTUA_FIELD_REACH = 2.4;

export interface CoreField {
  x: number;
  y: number;
  rx: number;
  ry: number;
}

export function makeCoreField(worldWidth: number): CoreField {
  const w = Number.isFinite(worldWidth) && worldWidth > 0 ? worldWidth : 400;
  return {
    x: GARGANTUA_WORLD_ANCHOR.x,
    y: GARGANTUA_WORLD_ANCHOR.y,
    rx: w * GARGANTUA_CLEAR_X + 18,
    ry: w * GARGANTUA_CLEAR_Y + 18,
  };
}

/**
 * Repulsion offset for a node at (x, y). Every node inside the field is pushed
 * outward; the inner area is cleared to the clearance ellipse and the push fades
 * smoothly to zero at the field edge. Order along each ray is preserved.
 */
export function coreRepulsionOffset(field: CoreField, x: number, y: number, seed = 0): { dx: number; dy: number } {
  if (!field || !(field.rx > 0) || !(field.ry > 0) || !Number.isFinite(x) || !Number.isFinite(y)) return { dx: 0, dy: 0 };
  const c = Math.cos(GARGANTUA_TILT);
  const s = Math.sin(GARGANTUA_TILT);
  const ox = x - field.x;
  const oy = y - field.y;
  let u = (ox * c + oy * s) / field.rx;
  let v = (-ox * s + oy * c) / field.ry;
  let d = Math.hypot(u, v);
  const K = GARGANTUA_FIELD_REACH;
  if (d >= K) return { dx: 0, dy: 0 };
  if (d < 1e-6) {
    const a = seed * Math.PI * 2;
    u = Math.cos(a);
    v = Math.sin(a);
    d = 1e-6;
  } else {
    u /= d;
    v /= d;
  }
  const t = 1 - d / K;
  const out = d + t * t;
  const lu = u * out * field.rx;
  const lv = v * out * field.ry;
  const nx = lu * c - lv * s;
  const ny = lu * s + lv * c;
  return { dx: nx - ox, dy: ny - oy };
}

/** Circular hit test around the live screen center of the core. */
export function hitTestCore(px: number, py: number, sx: number, sy: number, hitRadiusPx: number): boolean {
  if (![px, py, sx, sy, hitRadiusPx].every((v) => Number.isFinite(v)) || hitRadiusPx <= 0) return false;
  return Math.hypot(px - sx, py - sy) <= hitRadiusPx;
}

class CoreImage {
  private img: HTMLImageElement | null = null;
  public loaded = false;
  private failed = false;
  constructor(private readonly src: string) {}

  public get(onReady: () => void): HTMLImageElement | null {
    if (this.failed) return null;
    if (!this.img) {
      try {
        const img = new Image();
        img.onload = () => {
          this.loaded = true;
          onReady();
        };
        img.onerror = () => {
          this.failed = true;
        };
        img.src = this.src;
        this.img = img;
      } catch {
        this.failed = true;
        return null;
      }
    }
    return this.loaded ? this.img : null;
  }
}

/** Recolor only the outer halo of a core master; core and thin ring pixels stay untouched. */
export function tintHaloPixels(data: Uint8ClampedArray, size: number, amber: [number, number, number]): void {
  const c = size / 2;
  const r0 = size * CORE_R * 1.2;
  const r1 = size * CORE_R * 1.7;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      if (data[i + 3] === 0) continue;
      const d = Math.hypot(x + 0.5 - c, y + 0.5 - c);
      if (d <= r0) continue;
      const k = Math.min(1, (d - r0) / (r1 - r0));
      const lum = (data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11) / 255;
      const gain = 0.75 + lum * 0.6;
      for (let ch = 0; ch < 3; ch++) data[i + ch] = data[i + ch] + (Math.min(255, amber[ch] * gain) - data[i + ch]) * k;
    }
  }
}

function buildAmberHalo(img: HTMLImageElement, amber: [number, number, number]): HTMLCanvasElement | null {
  try {
    const size = img.naturalWidth || 1024;
    const cv = document.createElement("canvas");
    cv.width = size;
    cv.height = size;
    const cx = cv.getContext("2d");
    if (!cx) return null;
    cx.drawImage(img, 0, 0, size, size);
    const px = cx.getImageData(0, 0, size, size);
    tintHaloPixels(px.data, size, amber);
    cx.putImageData(px, 0, 0);
    return cv;
  } catch {
    return null;
  }
}

export class GargantuaRenderer {
  private amber: { light?: HTMLCanvasElement | null; dark?: HTMLCanvasElement | null } = {};

  private light = new CoreImage(GARGANTUA_CORE_DATA_URI);
  private dark = new CoreImage(GARGANTUA_CORE_DARK_DATA_URI);

  public isReady(): boolean {
    return this.light.loaded || this.dark.loaded;
  }

  /** Base (zoom = 1) drawn width for a canvas of this size. */
  public baseWidth(width: number, height: number): number {
    return Math.max(560, Math.min(width * 1.15, height * 1.3, 1500));
  }

  /** World-anchored layout: fixed world size, so screen size scales 1:1 with the map zoom. */
  public layoutAt(width: number, height: number, sx: number, sy: number, graphScale = 1): GargantuaFrame {
    const z = Number.isFinite(graphScale) && graphScale > 0 ? graphScale : 1;
    const w = this.baseWidth(width, height) * z;
    return { cx: sx, cy: sy, w, h: w, horizonR: w * CORE_R };
  }

  public layout(width: number, height: number, shiftLeft = 0): GargantuaFrame {
    const w = this.baseWidth(width, height);
    return { cx: width / 2 - Math.max(0, shiftLeft), cy: height * 0.5, w, h: w, horizonR: w * CORE_R };
  }

  /**
   * Draw the ringed core and its halo.
   * Returns true when the master image was painted.
   */
  public draw(
    ctx: CanvasRenderingContext2D,
    opts: {
      width: number;
      height: number;
      isDarkTheme: boolean;
      perfNow: number;
      frozen: boolean;
      l3Label: string;
      onReady: () => void;
      /** Pixels to shift the center left (e.g. right drawer open). */
      shiftLeft?: number;
      /** Live projected screen center of the world-space anchor. */
      center?: { x: number; y: number } | null;
      /** Live graph zoom. */
      graphScale?: number;
      /** Hover feedback: brighten the ring. */
      hoverBoost?: boolean;
      /** 0 = blue halo, 1 = amber halo. */
      haloAmber?: number;
    }
  ): boolean {
    const { width, height, isDarkTheme } = opts;
    if (width < 40 || height < 40) return false;
    const f = opts.center && Number.isFinite(opts.center.x) && Number.isFinite(opts.center.y)
      ? this.layoutAt(width, height, opts.center.x, opts.center.y, opts.graphScale ?? 1)
      : this.layout(width, height, opts.shiftLeft || 0);
    const t = opts.frozen ? 0 : opts.perfNow / 1000;
    const img = (isDarkTheme ? this.dark : this.light).get(opts.onReady);

    ctx.save();
    ctx.translate(f.cx, f.cy);
    let painted = false;
    if (img) {
      ctx.rotate(((t / CORE_TURN_SECONDS) % 1) * Math.PI * 2);
      const mix = Math.max(0, Math.min(1, opts.haloAmber || 0));
      const key = isDarkTheme ? "dark" : "light";
      if (mix > 0.001 && this.amber[key] === undefined) this.amber[key] = buildAmberHalo(img, isDarkTheme ? [0x8a, 0x5a, 0x14] : [0xb7, 0x79, 0x1f]);
      const tinted = mix > 0.001 ? this.amber[key] : null;
      if (tinted) {
        ctx.globalAlpha = 1 - mix;
        ctx.drawImage(img, -f.w / 2, -f.h / 2, f.w, f.h);
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = mix;
        ctx.drawImage(tinted, -f.w / 2, -f.h / 2, f.w, f.h);
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = 1;
      } else {
        ctx.drawImage(img, -f.w / 2, -f.h / 2, f.w, f.h);
      }
      painted = true;
    } else {
      const r = f.w * 0.45;
      const g = ctx.createRadialGradient(0, 0, f.horizonR, 0, 0, r);
      g.addColorStop(0, "rgba(24, 58, 110, 0.7)");
      g.addColorStop(1, "rgba(24, 58, 110, 0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, 0, f.horizonR, 0, Math.PI * 2);
      ctx.fillStyle = "#020306";
      ctx.fill();
      ctx.strokeStyle = "rgba(225, 235, 248, 0.8)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    if (opts.hoverBoost) {
      ctx.beginPath();
      ctx.arc(0, 0, f.horizonR * 1.06, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(225, 235, 248, 0.35)";
      ctx.lineWidth = Math.max(1, f.horizonR * 0.1);
      ctx.stroke();
    }
    ctx.restore();
    return painted;
  }
}

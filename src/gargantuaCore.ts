import { ink, triplet, themeRevision } from "./theme";
import { kernel, floats, byteBuffer } from "./pulseKernel";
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
export const GARGANTUA_CLEAR_X = 0.196;
export const GARGANTUA_CLEAR_Y = 0.196;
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
  if (!field) return { dx: 0, dy: 0 };
  const v = floats(2);
  kernel().field(x - field.x, y - field.y, seed, field.rx, field.ry);
  return { dx: v[0], dy: v[1] };
}

/** Circular hit test around the live screen center of the core. */
export function hitTestCore(px: number, py: number, sx: number, sy: number, hitRadiusPx: number): boolean {
  return !!kernel().hit(px - sx, py - sy, hitRadiusPx);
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
  if (!Number.isInteger(size) || size <= 0 || data.length < 4 * size * size) return;
  const rgba = byteBuffer(4 * size * size).subarray(0, 4 * size * size);
  rgba.set(data.subarray(0, rgba.length));
  kernel().halo(size, CORE_R, ...amber);
  data.set(rgba);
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
  private haloRevision = -1;
  private amber: { light?: HTMLCanvasElement | null; dark?: HTMLCanvasElement | null } = {};

  private light = new CoreImage(GARGANTUA_CORE_DATA_URI);
  private dark = new CoreImage(GARGANTUA_CORE_DARK_DATA_URI);

  public isReady(): boolean {
    return this.light.loaded || this.dark.loaded;
  }

  /** Base (zoom = 1) drawn width for a canvas of this size. */
  public fitScale=0;
  public baseWidth(width: number, height: number): number {
    return kernel().lens_width(width, height);
  }

  /** World-anchored layout: fixed world size, so screen size scales 1:1 with the map zoom. */
  public layoutAt(width: number, height: number, sx: number, sy: number, graphScale = 1): GargantuaFrame {
    const z = Number.isFinite(graphScale) && graphScale > 0 ? graphScale : 1;
    const w=this.fitScale>0 ? kernel().core_diameter(z,this.fitScale)/(2*CORE_R) : this.baseWidth(width,height)*z;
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
      reduced?: boolean;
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
    const t = opts.perfNow / 1000; // Owner supplies its frozen clock while paused.
    const img = (isDarkTheme ? this.dark : this.light).get(opts.onReady);

    ctx.save();
    ctx.translate(f.cx, f.cy);
    let painted = false;
    if (img) {
      ctx.save();
      ctx.rotate(((t / CORE_TURN_SECONDS) % 1) * Math.PI * 2);
      const mix = Math.max(0, Math.min(1, opts.haloAmber || 0));
      const key = isDarkTheme ? "dark" : "light";
      const revision = themeRevision();
      if (revision !== this.haloRevision) {
        this.haloRevision = revision;
        this.amber = {};
      }
      if (mix > 0.001 && this.amber[key] === undefined) this.amber[key] = buildAmberHalo(img, triplet("orange"));
      const tinted = mix > 0.001 ? this.amber[key] : null;
      if (tinted) {
        ctx.globalAlpha = .18*(1-mix);
        ctx.drawImage(img,-f.w/4,-f.h/4,f.w/2,f.h/2);
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = .18*mix;
        ctx.drawImage(tinted,-f.w/4,-f.h/4,f.w/2,f.h/2);
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = 1;
      } else {
        ctx.globalAlpha=.18;
        ctx.drawImage(img,-f.w/4,-f.h/4,f.w/2,f.h/2);
      }
      ctx.restore();
      ctx.beginPath();ctx.arc(0,0,f.horizonR,0,Math.PI*2);
      ctx.fillStyle=ink("core");ctx.fill();
      ctx.strokeStyle=ink("muted",.34);ctx.lineWidth=.9;ctx.stroke();
      painted = true;
    } else {
      const r = f.w * 0.225;
      const g = ctx.createRadialGradient(0, 0, f.horizonR, 0, 0, r);
      g.addColorStop(0, ink("blue", 0.18));
      g.addColorStop(1, ink("blue", 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, 0, f.horizonR, 0, Math.PI * 2);
      ctx.fillStyle = ink("core");
      ctx.fill();
      ctx.strokeStyle = ink("bright", 0.8);
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    if (!opts.reduced && f.horizonR >= 5 && ctx.quadraticCurveTo &&
        Math.abs(f.cx - width/2) < width/2 + 3.2*f.horizonR &&
        Math.abs(f.cy - height/2) < height/2 + 3.2*f.horizonR) {
      const trail = floats(14 * 7);
      const n = kernel().horizon_light(t, f.horizonR);
      ctx.save();
      ctx.strokeStyle=ctx.fillStyle=ink(isDarkTheme?"cyan":"normal");
      ctx.lineWidth = Math.min(1.25, Math.max(0.65, f.horizonR * 0.027));
      ctx.lineCap = "round";
      for (let i = 0; i < n * 7; i += 7) {
        if (trail[i+6] < .008) continue;
        ctx.globalAlpha = trail[i+6];
        ctx.beginPath();
        ctx.moveTo(trail[i],trail[i+1]);
        ctx.quadraticCurveTo(trail[i+2],trail[i+3],trail[i+4],trail[i+5]);
        ctx.stroke();
        ctx.globalAlpha=trail[i+6]*1.6;
        ctx.beginPath();ctx.arc(trail[i+4],trail[i+5],ctx.lineWidth*.95,0,Math.PI*2);ctx.fill();
      }
      ctx.restore();
    }
    if (opts.hoverBoost) {
      ctx.beginPath();
      ctx.arc(0, 0, f.horizonR * 1.06, 0, Math.PI * 2);
      ctx.strokeStyle = ink("bright", 0.35);
      ctx.lineWidth = Math.max(1, f.horizonR * 0.1);
      ctx.stroke();
    }
    ctx.restore();
    return painted;
  }
}

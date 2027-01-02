import { ink, blend } from "./theme";
import { floats, kernel } from "./pulseKernel";
import type { NativeGraphRendererLike, ScreenPoint } from "./graphLayout";

type Sprite = { alpha?: number; visible?: boolean; renderable?: boolean; destroyed?: boolean };
type Mask = { key: "renderable" | "visible" | "alpha"; frame: number; previous: number | boolean };
type Renderer = NativeGraphRendererLike & { fLineSizeMult?: number; lineSizeMultiplier?: number };
const EMPTY: ReadonlySet<string> = new Set();
type Metadata = Record<string, Record<string, number>>;

/** Own only temporary changes to native line/arrow sprites, never graph options.
 * Focus and active edges remain native. Business beams are rendered independently. */
export class GraphLinks {
  private hidden = new Map<Sprite, Mask>();
  private frame = 0;
  private owner?: Renderer;
  private start?: number;
  private reduced = false;
  private deadline = 0;
  private lastFrame = -Infinity;
  private ambient = false;
  flashEdgeCount = 0;
  lastHarvestCount = 0;

  trigger(now: number, reduced: boolean): void {
    if (this.start !== undefined && now < this.start + 760) return;
    this.start = now;
    this.deadline = 0;
    this.ambient = false;
    this.reduced = reduced;
  }

  private restore(sprite: Sprite, mask: Mask): boolean {
    this.hidden.delete(sprite);
    if (sprite.destroyed) return false;
    if (mask.key === "alpha") {
      if (sprite.alpha !== 0) return false;
      sprite.alpha = Number(mask.previous);
    } else {
      if (sprite[mask.key] !== false) return false;
      sprite[mask.key] = Boolean(mask.previous);
    }
    return true;
  }

  reset(): void {
    let dirty = false;
    for (const [sprite, mask] of this.hidden) dirty = this.restore(sprite, mask) || dirty;
    const old = this.owner;
    this.owner = this.start = undefined;
    this.flashEdgeCount = this.lastHarvestCount = 0;
    this.ambient = false;
    this.lastFrame = -Infinity;
    this.deadline = 0;
    if (dirty) { try { old?.changed?.(); } catch { /* detached view */ } }
  }

  private mask(sprite: Sprite | undefined, keep: boolean): boolean {
    if (!sprite || keep || sprite.destroyed) return false;
    const prior = this.hidden.get(sprite);
    if (prior) {
      prior.frame = this.frame;
      if (sprite[prior.key] === (prior.key === "alpha" ? 0 : false)) return false;
    }
    if (sprite.renderable === false || sprite.visible === false || sprite.alpha === 0) return false;
    const key = typeof sprite.renderable === "boolean" ? "renderable" :
      typeof sprite.visible === "boolean" ? "visible" : "alpha";
    const previous = sprite[key];
    if (previous === undefined) return false;
    this.hidden.set(sprite, { frame: this.frame, key, previous });
    if (key === "alpha") sprite.alpha = 0;
    else sprite[key] = false;
    return true;
  }

  private allowed(sprite?: Sprite): boolean {
    if (!sprite) return true;
    const own = this.hidden.get(sprite)?.key;
    return !sprite.destroyed && (sprite.visible !== false || own === "visible") &&
      (sprite.renderable !== false || own === "renderable") && (sprite.alpha !== 0 || own === "alpha");
  }

  /** Build on first use, once per frame, and only for a live multi-target
   * beam or write spark. A hidden host edge is never a routing shortcut. */
  adjacency(r: Renderer | undefined, harvest: ReadonlySet<string> = EMPTY): Map<string,Set<string>> {
    const result=new Map<string,Set<string>>();
    if(!r?.links || r.engine?.options?.showLinks===false || r.engine?.options?.lineSizeMultiplier===0 ||
       r.fLineSizeMult===0 || r.lineSizeMultiplier===0) return result;
    for(const edge of r.links) {
      const a=typeof edge?.source==="string" ? edge.source : edge?.source?.id;
      const b=typeof edge?.target==="string" ? edge.target : edge?.target?.id;
      if(!a || !b || a===b || harvest.has(a) || harvest.has(b) || !this.allowed(edge.line)) continue;
      if(!result.has(a)) result.set(a,new Set());
      if(!result.has(b)) result.set(b,new Set());
      result.get(a)!.add(b);
      result.get(b)!.add(a);
    }
    return result;
  }

  /** A collection boundary, not a wikilink. Only tips that have arrived participate.
   * The same path carries a stronger accent for a verified, finished native pair. */
  drawHarvest(ctx: CanvasRenderingContext2D, tips: readonly string[], coords: Map<string,ScreenPoint>,
      radii: Map<string,number>, dark: boolean,
      width: number, height: number, completed: ReadonlySet<string> = EMPTY): number {
    this.lastHarvestCount = 0;
    if (tips.length < 2) return 0;
    const ids: string[] = [];
    const rows = floats(6*tips.length);
    for (const id of tips) {
      const pt = coords.get(id);
      if (!pt || !Number.isFinite(pt.x+pt.y) || pt.x<0 || pt.y<0 || pt.x>width || pt.y>height || ids.includes(id)) continue;
      const i = ids.length*6;
      rows[i]=pt.x; rows[i+1]=pt.y; rows[i+2]=radii.get(id) ?? 5;
      ids.push(id);
    }
    if (ids.length < 2) return 0;
    const count = kernel().harvest_ring(ids.length);
    ctx.save();
    ctx.globalCompositeOperation="destination-over";
    ctx.lineCap="butt";
    ctx.lineWidth=.75;
    ctx.shadowBlur=0;
    ctx.setLineDash([]);
    // One subpath per chord, one stroke per tint. Overlapping collinear
    // segments do not stack glow. Keep the animated vessels in the foreground.
    for (let tint=0; tint<=(completed.size ? 1 : 0); tint++) {
      let started=false;
      for (let j=0; j<count; j++) {
        const k=j*6;
        if (completed.size) {
          const a=ids[rows[k]], b=ids[rows[k+1]];
          const verified=completed.has(a+"\0"+b) || completed.has(b+"\0"+a);
          if (+verified!==tint) continue;
        }
        if (!started) { ctx.beginPath(); started=true; }
        ctx.moveTo(rows[k+2],rows[k+3]);
        ctx.lineTo(rows[k+4],rows[k+5]);
      }
      if (!started) continue;
      ctx.globalAlpha=tint ? .36 : .28;
      ctx.strokeStyle=ink(tint ? "green" : "cyan");
      ctx.stroke();
    }
    ctx.restore();
    ctx.beginPath();
    return this.lastHarvestCount=count;
  }

  /** Runs behind the existing activity layer, with the current graph coordinates.
   * A native edge list, including an explicitly empty one, wins over metadata. */
  render(ctx: CanvasRenderingContext2D, r: Renderer | undefined, enabled: boolean,
    active: Set<string>, coords: Map<string, ScreenPoint>, metadata: Metadata | undefined,
    now: number, dark: boolean, nativeOnly = false, allowAmbient = false,
    harvest: ReadonlySet<string> = EMPTY): boolean {
    // Use the same hairline pulse in demos, sourced exclusively from native links.
    if (nativeOnly && !this.ambient) this.start = undefined;
    if (!r || (!enabled && !harvest.size)) { this.reset(); return false; }
    if (this.owner && this.owner !== r) this.reset();
    this.owner = r;
    this.frame++;
    const options = r.engine?.options;
    const visible = enabled && options?.showLinks !== false && options?.lineSizeMultiplier !== 0 &&
      r.lineSizeMultiplier !== 0 && r.fLineSizeMult !== 0;
    // Use the existing draw clock. No timer, background catch-up or synthetic events.
    const eligible = allowAmbient && visible && !!r.links?.length && coords.size >= 2;
    if (!eligible || now - this.lastFrame > 2000 || now < this.lastFrame) {
      this.deadline = 0;
      if (this.ambient) this.start = undefined;
      this.ambient = false;
    }
    this.lastFrame = now;
    if (eligible) {
      if (!this.deadline) this.deadline = now + kernel().sky_interval(1, Math.random());
      if (now >= this.deadline && this.start === undefined) {
        this.ambient = true;
        this.start = now;
        this.reduced = false;
        this.deadline = now + kernel().sky_interval(0, Math.random());
      }
    }
    const hover = typeof r.highlightNode === "string" ? r.highlightNode : (r.highlightNode as { id?: string })?.id;
    const values = visible && this.start !== undefined && now < this.start + 760 ? floats(2) : undefined;
    const flash = !!values && !!kernel().constellation_flash(Math.max(0, now - this.start!), +this.reduced);
    const core = values?.[0] || 0, halo = values?.[1] || 0;
    if (!flash) { this.start = undefined; this.ambient = false; }
    let dirty = false;
    let count = 0;
    const segment = (from: string, to: string) => {
      if (from === to || harvest.has(from) || harvest.has(to)) return;
      const a = coords.get(from), b = coords.get(to);
      if (!a || !b) return;
      if (!count++) ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    };
    if (Array.isArray(r.links)) {
      for (const link of r.links) {
        const a = typeof link?.source === "string" ? link.source : link?.source?.id;
        const b = typeof link?.target === "string" ? link.target : link?.target?.id;
        if (!a || !b) continue;
        const keep = !harvest.has(a) && !harvest.has(b) &&
          (!enabled || a === hover || b === hover || active.has(a) || active.has(b));
        if (flash && this.allowed(link.line)) segment(a, b);
        dirty = this.mask(link.line, keep) || dirty;
        dirty = this.mask(link.arrow, keep) || dirty;
      }
    } else if (flash && !nativeOnly && !this.ambient && metadata) {
      for (const a of coords.keys()) {
        const targets = metadata[a];
        if (targets) for (const b of Object.keys(targets)) if (targets[b] > 0) segment(a, b);
      }
    }
    for (const [sprite, state] of this.hidden) {
      if (state.frame !== this.frame) dirty = this.restore(sprite, state) || dirty;
    }
    this.flashEdgeCount = count;
    if (count) {
      ctx.save();
      ctx.globalCompositeOperation = "destination-over";
      ctx.setLineDash([]);
      ctx.lineWidth = 0.64;
      ctx.strokeStyle = blend("cyan", "normal", .58);
      ctx.globalAlpha = core;
      ctx.stroke();
      if (halo > 0) {
        ctx.strokeStyle = ink("cyan");
        // Use a second tint on the same hairline, never a wider stroke.
        ctx.globalAlpha = halo;
        ctx.stroke();
      }
      ctx.restore();
      ctx.beginPath();
    }
    if (dirty) { try { r.changed?.(); } catch { /* detached view */ } }
    return flash;
  }
}

// Values reflect rust/src/visual.rs. A mask retains both actions when one file
// is being used by several actors. File names never cross the drawing ABI.
export const enum Action {
  Context = 1, Patrol = 2, Read = 4, Plan = 8, Verify = 16, Write = 32,
  Heal = 64, Wait = 128, Alert = 256,
}
const signalInks = ["", "muted", "cyan", "vein", "yellow", "cyan", "artery", "green", "orange", "red"];
function signalPaint(slot: number): string {
  if (slot === 6) return blend("artery", "bright", .18);
  if (slot === 5) return blend("cyan", "green", .48);
  return ink(signalInks[slot]);
}
export class NodeSignals {
  private readonly signals = new Map<string,number>();
  private readonly points: ScreenPoint[] = [];
  clear() { this.signals.clear(); this.points.length = 0; }
  add(id: string, mask: Action) {
    if (id) this.signals.set(id, (this.signals.get(id) || 0) | mask);
  }
  draw(ctx: CanvasRenderingContext2D, coords: Map<string,ScreenPoint>, radii: Map<string,number>,
       ms: number, dark: boolean, reduced: boolean, width: number, height: number): void {
    if (!this.signals.size) return;
    const rows = floats(10*this.signals.size);
    const points = this.points;
    points.length = 0;
    for (const [id,mask] of this.signals) {
      const pt = coords.get(id);
      const r = radii.get(id) ?? 5, pad = r+12;
      if (!pt || !Number.isFinite(pt.x+pt.y) || pt.x < -pad || pt.x > width+pad ||
          pt.y < -pad || pt.y > height+pad) continue;
      const i = points.length*10;
      points.push(pt);
      rows[i]=mask; rows[i+1]=r;
    }
    if (!points.length) return;
    kernel().node_signals(points.length,ms,+reduced);
    const turn = 2*Math.PI;
    ctx.save();
    ctx.lineCap = "round";
    ctx.shadowBlur = 0;
    ctx.setLineDash([]);
    for (let i=0; i<points.length; i++) {
      const k=i*10;
      if (!rows[k]) continue;
      const {x,y}=points[i], r=rows[k+2], radius=rows[k+3], start=rows[k+4];
      const sections=rows[k+5], step=turn/sections, span=step*rows[k+6];
      const light=rows[k+7], scale=rows[k+9];
      // Outside the native fill only. Keep the original group and health colour.
      ctx.strokeStyle = signalPaint(rows[k]);
      ctx.globalAlpha = light*(dark ? 0.22 : 0.15);
      ctx.lineWidth = 3.7*scale;
      ctx.beginPath(); ctx.arc(x,y,r,0,turn); ctx.stroke();
      ctx.globalAlpha = light;
      ctx.lineWidth = 1.45*scale;
      ctx.beginPath(); ctx.arc(x,y,r,0,turn); ctx.stroke();
      ctx.globalAlpha = light*rows[k+8];
      ctx.lineWidth = 1.3*scale;
      for(let j=0;j<sections;j++){
        const a=start+j*step;
        ctx.beginPath(); ctx.arc(x,y,radius,a,a+span); ctx.stroke();
      }
      const secondary=rows[k+1];
      if (secondary) {
        ctx.strokeStyle=signalPaint(secondary);
        ctx.globalAlpha=0.92;
        ctx.lineWidth=1.75*scale;
        ctx.beginPath(); ctx.arc(x,y,r,Math.PI*0.22,Math.PI*0.78); ctx.stroke();
      }
    }
    ctx.restore();
    ctx.beginPath();
  }
}

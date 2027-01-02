import { ink, blend, themeRevision, tint as tintPaint } from "./theme";
import { kernel, floats, words, putText, eraseText } from "./pulseKernel";
interface WorldMatrix { a: number; b: number; c: number; d: number; tx: number; ty: number }
import { WorkspaceLeaf } from "obsidian";
import { DockMode, DockSide, GraphLayoutPreset } from "./types";

export interface NativeGraphNodeLike {
  id?: string;
  x?: number;
  y?: number;
  fx?: number | null;
  fy?: number | null;
  circle?: {
    alpha?: number;
    tint?: number;
    visible?: boolean;
    getGlobalPosition?: () => { x: number; y: number };
  };
  text?: {
    alpha?: number;
    visible?: boolean;
    renderable?: boolean;
  };
  color?: unknown;
}

export interface NativeGraphLinkLike {
  source?: string | { id?: string };
  target?: string | { id?: string };
  line?: {
    alpha?: number;
  };
  arrow?: {
    alpha?: number;
  };
}

export interface GraphPhysicsOptions {
  lineSizeMultiplier: number;
  nodeSizeMultiplier: number;
  centerStrength: number;
  repelStrength: number;
  linkStrength: number;
  linkDistance: number;
}

export interface NativeGraphRendererLike {
  nodes?: NativeGraphNodeLike[];
  links?: NativeGraphLinkLike[];
  highlightNode?: unknown;
  dragNode?: unknown;
  panX?: number;
  panY?: number;
  scale?: number;
  targetScale?: number;
  nodeScale?: number;
  changed?: () => void;
  updateZoom?: (...args: unknown[]) => unknown;
  hanger?: {
    worldTransform?: WorldMatrix;
    toGlobal?: (pt: { x: number; y: number }) => { x: number; y: number };
  };
  px?: {
    renderer?: {
      resolution?: number;
    };
  };
  engine?: {
    options?: Record<string, unknown>;
    setOptions?: (opts: Record<string, unknown>) => void;
  };
}

export interface ScreenPoint {
  x: number;
  y: number;
}

export function computeAutoScaledTribalPhysics(
  nodeCount: number,
  preset: GraphLayoutPreset
): GraphPhysicsOptions {
  const p = floats(6);
  kernel().physics(nodeCount, +(preset === "compact"));
  return {    centerStrength: p[0], linkStrength: p[1], linkDistance: p[2], repelStrength: p[3],
    nodeSizeMultiplier: p[4], lineSizeMultiplier: p[5]  };
}

export function syncLiveEnginePhysics(
  leaf: WorkspaceLeaf,
  physics: Partial<GraphPhysicsOptions>
): boolean {
  try {
    const view = leaf.view as unknown as {
      renderer?: NativeGraphRendererLike;
      dataengine?: {
        options?: Record<string, unknown>;
        setOptions?: (opts: Record<string, unknown>) => void;
        render?: () => void;
      };
    };
    const renderer = view?.renderer;
    const dataengine = view?.dataengine;

    const patch: Record<string, unknown> = {};
    if (typeof physics.centerStrength === "number") patch.centerStrength = physics.centerStrength;
    if (typeof physics.repelStrength === "number") patch.repelStrength = physics.repelStrength;
    if (typeof physics.linkStrength === "number") patch.linkStrength = physics.linkStrength;
    if (typeof physics.linkDistance === "number") patch.linkDistance = physics.linkDistance;
    if (typeof physics.nodeSizeMultiplier === "number") {
      patch.nodeSizeMultiplier = physics.nodeSizeMultiplier;
    }
    if (typeof physics.lineSizeMultiplier === "number") {
      patch.lineSizeMultiplier = physics.lineSizeMultiplier;
    }

    if (dataengine?.setOptions) {
      dataengine.setOptions({ ...(dataengine.options || {}), ...patch });
    } else if (dataengine?.options) {
      Object.assign(dataengine.options, patch);
    }

    if (renderer?.engine?.setOptions) {
      renderer.engine.setOptions({ ...(renderer.engine.options || {}), ...patch });
    } else if (renderer?.engine?.options) {
      Object.assign(renderer.engine.options, patch);
    }

    dataengine?.render?.();
    renderer?.changed?.();
    return Boolean(renderer || dataengine);
  } catch {
    return false;
  }
}

// The core canvas precedes the graph in DOM order. Never use a plugin
// layer to infer native resolution, hit coordinates or the graph theme.
export function findNativeCanvas(hostEl: HTMLElement): HTMLCanvasElement | null {
  return hostEl.querySelector<HTMLCanvasElement>(
    "canvas:not(.t1p-overlay-canvas):not(.t1p-gargantua-canvas):not(.t1p-veil-canvas)"
  );
}

export function readNativeNodeCoords(
  leaf: WorkspaceLeaf,
  hostEl: HTMLElement,
  nativeCanvas = findNativeCanvas(hostEl)
): { coords: Map<string, ScreenPoint>; count: number; tier: string } {
  const coords = new Map<string, ScreenPoint>();
  try {
    const view = leaf.view as unknown as { renderer?: NativeGraphRendererLike };
    const renderer = view?.renderer;
    if (!renderer || !Array.isArray(renderer.nodes) || renderer.nodes.length === 0) {
      return { coords, count: 0, tier: "none" };
    }

    if (!nativeCanvas) {
      return { coords, count: renderer.nodes.length, tier: "no-canvas" };
    }

    const hostRect = hostEl.getBoundingClientRect();
    const canvasRect = nativeCanvas.getBoundingClientRect();
    const offsetX = canvasRect.left - hostRect.left;
    const offsetY = canvasRect.top - hostRect.top;

    const resolution = renderer.px?.renderer?.resolution || 1;
    const bufferRatio =
      nativeCanvas.clientWidth > 0 ? nativeCanvas.width / nativeCanvas.clientWidth : 1;
    const pixiToCss = bufferRatio > 0 ? resolution / bufferRatio : 1;

    let tier = "none";
    const nodes = renderer.nodes;
    const h = renderer.hanger;
    const packed = floats(nodes.length * 3);
    let matrix: WorldMatrix | undefined;
    let probed = false;
    const hasPan = typeof renderer.panX === "number" && typeof renderer.panY === "number" && typeof renderer.scale === "number";
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i], j = i * 3;
      packed[j + 2] = -1;
      if (!n || typeof n.id !== "string") continue;
      const x = n.x, y = n.y;
      if (typeof x === "number" && typeof y === "number" && h?.toGlobal) {
        // Refresh PIXI once, then reuse its current affine matrix only if
        // it reproduces the native result. Never trust hidden sprite positions.
        if (matrix && Number.isFinite(x) && Number.isFinite(y)) {
          packed[j] = x; packed[j + 1] = y; packed[j + 2] = 0;
          tier = "hanger.toGlobal";
          continue;
        }
        const p = h.toGlobal({ x, y });
        if (Number.isFinite(p.x) && Number.isFinite(p.y)) {
          if (!probed) {
            probed = true;
            const m = h.worldTransform;
            if (m && m.a * x + m.c * y + m.tx === p.x && m.b * x + m.d * y + m.ty === p.y) matrix = m;
          }
          packed[j] = p.x; packed[j + 1] = p.y; packed[j + 2] = 1;
          tier = "hanger.toGlobal";
          continue;
        }
      }
      if (n.circle?.getGlobalPosition) {
        const p = n.circle.getGlobalPosition();
        if (Number.isFinite(p.x) && Number.isFinite(p.y)) {
          packed[j] = p.x; packed[j + 1] = p.y; packed[j + 2] = 1;
          tier = "circle.getGlobalPosition";
          continue;
        }
      }
      if (hasPan && typeof x === "number" && typeof y === "number") {
        packed[j] = x; packed[j + 1] = y; packed[j + 2] = 2;
        tier = "panScale";
      }
    }
    kernel().project(nodes.length, offsetX, offsetY, pixiToCss, bufferRatio > 0 ? 1 / bufferRatio : 1,
      renderer.scale ?? 1, renderer.panX ?? 0, renderer.panY ?? 0, matrix?.a ?? 1, matrix?.b ?? 0,
      matrix?.c ?? 0, matrix?.d ?? 1, matrix?.tx ?? 0, matrix?.ty ?? 0);
    for (let i = 0; i < nodes.length; i++) {
      const j = i * 3, x = packed[j], y = packed[j + 1];
      if (packed[j + 2] >= 0 && Number.isFinite(x) && Number.isFinite(y)) coords.set(nodes[i].id!, { x, y });
    }

    return { coords, count: coords.size, tier };
  } catch {
    return { coords, count: 0, tier: "fallback-error" };
  }
}

function linkNodeId(end: string | { id?: string } | undefined): string {
  if (!end) return "";
  if (typeof end === "string") return end;
  return typeof end.id === "string" ? end.id : "";
}

function withTopology<T>(ids: string[], links: NativeGraphLinkLike[], use: (edges: number) => T): T {
  // Keep JS identities and callbacks on the host. Pass stable indices to Rust.
  const index = new Map<string, number>();
  const packed = words(ids.length + 2 * links.length);
  let units = 0;
  for (let i = 0; i < ids.length; i++) {
    index.set(ids[i], i);
    units += ids[i].length;
    packed[i] = units;
  }
  let k = ids.length;
  for (const e of links) {
    const a = linkNodeId(e?.source), b = linkNodeId(e?.target);
    if (!a || !b || a === b) continue;
    const from = index.get(a), to = index.get(b);
    if (from === undefined || to === undefined) continue;
    packed[k++] = from; packed[k++] = to;
  }
  putText(ids.join(""));
  try { return use((k - ids.length) / 2); }
  finally { eraseText(units); }
}

export function applyTribalPackingAndFit(
  leaf: WorkspaceLeaf,
  hostEl: HTMLElement,
  dockSide: DockSide,
  dockMode: DockMode,
  rebalanceNodes: boolean,
  galaxyRadius = 0
): boolean {
  try {
    const view = leaf.view as unknown as { renderer?: NativeGraphRendererLike };
    const renderer = view?.renderer;
    if (!renderer || !Array.isArray(renderer.nodes) || renderer.nodes.length === 0) {
      return false;
    }

    const nativeCanvas = findNativeCanvas(hostEl);
    if (!nativeCanvas || nativeCanvas.clientWidth <= 0 || nativeCanvas.clientHeight <= 0) {
      return false;
    }

    const named: NativeGraphNodeLike[] = [], anonymous: NativeGraphNodeLike[] = [];
    for (const n of renderer.nodes) {
      if (!n || !Number.isFinite(n.x) || !Number.isFinite(n.y)) continue;
      (typeof n.id === "string" ? named : anonymous).push(n);
    }
    const count = named.length + anonymous.length;
    if (!count) return false;
    const reserve = dockMode === "collapsed" ? 0 : dockMode === "mini" ? 72 : 276;
    const buffer = floats(2 * count + 3);
    let k = 0;
    for (const group of [named, anonymous]) {
      for (const n of group) { buffer[k++] = n.x!; buffer[k++] = n.y!; }
    }
    const fit = (edges: number) => kernel().fit(named.length, edges, count, +rebalanceNodes,
      hostEl.clientWidth, hostEl.clientHeight, +(dockSide === "left"), reserve, nativeCanvas.width / nativeCanvas.clientWidth, galaxyRadius);
    if (rebalanceNodes) withTopology(named.map(n => n.id!), renderer.links || [], fit);
    else fit(0);
    const result = floats(2 * count + 3);
    if (rebalanceNodes) for (let i = 0; i < named.length; i++) {
      named[i].x = result[2 * i]; named[i].y = result[2 * i + 1];
    }
    renderer.scale = result[k];
    if (galaxyRadius > 0 && typeof renderer.targetScale === "number") renderer.targetScale = result[k];
    renderer.panX = result[k + 1]; renderer.panY = result[k + 2];
    renderer.changed?.();
    return true;
  } catch {
    return false;
  }
}

export function panToNode(
  leaf: WorkspaceLeaf,
  hostEl: HTMLElement,
  dockSide: DockSide,
  dockMode: DockMode,
  nodeId: string
): boolean {
  try {
    const view = leaf.view as unknown as { renderer?: NativeGraphRendererLike };
    const renderer = view?.renderer;
    if (!renderer || !Array.isArray(renderer.nodes) || typeof renderer.scale !== "number") {
      return false;
    }
    const node = renderer.nodes.find((n) => n.id === nodeId);
    if (!node || typeof node.x !== "number" || typeof node.y !== "number") return false;

    const nativeCanvas = findNativeCanvas(hostEl);
    if (!nativeCanvas || nativeCanvas.clientWidth <= 0) return false;

    const bufferRatio = nativeCanvas.width / nativeCanvas.clientWidth;
    const hostW = hostEl.clientWidth;
    const hostH = hostEl.clientHeight;
    const isLeft = dockSide === "left";
    const reserve = dockMode === "collapsed" ? 0 : dockMode === "mini" ? 64 : 264;
    const point = floats(2);
    kernel().pan(node.x, node.y, renderer.scale, hostW, hostH, isLeft ? reserve : -reserve, bufferRatio);
    renderer.panX = point[0]; renderer.panY = point[1];
    renderer.changed?.();
    return true;
  } catch {
    return false;
  }
}


// Keep an exact, reversible mask per native sprite. A renderer may replace
// a label or recalibrate its alpha independently of an Agent Pulse frame.
type Sprite = { destroyed?: boolean; renderable?: boolean; visible?: boolean; alpha?: number };
class NativeMask {
  private readonly saved = new Map<Sprite, { key: keyof Sprite; original: number | boolean; applied: number | boolean; frame: number }>();
  private frame = 0;
  private dirty = false;
  private renderer?: NativeGraphRendererLike;

  public mask(sprite: Sprite, key: keyof Sprite, applied: number | boolean) {
    const value = sprite[key];
    if (sprite.destroyed || value === undefined) return;
    const state = this.saved.get(sprite);
    if (state && state.key === key && value === state.applied && value === applied) {
      state.frame = this.frame;
      return;
    }
    if (value === applied || (typeof value === "number" && value < +applied)) return;
    this.saved.set(sprite, { key, original: value, applied, frame: this.frame });
    Reflect.set(sprite, key, applied);
    this.dirty = true;
  }

  public finish(renderer?: NativeGraphRendererLike) {
    for (const [sprite, s] of this.saved) {
      if (s.frame === this.frame) continue;
      this.saved.delete(sprite);
      if (sprite.destroyed || sprite[s.key] !== s.applied) continue;
      Reflect.set(sprite, s.key, s.original);
      this.dirty = true;
    }
    if (this.dirty) (renderer ?? this.renderer)?.changed?.();
    this.dirty = false;
    this.renderer = renderer;
    this.frame++;
  }
}

export class NativeNodeLabels {
  private readonly mask = new NativeMask();
  public update(renderer: NativeGraphRendererLike | undefined, botIds: ReadonlySet<string>, eyeIds: readonly string[]) {
    if (renderer && (eyeIds.length || botIds.size)) {
      for (const node of renderer.nodes ?? []) {
        const text = node.text;
        if (!text || !node.id || node === renderer.highlightNode || node.id === renderer.highlightNode) continue;
        if (!botIds.has(node.id) && !eyeIds.includes(node.id)) continue;
        // PIXI updates alpha while zooming. Prefer its independent render
        // switch so native zoom/hover behaviour survives a link handoff.
        if (typeof text.renderable === "boolean") this.mask.mask(text, "renderable", false);
        else if (typeof text.visible === "boolean") this.mask.mask(text, "visible", false);
        else this.mask.mask(text, "alpha", 0);
      }
    }
    this.mask.finish(renderer);
  }
  public reset() { this.mask.finish(); }
}

const soloMasks = new WeakMap<object, NativeMask>();
export function applyNativeNodeDimming(
  leaf: Pick<WorkspaceLeaf, "view">,
  activeNodeIds: Set<string>,
  wasDimmed: boolean,
  dimAlpha = 0.2
): boolean {
  const renderer = (leaf.view as unknown as { renderer?: NativeGraphRendererLike })?.renderer;
  if (!activeNodeIds.size || !renderer?.nodes || renderer.highlightNode) {
    if (wasDimmed) {
      soloMasks.get(leaf.view)?.finish(renderer);
      soloMasks.delete(leaf.view);
    }
    return false;
  }
  let mask = soloMasks.get(leaf.view);
  if (!mask) soloMasks.set(leaf.view, mask = new NativeMask());
  for (const node of renderer.nodes) {
    if (node.circle && !activeNodeIds.has(node.id || "")) mask.mask(node.circle, "alpha", dimAlpha);
  }
  mask.finish(renderer);
  return true;
}


// ---------------------------------------------------------------- galaxy (star systems around the black hole)

export interface GalaxyNodeLike extends NativeGraphNodeLike {
  weight?: number;
  getSize?: () => number;
}

export interface GalaxyHub {
  id: string;
  degree: number;
  rank: number;
  /** sqrt-scaled connection weight, 0..1 */
  w: number;
  /** diameter relative to an ordinary node's median diameter */
  sizeFactor: number;
  /** seconds per lap around the black hole */
  lapSeconds: number;
}

/** Native getSize uses an independent scale on zoom. */
export const GALAXY_VISUAL = 1.3;
const HEADER = 8, ZONE = 9, MEMBER = 7; // rust/src/orbit.rs

export function selectGalaxyHubs(ids: string[], links: NativeGraphLinkLike[]): GalaxyHub[] {
  floats(35);
  const count = withTopology(ids, links, m => kernel().galaxy_hubs(ids.length, m));
  const v = floats(35);
  return Array.from({ length: count }, (_, rank) => {
    const i = rank * 5;
    return { id: ids[v[i]], degree: v[i + 1], rank, w: v[i + 2], sizeFactor: v[i + 3], lapSeconds: v[i + 4] };
  });
}

export interface GalaxyZone {
  key: string;
  x: number;
  y: number;
  r: number;
}

interface GalaxySizeOverride {
  node: GalaxyNodeLike;
  orig: (() => number) | undefined;
  hadOwn: boolean;
  read: () => number;
}

/** Each graph owns its own packed frame. Native references never enter Wasm. */
export class GalaxyMotion {
  public enabled = false;
  public hold = false;
  private clearance = 267;
  private model: Float64Array | null = null;
  private start = 0;
  private ids: string[] = [];
  private originals: NativeGraphNodeLike[] = [];
  private edges: string[] = [];
  private index = new Map<string, number>();
  private owner = new Map<string, number>();
  private lastPerf = 0;
  private pull: { id: string; x: number; y: number; vx: number; vy: number } | null = null;
  private introStart = 0;
  private sizes = new Map<string, GalaxySizeOverride>();
  private wakes = new Map<string, Float64Array>();
  private renderer: NativeGraphRendererLike | null = null;

  // The vault supplies one immutable count map for all its graph views.
  activity:ReadonlyMap<string,number>=new Map();
  cssZoom?:number;
  private radii = new Float64Array();
  private lastActivity?:ReadonlyMap<string,number>;
  private pendingGrab = false;
  public grab: { id: string; node: NativeGraphNodeLike; x: number; y: number } | null = null;

  public grabAt(id: string, x: number, y: number): boolean {
    const offset = this.index.get(id);
    if (!this.isActive() || offset === undefined || !Number.isFinite(x) || !Number.isFinite(y)) return false;
    const node = this.originals[(offset - this.start) / MEMBER];
    if (!node || node.id !== id || (this.grab && this.grab.node !== node)) return false;
    this.pendingGrab = true;
    this.grab = { id, x, y, node };
    return true;
  }

  public releaseGrab(): void {
    if (!this.grab) return;
    // A quick flick can start and finish between two animation frames.
    const m = this.model, at = this.index.get(this.grab.id);
    if (this.pendingGrab && m && at !== undefined && this.originals[(at - this.start) / MEMBER] === this.grab.node) {
      const data = floats(m.length);
      data.set(m);
      kernel().galaxy_drag(at, this.grab.x, this.grab.y, this.clearance);
      m.set(data.subarray(0, m.length));
    }
    this.pendingGrab = false;
    this.grab = null;
    this.pull = null;
    this.renderer?.changed?.();
  }

  public setClearance(r: number) {
    if (Number.isFinite(r) && r > 0) this.clearance = r;
  }

  // Exact snapshot comparison detects isolated renames and replacement
  // objects as well as rewired links, without hashing every path every frame.
  private sameGraph(r: NativeGraphRendererLike) {
    const nodes = r.nodes || [], links = r.links || [];
    if (this.edges.length !== links.length * 2) return false;
    // Native graph updates can leave an unassigned sprite in the node array.
    // Match build()'s input exactly, or a placeholder forces a rebuild every frame.
    let valid = 0;
    for (const node of nodes) {
      if (typeof node?.id !== "string") continue;
      if (this.originals[valid] !== node || this.ids[valid] !== node.id) return false;
      valid++;
    }
    if (valid !== this.originals.length) return false;
    for (let i = 0; i < links.length; i++) {
      if (this.edges[i * 2] !== linkNodeId(links[i]?.source) || this.edges[i * 2 + 1] !== linkNodeId(links[i]?.target)) return false;
    }
    return true;
  }

  private build(r: NativeGraphRendererLike) {
    const nodes = (r.nodes || []).filter(n => n && typeof n.id === "string") as GalaxyNodeLike[];
    const links = r.links || [], n = nodes.length;
    const mult = (r as { fNodeSizeMult?: number }).fNodeSizeMult ?? 1.25;
    this.restoreSizes();
    this.originals = nodes;
    this.ids = nodes.map(p => p.id!);
    this.edges.length = 0;
    for (const e of links) this.edges.push(linkNodeId(e?.source), linkNodeId(e?.target));
    const max = HEADER + (ZONE + MEMBER) * n;
    const sizes = floats(max);
    for (let i = 0; i < n; i++) {
      const node = nodes[i];
      try {
        if (node.getSize) { sizes[i] = node.getSize(); continue; }
      } catch {/* A native object can be between two renderers. */ }
      sizes[i] = mult * Math.max(8, Math.min(30, Math.sqrt((node.weight ?? 1) + 1) * 3));
    }
    const len = withTopology(this.ids, links, m => kernel().galaxy_build(n, m, this.clearance));
    const model = floats(max).slice(0, len);
    const previous = this.model;
    if (previous) {
      model.set(previous.subarray(5, 8), 5);
      // Keep the position of each surviving note. Carry momentum only for
      // the same hub or detached group, never by its transient array index.
      const start = HEADER + model[2] * ZONE;
      for (let i = 0; i < n; i++) {
        const old = this.index.get(this.ids[i]);
        if (old === undefined) continue;
        const p = start + i * MEMBER;
        model[p + 4] = previous[old + 4]; model[p + 5] = previous[old + 5];
        const z = HEADER + model[p] * ZONE, before = HEADER + previous[old] * ZONE;
        const sameHub = model[z] === i && previous[before] >= 0 && previous[old + 1] === 0;
        const sameIsland = model[z] < 0 && previous[before] < 0 &&
          model[z + 4] === previous[before + 4] && !Number.isFinite(model[z + 7]);
        if (sameHub || sameIsland) {
          model.set(previous.subarray(before + 5, before + ZONE), z + 5);
          if (sameHub) model[z + 3] = previous[before + 3] + previous[5] * (previous[before + 4] - model[z + 4]);
          if (sameIsland) model.set(previous.subarray(before + 2, before + 4), z + 2);
        }
      }
    }
    this.model = model;
    this.radii = new Float64Array(n);
    this.start = HEADER + model[2] * ZONE;
    this.index.clear(); this.owner = new Map();
    for (let i = 0; i < n; i++) {
      const id = this.ids[i], p = this.start + i * MEMBER;
      this.index.set(id, p);
      this.owner.set(id, model[p]);
      this.setSize(id, nodes[i], model[p + 6]);
    }
    if (this.grab && !this.grabAt(this.grab.id, this.grab.x, this.grab.y)) this.releaseGrab();
    for (const id of this.wakes.keys()) {
      const p = this.index.get(id);
      if (p === undefined || model[p + 3] !== -2) this.wakes.delete(id);
    }
  }

  private setSize(id: string, n: GalaxyNodeLike, value: number) {
    const hadOwn = Object.prototype.hasOwnProperty.call(n, "getSize");
    const orig = typeof n.getSize === "function" ? n.getSize : undefined;
    const self = this;
    const index=(this.index.get(id)!-this.start)/MEMBER;
    const read = function () {
      const ns = self.renderer?.nodeScale;
      const zoom = self.cssZoom ?? self.renderer?.scale ?? 1;
      const radius = self.lastActivity===self.activity && self.radii[index]>0
        ? self.radii[index] : kernel().star_radius(value,self.activity.get(id)??0,zoom);
      return typeof ns === "number" && ns > 0 ? radius / ns : radius;
    };
    n.getSize = read;
    this.sizes.set(id, { node: n, orig, hadOwn, read });
  }

  public restoreSizes() {
    for (const { node, orig, hadOwn, read } of this.sizes.values()) {
      if (node.getSize !== read) continue;
      if (hadOwn) node.getSize = orig;
      else delete node.getSize;
    }
    this.sizes.clear();
  }

  public advance(renderer: NativeGraphRendererLike, perfNow: number, frozen: boolean) {
    if (!this.enabled) return;
    this.renderer = renderer;
    const rebuilt = !this.model || !this.sameGraph(renderer);
    if (rebuilt) this.build(renderer);
    const m = this.model!;
    const dt = this.lastPerf > 0 ? Math.min(100, Math.max(0, perfNow - this.lastPerf)) : 16;
    this.lastPerf = perfNow;
    if (frozen) {
      this.pull = null;
      if (!rebuilt && !this.grab) return;
    }
    if (!frozen && !this.introStart) this.introStart = perfNow;
    // Hover is handled per node in apply_nodes. A native drag need not
    // bring the rest of the graph to a halt. Capture real pointer samples
    // only; graph layout updates are not meaningful release velocities.
    const held = this.hold;
    const dragging = renderer.dragNode as NativeGraphNodeLike | string | null;
    const id = typeof dragging === "string" ? dragging : dragging?.id;
    const node = typeof dragging === "string" ? this.originals.find(n => n.id === id) : dragging;
    const prev = this.pull;
    if (this.grab || frozen || held || rebuilt || !id || !node || !this.owner.has(id)) {
      this.pull = null;
    } else {
      const x = node.fx ?? node.x, y = node.fy ?? node.y;
      if (x != null && y != null && Number.isFinite(x) && Number.isFinite(y)) {
        if (prev?.id === id && dt > 0) {
          const k = dt / (dt + 48);
          prev.vx += k * ((x - prev.x) * 1000 / dt - prev.vx);
          prev.vy += k * ((y - prev.y) * 1000 / dt - prev.vy);
          prev.x = x; prev.y = y;
        } else this.pull = { id, x, y, vx: 0, vy: 0 };
      } else this.pull = null;
    }
    // Shared Wasm scratch for spatial buckets and last positions. Grow only
    // on demand; no per-node object construction in the frame loop.
    words(5 * m[0]);
    const data = floats(m.length + 2 * m[0]);
    data.set(m);
    if (!held && !frozen && !rebuilt && !dragging && prev) {
      const zone = this.owner.get(prev.id);
      if (zone !== undefined) kernel().galaxy_nudge(zone, prev.vx, prev.vy);
    }
    kernel().galaxy_step(dt, perfNow - this.introStart, +held, this.clearance, +frozen, renderer.scale ?? 1);
    if (this.grab) {
      const at = this.index.get(this.grab.id);
      if (at !== undefined) kernel().galaxy_drag(at, this.grab.x, this.grab.y, this.clearance);
      this.pendingGrab = false;
    }
    m.set(data.subarray(0, m.length));
    for(let i=0;i<this.ids.length;i++)data[m.length+i]=this.activity.get(this.ids[i])??0;
    kernel().galaxy_sizes(this.cssZoom??renderer.scale??1);
    this.radii.set(data.subarray(m.length+this.ids.length,m.length+2*this.ids.length));
    this.lastActivity=this.activity;
  }

  public zones(): EyeballZones | null {
    const m = this.model;
    if (!this.enabled || !m || !m[2] || m[7] < 0.5) return null;
    const zones: GalaxyZone[] = [];
    for (let j = 0; j < m[2]; j++) {
      const i = HEADER + j * ZONE;
      zones.push({ key: m[i] < 0 ? "island:" + (j - m[1]) : this.ids[m[i]], x: m[i + 7], y: m[i + 8], r: m[i + 1] });
    }
    zones.push({ key: "core", x: 0, y: 0, r: this.clearance });
    return { zones, owner: this.owner };
  }

  private paletteRevision = -1;
  private systemTints: number[] = [];

  public isHub(id: string): boolean {
    const m = this.model, p = this.index.get(id);
    return this.enabled && !!m && p !== undefined && m[p] >= 0 && m[p] < m[1] && m[p + 1] === 0;
  }

  /** Only neutral, unassigned native fills participate in the system palette. */
  public accent(node: NativeGraphNodeLike, dark: boolean): number {
    const c = node.circle;
    if (!this.model || !this.enabled || !node.id || node.color != null || !c ||
        c.visible === false || typeof c.tint !== "number" || !Number.isFinite(c.tint)) return 0;
    const rank = this.owner.get(node.id);
    if (rank === undefined) return 0;
    const slot = kernel().galaxy_accent(c.tint, rank < this.model[1] ? rank : 7, +dark);
    if (!slot) return 0;
    const revision = themeRevision();
    if (revision !== this.paletteRevision) {
      this.paletteRevision = revision;
      const palette = [ink("cyan"), ink("orange"), ink("blue"), blend("cyan", "green", .62),
        ink("yellow"), ink("green"), blend("blue", "cyan", .58), ink("muted")];
      this.systemTints = palette.map(value => value.startsWith("#") ? Number.parseInt(value.slice(1), 16) : 0);
    }
    return this.systemTints[(slot - 1) % 8] || 0;
  }

  /** The kernel marks degree-zero notes at topology build. A detached
   * component, a hub or a stationary satellite is never a comet. */
  public paintWake(ctx: CanvasRenderingContext2D, node: NativeGraphNodeLike, pt: ScreenPoint,
    r: number, tint: string | number, dark = true): boolean {
    const m = this.model, id = node.id, c = node.circle;
    if (!this.enabled || !m || !id || m[7] < 1 || !Number.isFinite(r) || r <= 0 ||
        c?.visible === false || (c?.alpha ?? 1) <= 0) return false;
    const p = this.index.get(id);
    if (p === undefined || m[p + 3] !== -2) return false;
    const renderer = this.renderer;
    if (this.grab?.node === node || renderer?.dragNode === node || renderer?.dragNode === id) {
      this.wakes.delete(id);
      return false;
    }
    const z = HEADER + m[p] * ZONE;
    const resting = node.fx != null || node.fy != null || renderer?.highlightNode === node ||
      renderer?.highlightNode === id || m[6] === 0;
    let history = this.wakes.get(id);
    if (!history) this.wakes.set(id, history = new Float64Array(7));
    const v = floats(22);
    v.set(history);
    const visible = kernel().galaxy_wake(this.lastPerf,
      Number.isFinite(node.x) ? node.x! : m[p + 4], Number.isFinite(node.y) ? node.y! : m[p + 5],
      m[z + 5] * m[6], m[z + 6] * m[6], m[4], r, +resting, m[5] * 0.72 + m[z + 4]);
    for (let i = 0; i < history.length; i++) history[i] = v[i];
    if (!visible) return false;
    const rgb = tint || (typeof c?.tint === "number" ? c.tint : ink("muted"));
    const paint = typeof rgb === "string" ? rgb : "#" + (rgb >>> 0).toString(16).padStart(6, "0").slice(-6);
    const ax = pt.x + v[8], ay = pt.y + v[9], bx = pt.x + v[10], by = pt.y + v[11];
    const cx = pt.x + v[12], cy = pt.y + v[13], nx = v[14], ny = v[15];
    const gradient = ctx.createLinearGradient(ax, ay, cx, cy);
    gradient.addColorStop(0, paint);
    // A short glint keeps a dark-on-dark or light-on-light group readable.
    const value = typeof rgb === "number" ? rgb : Number.parseInt(paint.slice(1), 16);
    const luma = (value >> 16 & 255) * .213 + (value >> 8 & 255) * .715 + (value & 255) * .072;
    gradient.addColorStop(0.14, ink(luma < 128 ? "bright" : "shade", .68));
    gradient.addColorStop(0.56, tintPaint(paint, .52));
    gradient.addColorStop(1, tintPaint(paint, 0));
    const oldAlpha = ctx.globalAlpha, oldFill = ctx.fillStyle;
    const alpha = v[7] * (c?.alpha ?? 1);
    // Layer a bright jet, diffuse skirt and dust behind native markers.
    ctx.fillStyle = gradient;
    for (let layer = 0; layer < 3; layer++) {
      const width = layer === 0 ? 0.37 : layer === 1 ? 0.93 : 1.53;
      const dx = nx * width, dy = ny * width;
      ctx.globalAlpha = alpha * (layer === 0 ? 0.94 : layer === 1 ? 0.49 : 0.20);
      ctx.beginPath();
      ctx.moveTo(ax + dx, ay + dy);
      ctx.quadraticCurveTo(bx + dx * 0.65, by + dy * 0.65, cx, cy);
      ctx.quadraticCurveTo(bx - dx * 0.65, by - dy * 0.65, ax - dx, ay - dy);
      ctx.fill();
    }
    ctx.fillStyle = paint;
    ctx.globalAlpha = alpha * 0.87;
    ctx.beginPath();
    for (let i = 16; i < 22; i += 3) {
      const x = pt.x + v[i], y = pt.y + v[i + 1], d = v[i + 2];
      ctx.moveTo(x - d, y);
      ctx.quadraticCurveTo(x, y - d * 1.6, x + d, y);
      ctx.quadraticCurveTo(x, y + d * 1.6, x - d, y);
    }
    ctx.fill();
    ctx.globalAlpha = oldAlpha;
    ctx.fillStyle = oldFill;
    return true;
  }

  public outerRadius() { return this.enabled && this.model ? this.model[3] : 0; }
  public isActive() { return this.enabled && !!this.model; }
  public writeTarget(i: number, id: string, v: Float64Array, j: number) {
    const p = id === this.ids[i] ? this.start + i * MEMBER : this.index.get(id);
    const m = this.model;
    if (p === undefined || !m) { v[j] = NaN; return; }
    v[j] = m[p + 4]; v[j + 1] = m[p + 5];
  }

  public introEase() {
    const k = this.model?.[7] ?? 0;
    return k * k * (3 - 2 * k);
  }
  public reset() {
    this.restoreSizes();
    this.radii=new Float64Array();this.lastActivity=undefined;
    this.model = null; this.renderer = null; this.grab = null; this.pendingGrab = false;
    this.index.clear(); this.owner.clear(); this.wakes.clear();
    this.ids = []; this.originals = []; this.edges = [];
    this.pull = null;
    this.start = this.lastPerf = this.introStart = 0;
  }
}

const ROW = 19;
type Field = CoreRepulsionFn | { x: number; y: number; rx: number; ry: number };
export type CoreRepulsionFn = (x: number, y: number, seed: number) => { dx: number; dy: number };

/**
 * Subtle underwater weightless drift for native Obsidian Graph View nodes,
 * composed with the black-hole repulsion field.
 * Uses delta-offset tracking so D3 physics / user dragging / panning never accumulate drift,
 * hovering or dragging smoothly parks that node in place, and zero ghost duplicates are ever drawn.
 */
export class NativeNodeAmbientFloat {
  private offset = new Map<string, number>();
  private frame = new Float64Array(0);
  private ids: string[] = [];
  private lastStepPerf = 0;
  private lastApplyPerf = 0;
  private repulsion: Field | null = null;
  private hooked: NativeGraphRendererLike | null = null;
  private origUpdateZoom: ((...args: unknown[]) => unknown) | null = null;
  private wrappedUpdateZoom: ((...args: unknown[]) => unknown) | null = null;
  private hadOwnUpdateZoom = false;
  public readonly galaxy = new GalaxyMotion();

  /** Turns the star-system galaxy on; clearance is the black-hole clearance radius in world units. */
  public setGalaxy(enabled: boolean, clearance?: number): void {
    this.galaxy.enabled = enabled;
    if (typeof clearance === "number") this.galaxy.setClearance(clearance);
  }

  public setRepulsion(fn: Field | null) {
    this.repulsion = fn;
  }

  private sync(nodes: NativeGraphNodeLike[]) {
    if (this.ids.length === nodes.length) {
      let i = 0;
      while (i < nodes.length && (nodes[i]?.id ?? "") === this.ids[i]) i++;
      if (i === nodes.length) return;
    }
    const ids = Array.from(nodes, n => n?.id ?? "");
    const previous = this.offset;
    this.offset = new Map();
    const frame = new Float64Array(ROW * ids.length);
    const len = words(ids.length);
    let count = 0;
    for (let i = 0; i < ids.length; i++) {
      count += ids[i].length;
      len[i] = count;
    }
    putText(ids.join(""));
    floats(ids.length * 2);
    kernel().seed_positions(ids.length);
    eraseText(count);
    const seeds = floats(ids.length * 2);
    for (let i = 0; i < ids.length; i++) {
      const k = i * ROW, old = previous.get(ids[i]);
      this.offset.set(ids[i], k);
      if (old !== undefined) frame.set(this.frame.subarray(old, old + ROW), k);
      else {
        frame[k] = frame[k + 1] = NaN;
        frame[k + 8] = seeds[i * 2]; frame[k + 9] = seeds[i * 2 + 1];
        frame[k + 11] = 1;
      }
    }
    this.frame = frame;
    this.ids = ids;
  }

  private updateNodes(renderer: NativeGraphRendererLike, drift: boolean, time: number, dt: number) {
    const nodes = renderer.nodes!;
    this.sync(nodes);
    const v = this.frame;
    const intro = this.galaxy.isActive() ? this.galaxy.introEase() : -1;
    for (let i = 0, j = 0; i < nodes.length; i++, j += ROW) {
      const node = nodes[i];
      if (!node || typeof node.id !== "string" || !Number.isFinite(node.x) || !Number.isFinite(node.y)) {
        v[j + 16] = -1; continue;
      }
      v[j + 12] = node.x!; v[j + 13] = node.y!;
      const dragging = node === renderer.dragNode || node.id === renderer.dragNode;
      const held = this.galaxy.grab;
      if (held?.node === node) {
        v[j + 16] = 1;
        v[j + 17] = held.x;
        v[j + 18] = held.y;
      } else if (node.fx != null || node.fy != null || dragging) {
        v[j + 16] = 1;
        v[j + 17] = node.fx ?? (dragging ? node.x! : NaN);
        v[j + 18] = node.fy ?? (dragging ? node.y! : NaN);
      } else {
        v[j + 16] = node === renderer.highlightNode || node.id === renderer.highlightNode ? 2 : 0;
        if (intro >= 0 && !drift) this.galaxy.writeTarget(i, node.id, v, j + 14);
      }
    }
    const fn = this.repulsion, field = typeof fn === "function" ? null : fn;
    const apply = (mode: number) => {
      const f = floats(v.length);
      f.set(v);
      const any = kernel().apply_nodes(nodes.length, mode, dt, time, renderer.scale ?? 1, intro,
        field?.x ?? 0, field?.y ?? 0, field?.rx ?? 0, field?.ry ?? 0);
      v.set(f.subarray(0, v.length));
      return !!any;
    };
    let moved: boolean;
    if (!drift && typeof fn === "function") {
      // Compatibility for callers that provide a custom JS field. The plugin
      // passes the actual ellipse parameters and performs one batch instead.
      apply(2);
      for (let j = 0; j < v.length; j += ROW) {
        if (v[j + 16] < 0 || v[j + 16] === 1) continue;
        const d = fn(v[j + 12] + v[j + 6], v[j + 13] + v[j + 7], v[j + 8]);
        v[j + 14] = d.dx; v[j + 15] = d.dy;
      }
      moved = apply(3);
    } else moved = apply(drift ? 0 : 1);
    for (let i = 0, j = 0; i < nodes.length; i++, j += ROW) {
      if (v[j + 16] < 0 || drift && v[j + 16] === 1) continue;
      nodes[i].x = v[j]; nodes[i].y = v[j + 1];
    }
    return moved;
  }
  /** Runs inside the native render pass, after worker results land and before nodes are drawn. */
  private hook(renderer: NativeGraphRendererLike): void {
    if (this.hooked === renderer) return;
    this.unhook();
    const orig = renderer.updateZoom;
    if (typeof orig !== "function") return;
    this.hadOwnUpdateZoom = Object.prototype.hasOwnProperty.call(renderer, "updateZoom");
    const self = this;
    const wrapped = function (this: unknown, ...args: unknown[]): unknown {
      const res = orig.apply(this, args);
      try {
        if (self.applyRepulsion(renderer)) renderer.changed?.();
      } catch {
        // never break the native render pass
      }
      return res;
    };
    renderer.updateZoom = wrapped;
    this.hooked = renderer;
    this.origUpdateZoom = orig;
    this.wrappedUpdateZoom = wrapped;
  }

  private unhook(): void {
    const r = this.hooked;
    if (r && r.updateZoom === this.wrappedUpdateZoom) {
      if (this.hadOwnUpdateZoom && this.origUpdateZoom) r.updateZoom = this.origUpdateZoom;
      else delete r.updateZoom;
    }
    this.hooked = null;
    this.origUpdateZoom = null;
    this.wrappedUpdateZoom = null;
  }

  private applyRepulsion(renderer: NativeGraphRendererLike): boolean {
    const nodes = renderer.nodes;
    if (!Array.isArray(nodes)) return false;
    const now = performance.now();
    const dt = this.lastApplyPerf > 0 ? Math.min(64, Math.max(0, now - this.lastApplyPerf)) : 16;
    this.lastApplyPerf = now;
    return this.updateNodes(renderer, false, now, dt);
  }

  public step(
    leaf: WorkspaceLeaf,
    perfNow: number,
    frozen: boolean
  ): boolean {
    try {
      const view = leaf.view as unknown as { renderer?: NativeGraphRendererLike };
      const renderer = view?.renderer;
      const nodes = renderer?.nodes;
      if (!renderer || !Array.isArray(nodes) || nodes.length === 0) return false;

      if (this.repulsion || this.galaxy.enabled) {
        if (this.hooked !== renderer) {
          this.hook(renderer);
          renderer.changed?.();
        }
        if (!this.hooked && this.applyRepulsion(renderer)) renderer.changed?.();
      }
      if (this.galaxy.enabled) {
        this.galaxy.advance(renderer, perfNow, frozen);
        if (!this.hooked) this.applyRepulsion(renderer);
        if (!frozen || this.galaxy.grab) renderer.changed?.();
        return !frozen;
      }
      if (frozen) return false;
      if (this.lastStepPerf > 0 && perfNow - this.lastStepPerf < 16) return this.ids.length > 0;
      this.lastStepPerf = perfNow;
      if (this.updateNodes(renderer, true, perfNow, 0)) renderer.changed?.();
      return true;
    } catch {
      return false;
    }
  }

  /** Puts nodes back on their natural coordinates without dropping the field. */
  public restoreBase(leaf: Pick<WorkspaceLeaf, "view">): void {
    try {
      const view = leaf.view as unknown as { renderer?: NativeGraphRendererLike };
      const renderer = view?.renderer;
      const nodes = renderer?.nodes;
      if (renderer && Array.isArray(nodes)) {
        for (const node of nodes) {
          if (!node || typeof node.id !== "string") continue;
          const k = this.offset.get(node.id), v = this.frame;
          if (k !== undefined && node.x === v[k] && node.y === v[k + 1]) {
            node.x = node.x - v[k + 2] - v[k + 4] - v[k + 6];
            node.y = node.y - v[k + 3] - v[k + 5] - v[k + 7];
            v[k] = v[k + 1] = NaN;
          }
        }
        renderer.changed?.();
      }
    } catch {
      // ignore
    }
  }

  public reset(leaf: Pick<WorkspaceLeaf, "view">): void {
    this.unhook();
    this.restoreBase(leaf);
    this.galaxy.reset();
    this.repulsion = null;
    this.ids = []; this.offset.clear(); this.frame = new Float64Array(0);
    this.lastStepPerf = this.lastApplyPerf = 0;
  }
}

/** Screen-space keep-out zones for the eyeball. */
export interface EyeballZones {
  zones: GalaxyZone[];
  owner: Map<string, number>;
}

/** Picks a spot just outside a star system, on the side facing the focus point. */
function packZones(zones: GalaxyZone[]) {
  const packed = floats(Math.max(3, zones.length * 3));
  let i = 0;
  for (const z of zones) { packed[i++] = z.x; packed[i++] = z.y; packed[i++] = z.r; }
  return packed;
}

export function chooseZoneStation(
  zones: GalaxyZone[],
  index: number,
  focus: ScreenPoint,
  clearance: number,
  bounds: { minX: number; minY: number; maxX: number; maxY: number } | null,
  previousAngle: number | null
): { x: number; y: number; angle: number } {
  if (!zones[index]) throw new RangeError("Galaxy zone");
  const row = packZones(zones);
  kernel().station(zones.length, index, focus.x, focus.y, clearance, previousAngle ?? NaN,
    bounds?.minX ?? -Infinity, bounds?.minY ?? -Infinity, bounds?.maxX ?? Infinity, bounds?.maxY ?? Infinity);
  return { x: row[0], y: row[1], angle: row[2] };
}

/** Moves a point to the nearest spot outside every keep-out zone. */
export function pushOutOfZones(zones: GalaxyZone[], x: number, y: number, clearance: number): ScreenPoint {
  packZones(zones);
  kernel().escape_zones(zones.length, x, y, clearance);
  const row = floats(2);
  return { x: row[0], y: row[1] };
}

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
  };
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
  if (preset === "compact") {
    const size = nodeCount < 50 ? 1.38 : nodeCount > 250 ? 1.12 : 1.24;
    return {
      centerStrength: 0.4,
      linkStrength: 0.96,
      linkDistance: 68,
      repelStrength: 9.0,
      nodeSizeMultiplier: size,
      lineSizeMultiplier: 0.44,
    };
  }

  if (nodeCount > 0 && nodeCount < 50) {
    return {
      centerStrength: 0.24,
      linkStrength: 0.95,
      linkDistance: 86,
      repelStrength: 12.2,
      nodeSizeMultiplier: 1.46,
      lineSizeMultiplier: 0.44,
    };
  }
  if (nodeCount > 250) {
    return {
      centerStrength: 0.26,
      linkStrength: 0.94,
      linkDistance: 76,
      repelStrength: 10.2,
      nodeSizeMultiplier: 1.18,
      lineSizeMultiplier: 0.42,
    };
  }
  return {
    centerStrength: 0.25,
    linkStrength: 0.95,
    linkDistance: 82,
    repelStrength: 11.2,
    nodeSizeMultiplier: 1.32,
    lineSizeMultiplier: 0.44,
  };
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

export function readNativeNodeCoords(
  leaf: WorkspaceLeaf,
  hostEl: HTMLElement
): { coords: Map<string, ScreenPoint>; count: number; tier: string } {
  const coords = new Map<string, ScreenPoint>();
  try {
    const view = leaf.view as unknown as { renderer?: NativeGraphRendererLike };
    const renderer = view?.renderer;
    if (!renderer || !Array.isArray(renderer.nodes) || renderer.nodes.length === 0) {
      return { coords, count: 0, tier: "none" };
    }

    const nativeCanvas = hostEl.querySelector<HTMLCanvasElement>(
      "canvas:not(.t1p-overlay-canvas)"
    );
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
    for (const n of renderer.nodes) {
      if (!n || typeof n.id !== "string") continue;

      let cssX: number | null = null;
      let cssY: number | null = null;

      // Obsidian stops updating circle.x/y once a node leaves the view (circle.visible = false),
      // and hollow nodes are hidden by the plugin too, so the circle can hold a stale position.
      // The hanger transform of the node's own x/y is always current.
      if (
        typeof n.x === "number" &&
        typeof n.y === "number" &&
        renderer.hanger &&
        typeof renderer.hanger.toGlobal === "function"
      ) {
        const pt = renderer.hanger.toGlobal({ x: n.x, y: n.y });
        if (Number.isFinite(pt.x) && Number.isFinite(pt.y)) {
          cssX = pt.x * pixiToCss;
          cssY = pt.y * pixiToCss;
          tier = "hanger.toGlobal";
        }
      }

      if (cssX === null && n.circle && typeof n.circle.getGlobalPosition === "function") {
        const pt = n.circle.getGlobalPosition();
        if (Number.isFinite(pt.x) && Number.isFinite(pt.y)) {
          cssX = pt.x * pixiToCss;
          cssY = pt.y * pixiToCss;
          tier = "circle.getGlobalPosition";
        }
      }

      if (
        cssX === null &&
        typeof n.x === "number" &&
        typeof n.y === "number" &&
        typeof renderer.panX === "number" &&
        typeof renderer.panY === "number" &&
        typeof renderer.scale === "number"
      ) {
        const inv = bufferRatio > 0 ? 1 / bufferRatio : 1;
        cssX = (n.x * renderer.scale + renderer.panX) * inv;
        cssY = (n.y * renderer.scale + renderer.panY) * inv;
        tier = "panScale";
      }

      if (cssX !== null && cssY !== null && Number.isFinite(cssX) && Number.isFinite(cssY)) {
        coords.set(n.id, { x: offsetX + cssX, y: offsetY + cssY });
      }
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

function buildTribes(
  nodes: NativeGraphNodeLike[],
  links: NativeGraphLinkLike[]
): NativeGraphNodeLike[][] {
  const validNodes = nodes.filter(
    (n) =>
      typeof n.id === "string" &&
      typeof n.x === "number" &&
      typeof n.y === "number" &&
      Number.isFinite(n.x) &&
      Number.isFinite(n.y)
  );
  const byId = new Map<string, NativeGraphNodeLike>();
  const adj = new Map<string, Set<string>>();
  for (const n of validNodes) {
    const id = n.id as string;
    byId.set(id, n);
    adj.set(id, new Set<string>());
  }

  for (const l of links) {
    const s = linkNodeId(l.source);
    const t = linkNodeId(l.target);
    if (s && t && s !== t && adj.has(s) && adj.has(t)) {
      adj.get(s)?.add(t);
      adj.get(t)?.add(s);
    }
  }

  const visited = new Set<string>();
  const multiTribes: NativeGraphNodeLike[][] = [];
  const folderFallback = new Map<string, NativeGraphNodeLike[]>();

  for (const n of validNodes) {
    const id = n.id as string;
    if (visited.has(id)) continue;
    const comp: NativeGraphNodeLike[] = [];
    const queue = [id];
    visited.add(id);
    while (queue.length > 0) {
      const cur = queue.shift() as string;
      const node = byId.get(cur);
      if (node) comp.push(node);
      for (const nb of adj.get(cur) || []) {
        if (!visited.has(nb)) {
          visited.add(nb);
          queue.push(nb);
        }
      }
    }
    if (comp.length >= 2) {
      multiTribes.push(comp);
    } else if (comp.length === 1) {
      const clean = id.replace(/\\/g, "/");
      const folder = clean.includes("/") ? clean.split("/")[0] : "__orphans__";
      const arr = folderFallback.get(folder) || [];
      arr.push(comp[0]);
      folderFallback.set(folder, arr);
    }
  }

  const orphans: NativeGraphNodeLike[] = [];
  for (const [folder, arr] of folderFallback.entries()) {
    if (folder !== "__orphans__" && arr.length >= 2) {
      multiTribes.push(arr);
    } else {
      orphans.push(...arr);
    }
  }
  if (orphans.length > 0) {
    multiTribes.push(orphans);
  }

  multiTribes.sort((a, b) => b.length - a.length);
  return multiTribes;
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

    const nativeCanvas = hostEl.querySelector<HTMLCanvasElement>(
      "canvas:not(.t1p-overlay-canvas)"
    );
    if (!nativeCanvas || nativeCanvas.clientWidth <= 0 || nativeCanvas.clientHeight <= 0) {
      return false;
    }

    const hostW = Math.max(300, hostEl.clientWidth);
    const hostH = Math.max(240, hostEl.clientHeight);
    const isLeft = dockSide === "left";
    const dockReserve = dockMode === "collapsed" ? 28 : dockMode === "mini" ? 72 : 276;
    const availLeft = isLeft ? dockReserve : 20;
    const availRight = isLeft
      ? Math.max(availLeft + 180, hostW - 20)
      : Math.max(availLeft + 180, hostW - dockReserve);
    const availTop = 24;
    const availBottom = Math.max(availTop + 160, hostH - 52);

    const availW = availRight - availLeft;
    const availH = availBottom - availTop;
    const viewAspect = availW / Math.max(1, availH);

    if (rebalanceNodes) {
      const tribes = buildTribes(
        renderer.nodes,
        Array.isArray(renderer.links) ? renderer.links : []
      );
      if (tribes.length > 0) {
        interface PackedTribe {
          nodes: NativeGraphNodeLike[];
          relX: number[];
          relY: number[];
          radius: number;
        }
        const packed: PackedTribe[] = tribes.map((tribe) => {
          let cx = 0;
          let cy = 0;
          for (const n of tribe) {
            cx += n.x || 0;
            cy += n.y || 0;
          }
          cx /= tribe.length;
          cy /= tribe.length;

          const relX: number[] = [];
          const relY: number[] = [];
          const dists: number[] = [];
          for (const n of tribe) {
            const dx = (n.x || 0) - cx;
            const dy = (n.y || 0) - cy;
            relX.push(dx);
            relY.push(dy);
            dists.push(Math.hypot(dx, dy));
          }
          dists.sort((a, b) => a - b);
          const p80 = dists.length > 0 ? Math.max(38, dists[Math.floor(dists.length * 0.8)]) : 50;
          const cap = Math.max(68, p80 * 1.45);
          let maxR = 40;
          for (let i = 0; i < tribe.length; i++) {
            const r = Math.hypot(relX[i], relY[i]);
            if (r > cap) {
              const s = (cap + (r - cap) * 0.25) / r;
              relX[i] *= s;
              relY[i] *= s;
            }
            const nr = Math.hypot(relX[i], relY[i]);
            if (nr > maxR) maxR = nr;
          }
          return { nodes: tribe, relX, relY, radius: maxR + 28 };
        });

        const count = packed.length;
        const cols =
          viewAspect >= 1
            ? Math.max(1, Math.min(count, Math.ceil(Math.sqrt(count * viewAspect))))
            : Math.max(1, Math.min(count, Math.floor(Math.sqrt(count * viewAspect)) || 1));
        const rows = Math.ceil(count / cols);
        const avgDiam =
          (packed.reduce((acc, t) => acc + t.radius * 2, 0) / Math.max(1, count)) * 1.12;
        const stepX = Math.max(135, avgDiam);
        const stepY = Math.max(125, avgDiam * 0.92);

        const totalGridW = (cols - 1) * stepX;
        const totalGridH = (rows - 1) * stepY;

        packed.forEach((t, idx) => {
          const r = Math.floor(idx / cols);
          const c = idx % cols;
          const staggerX = r % 2 === 1 ? stepX * 0.26 : 0;
          const targetCx = c * stepX - totalGridW * 0.5 + staggerX;
          const targetCy = r * stepY - totalGridH * 0.5;
          for (let i = 0; i < t.nodes.length; i++) {
            t.nodes[i].x = targetCx + t.relX[i];
            t.nodes[i].y = targetCy + t.relY[i];
          }
        });
      }
    }

    const nxList: number[] = [];
    const nyList: number[] = [];
    for (const n of renderer.nodes) {
      if (
        typeof n.x === "number" &&
        typeof n.y === "number" &&
        Number.isFinite(n.x) &&
        Number.isFinite(n.y)
      ) {
        nxList.push(n.x);
        nyList.push(n.y);
      }
    }
    if (nxList.length === 0) return false;

    nxList.sort((a, b) => a - b);
    nyList.sort((a, b) => a - b);
    const trim = nxList.length >= 20 ? Math.floor(nxList.length * 0.07) : 0;
    const minX = nxList[trim];
    const maxX = nxList[nxList.length - 1 - trim];
    const minY = nyList[trim];
    const maxY = nyList[nyList.length - 1 - trim];
    const galaxy = galaxyRadius > 0;
    const worldW = galaxy ? galaxyRadius * 2 : Math.max(80, maxX - minX);
    const worldH = galaxy ? galaxyRadius * 2 : Math.max(80, maxY - minY);
    const worldCx = galaxy ? 0 : (minX + maxX) * 0.5;
    const worldCy = galaxy ? 0 : (minY + maxY) * 0.5;

    const targetCssCx = (availLeft + availRight) * 0.5;
    const targetCssCy = (availTop + availBottom) * 0.5;
    const bufferRatio = nativeCanvas.width / nativeCanvas.clientWidth;

    const targetScale = Math.max(
      galaxy ? 0.12 : 0.35,
      Math.min(
        3.2,
        Math.min(
          (availW * bufferRatio * 0.92) / worldW,
          (availH * bufferRatio * 0.92) / worldH
        )
      )
    );

    renderer.scale = targetScale;
    if (galaxy && typeof renderer.targetScale === "number") renderer.targetScale = targetScale;
    renderer.panX = targetCssCx * bufferRatio - worldCx * targetScale;
    renderer.panY = targetCssCy * bufferRatio - worldCy * targetScale;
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

    const nativeCanvas = hostEl.querySelector<HTMLCanvasElement>(
      "canvas:not(.t1p-overlay-canvas)"
    );
    if (!nativeCanvas || nativeCanvas.clientWidth <= 0) return false;

    const bufferRatio = nativeCanvas.width / nativeCanvas.clientWidth;
    const hostW = hostEl.clientWidth;
    const hostH = hostEl.clientHeight;
    const isLeft = dockSide === "left";
    const reserve = dockMode === "collapsed" ? 0 : dockMode === "mini" ? 64 : 264;
    const cx = isLeft ? (hostW + reserve) * 0.5 : (hostW - reserve) * 0.5;
    const cy = hostH * 0.48;

    renderer.panX = cx * bufferRatio - node.x * renderer.scale;
    renderer.panY = cy * bufferRatio - node.y * renderer.scale;
    renderer.changed?.();
    return true;
  } catch {
    return false;
  }
}


export function applyNativeNodeDimming(
  leaf: WorkspaceLeaf,
  activeNodeIds: Set<string>,
  wasDimmed: boolean,
  dimAlpha = 0.22
): boolean {
  const renderer = (leaf.view as unknown as { renderer?: NativeGraphRendererLike })?.renderer;
  if (!renderer || !Array.isArray(renderer.nodes)) return false;

  // Never fight Obsidian's native mouse-hover highlight
  if (renderer.highlightNode) return wasDimmed;

  const shouldDim = activeNodeIds.size > 0;
  if (!shouldDim && !wasDimmed) return false;

  let dirty = false;

  for (const node of renderer.nodes) {
    const id = node.id || "";
    const isLinked = !shouldDim || activeNodeIds.has(id);
    const targetCircleAlpha = isLinked ? 1 : dimAlpha;
    if (node.circle && typeof node.circle.alpha === "number") {
      if (Math.abs(node.circle.alpha - targetCircleAlpha) > 0.01) {
        node.circle.alpha = targetCircleAlpha;
        dirty = true;
      }
    }
    if (node.text && typeof node.text.alpha === "number") {
      if (shouldDim && !isLinked && node.text.alpha > 0.18) {
        node.text.alpha = 0.18;
        dirty = true;
      } else if (shouldDim && isLinked && node.text.alpha < 0.92) {
        node.text.alpha = 1;
        dirty = true;
      } else if (!shouldDim && node.text.alpha < 0.95) {
        node.text.alpha = 1;
        dirty = true;
      }
    }
  }

  if (Array.isArray(renderer.links)) {
    for (const link of renderer.links) {
      const sId = typeof link.source === "string" ? link.source : link.source?.id || "";
      const tId = typeof link.target === "string" ? link.target : link.target?.id || "";
      const touchesLinked =
        !shouldDim || activeNodeIds.has(sId) || activeNodeIds.has(tId);
      const bothLinked =
        !shouldDim || (activeNodeIds.has(sId) && activeNodeIds.has(tId));
      const targetLineAlpha = !shouldDim ? 1 : bothLinked ? 0.85 : touchesLinked ? 0.36 : 0.12;
      if (link.line && typeof link.line.alpha === "number") {
        if (Math.abs(link.line.alpha - targetLineAlpha) > 0.01) {
          link.line.alpha = targetLineAlpha;
          dirty = true;
        }
      }
      if (link.arrow && typeof link.arrow.alpha === "number") {
        if (Math.abs(link.arrow.alpha - targetLineAlpha) > 0.01) {
          link.arrow.alpha = targetLineAlpha;
          dirty = true;
        }
      }
    }
  }

  if (dirty) {
    try {
      renderer.changed?.();
    } catch {
      // ignore renderer redraw errors
    }
  }

  return shouldDim;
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

export const GALAXY_SIZE_MIN = 1.6;
export const GALAXY_SIZE_SPAN = 1.6;
export const GALAXY_HUB_BOOST = 1.35;
/** World-unit size of a node per getSize unit, independent of zoom. */
export const GALAXY_VISUAL = 1.3;
export const GALAXY_LAP_MIN = 270;
export const GALAXY_LAP_SPAN = 270;
export const GALAXY_ISOLATED_LAP = 150;
export const GALAXY_PLANET_LAP_INNER = 72;
export const GALAXY_PLANET_LAP_STEP = 30;

function linkEndId(e: string | { id?: string } | undefined): string {
  return typeof e === "string" ? e : e?.id || "";
}

/** Undirected adjacency; a pair linked both ways counts once. */
export function galaxyAdjacency(ids: string[], links: NativeGraphLinkLike[]): Map<string, Set<string>> {
  const adj = new Map<string, Set<string>>();
  for (const id of ids) adj.set(id, new Set());
  for (const l of links || []) {
    const s = linkEndId(l?.source);
    const t = linkEndId(l?.target);
    if (!s || !t || s === t || !adj.has(s) || !adj.has(t)) continue;
    adj.get(s)!.add(t);
    adj.get(t)!.add(s);
  }
  return adj;
}

/** Top hubs by link count: top 3 always; 4th..7th need >= 3 links and >= 2x the median of linked nodes. */
export function selectGalaxyHubs(ids: string[], links: NativeGraphLinkLike[]): GalaxyHub[] {
  const adj = galaxyAdjacency(ids, links);
  const linked = ids.filter((id) => (adj.get(id)?.size || 0) > 0);
  linked.sort((a, b) => (adj.get(b)!.size - adj.get(a)!.size) || (a < b ? -1 : a > b ? 1 : 0));
  if (linked.length === 0) return [];
  const degs = linked.map((id) => adj.get(id)!.size).sort((a, b) => a - b);
  const mid = Math.floor(degs.length / 2);
  const median = degs.length % 2 ? degs[mid] : (degs[mid - 1] + degs[mid]) / 2;
  const picked: string[] = [];
  for (let i = 0; i < linked.length && picked.length < 7; i++) {
    const d = adj.get(linked[i])!.size;
    if (i >= 3 && !(d >= 3 && d >= 2 * median)) break;
    picked.push(linked[i]);
  }
  const ds = picked.map((id) => adj.get(id)!.size);
  const dMax = Math.max(...ds);
  const dMin = Math.min(...ds);
  return picked.map((id, rank) => {
    const degree = adj.get(id)!.size;
    const w = dMax === dMin ? 0.5 : Math.sqrt((degree - dMin) / (dMax - dMin));
    return {
      id,
      degree,
      rank,
      w,
      sizeFactor: GALAXY_SIZE_MIN + GALAXY_SIZE_SPAN * w,
      lapSeconds: GALAXY_LAP_MIN + GALAXY_LAP_SPAN * w,
    };
  });
}

interface GalaxyMember {
  id: string;
  ring: number;
  angle0: number;
  radius: number;
}

interface GalaxySystem {
  hub: GalaxyHub;
  orbitR: number;
  angle0: number;
  omega: number;
  extent: number;
  rings: { radius: number; omega: number }[];
  members: GalaxyMember[];
  /** Repulsion offset from the base orbit. */
  px: number;
  py: number;
}

interface GalaxyIsland {
  id: string;
  group: number;
  x: number;
  y: number;
  ox: number;
  oy: number;
  seed: number;
}

interface GalaxyIslandGroup {
  x: number;
  y: number;
  seed: number;
  extent: number;
  px: number;
  py: number;
}

export interface GalaxyZone {
  key: string;
  x: number;
  y: number;
  r: number;
}

interface GalaxyModel {
  signature: string;
  systems: GalaxySystem[];
  isolated: GalaxyIsland[];
  islands: GalaxyIslandGroup[];
  owner: Map<string, number>;
  isolatedR: number;
  hubIds: Set<string>;
  ordinaryCap: number;
}

interface GalaxySizeOverride {
  node: GalaxyNodeLike;
  orig: (() => number) | undefined;
  hadOwn: boolean;
  value: number;
}


const GOLDEN_ANGLE = (137.5 * Math.PI) / 180;

/**
 * Star-system galaxy: 3..7 hub "stars" orbit the black hole at the world origin (clockwise,
 * larger = slower); the small nodes linked nearest to each hub circle that hub on rings.
 * Offsets ride on top of NativeNodeAmbientFloat's base tracking, so worker overwrites,
 * dragging and reset keep working.
 */
export class GalaxyMotion {
  public enabled = false;
  private clearance = 267;
  private model: GalaxyModel | null = null;
  private clock = 0;
  private lastPerf = 0;
  private speed = 1;
  private introStart = -1;
  private intro = 0;
  private blend = new Map<string, number>();
  private wasDragged = new Set<string>();
  private sizes = new Map<string, GalaxySizeOverride>();
  private nodeById = new Map<string, GalaxyNodeLike>();
  private renderer: NativeGraphRendererLike | null = null;

  public setClearance(r: number): void {
    if (Number.isFinite(r) && r > 0) this.clearance = r;
  }

  public getModel(): GalaxyModel | null {
    return this.model;
  }

  private signatureOf(renderer: NativeGraphRendererLike): string {
    const nodes = renderer.nodes || [];
    const links = renderer.links || [];
    let h = nodes.length * 7919 + links.length;
    for (const l of links) {
      const s = linkEndId(l?.source);
      const t = linkEndId(l?.target);
      for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
      for (let i = 0; i < t.length; i++) h = (Math.imul(h, 33) + t.charCodeAt(i)) | 0;
    }
    return String(h);
  }

  private nativeSize(n: GalaxyNodeLike, mult: number): number {
    const ov = typeof n.id === "string" ? this.sizes.get(n.id) : undefined;
    try {
      if (ov && ov.orig) return ov.orig.call(n);
      if (!ov && typeof n.getSize === "function") return n.getSize();
    } catch {
      // fall through
    }
    const w = typeof n.weight === "number" ? n.weight : 1;
    return mult * Math.max(8, Math.min(30, Math.sqrt(w + 1) * 3));
  }

  private build(renderer: NativeGraphRendererLike, signature: string): void {
    const nodes = (renderer.nodes || []).filter((n): n is GalaxyNodeLike => !!n && typeof n.id === "string");
    this.nodeById = new Map(nodes.map((n) => [n.id as string, n]));
    const ids = nodes.map((n) => n.id as string);
    const links = Array.isArray(renderer.links) ? renderer.links : [];
    const adj = galaxyAdjacency(ids, links);
    const hubs = selectGalaxyHubs(ids, links);
    const mult = typeof (renderer as { fNodeSizeMult?: number }).fNodeSizeMult === "number" ? (renderer as { fNodeSizeMult?: number }).fNodeSizeMult! : 1.25;
    const hubIds = new Set(hubs.map((h) => h.id));
    const sizeOf = (id: string) => {
      const n = this.nodeById.get(id);
      return n ? this.nativeSize(n, mult) : 10;
    };
    const ordinary = ids.filter((id) => !hubIds.has(id)).map(sizeOf).sort((a, b) => a - b);
    const D = ordinary.length ? ordinary[Math.floor(ordinary.length / 2)] : 10;
    const gap = 6;

    // Multi-source BFS: nearest hub; ties go to the system with fewer members so each star keeps planets.
    const owner = new Map<string, number>();
    const dist = new Map<string, number>();
    const load = hubs.map(() => 0);
    let frontier: string[] = [];
    hubs.forEach((h, i) => {
      owner.set(h.id, i);
      dist.set(h.id, 0);
      frontier.push(h.id);
    });
    while (frontier.length) {
      const cands = new Map<string, number[]>();
      for (const id of frontier) {
        const o = owner.get(id)!;
        for (const nb of adj.get(id) || []) {
          if (dist.has(nb)) continue;
          const c = cands.get(nb);
          if (!c) cands.set(nb, [o]);
          else if (!c.includes(o)) c.push(o);
        }
      }
      const d = dist.get(frontier[0])! + 1;
      const next: string[] = [];
      const order = Array.from(cands.keys()).sort((x, y) => (cands.get(x)!.length - cands.get(y)!.length) || (x < y ? -1 : 1));
      for (const nb of order) {
        const c = cands.get(nb)!;
        let o = c[0];
        for (const k of c) if (load[k] < load[o] || (load[k] === load[o] && k < o)) o = k;
        dist.set(nb, d);
        owner.set(nb, o);
        load[o]++;
        next.push(nb);
      }
      frontier = next;
    }

    const systems: GalaxySystem[] = hubs.map((hub, i) => {
      const members = ids.filter((id) => id !== hub.id && owner.get(id) === i && (adj.get(id)?.size || 0) > 0);
      members.sort((a, b) => (dist.get(a)! - dist.get(b)!) || (a < b ? -1 : 1));
      const V = D * GALAXY_VISUAL;
      const hubR = V * hub.sizeFactor * GALAXY_HUB_BOOST;
      const planetR = V * 1.15;
      const spacing = Math.max(2 * planetR + gap, V * 8);
      const rings: { radius: number; omega: number }[] = [];
      const placed: GalaxyMember[] = [];
      const total = members.length;
      const r0 = hubR + planetR + V * 4;
      // Choose a ring count, then share planets by circumference.
      let k = 0;
      let capSum = 0;
      while (capSum < total) {
        capSum += Math.max(1, Math.floor((2 * Math.PI * (r0 + k * spacing)) / spacing));
        k++;
      }
      if (total > 0 && total <= 12) k = 1;
      const radii = total > 0 && total <= 12
        ? [Math.max(r0, (total * spacing) / (2 * Math.PI))]
        : Array.from({ length: k }, (_, j) => r0 + j * spacing);
      const rSum = radii.reduce((x, y) => x + y, 0) || 1;
      const counts = radii.map((r) => Math.floor((total * r) / rSum));
      let left = total - counts.reduce((x, y) => x + y, 0);
      for (let j = k - 1; left > 0; j = (j - 1 + k) % k) { counts[j]++; left--; }
      let idx = 0;
      counts.forEach((count, ringIdx) => {
        if (count <= 0) return;
        const rr = radii[ringIdx];
        rings.push({ radius: rr, omega: (2 * Math.PI) / (GALAXY_PLANET_LAP_INNER + GALAXY_PLANET_LAP_STEP * ringIdx) });
        for (let j = 0; j < count && idx < members.length; j++, idx++) {
          placed.push({ id: members[idx], ring: rings.length - 1, angle0: (j / count) * Math.PI * 2 + ringIdx * 0.7, radius: rr });
        }
      });
      const extent = (rings.length ? rings[rings.length - 1].radius + planetR : hubR) + 4;
      return {
        hub,
        orbitR: 0,
        angle0: i * GOLDEN_ANGLE,
        omega: (2 * Math.PI) / hub.lapSeconds,
        extent,
        rings,
        members: placed,
        px: 0,
        py: 0,
      };
    });

    // Orbits: largest system innermost, clear of the black hole.
    const reach = this.clearance * 0.9;
    systems.forEach((s, i) => {
      if (i === 0) s.orbitR = reach + s.extent + D * 2;
      else {
        const p = systems[i - 1];
        s.orbitR = Math.max(p.orbitR + 0.25 * (p.extent + s.extent), reach + s.extent + D * 2);
      }
    });
    const isolated = ids.filter((id) => (adj.get(id)?.size || 0) === 0 && !hubIds.has(id));
    // linked nodes unreachable from any hub join the outer ring
    for (const id of ids) if (!hubIds.has(id) && (adj.get(id)?.size || 0) > 0 && !owner.has(id)) isolated.push(id);
    const outer = systems.reduce((m, s) => Math.max(m, s.orbitR + s.extent), reach);
    const isolatedR = outer;
    const islands: GalaxyIslandGroup[] = [];
    const zoneOwner = new Map<string, number>();
    systems.forEach((sy, i) => {
      zoneOwner.set(sy.hub.id, i);
      for (const mem of sy.members) zoneOwner.set(mem.id, i);
    });
    this.model = {
      signature,
      systems,
      islands,
      owner: zoneOwner,
      isolated: (() => {
      const pool = new Set(isolated);
      const groups: string[][] = [];
      for (const id of isolated) {
        if (!pool.has(id)) continue;
        pool.delete(id);
        const grp = [id];
        for (let q = 0; q < grp.length; q++) for (const nb of adj.get(grp[q]) || []) if (pool.delete(nb)) grp.push(nb);
        groups.push(grp);
      }
      const out: GalaxyIsland[] = [];
      const V = D * GALAXY_VISUAL;
      const inner = reach + V * 12;
      const span = Math.max(V * 10, outer - inner - V * 8);
      groups.forEach((grp, gi) => {
        const seed = hashNodeSeed(grp[0]);
        const ang = gi * GOLDEN_ANGLE + seed * 0.8;
        const rad = inner + span * hashNodeSeed(grp[0] + ":r");
        const x = Math.cos(ang) * rad;
        const y = Math.sin(ang) * rad;
        let ext = 0;
        grp.forEach((id, j) => {
          const ring = j === 0 ? 0 : V * 6 * Math.ceil(j / 6);
          const pa = (j * 2.4) + seed * 6;
          ext = Math.max(ext, ring);
          zoneOwner.set(id, systems.length + gi);
          out.push({ id, group: gi, x, y, ox: Math.cos(pa) * ring, oy: Math.sin(pa) * ring, seed });
        });
        islands.push({ x, y, seed, extent: ext + V * 1.3, px: 0, py: 0 });
      });
      return out;
    })(),
      isolatedR,
      hubIds,
      ordinaryCap: D * 1.3,
    };
    this.applySizes(mult);
    if (this.introStart < 0) this.introStart = 0;
  }

  private setSize(id: string, value: number | null): void {
    const n = this.nodeById.get(id);
    if (!n) return;
    let cur = this.sizes.get(id);
    if (cur && cur.node !== n) {
      if (cur.hadOwn && cur.orig) cur.node.getSize = cur.orig;
      else delete cur.node.getSize;
      this.sizes.delete(id);
      cur = undefined;
    }
    if (value === null) {
      if (!cur) return;
      if (cur.hadOwn && cur.orig) n.getSize = cur.orig;
      else delete n.getSize;
      this.sizes.delete(id);
      return;
    }
    if (cur) {
      cur.value = value;
      return;
    }
    const hadOwn = Object.prototype.hasOwnProperty.call(n, "getSize");
    const orig = typeof n.getSize === "function" ? n.getSize : undefined;
    const ov: GalaxySizeOverride = { node: n, orig, hadOwn, value };
    const self = this;
    n.getSize = function (this: GalaxyNodeLike) {
      const ns = self.renderer?.nodeScale;
      return typeof ns === "number" && ns > 0 ? (ov.value * GALAXY_VISUAL) / ns : ov.value;
    };
    this.sizes.set(id, ov);
  }

  private applySizes(mult: number): void {
    const m = this.model;
    if (!m) return;
    const want = new Set<string>();
    const D = m.ordinaryCap / 1.3;
    for (const s of m.systems) {
      want.add(s.hub.id);
      this.setSize(s.hub.id, D * s.hub.sizeFactor * GALAXY_HUB_BOOST);
    }
    for (const [id] of this.nodeById) {
      if (m.hubIds.has(id)) continue;
      const r = this.nativeSize(this.nodeById.get(id)!, mult);
      want.add(id);
      this.setSize(id, Math.min(r, m.ordinaryCap));
    }
    for (const id of Array.from(this.sizes.keys())) if (!want.has(id)) this.setSize(id, null);
  }

  public restoreSizes(): void {
    for (const id of Array.from(this.sizes.keys())) this.setSize(id, null);
    this.sizes.clear();
  }

  public hold = false;

  /** Advances clocks; returns nothing. perfNow in ms. */

  public advance(renderer: NativeGraphRendererLike, perfNow: number, frozen: boolean): void {
    if (!this.enabled) return;
    this.renderer = renderer;
    const sig = this.signatureOf(renderer);
    if (!this.model || this.model.signature !== sig) this.build(renderer, sig);
    const dt = this.lastPerf > 0 ? Math.min(100, Math.max(0, perfNow - this.lastPerf)) : 16;
    this.lastPerf = perfNow;
    if (frozen) return;
    if (this.introStart === 0) this.introStart = perfNow;
    this.intro = Math.min(1, Math.max(0, (perfNow - this.introStart) / 1200));
    const held = this.hold || renderer.highlightNode != null || renderer.dragNode != null;
    if (held) this.speed = Math.max(0, this.speed - dt / 150);
    else this.speed = Math.min(1, this.speed + dt / 600);
    this.clock += (dt / 1000) * this.speed;
    this.repel(dt);
  }

  private islandBase(g: GalaxyIslandGroup, V: number): ScreenPoint {
    const sd = g.seed;
    const ph = (this.clock / (40 + 30 * sd)) * Math.PI * 2;
    const amp = V * (4 + 4 * ((sd * 7.31) % 1));
    const dir = sd * Math.PI * 2;
    const u = Math.sin(ph + dir) * amp + Math.sin(ph * 0.43 + sd * 9) * amp * 0.35;
    const v = Math.cos(ph * 0.71 + dir * 1.7) * amp * 0.8 + Math.sin(ph * 1.31 + sd * 4) * amp * 0.25;
    return { x: g.x + u * Math.cos(dir) - v * Math.sin(dir), y: g.y + u * Math.sin(dir) + v * Math.cos(dir) };
  }

  /** Star systems push each other apart; islands step aside for passing systems. */
  private repel(dt: number): void {
    const m = this.model;
    if (!m) return;
    const V = (m.ordinaryCap / 1.3) * GALAXY_VISUAL;
    const gap = V * 2;
    const reach = this.clearance * 0.9;
    const t = this.clock;
    const base = m.systems.map((s) => {
      const a = s.angle0 + s.omega * t;
      return { x: Math.cos(a) * s.orbitR, y: Math.sin(a) * s.orbitR };
    });
    const pos = base.map((b) => ({ x: b.x, y: b.y }));
    const keepOut = (p: ScreenPoint, r: number) => {
      const d = Math.hypot(p.x, p.y) || 1;
      const min = reach + r;
      if (d < min) { p.x *= min / d; p.y *= min / d; }
    };
    for (let it = 0; it < 8; it++) {
      for (let i = 0; i < pos.length; i++) {
        for (let j = i + 1; j < pos.length; j++) {
          const A = m.systems[i].extent, B = m.systems[j].extent;
          let dx = pos[j].x - pos[i].x, dy = pos[j].y - pos[i].y;
          let d = Math.hypot(dx, dy);
          const need = A + B + gap;
          if (d >= need) continue;
          if (d < 1e-3) { dx = 1; dy = 0; d = 1; }
          const push = need - d;
          const ux = dx / d, uy = dy / d;
          const wi = B / (A + B), wj = A / (A + B);
          pos[i].x -= ux * push * wi; pos[i].y -= uy * push * wi;
          pos[j].x += ux * push * wj; pos[j].y += uy * push * wj;
          keepOut(pos[i], A);
          keepOut(pos[j], B);
        }
      }
    }
    const first = this.intro <= 0.02;
    const k = first ? 1 : 1 - Math.exp(-dt / 450);
    m.systems.forEach((s, i) => {
      s.px += (pos[i].x - base[i].x - s.px) * k;
      s.py += (pos[i].y - base[i].y - s.py) * k;
    });
    for (const g of m.islands) {
      const b = this.islandBase(g, V);
      const p = { x: b.x, y: b.y };
      for (let it = 0; it < 6; it++) {
        m.systems.forEach((s, i) => {
          const cx = base[i].x + s.px, cy = base[i].y + s.py;
          const dx = p.x - cx, dy = p.y - cy;
          const d = Math.hypot(dx, dy) || 1;
          const need = s.extent + g.extent + gap + V;
          if (d < need) { p.x = cx + (dx / d) * need; p.y = cy + (dy / d) * need; }
        });
        keepOut(p, g.extent);
      }
      const tx = p.x - b.x, ty = p.y - b.y;
      const ki = first ? 1 : Math.hypot(tx, ty) > Math.hypot(g.px, g.py) ? 1 - Math.exp(-dt / 120) : k;
      g.px += (tx - g.px) * ki;
      g.py += (ty - g.py) * ki;
    }
  }

  /** World-space keep-out circles for the eyeball. */
  public zones(): { zones: GalaxyZone[]; owner: Map<string, number> } | null {
    const m = this.model;
    if (!this.enabled || !m || !m.systems.length || this.intro < 0.5) return null;
    const V = (m.ordinaryCap / 1.3) * GALAXY_VISUAL;
    const zones: GalaxyZone[] = m.systems.map((s) => {
      const a = s.angle0 + s.omega * this.clock;
      return { key: s.hub.id, x: Math.cos(a) * s.orbitR + s.px, y: Math.sin(a) * s.orbitR + s.py, r: s.extent };
    });
    m.islands.forEach((g, i) => {
      const b = this.islandBase(g, V);
      zones.push({ key: "island:" + i, x: b.x + g.px, y: b.y + g.py, r: g.extent });
    });
    zones.push({ key: "core", x: 0, y: 0, r: this.clearance });
    return { zones, owner: m.owner };
  }

  /** Radius around the origin that holds every orbit. */
  public outerRadius(): number {
    const m = this.model;
    if (!this.enabled || !m || !m.systems.length) return 0;
    const D = m.ordinaryCap / 1.3;
    const outer = m.systems.reduce((v, s) => Math.max(v, s.orbitR + s.extent), 0);
    return outer * 1.08 + D * 4;
  }

  public isActive(): boolean {
    return this.enabled && this.model !== null;
  }

  /** Target galaxy position for a node id, or null when the node is not part of the galaxy. */
  public targetOf(id: string): ScreenPoint | null {
    const m = this.model;
    if (!this.enabled || !m) return null;
    const t = this.clock;
    for (const s of m.systems) {
      const a = s.angle0 + s.omega * t;
      const hx = Math.cos(a) * s.orbitR + s.px;
      const hy = Math.sin(a) * s.orbitR + s.py;
      if (s.hub.id === id) return { x: hx, y: hy };
      for (const mem of s.members) {
        if (mem.id !== id) continue;
        const ring = s.rings[mem.ring];
        const pa = mem.angle0 + ring.omega * t;
        return { x: hx + Math.cos(pa) * mem.radius, y: hy + Math.sin(pa) * mem.radius };
      }
    }
    for (const iso of m.isolated) {
      if (iso.id !== id) continue;
      const g = m.islands[iso.group];
      const b = this.islandBase(g, (m.ordinaryCap / 1.3) * GALAXY_VISUAL);
      return { x: b.x + g.px + iso.ox, y: b.y + g.py + iso.oy };
    }
    return null;
  }

  public introEase(): number {
    const k = this.intro;
    return k * k * (3 - 2 * k);
  }

  public blendFor(id: string, dragged: boolean, dt: number): number {
    let b = this.blend.get(id);
    if (b === undefined) b = 1;
    if (dragged) {
      b = 0;
      this.wasDragged.add(id);
    } else if (this.wasDragged.has(id)) {
      b = Math.min(1, b + dt / 900);
      if (b >= 1) this.wasDragged.delete(id);
    } else b = 1;
    this.blend.set(id, b);
    return b * b * (3 - 2 * b);
  }

  public reset(): void {
    this.restoreSizes();
    this.model = null;
    this.blend.clear();
    this.wasDragged.clear();
    this.clock = 0;
    this.lastPerf = 0;
    this.introStart = -1;
    this.intro = 0;
    this.speed = 1;
  }
}

interface NodeFloatState {
  dx: number;
  dy: number;
  /** Smoothed core-repulsion offset. */
  rx: number;
  ry: number;
  /** Last position written, used to detect worker overwrites. */
  wx: number;
  wy: number;
  written: boolean;
  seed: number;
  damp: number; // 0 = parked (hovered/dragged), 1 = gently floating
  phaseX: number;
  phaseY: number;
  freqX: number;
  freqY: number;
  ampScale: number;
  /** Galaxy offset from the natural base. */
  gx: number;
  gy: number;
}

function hashNodeSeed(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

export type CoreRepulsionFn = (x: number, y: number, seed: number) => { dx: number; dy: number };

/**
 * Subtle underwater weightless drift for native Obsidian Graph View nodes,
 * composed with the black-hole repulsion field.
 * Uses delta-offset tracking so D3 physics / user dragging / panning never accumulate drift,
 * hovering or dragging smoothly parks that node in place, and zero ghost duplicates are ever drawn.
 */
export class NativeNodeAmbientFloat {
  private states = new Map<string, NodeFloatState>();
  private lastStepPerf = 0;
  private lastApplyPerf = 0;
  private repulsion: CoreRepulsionFn | null = null;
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

  public setRepulsion(fn: CoreRepulsionFn | null): void {
    this.repulsion = fn;
  }

  private stateFor(id: string): NodeFloatState {
    let st = this.states.get(id);
    if (!st) {
      const s1 = hashNodeSeed(id);
      const s2 = hashNodeSeed(id + ":y");
      st = {
        dx: 0,
        dy: 0,
        rx: 0,
        ry: 0,
        wx: 0,
        wy: 0,
        written: false,
        seed: s1,
        damp: 0,
        phaseX: s1 * Math.PI * 2,
        phaseY: s2 * Math.PI * 2,
        // 7.2s ~ 11.2s slow organic period
        freqX: 0.00082 + s1 * 0.00048,
        freqY: 0.00076 + s2 * 0.00046,
        ampScale: 0.78 + ((s1 + s2) % 1) * 0.40,
        gx: 0,
        gy: 0,
      };
      this.states.set(id, st);
    }
    return st;
  }

  /** Natural coordinate: if the worker overwrote the node, the current value is the base. */
  private baseOf(node: NativeGraphNodeLike, st: NodeFloatState): ScreenPoint {
    const x = node.x as number;
    const y = node.y as number;
    if (st.written && x === st.wx && y === st.wy) {
      return { x: x - st.dx - st.rx - st.gx, y: y - st.dy - st.ry - st.gy };
    }
    return { x, y };
  }

  private write(node: NativeGraphNodeLike, st: NodeFloatState, base: ScreenPoint): void {
    node.x = base.x + st.dx + st.rx + st.gx;
    node.y = base.y + st.dy + st.ry + st.gy;
    st.wx = node.x;
    st.wy = node.y;
    st.written = true;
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

  private applyGalaxy(node: NativeGraphNodeLike, st: NodeFloatState, base: ScreenPoint, dt: number): void {
    const id = node.id as string;
    const target = this.galaxy.targetOf(id);
    if (!target) {
      st.gx = 0;
      st.gy = 0;
      return;
    }
    const k = this.galaxy.introEase() * this.galaxy.blendFor(id, false, dt);
    st.gx = (target.x - base.x) * k;
    st.gy = (target.y - base.y) * k;
  }

  /** Re-applies the repulsion field; returns true while offsets are still easing. */
  private applyRepulsion(renderer: NativeGraphRendererLike): boolean {
    const nodes = renderer.nodes;
    if (!Array.isArray(nodes)) return false;
    const now = performance.now();
    const dt = this.lastApplyPerf > 0 ? Math.min(64, Math.max(0, now - this.lastApplyPerf)) : 16;
    this.lastApplyPerf = now;
    const ease = 1 - Math.exp(-dt / 160);
    let easing = false;
    for (const node of nodes) {
      if (!node || typeof node.id !== "string" || typeof node.x !== "number" || typeof node.y !== "number") continue;
      if (!Number.isFinite(node.x) || !Number.isFinite(node.y)) continue;
      const st = this.stateFor(node.id);
      const base = this.baseOf(node, st);
      const dragged = node.fx != null || node.fy != null;
      if (dragged) {
        st.rx = 0;
        st.ry = 0;
        st.dx = 0;
        st.dy = 0;
        st.gx = 0;
        st.gy = 0;
        if (this.galaxy.enabled && typeof node.id === "string") this.galaxy.blendFor(node.id, true, dt);
        if (typeof node.fx === "number") base.x = node.fx;
        if (typeof node.fy === "number") base.y = node.fy;
      } else {
        this.applyGalaxy(node, st, base, dt);
        const target = this.repulsion ? this.repulsion(base.x + st.gx, base.y + st.gy, st.seed) : { dx: 0, dy: 0 };
        if (this.galaxy.isActive()) {
          const keep = 1 - this.galaxy.introEase();
          target.dx *= keep;
          target.dy *= keep;
        }
        const ex = target.dx - st.rx;
        const ey = target.dy - st.ry;
        if (Math.abs(ex) < 0.05 && Math.abs(ey) < 0.05) {
          st.rx = target.dx;
          st.ry = target.dy;
        } else {
          st.rx += ex * ease;
          st.ry += ey * ease;
          easing = true;
        }
      }
      this.write(node, st, base);
    }
    return easing;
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
        if (!frozen) renderer.changed?.();
        return !frozen;
      }
      if (frozen) return false;
      // Gentle ~30fps cadence keeps CPU whisper-quiet while looking silky smooth
      if (this.lastStepPerf > 0 && perfNow - this.lastStepPerf < 16) {
        return this.states.size > 0;
      }
      this.lastStepPerf = perfNow;

      // Keep visual amplitude ~2.3–3.1 screen px regardless of zoom level
      const scale =
        typeof renderer.scale === "number" && Number.isFinite(renderer.scale)
          ? Math.max(0.35, Math.min(2.6, renderer.scale))
          : 1;
      const baseWorldAmp = 5.2 / scale;

      // Shared deep-sea slow current (9.5s period) blended with per-node 7–11s elliptical drift
      const seaAngle = perfNow * 0.00095;
      const seaX = Math.sin(seaAngle) * 0.36;
      const seaY = Math.cos(seaAngle * 0.85) * 0.36;

      const highlightNode = renderer.highlightNode;
      const dragNode = renderer.dragNode;
      let anyMoved = false;

      for (const node of nodes) {
        if (
          !node ||
          typeof node.id !== "string" ||
          typeof node.x !== "number" ||
          typeof node.y !== "number" ||
          !Number.isFinite(node.x) ||
          !Number.isFinite(node.y)
        ) {
          continue;
        }
        if (node.fx != null || node.fy != null) continue;

        const st = this.stateFor(node.id);
        // Recover natural base coordinate before applying new delta (zero cumulative drift!)
        const base = this.baseOf(node, st);

        // Smoothly park the node whenever user hovers or drags it
        const isHeld = node === highlightNode || node === dragNode;
        const targetDamp = isHeld ? 0 : 1;
        st.damp += (targetDamp - st.damp) * (isHeld ? 0.28 : 0.07);
        if (st.damp < 0.005) st.damp = 0;

        const amp = baseWorldAmp * st.ampScale * st.damp;
        const nextDx = (Math.sin(perfNow * st.freqX + st.phaseX) * 0.78 + seaX) * amp;
        const nextDy = (Math.cos(perfNow * st.freqY + st.phaseY) * 0.78 + seaY) * amp;

        if (Math.abs(nextDx - st.dx) > 0.001 || Math.abs(nextDy - st.dy) > 0.001) {
          st.dx = nextDx;
          st.dy = nextDy;
          anyMoved = true;
        }
        this.write(node, st, base);
      }

      if (anyMoved) {
        renderer.changed?.();
      }
      return true;
    } catch {
      return false;
    }
  }

  /** Puts nodes back on their natural coordinates without dropping the field. */
  public restoreBase(leaf: WorkspaceLeaf): void {
    try {
      const view = leaf.view as unknown as { renderer?: NativeGraphRendererLike };
      const renderer = view?.renderer;
      const nodes = renderer?.nodes;
      if (renderer && Array.isArray(nodes)) {
        for (const node of nodes) {
          if (!node || typeof node.id !== "string") continue;
          const st = this.states.get(node.id);
          if (st && typeof node.x === "number" && typeof node.y === "number") {
            const base = this.baseOf(node, st);
            node.x = base.x;
            node.y = base.y;
            st.written = false;
          }
        }
        renderer.changed?.();
      }
    } catch {
      // ignore
    }
  }

  public reset(leaf: WorkspaceLeaf): void {
    this.unhook();
    this.restoreBase(leaf);
    this.galaxy.reset();
    this.repulsion = null;
    this.states.clear();
  }
}

/** Screen-space keep-out zones for the eyeball. */
export interface EyeballZones {
  zones: GalaxyZone[];
  owner: Map<string, number>;
}

/** Picks a spot just outside a star system, on the side facing the focus point. */
export function chooseZoneStation(
  zones: GalaxyZone[],
  index: number,
  focus: ScreenPoint,
  clearance: number,
  bounds: { minX: number; minY: number; maxX: number; maxY: number } | null,
  previousAngle: number | null
): { x: number; y: number; angle: number } {
  const z = zones[index];
  const R = z.r + clearance;
  const fx = focus.x - z.x, fy = focus.y - z.y;
  const face = Math.hypot(fx, fy) > z.r * 0.12 ? Math.atan2(fy, fx) : previousAngle ?? Math.atan2(-z.y, -z.x);
  const at = (a: number) => ({ x: z.x + Math.cos(a) * R, y: z.y + Math.sin(a) * R, angle: a });
  const cost = (p: { x: number; y: number; angle: number }) => {
    let c = Math.abs(Math.atan2(Math.sin(p.angle - face), Math.cos(p.angle - face))) * 20;
    for (let i = 0; i < zones.length; i++) {
      if (i === index) continue;
      const o = zones[i];
      const over = o.r + clearance - Math.hypot(p.x - o.x, p.y - o.y);
      if (over > 0) c += 1000 + over * 10;
    }
    if (bounds) {
      const out = Math.max(0, bounds.minX - p.x, p.x - bounds.maxX) + Math.max(0, bounds.minY - p.y, p.y - bounds.maxY);
      if (out > 0) c += 500 + out * 5;
    }
    return c;
  };
  if (previousAngle !== null) {
    const prev = at(previousAngle);
    const drift = Math.abs(Math.atan2(Math.sin(previousAngle - face), Math.cos(previousAngle - face)));
    if (cost(prev) < 500 && drift < 1.2) return prev;
  }
  let best = at(face);
  let bestCost = cost(best);
  for (let i = 1; i < 24 && bestCost >= 500; i++) {
    const cand = at(face + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 12));
    const c = cost(cand);
    if (c < bestCost) { best = cand; bestCost = c; }
  }
  return best;
}

/** Moves a point to the nearest spot outside every keep-out zone. */
export function pushOutOfZones(zones: GalaxyZone[], x: number, y: number, clearance: number): ScreenPoint {
  const free = (px: number, py: number) => {
    for (const z of zones) if (Math.hypot(px - z.x, py - z.y) < z.r + clearance - 0.01) return false;
    return true;
  };
  if (free(x, y)) return { x, y };
  let best: ScreenPoint | null = null;
  let bestD = Infinity;
  const consider = (px: number, py: number) => {
    const d = Math.hypot(px - x, py - y);
    if (d < bestD && free(px, py)) { best = { x: px, y: py }; bestD = d; }
  };
  for (const z of zones) {
    const R = z.r + clearance + 0.05;
    const a0 = Math.atan2(y - z.y, x - z.x);
    for (let i = 0; i <= 24; i++) {
      const da = i * (Math.PI / 24);
      consider(z.x + Math.cos(a0 + da) * R, z.y + Math.sin(a0 + da) * R);
      if (i) consider(z.x + Math.cos(a0 - da) * R, z.y + Math.sin(a0 - da) * R);
      if (2 * R * Math.sin(da / 2) > bestD + R) break;
    }
  }
  for (let i = 0; i < zones.length; i++) {
    for (let j = i + 1; j < zones.length; j++) {
      const A = zones[i], B = zones[j];
      const ra = A.r + clearance + 0.1, rb = B.r + clearance + 0.1;
      const d = Math.hypot(B.x - A.x, B.y - A.y);
      if (d >= ra + rb || d <= Math.abs(ra - rb) || d < 1e-6) continue;
      const l = (ra * ra - rb * rb + d * d) / (2 * d);
      const h = Math.sqrt(Math.max(0, ra * ra - l * l));
      const ux = (B.x - A.x) / d, uy = (B.y - A.y) / d;
      const mx = A.x + ux * l, my = A.y + uy * l;
      consider(mx - uy * h, my + ux * h);
      consider(mx + uy * h, my - ux * h);
    }
  }
  return best ?? { x, y };
}

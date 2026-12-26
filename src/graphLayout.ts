import { WorkspaceLeaf } from "obsidian";
import { DockMode, DockSide, GraphLayoutPreset } from "./types";

export interface NativeGraphNodeLike {
  id?: string;
  x?: number;
  y?: number;
  circle?: {
    alpha?: number;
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
  changed?: () => void;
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

      if (n.circle && typeof n.circle.getGlobalPosition === "function") {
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
  rebalanceNodes: boolean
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
    const worldW = Math.max(80, maxX - minX);
    const worldH = Math.max(80, maxY - minY);
    const worldCx = (minX + maxX) * 0.5;
    const worldCy = (minY + maxY) * 0.5;

    const targetCssCx = (availLeft + availRight) * 0.5;
    const targetCssCy = (availTop + availBottom) * 0.5;
    const bufferRatio = nativeCanvas.width / nativeCanvas.clientWidth;

    const targetScale = Math.max(
      0.35,
      Math.min(
        3.2,
        Math.min(
          (availW * bufferRatio * 0.92) / worldW,
          (availH * bufferRatio * 0.92) / worldH
        )
      )
    );

    renderer.scale = targetScale;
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
  wasDimmed: boolean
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
    const targetCircleAlpha = isLinked ? 1 : 0.22;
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

interface NodeFloatState {
  dx: number;
  dy: number;
  damp: number; // 0 = parked (hovered/dragged), 1 = gently floating
  phaseX: number;
  phaseY: number;
  freqX: number;
  freqY: number;
  ampScale: number;
}

function hashNodeSeed(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

/**
 * Subtle underwater weightless drift for native Obsidian Graph View nodes.
 * Uses delta-offset tracking so D3 physics / user dragging / panning never accumulate drift,
 * hovering or dragging smoothly parks that node in place, and zero ghost duplicates are ever drawn.
 */
export class NativeNodeAmbientFloat {
  private states = new Map<string, NodeFloatState>();
  private lastStepPerf = 0;

  public step(
    leaf: WorkspaceLeaf,
    perfNow: number,
    frozen: boolean
  ): boolean {
    if (frozen) return false;
    // Gentle ~30fps cadence keeps CPU whisper-quiet while looking silky smooth
    if (this.lastStepPerf > 0 && perfNow - this.lastStepPerf < 32) {
      return this.states.size > 0;
    }
    this.lastStepPerf = perfNow;

    try {
      const view = leaf.view as unknown as { renderer?: NativeGraphRendererLike };
      const renderer = view?.renderer;
      const nodes = renderer?.nodes;
      if (!renderer || !Array.isArray(nodes) || nodes.length === 0) return false;

      // Keep visual amplitude ~2.3–3.1 screen px regardless of zoom level
      const scale =
        typeof renderer.scale === "number" && Number.isFinite(renderer.scale)
          ? Math.max(0.35, Math.min(2.6, renderer.scale))
          : 1;
      const baseWorldAmp = 2.65 / scale;

      // Shared deep-sea slow current (9.5s period) blended with per-node 7–11s elliptical drift
      const seaAngle = perfNow * 0.00066;
      const seaX = Math.sin(seaAngle) * 0.28;
      const seaY = Math.cos(seaAngle * 0.85) * 0.28;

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

        let st = this.states.get(node.id);
        if (!st) {
          const s1 = hashNodeSeed(node.id);
          const s2 = hashNodeSeed(node.id + ":y");
          st = {
            dx: 0,
            dy: 0,
            damp: 0,
            phaseX: s1 * Math.PI * 2,
            phaseY: s2 * Math.PI * 2,
            // 7.2s ~ 11.2s slow organic period
            freqX: 0.00056 + s1 * 0.00031,
            freqY: 0.00052 + s2 * 0.00030,
            ampScale: 0.78 + ((s1 + s2) % 1) * 0.40,
          };
          this.states.set(node.id, st);
        }

        // Recover natural base coordinate before applying new delta (zero cumulative drift!)
        const baseX = node.x - st.dx;
        const baseY = node.y - st.dy;

        // Smoothly park the node whenever user hovers or drags it
        const isHeld = node === highlightNode || node === dragNode;
        const targetDamp = isHeld ? 0 : 1;
        st.damp += (targetDamp - st.damp) * (isHeld ? 0.28 : 0.07);
        if (st.damp < 0.005) st.damp = 0;

        const amp = baseWorldAmp * st.ampScale * st.damp;
        const nextDx = (Math.sin(perfNow * st.freqX + st.phaseX) * 0.78 + seaX) * amp;
        const nextDy = (Math.cos(perfNow * st.freqY + st.phaseY) * 0.78 + seaY) * amp;

        if (Math.abs(nextDx - st.dx) > 0.001 || Math.abs(nextDy - st.dy) > 0.001) {
          node.x = baseX + nextDx;
          node.y = baseY + nextDy;
          st.dx = nextDx;
          st.dy = nextDy;
          anyMoved = true;
        }
      }

      if (anyMoved) {
        renderer.changed?.();
      }
      return true;
    } catch {
      return false;
    }
  }

  public reset(leaf: WorkspaceLeaf): void {
    try {
      const view = leaf.view as unknown as { renderer?: NativeGraphRendererLike };
      const renderer = view?.renderer;
      const nodes = renderer?.nodes;
      if (renderer && Array.isArray(nodes)) {
        for (const node of nodes) {
          if (!node || typeof node.id !== "string") continue;
          const st = this.states.get(node.id);
          if (st && typeof node.x === "number" && typeof node.y === "number") {
            node.x -= st.dx;
            node.y -= st.dy;
          }
        }
        renderer.changed?.();
      }
    } catch {
      // ignore
    }
    this.states.clear();
  }
}

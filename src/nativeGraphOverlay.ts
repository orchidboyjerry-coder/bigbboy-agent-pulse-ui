import { App, WorkspaceLeaf } from "obsidian";
import {
  AgentProfile,
  BeamDirection,
  ConstellationEvent,
  ConstellationSettings,
  extractFallbackGlyph,
  hexToRgbString,
  pickPaletteColor,
} from "./types";

interface NativeGraphNodeLike {
  id?: string;
  x?: number;
  y?: number;
  circle?: {
    getGlobalPosition?: () => { x: number; y: number };
  };
}

interface NativeGraphRendererLike {
  nodes?: NativeGraphNodeLike[];
  panX?: number;
  panY?: number;
  scale?: number;
  hanger?: {
    toGlobal?: (pt: { x: number; y: number }) => { x: number; y: number };
  };
  px?: {
    renderer?: {
      resolution?: number;
    };
  };
}

export interface BotSession {
  bot: AgentProfile;
  direction: BeamDirection;
  isError: boolean;
  inputLabel: string;
  processLabel: string;
  outputLabel: string;
  statusText: string;
  targetQueries: string[];
  updatedAt: number;
  expiresAt: number;
}

interface BeamState {
  key: string;
  botId: string;
  bot: AgentProfile;
  nodeId: string;
  nodeLabel: string;
  direction: BeamDirection;
  isError: boolean;
  phase: "growing" | "active" | "exiting";
  startedAt: number;
  exitedAt: number;
  rippled: boolean;
  targetIdx: number;
  targetTotal: number;
}

interface NodeRipple {
  nodeId: string;
  color: string;
  rgb: string;
  startedAt: number;
}

interface ScreenPoint {
  x: number;
  y: number;
}

const GROW_MS = 220;
const RIPPLE_MS = 350;
const EXIT_MS = 300;

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

function basenameOf(path: string): string {
  const cleaned = path.replace(/\\/g, "/");
  const base = cleaned.split("/").pop() || cleaned;
  return base.replace(/\.md$/i, "");
}

function inferDirection(evt: ConstellationEvent): BeamDirection {
  const dir = (evt.direction || "").trim().toLowerCase();
  if (dir === "read" || dir === "in" || dir === "input") return "read";
  if (dir === "write" || dir === "out" || dir === "output") return "write";

  const stage = (evt.stage || evt.phase || "").trim().toLowerCase();
  if (stage === "input" || stage === "read" || stage === "reading" || stage === "fetch") {
    return "read";
  }
  if (stage === "output" || stage === "write" || stage === "writing" || stage === "modify") {
    return "write";
  }

  const text = `${evt.process_label || ""} ${evt.action_text || ""} ${evt.status || ""} ${evt.status_text || ""}`.toLowerCase();
  if (/(读取|查阅|采集|检索|扫描|排查|复核|核查|\bread\b|\bscan\b|\baudit\b|\bfetch\b|\bsearch\b)/i.test(text)) {
    return "read";
  }
  if (evt.output_path || evt.output_note) return "write";
  if (evt.input_path && !evt.output_path) return "read";
  return "write";
}

function cubicPoint(
  p0: ScreenPoint,
  p1: ScreenPoint,
  p2: ScreenPoint,
  p3: ScreenPoint,
  t: number
): ScreenPoint {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;
  return {
    x: uuu * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + ttt * p3.x,
    y: uuu * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + ttt * p3.y,
  };
}

class NativeGraphOverlayInstance {
  private leaf: WorkspaceLeaf;
  private manager: NativeGraphOverlayManager;
  private hostEl: HTMLElement;
  private canvasEl: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private dockEl: HTMLElement;
  private dockCountEl: HTMLElement;
  private dockToggleEl: HTMLElement;
  private cardsContainerEl: HTMLElement;
  private cardEls: Map<string, HTMLElement> = new Map();
  private anchorEls: Map<string, HTMLElement> = new Map();
  private badgeEls: Map<string, HTMLElement> = new Map();
  private bottomEl: HTMLElement;
  private bottomSummaryEl: HTMLElement;
  private bottomDetailEl: HTMLElement;
  private stageInputEl: HTMLElement;
  private stageProcessEl: HTMLElement;
  private stageOutputEl: HTMLElement;
  private stageBadgeEl: HTMLElement;
  private dockCollapsed = false;
  private rafId: number | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private destroyed = false;

  private beamStates: Map<string, BeamState> = new Map();
  private ripples: NodeRipple[] = [];
  private lastRosterSignature = "";
  private lastNativeNodeCount = 0;
  private lastCoordTier = "none";
  private lastCanvasWidth = 0;
  private lastCanvasHeight = 0;
  private lastDpr = 1;

  constructor(leaf: WorkspaceLeaf, manager: NativeGraphOverlayManager) {
    this.leaf = leaf;
    this.manager = manager;

    const viewEl = leaf.view.containerEl;
    const contentEl = (viewEl.querySelector(".view-content") as HTMLElement | null) || viewEl;
    this.hostEl = contentEl;
    this.hostEl.classList.add("t1p-graph-host");

    // 1. Transparent non-interactive beam overlay canvas (pointer-events: none)
    this.canvasEl = document.createElement("canvas");
    this.canvasEl.className = "t1p-overlay-canvas";
    this.hostEl.appendChild(this.canvasEl);
    this.ctx = this.canvasEl.getContext("2d");

    // 2. Right-side collapsible Bot Dock (strictly <div>, never <button>)
    this.dockEl = document.createElement("div");
    this.dockEl.className = "t1p-dock";

    const dockHeader = document.createElement("div");
    dockHeader.className = "t1p-dock-header";

    const titleWrap = document.createElement("div");
    titleWrap.className = "t1p-dock-title-wrap";
    const titleEl = document.createElement("span");
    titleEl.className = "t1p-dock-title";
    titleEl.textContent = "AGENT PULSE";
    this.dockCountEl = document.createElement("span");
    this.dockCountEl.className = "t1p-dock-count";
    titleWrap.appendChild(titleEl);
    titleWrap.appendChild(this.dockCountEl);

    this.dockToggleEl = document.createElement("div");
    this.dockToggleEl.className = "t1p-dock-toggle";
    this.dockToggleEl.setAttribute("role", "button");
    this.dockToggleEl.setAttribute("tabindex", "0");
    this.dockToggleEl.setAttribute("title", "收起/展开右侧 Agent 面板");
    this.dockToggleEl.textContent = "收起";
    this.dockToggleEl.addEventListener("click", (e) => {
      e.stopPropagation();
      this.setDockCollapsed(!this.dockCollapsed);
    });

    dockHeader.appendChild(titleWrap);
    dockHeader.appendChild(this.dockToggleEl);
    this.dockEl.appendChild(dockHeader);

    this.cardsContainerEl = document.createElement("div");
    this.cardsContainerEl.className = "t1p-cards";
    this.dockEl.appendChild(this.cardsContainerEl);
    this.hostEl.appendChild(this.dockEl);

    // 3. Compact Bottom-Left Live Status Strip
    this.bottomEl = document.createElement("div");
    this.bottomEl.className = "t1p-bottom is-idle";

    const headerRow = document.createElement("div");
    headerRow.className = "t1p-bottom-head";

    this.stageBadgeEl = document.createElement("span");
    this.stageBadgeEl.className = "t1p-bottom-badge";
    this.stageBadgeEl.textContent = "待机中";

    this.bottomSummaryEl = document.createElement("span");
    this.bottomSummaryEl.className = "t1p-bottom-summary";
    headerRow.appendChild(this.stageBadgeEl);
    headerRow.appendChild(this.bottomSummaryEl);
    this.bottomEl.appendChild(headerRow);

    this.bottomDetailEl = document.createElement("div");
    this.bottomDetailEl.className = "t1p-bottom-stages";

    const makeStage = (label: string) => {
      const box = document.createElement("div");
      box.className = "t1p-stage-item";
      const lbl = document.createElement("span");
      lbl.className = "t1p-stage-lbl";
      lbl.textContent = label;
      const val = document.createElement("span");
      val.className = "t1p-stage-val";
      val.textContent = "—";
      box.appendChild(lbl);
      box.appendChild(val);
      return { box, val };
    };

    const sIn = makeStage("输入");
    const sProc = makeStage("处理");
    const sOut = makeStage("产出");
    this.stageInputEl = sIn.val;
    this.stageProcessEl = sProc.val;
    this.stageOutputEl = sOut.val;

    const arrow1 = document.createElement("span");
    arrow1.className = "t1p-stage-arrow";
    arrow1.textContent = "→";
    const arrow2 = document.createElement("span");
    arrow2.className = "t1p-stage-arrow";
    arrow2.textContent = "→";

    this.bottomDetailEl.appendChild(sIn.box);
    this.bottomDetailEl.appendChild(arrow1);
    this.bottomDetailEl.appendChild(sProc.box);
    this.bottomDetailEl.appendChild(arrow2);
    this.bottomDetailEl.appendChild(sOut.box);
    this.bottomEl.appendChild(this.bottomDetailEl);
    this.hostEl.appendChild(this.bottomEl);

    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => this.resizeCanvas());
      this.resizeObserver.observe(this.hostEl);
    }
    this.resizeCanvas();
    this.rebuildCardsIfNeeded();
    this.syncDomState();
    this.startLoop();
  }

  public setDockCollapsed(collapsed: boolean): void {
    this.dockCollapsed = collapsed;
    this.dockEl.classList.toggle("is-collapsed", collapsed);
    this.dockToggleEl.textContent = collapsed ? "展开" : "收起";
  }

  public getDiagnostics(): { nativeNodesCount: number; coordTier: string } {
    return {
      nativeNodesCount: this.lastNativeNodeCount,
      coordTier: this.lastCoordTier,
    };
  }

  private rebuildCardsIfNeeded(): void {
    const agents = this.manager.getAgents();
    const sig = agents
      .map((a) => `${a.id}|${a.name}|${a.duty}|${a.color}|${a.avatarUrl ? a.avatarUrl.length : 0}`)
      .join(";;");
    if (sig === this.lastRosterSignature) return;
    this.lastRosterSignature = sig;

    this.cardsContainerEl.innerHTML = "";
    this.cardEls.clear();
    this.anchorEls.clear();
    this.badgeEls.clear();
    this.dockCountEl.textContent = `${agents.length} 个 Agent`;

    if (agents.length === 0) {
      const emptyEl = document.createElement("div");
      emptyEl.className = "t1p-empty-state";
      emptyEl.textContent = `等待接入 Agent（监听 127.0.0.1:${this.manager.getSettings().port}）`;
      this.cardsContainerEl.appendChild(emptyEl);
      return;
    }

    for (const bot of agents) {
      const card = document.createElement("div");
      card.className = "t1p-card is-idle";
      card.setAttribute("role", "button");
      card.setAttribute("tabindex", "0");
      card.style.setProperty("--t1p-accent", bot.color);
      card.style.setProperty("--t1p-accent-rgb", bot.accentRgb);

      const anchor = document.createElement("span");
      anchor.className = "t1p-card-anchor";
      card.appendChild(anchor);

      // 36x36 circular real avatar with 1.5px status ring, fallback to Emoji/initials
      const avatarWrap = document.createElement("div");
      avatarWrap.className = "t1p-avatar-wrap";

      const fallbackSpan = document.createElement("span");
      fallbackSpan.className = "t1p-avatar-fallback";
      fallbackSpan.textContent = extractFallbackGlyph(bot.name, bot.id);

      if (bot.avatarUrl && bot.avatarUrl.trim()) {
        const img = document.createElement("img");
        img.className = "t1p-avatar-img";
        img.src = bot.avatarUrl.trim();
        img.alt = bot.name;
        img.addEventListener("error", () => {
          img.remove();
          avatarWrap.appendChild(fallbackSpan);
        });
        avatarWrap.appendChild(img);
      } else {
        avatarWrap.appendChild(fallbackSpan);
      }
      card.appendChild(avatarWrap);

      const body = document.createElement("div");
      body.className = "t1p-card-body";

      const topRow = document.createElement("div");
      topRow.className = "t1p-card-top";

      const nameEl = document.createElement("span");
      nameEl.className = "t1p-card-name";
      nameEl.textContent = bot.name;

      const badgeEl = document.createElement("span");
      badgeEl.className = "t1p-card-badge";
      badgeEl.textContent = "待机";

      topRow.appendChild(nameEl);
      topRow.appendChild(badgeEl);

      const dutyEl = document.createElement("div");
      dutyEl.className = "t1p-card-duty";
      dutyEl.textContent = bot.duty || bot.id;

      body.appendChild(topRow);
      body.appendChild(dutyEl);
      card.appendChild(body);

      const handleClick = (e: Event) => {
        e.stopPropagation();
        this.manager.toggleFocusBot(bot.id);
      };
      card.addEventListener("click", handleClick);
      card.addEventListener("keydown", (e: KeyboardEvent) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handleClick(e);
        }
      });

      this.cardsContainerEl.appendChild(card);
      this.cardEls.set(bot.id, card);
      this.anchorEls.set(bot.id, anchor);
      this.badgeEls.set(bot.id, badgeEl);
    }
  }

  public syncDomState(): void {
    if (this.destroyed) return;
    this.rebuildCardsIfNeeded();

    const sessions = this.manager.getActiveSessions();
    const focusedId = this.manager.getFocusedBotId();
    const agents = this.manager.getAgents();

    for (const bot of agents) {
      const card = this.cardEls.get(bot.id);
      const badge = this.badgeEls.get(bot.id);
      if (!card || !badge) continue;

      const session = sessions.get(bot.id);
      const isActive = Boolean(session);
      const isError = Boolean(session?.isError);
      const isFocused = focusedId === bot.id;
      const isDimmedByFocus = Boolean(focusedId && focusedId !== bot.id);

      card.classList.toggle("is-active", isActive && !isError);
      card.classList.toggle("is-error", isError);
      card.classList.toggle("is-idle", !isActive);
      card.classList.toggle("is-focused", isFocused);
      card.classList.toggle("is-focus-dim", isActive && isDimmedByFocus);

      if (isError) {
        badge.textContent = "异常";
      } else if (session) {
        badge.textContent = session.direction === "read" ? "读取中" : "写入中";
      } else {
        badge.textContent = "待机";
      }
    }

    const activeList = Array.from(sessions.values());
    if (activeList.length === 0) {
      this.bottomEl.classList.add("is-idle");
      this.bottomEl.classList.remove("is-active", "is-error");
      this.stageBadgeEl.textContent = "待机中";
      this.bottomSummaryEl.textContent = `原生关系图谱底座 · 监听 127.0.0.1:${this.manager.getSettings().port} · ${this.manager.getVaultNoteCount()} 篇笔记`;
      this.stageInputEl.textContent = "—";
      this.stageProcessEl.textContent = "—";
      this.stageOutputEl.textContent = "—";
      return;
    }

    const primary = (focusedId && sessions.get(focusedId)) || activeList[activeList.length - 1];
    this.bottomEl.classList.remove("is-idle");
    this.bottomEl.classList.toggle("is-active", !primary.isError);
    this.bottomEl.classList.toggle("is-error", primary.isError);
    this.bottomEl.style.setProperty("--t1p-accent", primary.isError ? "#ef4444" : primary.bot.color);
    this.bottomEl.style.setProperty(
      "--t1p-accent-rgb",
      primary.isError ? "239, 68, 68" : primary.bot.accentRgb
    );

    const dirLabel = primary.direction === "read" ? "读取 ←" : "写入 →";
    this.stageBadgeEl.textContent = primary.isError
      ? `${primary.bot.name} · 异常`
      : activeList.length > 1 && !focusedId
        ? `${activeList.length} 并发 · ${primary.bot.id} ${dirLabel}`
        : `${primary.bot.id} · ${dirLabel}`;

    this.bottomSummaryEl.textContent = focusedId
      ? `${primary.statusText}（聚焦中 · 再点卡片恢复全局）`
      : primary.statusText;

    this.stageInputEl.textContent = primary.inputLabel || "—";
    this.stageProcessEl.textContent = primary.processLabel || "—";
    this.stageOutputEl.textContent = primary.outputLabel || "—";
  }

  public destroy(): void {
    this.destroyed = true;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    this.canvasEl.remove();
    this.dockEl.remove();
    this.bottomEl.remove();
    this.hostEl.classList.remove("t1p-graph-host");
    this.beamStates.clear();
    this.ripples = [];
  }

  private resizeCanvas(): void {
    if (this.destroyed) return;
    const width = Math.max(1, Math.floor(this.hostEl.clientWidth));
    const height = Math.max(1, Math.floor(this.hostEl.clientHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    if (width === this.lastCanvasWidth && height === this.lastCanvasHeight && dpr === this.lastDpr) {
      return;
    }
    this.lastCanvasWidth = width;
    this.lastCanvasHeight = height;
    this.lastDpr = dpr;

    this.canvasEl.width = Math.floor(width * dpr);
    this.canvasEl.height = Math.floor(height * dpr);
    this.canvasEl.style.width = `${width}px`;
    this.canvasEl.style.height = `${height}px`;
  }

  private startLoop(): void {
    const tick = (now: number) => {
      if (this.destroyed) return;
      this.renderFrame(now);
      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  private readNativeNodeCoords(): Map<string, ScreenPoint> {
    const map = new Map<string, ScreenPoint>();
    try {
      const view = this.leaf.view as unknown as { renderer?: NativeGraphRendererLike };
      const renderer = view?.renderer;
      if (!renderer || !Array.isArray(renderer.nodes) || renderer.nodes.length === 0) {
        this.lastNativeNodeCount = 0;
        this.lastCoordTier = "none";
        return map;
      }

      const nativeCanvas = this.hostEl.querySelector(
        "canvas:not(.t1p-overlay-canvas)"
      ) as HTMLCanvasElement | null;
      if (!nativeCanvas) {
        this.lastNativeNodeCount = renderer.nodes.length;
        this.lastCoordTier = "no-canvas";
        return map;
      }

      const hostRect = this.hostEl.getBoundingClientRect();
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
          map.set(n.id, { x: offsetX + cssX, y: offsetY + cssY });
        }
      }

      this.lastNativeNodeCount = map.size;
      this.lastCoordTier = tier;
    } catch {
      this.lastCoordTier = "fallback-error";
    }
    return map;
  }

  private resolveTargetNodeIds(
    queries: string[],
    coords: Map<string, ScreenPoint>
  ): string[] {
    if (queries.length === 0 || coords.size === 0) return [];
    const allIds = Array.from(coords.keys());
    const matched: string[] = [];
    const seen = new Set<string>();

    for (const raw of queries) {
      const q = raw.trim().replace(/\\/g, "/");
      if (!q) continue;

      let hit: string | undefined;
      if (coords.has(q)) {
        hit = q;
      } else if (coords.has(`${q}.md`)) {
        hit = `${q}.md`;
      } else {
        const lower = q.toLowerCase();
        const baseLower = basenameOf(q).toLowerCase();
        hit =
          allIds.find((id) => id.toLowerCase() === lower) ||
          allIds.find((id) => basenameOf(id).toLowerCase() === baseLower) ||
          allIds.find((id) => id.toLowerCase().includes(baseLower));
      }

      if (hit && !seen.has(hit)) {
        seen.add(hit);
        matched.push(hit);
      }
    }
    return matched;
  }

  private getBotAnchorPoint(botId: string, hostRect: DOMRect): ScreenPoint | null {
    if (this.dockCollapsed) {
      const dockRect = this.dockEl.getBoundingClientRect();
      return {
        x: dockRect.left - hostRect.left,
        y: dockRect.top - hostRect.top + dockRect.height * 0.5,
      };
    }
    const anchorEl = this.anchorEls.get(botId) || this.cardEls.get(botId);
    if (!anchorEl) return null;
    const rect = anchorEl.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return null;
    return {
      x: rect.left - hostRect.left + rect.width * 0.5,
      y: rect.top - hostRect.top + rect.height * 0.5,
    };
  }

  private renderFrame(perfNow: number): void {
    const ctx = this.ctx;
    if (!ctx) return;

    this.resizeCanvas();
    this.manager.pruneExpiredSessions();

    const sessions = this.manager.getActiveSessions();
    const coords = this.readNativeNodeCoords();
    const agents = this.manager.getAgents();

    const desiredKeys = new Set<string>();
    for (const [botId, session] of sessions.entries()) {
      const nodeIds = this.resolveTargetNodeIds(session.targetQueries, coords);
      nodeIds.forEach((nodeId, idx) => {
        const key = `${botId}::${nodeId}`;
        desiredKeys.add(key);
        const existing = this.beamStates.get(key);
        if (!existing) {
          this.beamStates.set(key, {
            key,
            botId,
            bot: session.bot,
            nodeId,
            nodeLabel: basenameOf(nodeId),
            direction: session.direction,
            isError: session.isError,
            phase: "growing",
            startedAt: perfNow,
            exitedAt: 0,
            rippled: false,
            targetIdx: idx,
            targetTotal: nodeIds.length,
          });
        } else {
          existing.bot = session.bot;
          existing.direction = session.direction;
          existing.isError = session.isError;
          existing.targetIdx = idx;
          existing.targetTotal = nodeIds.length;
          if (existing.phase === "exiting") {
            existing.phase = "growing";
            existing.startedAt = perfNow;
            existing.rippled = false;
          }
        }
      });
    }

    for (const [key, beam] of this.beamStates.entries()) {
      if (!desiredKeys.has(key)) {
        if (beam.phase !== "exiting") {
          beam.phase = "exiting";
          beam.exitedAt = perfNow;
        } else if (perfNow - beam.exitedAt >= EXIT_MS) {
          this.beamStates.delete(key);
        }
      }
    }

    this.ripples = this.ripples.filter((r) => perfNow - r.startedAt < RIPPLE_MS);

    ctx.save();
    ctx.setTransform(this.lastDpr, 0, 0, this.lastDpr, 0, 0);
    ctx.clearRect(0, 0, this.lastCanvasWidth, this.lastCanvasHeight);

    if (this.beamStates.size === 0 && this.ripples.length === 0) {
      ctx.restore();
      return;
    }

    const hostRect = this.hostEl.getBoundingClientRect();
    const focusedBotId = this.manager.getFocusedBotId();
    const isLightTheme = document.body.classList.contains("theme-light");
    const showLabels = this.manager.getSettings().showNodeLabelsOnActive;

    // Track shared-node concentric rings (when 2+ Bots touch the same note)
    const nodeRings = new Map<
      string,
      Array<{ pt: ScreenPoint; label: string; color: string; rgb: string; alpha: number }>
    >();

    for (const beam of this.beamStates.values()) {
      const nodePt = coords.get(beam.nodeId);
      const anchorPt = this.getBotAnchorPoint(beam.botId, hostRect);
      if (!nodePt || !anchorPt) continue;

      let alpha = 1;
      let growProgress = 1;

      if (beam.phase === "growing") {
        const elapsed = perfNow - beam.startedAt;
        growProgress = easeOutCubic(elapsed / GROW_MS);
        if (elapsed >= GROW_MS) {
          beam.phase = "active";
          growProgress = 1;
          if (!beam.rippled) {
            beam.rippled = true;
            this.ripples.push({
              nodeId: beam.nodeId,
              color: beam.isError ? "#ef4444" : beam.bot.color,
              rgb: beam.isError ? "239, 68, 68" : beam.bot.accentRgb,
              startedAt: perfNow,
            });
          }
        }
      } else if (beam.phase === "exiting") {
        const elapsed = perfNow - beam.exitedAt;
        alpha = Math.max(0, 1 - elapsed / EXIT_MS);
      }

      if (focusedBotId && focusedBotId !== beam.botId) {
        alpha *= 0.18;
      }
      if (alpha <= 0.01) continue;

      const color = beam.isError ? "#ef4444" : beam.bot.color;
      const rgb = beam.isError ? "239, 68, 68" : beam.bot.accentRgb;

      const botIndex = Math.max(0, agents.findIndex((b) => b.id === beam.botId));
      const fanOffset = (beam.targetIdx - (beam.targetTotal - 1) / 2) * 28;
      const botArcOffset = (botIndex - Math.max(1, agents.length - 1) / 2) * 10;
      const dx = nodePt.x - anchorPt.x;
      const ctrlSpan = Math.max(70, Math.min(240, Math.abs(dx) * 0.44));

      const p0: ScreenPoint = anchorPt;
      const p1: ScreenPoint = {
        x: anchorPt.x - ctrlSpan,
        y: anchorPt.y + fanOffset * 0.55 + botArcOffset * 0.4,
      };
      const p2: ScreenPoint = {
        x: nodePt.x + ctrlSpan * 0.65,
        y: nodePt.y + fanOffset * 0.85 + botArcOffset * 0.6,
      };
      const p3: ScreenPoint = nodePt;

      const segments = 28;
      const maxSeg = Math.max(1, Math.ceil(segments * growProgress));
      const traceCurve = () => {
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        for (let i = 1; i <= maxSeg; i++) {
          const t = Math.min(growProgress, (i / segments) * growProgress);
          const pt = cubicPoint(p0, p1, p2, p3, t);
          ctx.lineTo(pt.x, pt.y);
        }
      };

      // Solid line for Write (Bot -> Node), Dashed line for Read (Node -> Bot)
      const isRead = beam.direction === "read";

      traceCurve();
      ctx.setLineDash([]);
      ctx.strokeStyle = `rgba(${rgb}, ${(isLightTheme ? 0.20 : 0.26) * alpha})`;
      ctx.lineWidth = isRead ? 4.2 : 5.5;
      ctx.lineCap = "round";
      ctx.stroke();

      traceCurve();
      ctx.setLineDash(isRead ? [6, 5] : []);
      if (isRead) {
        ctx.lineDashOffset = (perfNow * 0.028) % 22;
      }
      ctx.strokeStyle = `rgba(${rgb}, ${(isLightTheme ? 0.88 : 0.92) * alpha})`;
      ctx.lineWidth = 1.9;
      ctx.lineCap = "round";
      ctx.stroke();
      ctx.setLineDash([]);

      if (beam.phase === "growing") {
        const tip = cubicPoint(p0, p1, p2, p3, growProgress);
        ctx.beginPath();
        ctx.arc(tip.x, tip.y, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
      }

      if (beam.phase === "active") {
        const speed = 0.00042;
        for (let k = 0; k < 2; k++) {
          const raw = ((perfNow * speed + k * 0.5 + botIndex * 0.13) % 1 + 1) % 1;
          const t = beam.direction === "write" ? raw : 1 - raw;
          const orb = cubicPoint(p0, p1, p2, p3, t);

          ctx.beginPath();
          ctx.arc(orb.x, orb.y, 5.2, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${rgb}, ${0.32 * alpha})`;
          ctx.fill();

          ctx.beginPath();
          ctx.arc(orb.x, orb.y, 2.5, 0, Math.PI * 2);
          ctx.fillStyle = isLightTheme ? color : "#ffffff";
          ctx.fill();
        }

        const list = nodeRings.get(beam.nodeId) || [];
        list.push({ pt: nodePt, label: beam.nodeLabel, color, rgb, alpha });
        nodeRings.set(beam.nodeId, list);
      }
    }

    // Draw concentric highlight rings (supports multi-Bot shared nodes!)
    for (const rings of nodeRings.values()) {
      rings.forEach((ring, idx) => {
        ctx.beginPath();
        ctx.arc(ring.pt.x, ring.pt.y, 9 + idx * 4.5, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${ring.rgb}, ${0.88 * ring.alpha})`;
        ctx.lineWidth = 1.8;
        ctx.stroke();
      });
    }

    // Draw 350ms expanding pulse ripples on real native nodes
    for (const ripple of this.ripples) {
      const nodePt = coords.get(ripple.nodeId);
      if (!nodePt) continue;
      const p = Math.max(0, Math.min(1, (perfNow - ripple.startedAt) / RIPPLE_MS));
      const radius = 8 + easeOutCubic(p) * 24;
      const alpha = (1 - p) * 0.8;

      ctx.beginPath();
      ctx.arc(nodePt.x, nodePt.y, radius, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${ripple.rgb}, ${alpha})`;
      ctx.lineWidth = 2 * (1 - p * 0.5);
      ctx.stroke();
    }

    // Top-layer anti-overlap node title pills
    if (showLabels && nodeRings.size > 0) {
      ctx.font =
        '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      for (const rings of nodeRings.values()) {
        const primary = rings[0];
        if (!primary || primary.alpha <= 0.3) continue;

        const text =
          primary.label.length > 20 ? `${primary.label.slice(0, 19)}…` : primary.label;
        const padX = 7;
        const pillH = 20;
        const pillW = ctx.measureText(text).width + padX * 2;
        const cx = primary.pt.x;
        const cy = primary.pt.y - (18 + (rings.length - 1) * 4.5);
        const rx = cx - pillW / 2;
        const ry = cy - pillH / 2;

        ctx.beginPath();
        ctx.roundRect(rx, ry, pillW, pillH, 6);
        ctx.fillStyle = isLightTheme
          ? `rgba(15, 23, 42, ${0.84 * primary.alpha})`
          : `rgba(11, 13, 18, ${0.90 * primary.alpha})`;
        ctx.fill();

        ctx.strokeStyle = `rgba(${primary.rgb}, ${0.78 * primary.alpha})`;
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = `rgba(248, 250, 252, ${0.96 * primary.alpha})`;
        ctx.fillText(text, cx, cy + 0.5);
      }
    }

    ctx.restore();
  }
}

export class NativeGraphOverlayManager {
  private app: App;
  private getSettingsFn: () => ConstellationSettings;
  private saveSettingsFn: () => Promise<void>;
  private instances: Map<WorkspaceLeaf, NativeGraphOverlayInstance> = new Map();
  private activeSessions: Map<string, BotSession> = new Map();
  private focusedBotId: string | null = null;

  constructor(
    app: App,
    getSettings: () => ConstellationSettings,
    saveSettings: () => Promise<void>
  ) {
    this.app = app;
    this.getSettingsFn = getSettings;
    this.saveSettingsFn = saveSettings;
  }

  public getSettings(): ConstellationSettings {
    return this.getSettingsFn();
  }

  public getAgents(): AgentProfile[] {
    return this.getSettingsFn().agents || [];
  }

  public getVaultNoteCount(): number {
    return this.app.vault.getMarkdownFiles().length;
  }

  public getActiveSessions(): Map<string, BotSession> {
    return this.activeSessions;
  }

  public getFocusedBotId(): string | null {
    return this.focusedBotId;
  }

  public getActiveBotId(): string {
    this.pruneExpiredSessions();
    if (this.focusedBotId && this.activeSessions.has(this.focusedBotId)) {
      return this.focusedBotId;
    }
    const keys = Array.from(this.activeSessions.keys());
    return keys.length > 0 ? keys[keys.length - 1] : "IDLE";
  }

  public getActiveBotIds(): string[] {
    this.pruneExpiredSessions();
    return Array.from(this.activeSessions.keys());
  }

  public getHealthDiagnostics(): {
    attachedGraphs: number;
    nativeNodesCount: number;
    coordTier: string;
  } {
    let nativeNodesCount = 0;
    let coordTier = "none";
    for (const inst of this.instances.values()) {
      const diag = inst.getDiagnostics();
      if (diag.nativeNodesCount >= nativeNodesCount) {
        nativeNodesCount = diag.nativeNodesCount;
        coordTier = diag.coordTier;
      }
    }
    return {
      attachedGraphs: this.instances.size,
      nativeNodesCount,
      coordTier,
    };
  }

  public toggleFocusBot(botId: string): void {
    if (!this.activeSessions.has(botId)) {
      if (this.focusedBotId !== null) {
        this.focusedBotId = null;
        this.syncAllDom();
      }
      return;
    }
    this.focusedBotId = this.focusedBotId === botId ? null : botId;
    this.syncAllDom();
  }

  public upsertAgent(input: {
    id: string;
    name?: string;
    duty?: string;
    avatarUrl?: string;
    color?: string;
    aliases?: string[];
  }): AgentProfile {
    const settings = this.getSettingsFn();
    if (!Array.isArray(settings.agents)) settings.agents = [];
    const key = input.id.trim().toLowerCase();

    let found = settings.agents.find(
      (a) =>
        a.id.toLowerCase() === key ||
        a.name.toLowerCase() === key ||
        (a.aliases || []).some((al) => al.toLowerCase() === key)
    );

    let dirty = false;
    if (!found) {
      const pal = pickPaletteColor(settings.agents.length);
      const color = input.color && input.color.trim() ? input.color.trim() : pal.color;
      found = {
        id: input.id.trim(),
        name: input.name && input.name.trim() ? input.name.trim() : input.id.trim(),
        duty: input.duty && input.duty.trim() ? input.duty.trim() : "Connected Agent",
        avatarUrl: input.avatarUrl && input.avatarUrl.trim() ? input.avatarUrl.trim() : undefined,
        color,
        accentRgb: hexToRgbString(color),
        aliases: input.aliases,
      };
      settings.agents.push(found);
      dirty = true;
    } else {
      if (input.name && input.name.trim() && found.name !== input.name.trim()) {
        found.name = input.name.trim();
        dirty = true;
      }
      if (input.duty && input.duty.trim() && found.duty !== input.duty.trim()) {
        found.duty = input.duty.trim();
        dirty = true;
      }
      if (input.avatarUrl && input.avatarUrl.trim() && found.avatarUrl !== input.avatarUrl.trim()) {
        found.avatarUrl = input.avatarUrl.trim();
        dirty = true;
      }
      if (input.color && input.color.trim() && found.color !== input.color.trim()) {
        found.color = input.color.trim();
        found.accentRgb = hexToRgbString(found.color);
        dirty = true;
      }
      if (input.aliases && input.aliases.length > 0) {
        found.aliases = input.aliases;
        dirty = true;
      }
    }

    if (dirty) {
      void this.saveSettingsFn();
    }
    return found;
  }

  public syncAgentsRoster(
    incoming: Array<{
      id: string;
      name?: string;
      duty?: string;
      avatar_url?: string;
      avatar?: string;
      color?: string;
      aliases?: string[];
    }>,
    replace: boolean
  ): void {
    const settings = this.getSettingsFn();
    if (replace) {
      settings.agents = [];
    }
    for (const item of incoming) {
      this.upsertAgent({
        id: item.id,
        name: item.name,
        duty: item.duty,
        avatarUrl: item.avatar_url || item.avatar,
        color: item.color,
        aliases: item.aliases,
      });
    }
    void this.saveSettingsFn();
    this.syncAllDom();
  }

  public ingestEvent(evt: ConstellationEvent): void {
    const bot = this.upsertAgent({
      id: evt.bot_id || evt.bot_name || "Agent",
      name: evt.bot_name,
      duty: evt.duty,
      avatarUrl: evt.avatar_url || evt.avatar,
      color: evt.color,
    });

    const stage = (evt.stage || evt.phase || "").trim().toLowerCase();
    if (stage === "done" || stage === "idle" || stage === "complete" || stage === "finished") {
      this.activeSessions.delete(bot.id);
      if (this.focusedBotId === bot.id) {
        this.focusedBotId = null;
      }
      this.syncAllDom();
      return;
    }

    const isError = stage === "error" || stage === "failed";
    const direction = inferDirection(evt);

    const targets: string[] = [];
    const pushTarget = (val?: string) => {
      if (val && val.trim() && !targets.includes(val.trim())) {
        targets.push(val.trim());
      }
    };
    if (Array.isArray(evt.target_notes)) evt.target_notes.forEach(pushTarget);
    if (Array.isArray(evt.target_paths)) evt.target_paths.forEach(pushTarget);
    pushTarget(evt.input_path);
    pushTarget(evt.source_note);
    pushTarget(evt.output_path);
    pushTarget(evt.output_note);

    const now = Date.now();
    const ttl = Math.max(2000, evt.ttl_ms || evt.duration_ms || this.getSettings().liveTtlMs);

    const inputLabel =
      evt.input_label ||
      (evt.input_path
        ? basenameOf(evt.input_path)
        : evt.source_note
          ? basenameOf(evt.source_note)
          : targets[0]
            ? basenameOf(targets[0])
            : "—");
    const processLabel =
      evt.process_label ||
      evt.action_text ||
      (direction === "read" ? "读取并解析笔记" : "更新并落盘笔记");
    const outputLabel =
      evt.output_label ||
      (evt.output_path
        ? basenameOf(evt.output_path)
        : evt.output_note
          ? basenameOf(evt.output_note)
          : targets[targets.length - 1]
            ? basenameOf(targets[targets.length - 1])
            : "—");
    const statusText =
      evt.status_text ||
      evt.status ||
      `${bot.name} · ${direction === "read" ? "正在读取笔记" : "正在写入笔记"}`;

    this.activeSessions.set(bot.id, {
      bot,
      direction,
      isError,
      inputLabel,
      processLabel,
      outputLabel,
      statusText,
      targetQueries: targets,
      updatedAt: now,
      expiresAt: now + ttl,
    });

    this.syncLeaves();
    this.syncAllDom();
  }

  public pruneExpiredSessions(): void {
    const now = Date.now();
    let changed = false;
    for (const [botId, session] of this.activeSessions.entries()) {
      if (now >= session.expiresAt) {
        this.activeSessions.delete(botId);
        if (this.focusedBotId === botId) {
          this.focusedBotId = null;
        }
        changed = true;
      }
    }
    if (changed) {
      this.syncAllDom();
    }
  }

  public syncLeaves(): void {
    const enabled = this.getSettings().overlayEnabled;
    if (!enabled) {
      this.destroyAll();
      return;
    }

    const openGraphLeaves = new Set<WorkspaceLeaf>(this.app.workspace.getLeavesOfType("graph"));

    for (const [leaf, inst] of this.instances.entries()) {
      if (!openGraphLeaves.has(leaf)) {
        inst.destroy();
        this.instances.delete(leaf);
      }
    }

    for (const leaf of openGraphLeaves) {
      if (!this.instances.has(leaf)) {
        try {
          const inst = new NativeGraphOverlayInstance(leaf, this);
          this.instances.set(leaf, inst);
        } catch (err) {
          console.warn("[bigbboy-agent-pulse-ui] overlay attach skipped:", err);
        }
      }
    }
  }

  public syncAllDom(): void {
    for (const inst of this.instances.values()) {
      inst.syncDomState();
    }
  }

  public expandAllDocks(): void {
    for (const inst of this.instances.values()) {
      inst.setDockCollapsed(false);
    }
  }

  public destroyAll(): void {
    for (const inst of this.instances.values()) {
      inst.destroy();
    }
    this.instances.clear();
  }
}

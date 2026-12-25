import { Menu } from "obsidian";
import { getStrings, I18nStrings } from "./i18n";
import {
  ActivityRecord,
  AgentActivityState,
  AgentProfile,
  BotSession,
  ConstellationSettings,
  DockMode,
  GraphLayoutPreset,
  MissingLinkCandidate,
  basenameOf,
  extractFallbackGlyph,
} from "./types";

export interface HealthInfo {
  listening: boolean;
  port: number;
  error: string;
  lastPacketAt: number;
  jsonlEnabled: boolean;
  jsonlPath: string;
  realActive: number;
  testActive: number;
  stalledCount: number;
}

export interface DockPanelCallbacks {
  getVersion: () => string;
  getSettings: () => ConstellationSettings;
  getAgents: () => AgentProfile[];
  getActiveSessions: () => Map<string, BotSession>;
  getActivityTrail: () => ActivityRecord[];
  getFocusedBotId: () => string | null;
  getHealthInfo: () => HealthInfo;
  isTestLoopRunning: () => boolean;
  isReplaying: () => boolean;
  isFrozen: () => boolean;
  onFitTribes: () => void;
  onApplyPreset: (preset: GraphLayoutPreset | "restore") => void;
  onToggleTest: () => void;
  onToggleFreeze: () => void;
  onReplay: (taskId?: string) => void;
  onReconnect: () => void;
  onToggleOverlayFlag: (flag: "showHeatmap" | "showOrphans" | "showMissingLinks") => void;
  onToggleSoloBot: (botId: string) => void;
  onHoverBot: (botId: string | null) => void;
  onFlyToNote: (nodePath: string) => void;
  onOpenNote: (nodePath: string) => void;
  onPersistDockMode: (mode: DockMode) => void;
  onDockModeChanged: () => void;
}

function formatClock(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

function formatElapsed(startedAt: number, now: number): string {
  const sec = Math.max(0, Math.floor((now - startedAt) / 1000));
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m${s < 10 ? "0" : ""}${s}s`;
}

export class DockPanel {
  private hostEl: HTMLElement;
  private cb: DockPanelCallbacks;

  public dockEl: HTMLElement;
  public bottomEl: HTMLElement;
  private healthPopoverEl: HTMLElement;
  private missingLinkPopoverEl: HTMLElement;

  private statusDotEl: HTMLElement;
  private titleEl: HTMLElement;
  private demoBadgeEl: HTMLElement;
  private countEl: HTMLElement;
  private fitBtnEl: HTMLElement;
  private miniBtnEl: HTMLElement;
  private collapseBtnEl: HTMLElement;

  private tabLiveEl: HTMLElement;
  private tabTrailEl: HTMLElement;
  private testBtnEl: HTMLElement;
  private freezeBtnEl: HTMLElement;

  private heatToggleEl: HTMLElement;
  private orphanToggleEl: HTMLElement;
  private linkToggleEl: HTMLElement;

  private cardsContainerEl: HTMLElement;
  private trailContainerEl: HTMLElement;

  private bottomTabsEl: HTMLElement;
  private stageBadgeEl: HTMLElement;
  private bottomDetailEl: HTMLElement;
  private stageInputWrapEl: HTMLElement;
  private stageInputLblEl: HTMLElement;
  private stageInputEl: HTMLElement;
  private stageProcessLblEl: HTMLElement;
  private stageProcessEl: HTMLElement;
  private stageOutputWrapEl: HTMLElement;
  private stageOutputLblEl: HTMLElement;
  private stageOutputEl: HTMLElement;

  private cardEls = new Map<string, HTMLElement>();
  private anchorEls = new Map<string, HTMLElement>();
  private badgeEls = new Map<string, HTMLElement>();
  private elapsedEls = new Map<string, HTMLElement>();
  private flipTimers = new Map<string, number>();

  private dockMode: DockMode = "full";
  private activeTab: "live" | "trail" = "live";
  private isHoveringList = false;
  private lastRosterSignature = "";
  private lastTrailSignature = "";
  private lastCardOrderKey = "";
  private lastRankAt = 0;
  private currentInputPath = "";
  private currentOutputPath = "";
  private healthOpen = false;
  private activeMissingCandidate: MissingLinkCandidate | null = null;
  private controlsObserver: MutationObserver | null = null;
  private modeBeforeNativeDrawer: DockMode | null = null;

  constructor(hostEl: HTMLElement, cb: DockPanelCallbacks) {
    this.hostEl = hostEl;
    this.cb = cb;
    this.dockMode = cb.getSettings().dockMode || "full";

    this.dockEl = this.hostEl.createDiv({ cls: "t1p-dock" });

    // Row 1: Health dot + Dynamic Title + Demo Badge + Count + Fit/Mini/Collapse
    const row1 = this.dockEl.createDiv({ cls: "t1p-dock-row1" });
    const brandWrap = row1.createDiv({ cls: "t1p-brand" });
    this.statusDotEl = brandWrap.createEl("button", {
      cls: "t1p-status-dot",
      attr: { type: "button" },
    });
    this.statusDotEl.addEventListener("click", (e) => {
      e.stopPropagation();
      this.toggleHealthPopover();
    });

    this.titleEl = brandWrap.createSpan({ cls: "t1p-dock-title" });
    this.demoBadgeEl = brandWrap.createSpan({ cls: "t1p-demo-badge" });
    this.countEl = brandWrap.createSpan({ cls: "t1p-dock-count" });

    const actions = row1.createDiv({ cls: "t1p-row1-actions" });
    this.fitBtnEl = actions.createEl("button", {
      cls: "t1p-icon-btn",
      text: "⊞",
      attr: { type: "button" },
    });
    this.fitBtnEl.addEventListener("click", (e) => {
      e.stopPropagation();
      this.cb.onFitTribes();
    });
    this.fitBtnEl.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.openPresetMenu(e);
    });

    this.miniBtnEl = actions.createEl("button", {
      cls: "t1p-icon-btn",
      text: "▥",
      attr: { type: "button" },
    });
    this.miniBtnEl.addEventListener("click", (e) => {
      e.stopPropagation();
      this.setDockMode(this.dockMode === "mini" ? "full" : "mini", true);
    });

    this.collapseBtnEl = actions.createEl("button", {
      cls: "t1p-icon-btn",
      text: "›",
      attr: { type: "button" },
    });
    this.collapseBtnEl.addEventListener("click", (e) => {
      e.stopPropagation();
      this.setDockMode(this.dockMode === "collapsed" ? "full" : "collapsed", true);
    });

    // Row 2: Live | Trail segmented tabs + Test/Stop + conditional Freeze
    const row2 = this.dockEl.createDiv({ cls: "t1p-dock-row2" });
    const seg = row2.createDiv({ cls: "t1p-seg" });
    this.tabLiveEl = seg.createEl("button", {
      cls: "t1p-seg-btn is-active",
      attr: { type: "button" },
    });
    this.tabLiveEl.addEventListener("click", (e) => {
      e.stopPropagation();
      this.setActiveTab("live");
    });
    this.tabTrailEl = seg.createEl("button", {
      cls: "t1p-seg-btn",
      attr: { type: "button" },
    });
    this.tabTrailEl.addEventListener("click", (e) => {
      e.stopPropagation();
      this.setActiveTab("trail");
    });

    const row2Right = row2.createDiv({ cls: "t1p-row2-right" });
    this.freezeBtnEl = row2Right.createEl("button", {
      cls: "t1p-pill-btn t1p-freeze-btn",
      text: "⏸",
      attr: { type: "button" },
    });
    this.freezeBtnEl.addEventListener("click", (e) => {
      e.stopPropagation();
      this.cb.onToggleFreeze();
    });

    this.testBtnEl = row2Right.createEl("button", {
      cls: "t1p-pill-btn t1p-test-btn",
      attr: { type: "button" },
    });
    this.testBtnEl.addEventListener("click", (e) => {
      e.stopPropagation();
      this.cb.onToggleTest();
    });

    // Subtle Overlay Toggles Strip (Heat / Orphans / Missing Links)
    const overlayStrip = this.dockEl.createDiv({ cls: "t1p-overlay-strip" });
    this.heatToggleEl = overlayStrip.createEl("button", {
      cls: "t1p-chip-toggle",
      attr: { type: "button" },
    });
    this.heatToggleEl.addEventListener("click", (e) => {
      e.stopPropagation();
      this.cb.onToggleOverlayFlag("showHeatmap");
    });

    this.orphanToggleEl = overlayStrip.createEl("button", {
      cls: "t1p-chip-toggle",
      attr: { type: "button" },
    });
    this.orphanToggleEl.addEventListener("click", (e) => {
      e.stopPropagation();
      this.cb.onToggleOverlayFlag("showOrphans");
    });

    this.linkToggleEl = overlayStrip.createEl("button", {
      cls: "t1p-chip-toggle",
      attr: { type: "button" },
    });
    this.linkToggleEl.addEventListener("click", (e) => {
      e.stopPropagation();
      this.cb.onToggleOverlayFlag("showMissingLinks");
    });

    // Lists
    this.cardsContainerEl = this.dockEl.createDiv({ cls: "t1p-cards" });
    this.cardsContainerEl.addEventListener("mouseenter", () => {
      this.isHoveringList = true;
    });
    this.cardsContainerEl.addEventListener("mouseleave", () => {
      this.isHoveringList = false;
      this.cb.onHoverBot(null);
    });

    this.trailContainerEl = this.dockEl.createDiv({ cls: "t1p-trail" });

    // Health Popover
    this.healthPopoverEl = this.hostEl.createDiv({ cls: "t1p-popover t1p-health-popover is-hidden" });

    // Missing-Link Confirmation Popover
    this.missingLinkPopoverEl = this.hostEl.createDiv({
      cls: "t1p-popover t1p-missing-popover is-hidden",
    });

    // Bottom Flow Strip (100% hidden when idle!)
    this.bottomEl = this.hostEl.createDiv({ cls: "t1p-bottom is-idle" });
    this.bottomTabsEl = this.bottomEl.createDiv({ cls: "t1p-bottom-tabs" });
    const head = this.bottomEl.createDiv({ cls: "t1p-bottom-head" });
    this.stageBadgeEl = head.createSpan({ cls: "t1p-stage-badge" });

    this.bottomDetailEl = this.bottomEl.createDiv({ cls: "t1p-bottom-grid" });
    this.stageInputWrapEl = this.bottomDetailEl.createDiv({ cls: "t1p-col" });
    this.stageInputLblEl = this.stageInputWrapEl.createSpan({ cls: "t1p-col-lbl" });
    this.stageInputEl = this.stageInputWrapEl.createEl("button", {
      cls: "t1p-col-val is-link",
      attr: { type: "button" },
    });
    this.stageInputEl.addEventListener("click", (e) => {
      e.stopPropagation();
      if (this.currentInputPath) this.cb.onOpenNote(this.currentInputPath);
    });

    const procWrap = this.bottomDetailEl.createDiv({ cls: "t1p-col" });
    this.stageProcessLblEl = procWrap.createSpan({ cls: "t1p-col-lbl" });
    this.stageProcessEl = procWrap.createSpan({ cls: "t1p-col-val" });

    this.stageOutputWrapEl = this.bottomDetailEl.createDiv({ cls: "t1p-col" });
    this.stageOutputLblEl = this.stageOutputWrapEl.createSpan({ cls: "t1p-col-lbl" });
    this.stageOutputEl = this.stageOutputWrapEl.createEl("button", {
      cls: "t1p-col-val is-link",
      attr: { type: "button" },
    });
    this.stageOutputEl.addEventListener("click", (e) => {
      e.stopPropagation();
      if (this.currentOutputPath) this.cb.onOpenNote(this.currentOutputPath);
    });

    this.attachControlsObserver();
    this.applyDockClasses();
    this.syncDomState();
  }

  private str(): I18nStrings {
    return getStrings(this.cb.getSettings().language);
  }

  public getDockMode(): DockMode {
    return this.dockMode;
  }

  public setDockMode(mode: DockMode, persist: boolean): void {
    this.dockMode = mode;
    if (persist) this.cb.onPersistDockMode(mode);
    this.applyDockClasses();
    this.syncDomState();
    this.cb.onDockModeChanged();
  }

  private setActiveTab(tab: "live" | "trail"): void {
    this.activeTab = tab;
    this.applyDockClasses();
    this.syncDomState();
  }

  private applyDockClasses(): void {
    const side = this.cb.getSettings().dockSide || "right";
    this.dockEl.toggleClass("is-left", side === "left");
    this.dockEl.toggleClass("is-right", side !== "left");

    // Strict single-mode mutex
    this.dockEl.toggleClass("mode-full-live", this.dockMode === "full" && this.activeTab === "live");
    this.dockEl.toggleClass("mode-full-trail", this.dockMode === "full" && this.activeTab === "trail");
    this.dockEl.toggleClass("mode-mini", this.dockMode === "mini");
    this.dockEl.toggleClass("mode-collapsed", this.dockMode === "collapsed");

    this.tabLiveEl.toggleClass("is-active", this.activeTab === "live");
    this.tabTrailEl.toggleClass("is-active", this.activeTab === "trail");
    this.miniBtnEl.toggleClass("is-active", this.dockMode === "mini");

    this.collapseBtnEl.setText(
      this.dockMode === "collapsed"
        ? side === "left"
          ? "›"
          : "‹"
        : side === "left"
          ? "‹"
          : "›"
    );
  }

  private openPresetMenu(e: MouseEvent): void {
    const s = this.str();
    const menu = new Menu();
    menu.addItem((it) =>
      it.setTitle(s.presetTribal).onClick(() => this.cb.onApplyPreset("tribal"))
    );
    menu.addItem((it) =>
      it.setTitle(s.presetCompact).onClick(() => this.cb.onApplyPreset("compact"))
    );
    menu.addSeparator();
    menu.addItem((it) =>
      it.setTitle(s.presetRestore).onClick(() => this.cb.onApplyPreset("restore"))
    );
    menu.showAtMouseEvent(e);
  }

  private toggleHealthPopover(): void {
    this.healthOpen = !this.healthOpen;
    this.healthPopoverEl.toggleClass("is-hidden", !this.healthOpen);
    if (this.healthOpen) this.renderHealthPopover();
  }

  public closePopovers(): void {
    this.healthOpen = false;
    this.healthPopoverEl.addClass("is-hidden");
    this.activeMissingCandidate = null;
    this.missingLinkPopoverEl.addClass("is-hidden");
  }

  public showMissingLinkPopover(
    cand: MissingLinkCandidate,
    x: number,
    y: number,
    onAccept: () => void,
    onDismiss: () => void
  ): void {
    this.activeMissingCandidate = cand;
    const s = this.str();
    this.missingLinkPopoverEl.empty();
    this.missingLinkPopoverEl.createDiv({ cls: "t1p-pop-title", text: s.missingLinkTitle });
    this.missingLinkPopoverEl.createDiv({
      cls: "t1p-pop-desc",
      text: s.missingLinkDesc(basenameOf(cand.fromPath), basenameOf(cand.toPath), cand.count),
    });
    const btns = this.missingLinkPopoverEl.createDiv({ cls: "t1p-pop-actions" });
    const addBtn = btns.createEl("button", {
      cls: "t1p-pop-btn is-primary",
      text: s.missingLinkAdd,
      attr: { type: "button" },
    });
    addBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.closePopovers();
      onAccept();
    });
    const disBtn = btns.createEl("button", {
      cls: "t1p-pop-btn",
      text: s.missingLinkDismiss,
      attr: { type: "button" },
    });
    disBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.closePopovers();
      onDismiss();
    });

    const maxLeft = Math.max(12, this.hostEl.clientWidth - 260);
    const maxTop = Math.max(12, this.hostEl.clientHeight - 130);
    this.missingLinkPopoverEl.style.left = `${Math.max(12, Math.min(maxLeft, x - 110))}px`;
    this.missingLinkPopoverEl.style.top = `${Math.max(12, Math.min(maxTop, y + 12))}px`;
    this.missingLinkPopoverEl.removeClass("is-hidden");
  }

  private renderHealthPopover(): void {
    const s = this.str();
    const info = this.cb.getHealthInfo();
    this.healthPopoverEl.empty();
    this.healthPopoverEl.createDiv({ cls: "t1p-pop-title", text: s.healthTitle });

    const addRow = (k: string, v: string, tone?: "ok" | "warn" | "err") => {
      const row = this.healthPopoverEl.createDiv({ cls: "t1p-pop-row" });
      row.createSpan({ cls: "t1p-pop-k", text: k });
      const val = row.createSpan({ cls: "t1p-pop-v", text: v });
      if (tone) val.addClass(`is-${tone}`);
    };

    addRow(
      s.healthPort,
      info.listening ? `127.0.0.1:${info.port}` : info.error || "OFF",
      info.listening ? "ok" : "err"
    );
    addRow(
      s.healthLastPacket,
      info.lastPacketAt > 0 ? formatClock(info.lastPacketAt) : s.healthNever
    );
    addRow(s.healthJsonl, info.jsonlEnabled ? s.healthOn : s.healthOff, info.jsonlEnabled ? "ok" : undefined);
    addRow(s.healthSessions, `${info.realActive} / ${info.testActive} demo`);
    addRow(
      s.healthStalled,
      String(info.stalledCount),
      info.stalledCount > 0 ? "warn" : "ok"
    );

    const actions = this.healthPopoverEl.createDiv({ cls: "t1p-pop-actions" });
    const btn = actions.createEl("button", {
      cls: "t1p-pop-btn is-primary",
      text: s.healthReconnect,
      attr: { type: "button" },
    });
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.cb.onReconnect();
      this.renderHealthPopover();
    });
  }

  public getBotAnchorPoint(botId: string): { x: number; y: number } | null {
    const hostRect = this.hostEl.getBoundingClientRect();
    const isLeft = this.cb.getSettings().dockSide === "left";
    if (this.dockMode === "collapsed") {
      const dockRect = this.dockEl.getBoundingClientRect();
      return {
        x: (isLeft ? dockRect.right : dockRect.left) - hostRect.left,
        y: dockRect.top - hostRect.top + dockRect.height * 0.5,
      };
    }
    const anchor = this.anchorEls.get(botId);
    if (!anchor) return null;
    const rect = anchor.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return null;
    return {
      x: (isLeft ? rect.right : rect.left) - hostRect.left,
      y: rect.top - hostRect.top + rect.height * 0.5,
    };
  }

  private stateLabel(state: AgentActivityState, s: I18nStrings): string {
    switch (state) {
      case "thinking":
        return s.stateThinking;
      case "coding":
        return s.stateCoding;
      case "searching":
        return s.stateSearching;
      case "reading":
        return s.reading;
      case "writing":
        return s.writing;
      case "testing":
        return s.stateTesting;
      case "reviewing":
        return s.stateReviewing;
      case "waiting":
        return s.stateWaiting;
      case "error":
        return s.stateError;
      default:
        return s.idle;
    }
  }

  public updateLiveTimersInPlace(): void {
    const now = Date.now();
    const sessions = this.cb.getActiveSessions();
    const s = this.str();
    for (const [id, sess] of sessions.entries()) {
      const el = this.elapsedEls.get(id);
      if (el) el.setText(formatElapsed(sess.startedAt, now));
      const card = this.cardEls.get(id);
      if (card) {
        card.toggleClass("is-stalled", sess.isStalled);
        if (sess.isStalled) {
          const badge = this.badgeEls.get(id);
          if (badge) badge.setText(s.stalledLabel);
        }
      }
    }
    if (this.healthOpen) this.renderHealthPopover();
  }

  public syncDomState(): void {
    const s = this.str();
    const settings = this.cb.getSettings();
    const agents = this.cb.getAgents();
    const sessions = this.cb.getActiveSessions();
    const testing = this.cb.isTestLoopRunning();
    const replaying = this.cb.isReplaying();
    const frozen = this.cb.isFrozen();
    const health = this.cb.getHealthInfo();

    this.applyDockClasses();

    // Dynamic version from manifest.json (never hardcoded!)
    this.titleEl.setText(`${s.dockTitle} v${this.cb.getVersion()}`);
    this.demoBadgeEl.setText(s.demoBadge);
    this.demoBadgeEl.toggleClass("is-visible", testing);
    this.countEl.setText(s.agentCount(agents.length));

    this.statusDotEl.toggleClass("is-ok", health.listening && health.stalledCount === 0);
    this.statusDotEl.toggleClass("is-warn", health.listening && health.stalledCount > 0);
    this.statusDotEl.toggleClass("is-err", !health.listening);
    this.statusDotEl.setAttribute("aria-label", s.healthTitle);
    this.statusDotEl.setAttribute("title", s.healthTitle);

    this.fitBtnEl.setAttribute("title", s.fitTitle);
    this.miniBtnEl.setAttribute("title", s.miniTitle);
    this.collapseBtnEl.setAttribute("title", this.dockMode === "collapsed" ? s.expand : s.collapse);

    this.tabLiveEl.setText(s.tabLive);
    this.tabTrailEl.setText(s.tabTrail);

    this.testBtnEl.setText(testing ? `⏹ ${s.stopTest}` : `⚡ ${s.testPulse}`);
    this.testBtnEl.setAttribute("title", testing ? s.stopTestTitle : s.testPulseTitle);
    this.testBtnEl.toggleClass("is-running", testing);

    const showFreeze = testing || replaying || sessions.size > 0;
    this.freezeBtnEl.toggleClass("is-visible", showFreeze);
    this.freezeBtnEl.toggleClass("is-active", frozen);
    this.freezeBtnEl.setText(frozen ? "▶" : "⏸");
    this.freezeBtnEl.setAttribute("title", s.freezeTitle);

    this.heatToggleEl.setText(`🔥 ${s.toggleHeatmap}`);
    this.heatToggleEl.toggleClass("is-active", Boolean(settings.showHeatmap));
    this.orphanToggleEl.setText(`🧭 ${s.toggleOrphans}`);
    this.orphanToggleEl.toggleClass("is-active", Boolean(settings.showOrphans));
    this.linkToggleEl.setText(`🔗 ${s.toggleMissingLinks}`);
    this.linkToggleEl.toggleClass("is-active", Boolean(settings.showMissingLinks));

    this.rebuildCardsIfNeeded(agents, s, health.port);
    this.updateCardsState(agents, sessions, s);
    this.rebuildTrailIfNeeded(s);
    this.updateBottomStrip(sessions, s);
    if (this.healthOpen) this.renderHealthPopover();
  }

  private rebuildCardsIfNeeded(agents: AgentProfile[], s: I18nStrings, port: number): void {
    const sig = agents.map((a) => `${a.id}|${a.name}|${a.avatarUrl}|${a.color}`).join(";");
    if (sig === this.lastRosterSignature) return;
    this.lastRosterSignature = sig;

    this.cardsContainerEl.empty();
    this.cardEls.clear();
    this.anchorEls.clear();
    this.badgeEls.clear();
    this.elapsedEls.clear();

    if (agents.length === 0) {
      this.cardsContainerEl.createDiv({ cls: "t1p-empty", text: s.emptyAgents(port) });
      return;
    }

    for (const agent of agents) {
      const card = this.cardsContainerEl.createDiv({ cls: "t1p-card is-idle" });
      card.style.setProperty("--bot-color", agent.color);
      card.style.setProperty("--bot-rgb", agent.accentRgb);

      const anchor = card.createSpan({ cls: "t1p-anchor" });
      const avatarWrap = card.createDiv({ cls: "t1p-avatar" });
      if (agent.avatarUrl) {
        const img = avatarWrap.createEl("img", {
          cls: "t1p-avatar-img",
          attr: { src: agent.avatarUrl, alt: agent.name },
        });
        img.addEventListener("error", () => {
          avatarWrap.empty();
          avatarWrap.createSpan({
            cls: "t1p-avatar-glyph",
            text: extractFallbackGlyph(agent.name, agent.id),
          });
        });
      } else {
        avatarWrap.createSpan({
          cls: "t1p-avatar-glyph",
          text: extractFallbackGlyph(agent.name, agent.id),
        });
      }

      const body = card.createDiv({ cls: "t1p-card-body" });
      const topLine = body.createDiv({ cls: "t1p-card-top" });
      topLine.createSpan({ cls: "t1p-card-name", text: agent.name });
      const meta = topLine.createDiv({ cls: "t1p-card-meta" });
      const badge = meta.createSpan({ cls: "t1p-state-pill", text: s.idle });
      const elapsed = meta.createSpan({ cls: "t1p-elapsed" });

      const subLine = body.createDiv({ cls: "t1p-card-sub" });
      subLine.setText(agent.duty || "");

      card.addEventListener("mouseenter", () => {
        if (this.cb.getActiveSessions().has(agent.id)) {
          this.cb.onHoverBot(agent.id);
        }
      });
      card.addEventListener("mouseleave", () => {
        this.cb.onHoverBot(null);
      });
      card.addEventListener("click", (e) => {
        e.stopPropagation();
        const sess = this.cb.getActiveSessions().get(agent.id);
        const targetNote = sess?.outputPath || sess?.inputPath || sess?.targetQueries[0] || "";
        if ((e.ctrlKey || e.metaKey) && targetNote) {
          this.cb.onOpenNote(targetNote);
          return;
        }
        if (sess && (sess.isError || sess.state === "waiting" || sess.isStalled) && targetNote) {
          this.cb.onFlyToNote(targetNote);
          return;
        }
        this.cb.onToggleSoloBot(agent.id);
      });
      card.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        const sess = this.cb.getActiveSessions().get(agent.id);
        const targetNote = sess?.outputPath || sess?.inputPath || sess?.targetQueries[0] || "";
        if (targetNote) this.cb.onFlyToNote(targetNote);
      });

      this.cardEls.set(agent.id, card);
      this.anchorEls.set(agent.id, anchor);
      this.badgeEls.set(agent.id, badge);
      this.elapsedEls.set(agent.id, elapsed);
    }
  }

  private updateCardsState(
    agents: AgentProfile[],
    sessions: Map<string, BotSession>,
    s: I18nStrings
  ): void {
    const focused = this.cb.getFocusedBotId();
    const now = Date.now();

    for (const agent of agents) {
      const card = this.cardEls.get(agent.id);
      const badge = this.badgeEls.get(agent.id);
      const elapsed = this.elapsedEls.get(agent.id);
      if (!card || !badge || !elapsed) continue;

      const sess = sessions.get(agent.id);
      const isActive = Boolean(sess);
      card.toggleClass("is-active", isActive);
      card.toggleClass("is-idle", !isActive);
      card.toggleClass("is-solo", focused === agent.id);
      card.toggleClass("is-dimmed", Boolean(focused && focused !== agent.id));
      card.toggleClass("is-error", Boolean(sess?.isError));
      card.toggleClass("is-waiting", sess?.state === "waiting");
      card.toggleClass("is-stalled", Boolean(sess?.isStalled));

      const sub = card.querySelector<HTMLElement>(".t1p-card-sub");
      if (sess) {
        badge.setText(sess.isStalled ? s.stalledLabel : this.stateLabel(sess.state, s));
        elapsed.setText(formatElapsed(sess.startedAt, now));
        const noteLabel = sess.outputLabel || sess.inputLabel || "";
        if (sub) sub.setText(noteLabel || sess.statusText || sess.processLabel);

        const tipLines = [`${s.tipAction}: ${this.stateLabel(sess.state, s)}`];
        if (sess.toolName) tipLines.push(`${s.tipTool}: ${sess.toolName}`);
        if (sess.taskId) tipLines.push(`${s.tipTask}: ${sess.taskId}`);
        if (noteLabel) tipLines.push(`${s.tipNote}: ${noteLabel}`);
        tipLines.push(`${s.tipElapsed}: ${formatElapsed(sess.startedAt, now)}`);
        if (sess.isStalled) tipLines.push(s.tipStalled);
        card.setAttribute("title", tipLines.join("\n"));
      } else {
        badge.setText(s.idle);
        elapsed.setText("");
        if (sub) sub.setText(agent.duty || "");
        card.setAttribute("title", agent.duty || agent.name);
      }
    }

    // Dynamic FLIP ranking (urgent error/waiting/stalled first -> active -> idle)
    const ranked = [...agents].sort((a, b) => {
      const sa = sessions.get(a.id);
      const sb = sessions.get(b.id);
      const pa = !sa ? 0 : sa.isError ? 4 : sa.state === "waiting" || sa.isStalled ? 3 : 2;
      const pb = !sb ? 0 : sb.isError ? 4 : sb.state === "waiting" || sb.isStalled ? 3 : 2;
      if (pa !== pb) return pb - pa;
      if (sa && sb) return sb.updatedAt - sa.updatedAt;
      return 0;
    });

    const orderKey = ranked.map((a) => a.id).join(",");
    const hasUrgent = ranked.some((a) => {
      const st = sessions.get(a.id);
      return Boolean(st && (st.isError || st.state === "waiting" || st.isStalled));
    });
    if (orderKey !== this.lastCardOrderKey && (!this.isHoveringList || hasUrgent)) {
      if (now - this.lastRankAt > 280 || hasUrgent) {
        this.lastCardOrderKey = orderKey;
        this.lastRankAt = now;
        this.applyFlipOrder(ranked.map((a) => a.id));
      }
    }
  }

  private applyFlipOrder(orderedIds: string[]): void {
    const before = new Map<string, number>();
    for (const id of orderedIds) {
      const el = this.cardEls.get(id);
      if (el) before.set(id, el.getBoundingClientRect().top);
    }
    for (const id of orderedIds) {
      const el = this.cardEls.get(id);
      if (el) this.cardsContainerEl.appendChild(el);
    }
    for (const id of orderedIds) {
      const el = this.cardEls.get(id);
      const oldTop = before.get(id);
      if (!el || oldTop === undefined) continue;
      const dy = oldTop - el.getBoundingClientRect().top;
      if (Math.abs(dy) < 1) continue;

      const prevTimer = this.flipTimers.get(id);
      if (prevTimer !== undefined) {
        window.clearTimeout(prevTimer);
        this.flipTimers.delete(id);
      }

      el.style.transition = "none";
      el.style.transform = `translateY(${dy}px)`;
      void el.offsetHeight;
      el.style.transition = "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)";
      el.style.transform = "";

      const t = window.setTimeout(() => {
        el.style.transition = "";
        this.flipTimers.delete(id);
      }, 240);
      this.flipTimers.set(id, t);
    }
  }

  private rebuildTrailIfNeeded(s: I18nStrings): void {
    if (this.activeTab !== "trail") return;
    const trail = this.cb.getActivityTrail();
    const sig = trail.map((r) => r.id).join(",");
    if (sig === this.lastTrailSignature) return;
    this.lastTrailSignature = sig;

    this.trailContainerEl.empty();

    // 5x Movie Replay bar (Today + distinct task_ids)
    const replayBar = this.trailContainerEl.createDiv({ cls: "t1p-replay-bar" });
    const todayBtn = replayBar.createEl("button", {
      cls: "t1p-replay-chip is-primary",
      text: s.replayToday,
      attr: { type: "button" },
    });
    todayBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.cb.onReplay();
    });

    const taskIds = Array.from(
      new Set(trail.filter((r) => !r.isTest && r.taskId).map((r) => r.taskId as string))
    ).slice(0, 3);
    for (const tid of taskIds) {
      const tBtn = replayBar.createEl("button", {
        cls: "t1p-replay-chip",
        text: s.replayTask(tid),
        attr: { type: "button" },
      });
      tBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.cb.onReplay(tid);
      });
    }

    if (trail.length === 0) {
      this.trailContainerEl.createDiv({ cls: "t1p-empty", text: s.emptyTrail });
      return;
    }

    for (const rec of trail.slice(0, 40)) {
      const row = this.trailContainerEl.createDiv({ cls: "t1p-trail-item" });
      if (rec.isTest) row.addClass("is-test");
      const dot = row.createSpan({ cls: "t1p-trail-dot" });
      dot.style.backgroundColor = rec.isError ? "#dc2626" : rec.botColor;

      const info = row.createDiv({ cls: "t1p-trail-info" });
      const line1 = info.createDiv({ cls: "t1p-trail-l1" });
      line1.createSpan({ cls: "t1p-trail-bot", text: rec.botName });
      if (rec.isTest) line1.createSpan({ cls: "t1p-trail-demo", text: s.demoBadge });
      line1.createSpan({ cls: "t1p-trail-time", text: formatClock(rec.ts) });

      const line2 = info.createDiv({ cls: "t1p-trail-l2" });
      line2.setText(`${this.stateLabel(rec.state, s)} · ${rec.noteLabel}`);

      if (rec.notePath) {
        row.addClass("is-clickable");
        row.addEventListener("click", (e) => {
          e.stopPropagation();
          if (e.ctrlKey || e.metaKey) this.cb.onOpenNote(rec.notePath);
          else this.cb.onFlyToNote(rec.notePath);
        });
      }
    }
  }

  private updateBottomStrip(sessions: Map<string, BotSession>, s: I18nStrings): void {
    const list = Array.from(sessions.values());
    if (list.length === 0) {
      this.bottomEl.addClass("is-idle");
      this.currentInputPath = "";
      this.currentOutputPath = "";
      return;
    }
    this.bottomEl.removeClass("is-idle");

    const focused = this.cb.getFocusedBotId();
    const active =
      (focused ? sessions.get(focused) : undefined) ||
      list.sort((a, b) => b.updatedAt - a.updatedAt)[0];

    this.bottomTabsEl.empty();
    if (list.length > 1) {
      for (const sess of list) {
        const pill = this.bottomTabsEl.createEl("button", {
          cls: `t1p-btab${sess.bot.id === active.bot.id ? " is-active" : ""}`,
          text: sess.bot.name,
          attr: { type: "button" },
        });
        pill.style.setProperty("--bot-color", sess.bot.color);
        pill.addEventListener("click", (e) => {
          e.stopPropagation();
          this.cb.onToggleSoloBot(sess.bot.id);
        });
      }
    }

    const dirLabel = active.direction === "write" ? s.writeDir : s.readDir;
    this.stageBadgeEl.setText(
      list.length > 1
        ? s.concurrentLabel(list.length, active.bot.name, dirLabel)
        : `${active.bot.name} · ${this.stateLabel(active.state, s)}`
    );
    this.stageBadgeEl.style.setProperty("--bot-color", active.isError ? "#dc2626" : active.bot.color);

    // Zero self-loop & clean empty hiding for pure thinking/coding
    const hasInput = Boolean(active.inputPath);
    const hasOutput = Boolean(active.outputPath && active.outputPath !== active.inputPath);

    this.stageInputWrapEl.toggleClass("is-hidden", !hasInput);
    this.stageOutputWrapEl.toggleClass("is-hidden", !hasOutput);

    this.stageInputLblEl.setText(s.input);
    this.stageInputEl.setText(active.inputLabel || "");
    this.currentInputPath = active.inputPath;

    this.stageProcessLblEl.setText(s.process);
    this.stageProcessEl.setText(active.processLabel || this.stateLabel(active.state, s));

    this.stageOutputLblEl.setText(s.output);
    this.stageOutputEl.setText(active.outputLabel || "");
    this.currentOutputPath = active.outputPath;
  }

  private attachControlsObserver(): void {
    const controls = this.hostEl.querySelector(".graph-controls");
    if (!controls) return;
    this.controlsObserver = new MutationObserver(() => {
      const open = !controls.classList.contains("is-close");
      if (open && this.dockMode === "full") {
        this.modeBeforeNativeDrawer = this.dockMode;
        this.setDockMode("mini", false);
      } else if (!open && this.modeBeforeNativeDrawer) {
        const prev = this.modeBeforeNativeDrawer;
        this.modeBeforeNativeDrawer = null;
        this.setDockMode(prev, false);
      }
    });
    this.controlsObserver.observe(controls, { attributes: true, attributeFilter: ["class"] });
  }

  public destroy(): void {
    for (const t of this.flipTimers.values()) window.clearTimeout(t);
    this.flipTimers.clear();
    this.controlsObserver?.disconnect();
    this.controlsObserver = null;
    this.dockEl.remove();
    this.bottomEl.remove();
    this.healthPopoverEl.remove();
    this.missingLinkPopoverEl.remove();
  }
}

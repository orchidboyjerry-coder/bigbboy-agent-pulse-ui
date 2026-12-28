import { Notice, Plugin, TAbstractFile, TFile } from "obsidian";
import { CodexSessionWatcher } from "./codexWatcher";
import { ConstellationEventServer } from "./eventServer";
import { computeAutoScaledTribalPhysics } from "./graphLayout";
import { getExtStrings, getRuntimeStrings, getStrings } from "./i18n";
import { NativeGraphOverlayManager } from "./nativeGraphOverlay";
import { ConstellationSettingTab } from "./settings";
import {
  ConstellationSettings,
  DEFAULT_SETTINGS,
  GraphBackupSnapshot,
  GraphLayoutPreset,
} from "./types";

interface ObsidianGraphConfig {
  lineSizeMultiplier?: number;
  nodeSizeMultiplier?: number;
  centerStrength?: number;
  repelStrength?: number;
  linkStrength?: number;
  linkDistance?: number;
  [key: string]: unknown;
}

export default class BigBBoyAgentPulsePlugin extends Plugin {
  public settings: ConstellationSettings = { ...DEFAULT_SETTINGS };
  public eventServer!: ConstellationEventServer;
  public codexWatcher!: CodexSessionWatcher;
  public overlayManager!: NativeGraphOverlayManager;
  private statusBarEl: HTMLElement | null = null;
  private testPulseSeq = 0;
  private testLoopActive = false;
  private botTestTimer: number | null = null;
  private codexTestTimer: number | null = null;
  private testBurstTimers = new Set<number>();
  private pendingTimers = new Set<number>();

  private scheduleTimeout(fn: () => void, ms: number): void {
    const id = window.setTimeout(() => {
      this.pendingTimers.delete(id);
      fn();
    }, ms);
    this.pendingTimers.add(id);
  }

  async onload(): Promise<void> {
    await this.loadSettings();

    this.overlayManager = new NativeGraphOverlayManager(this.app, {
      getVersion: () => this.manifest.version,
      getSettings: () => this.settings,
      saveSettings: () => this.saveSettings(),
      getServerStatus: () => {
        const jsonl = this.eventServer
          ? this.eventServer.getJsonlStatus()
          : { enabled: false, path: "", offset: 0 };
        return {
          listening: this.eventServer ? this.eventServer.isListening() : false,
          port: this.eventServer ? this.eventServer.getBoundPort() : 0,
          error: this.eventServer ? this.eventServer.getLastError() : "",
          lastPacketAt: this.eventServer ? this.eventServer.getLastPacketAt() : 0,
          jsonlEnabled: jsonl.enabled,
          jsonlPath: jsonl.path,
        };
      },
      onActivityChange: () => this.updateStatusBar(),
      onTriggerTest: () => this.toggleContinuousTestLoop(),
      onStopTest: (clear) => this.stopContinuousTestLoop(clear),
      isTestLoopRunning: () => this.testLoopActive,
      onReconnectServer: () => this.restartEventServer(),
      onApplyPreset: (preset) => {
        if (preset === "restore") void this.restoreGraphBackup();
        else void this.applyGraphPreset(preset);
      },
    });

    this.eventServer = new ConstellationEventServer({
      getVersion: () => this.manifest.version,
      getAuthToken: () => this.settings.authToken || "",
      getAgents: () => this.settings.agents,
      onSyncAgents: async (agents, replace) => {
        await this.overlayManager.syncAgents(agents, replace);
      },
      onEvent: (event) => {
        this.overlayManager.handleEvent(event);
      },
      onStatusChange: () => {
        this.overlayManager.broadcastDomSync();
        this.updateStatusBar();
      },
      getTelemetry: (nodePath) => this.overlayManager.getTelemetry(nodePath),
      getGraphContext: (nodePath) => this.overlayManager.getGraphContext(nodePath),
      getDiagnostics: () => this.overlayManager.getDiagnostics(),
    });
    this.overlayManager.setStreamListener((payload) => {
      this.eventServer?.broadcastStreamEvent(payload);
    });

    this.eventServer.start(this.settings.port);
    this.eventServer.configureJsonlTail(this.settings.jsonlPath);

    this.codexWatcher = new CodexSessionWatcher(
      this.app,
      (signal) => this.overlayManager.handleCodexSignal(signal),
      () => this.settings.protectedPaths || [],
      () => this.settings.language || "auto"
    );
    this.codexWatcher.configure(
      this.settings.enableCodexWatcher !== false && this.settings.localAgentEnabled?.codex !== false,
      this.settings.codexSessionsDir
    );

    this.statusBarEl = this.addStatusBarItem();
    this.statusBarEl.addClass("t1p-statusbar-item");
    this.registerDomEvent(this.statusBarEl, "click", () => {
      void this.openNativeGraphWithOverlay();
    });
    this.updateStatusBar();

    const str = getStrings(this.settings.language);

    this.addRibbonIcon("orbit", "BigBBoy Agent Pulse UI", () => {
      void this.openNativeGraphWithOverlay();
    });

    this.addCommand({
      id: "open-native-graph-agent-pulse",
      name: str.cmdOpen,
      callback: () => void this.openNativeGraphWithOverlay(),
    });

    this.addCommand({
      id: "toggle-native-graph-agent-pulse",
      name: str.cmdToggle,
      callback: async () => {
        this.settings.overlayEnabled = !this.settings.overlayEnabled;
        await this.saveSettings();
        this.overlayManager.syncLeaves();
      },
    });

    this.addCommand({
      id: "fit-native-graph-viewport",
      name: str.cmdFit,
      callback: () => this.overlayManager.fitAllGraphs(true),
    });

    this.addCommand({
      id: "toggle-soft-graph-links",
      name: str.cmdSoftLinks,
      callback: async () => {
        this.settings.softGraphLinks = !this.settings.softGraphLinks;
        await this.saveSettings();
        this.syncOverlaySettings();
      },
    });

    this.addCommand({
      id: "replay-recent-agent-pulse",
      name: str.cmdReplay,
      callback: () => this.overlayManager.replayRecentActivity(),
    });

    const extStr = getExtStrings(this.settings.language);
    this.addCommand({
      id: "copy-daily-bot-war-report",
      name: extStr.ctxReport,
      callback: () => void this.overlayManager.copyDailyWarReport(),
    });

    this.addCommand({
      id: "save-daily-bot-war-report",
      name: `${extStr.ctxReport} (Vault Markdown)`,
      callback: () => void this.overlayManager.saveDailyWarReport(),
    });

    this.addCommand({
      id: "toggle-continuous-demo",
      name: str.cmdToggleDemo,
      callback: () => this.toggleContinuousTestLoop(),
    });

    this.addCommand({
      id: "toggle-zen-mode",
      name: str.cmdToggleZen,
      callback: () => this.overlayManager.togglePresentationMode(),
    });

    this.addCommand({
      id: "reset-eyeball-view",
      name: str.cmdResetEyeballView,
      callback: () => this.overlayManager.resetEyeballView(),
    });

    this.addSettingTab(new ConstellationSettingTab(this.app, this));

    this.registerEvent(
      this.app.workspace.on("layout-change", () => {
        this.overlayManager.syncLeaves();
      })
    );

    const syncActiveEditorNote = () => {
      const activeFile = this.app.workspace.getActiveFile();
      this.overlayManager.setActiveEditorNote(
        activeFile && activeFile.extension === "md" ? activeFile.path : null
      );
    };

    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => {
        this.overlayManager.syncLeaves();
        syncActiveEditorNote();
      })
    );

    this.registerEvent(
      this.app.workspace.on("file-open", (file) => {
        this.overlayManager.setActiveEditorNote(
          file instanceof TFile && file.extension === "md" ? file.path : null
        );
      })
    );

    const handleVaultChange = (file: TAbstractFile, action: "create" | "modify") => {
      if (!this.settings.watchVaultWrites) return;
      if (!(file instanceof TFile) || file.extension !== "md") return;
      this.overlayManager.markAmbientHealthDirty();
      if (this.overlayManager.wasRecentlyReportedViaEvent(file.path, 3000)) return;

      const s = getStrings(this.settings.language);
      this.overlayManager.handleEvent({
        bot_id: "local-edit",
        is_local_edit: true,
        bot_name: s.localEditName,
        duty: s.localEditDuty,
        color: "#64748b",
        state: "writing",
        stage: "write",
        direction: "write",
        output_path: file.path,
        output_label: file.basename,
        process_label: s.localEditDuty,
        status_text: `${action === "create" ? "+" : "~"} ${file.basename}`,
        ttl_ms: 8000,
      });
    };

    this.registerEvent(this.app.vault.on("create", (file) => handleVaultChange(file, "create")));
    this.registerEvent(this.app.vault.on("modify", (file) => handleVaultChange(file, "modify")));
    this.registerEvent(
      this.app.vault.on("delete", (file) => {
        if (file instanceof TFile && file.extension === "md") {
          this.overlayManager.markAmbientHealthDirty();
          this.overlayManager.handleVaultDelete(file.path);
        }
      })
    );
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        if (file instanceof TFile && file.extension === "md") {
          this.overlayManager.markAmbientHealthDirty();
          this.overlayManager.handleVaultRename(oldPath, file.path);
        }
      })
    );

    this.app.workspace.onLayoutReady(() => {
      this.overlayManager.syncLeaves();
      this.updateStatusBar();
    });
  }

  onunload(): void {
    this.stopContinuousTestLoop(false);
    for (const id of this.pendingTimers) window.clearTimeout(id);
    this.pendingTimers.clear();
    if (this.codexWatcher) this.codexWatcher.stop();
    if (this.eventServer) this.eventServer.stop();
    if (this.overlayManager) this.overlayManager.destroy();
  }

  public updateStatusBar(): void {
    if (!this.statusBarEl) return;
    const str = getStrings(this.settings.language);
    const listening = this.eventServer?.isListening();
    const activeCount = this.overlayManager?.getActiveSessions().size || 0;
    const totalCount = this.settings.agents.length;

    this.statusBarEl.empty();
    const dot = this.statusBarEl.createSpan({
      cls: listening
        ? activeCount > 0
          ? "t1p-sb-dot is-active"
          : "t1p-sb-dot is-ok"
        : "t1p-sb-dot is-err",
    });
    dot.setAttribute("aria-hidden", "true");
    this.statusBarEl.createSpan({
      text: !listening
        ? str.statusBarError
        : activeCount > 0
          ? str.statusBarActive(activeCount)
          : str.statusBarIdle(totalCount),
    });
  }

  public reconfigurePhase3Radar(): void {
    this.overlayManager?.phase3?.restart();
  }

  public reconfigurePhase1Watchers(): void {
    this.overlayManager?.phase1?.configureWatchers();
    this.codexWatcher?.configure(
      this.settings.enableCodexWatcher !== false && (this.settings.localAgentEnabled?.codex ?? true) !== false,
      this.settings.codexSessionsDir
    );
  }

  public syncOverlaySettings(): void {
    this.eventServer.configureJsonlTail(this.settings.jsonlPath);
    this.overlayManager.syncLeaves();
    this.overlayManager.broadcastDomSync();
    this.overlayManager.triggerNativeRedraw();
    this.updateStatusBar();
  }

  public restartEventServer(): void {
    this.eventServer.start(this.settings.port);
    this.eventServer.configureJsonlTail(this.settings.jsonlPath);
    this.scheduleTimeout(() => {
      this.overlayManager.broadcastDomSync();
      this.updateStatusBar();
    }, 250);
  }

  private randInt(min: number, max: number): number {
    return min + Math.floor(Math.random() * (max - min + 1));
  }

  private pickRandomFrom<T>(arr: readonly T[]): T {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  private shuffleCopy<T>(arr: readonly T[]): T[] {
    const out = arr.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  }

  private scheduleTestBurstTimeout(fn: () => void, ms: number): void {
    const id = window.setTimeout(() => {
      this.testBurstTimers.delete(id);
      fn();
    }, ms);
    this.testBurstTimers.add(id);
  }

  public toggleContinuousTestLoop(): void {
    if (this.testLoopActive) {
      this.stopContinuousTestLoop(true);
      return;
    }
    this.testLoopActive = true;
    this.testPulseSeq = 0;

    // Decoupled async schedulers: bot avatars and the Codex eyeball roam & fire independently
    this.emitRandomBotTestPulse(true);
    this.emitRandomCodexTestPulse();
    this.scheduleNextBotTestPulse();
    this.scheduleNextCodexTestPulse();
    this.overlayManager.broadcastDomSync();
  }

  private scheduleNextBotTestPulse(): void {
    if (!this.testLoopActive) return;
    const delayMs = this.randInt(1150, 3050);
    this.botTestTimer = window.setTimeout(() => {
      this.botTestTimer = null;
      if (!this.testLoopActive) return;
      if (!this.overlayManager.isFrozen()) {
        this.emitRandomBotTestPulse(false);
      }
      this.scheduleNextBotTestPulse();
    }, delayMs);
  }

  private scheduleNextCodexTestPulse(): void {
    if (!this.testLoopActive) return;
    const delayMs = this.randInt(2800, 6500);
    this.codexTestTimer = window.setTimeout(() => {
      this.codexTestTimer = null;
      if (!this.testLoopActive) return;
      if (!this.overlayManager.isFrozen()) {
        this.emitRandomCodexTestPulse();
      }
      this.scheduleNextCodexTestPulse();
    }, delayMs);
  }

  public stopContinuousTestLoop(clearSessions = true): void {
    this.testLoopActive = false;
    if (this.botTestTimer !== null) {
      window.clearTimeout(this.botTestTimer);
      this.botTestTimer = null;
    }
    if (this.codexTestTimer !== null) {
      window.clearTimeout(this.codexTestTimer);
      this.codexTestTimer = null;
    }
    for (const id of this.testBurstTimers) window.clearTimeout(id);
    this.testBurstTimers.clear();
    if (clearSessions && this.overlayManager) {
      this.overlayManager.clearTestBucketAndVisuals();
    }
    this.overlayManager?.broadcastDomSync();
  }

  private emitRandomBotTestPulse(initialBurst: boolean): void {
    const str = getStrings(this.settings.language);
    const ext = getExtStrings(this.settings.language);
    const files = this.app.vault.getMarkdownFiles();
    if (files.length === 0) return;

    const botIds =
      this.settings.agents.length > 0
        ? this.settings.agents.map((a) => a.id)
        : ["A01", "A02", "A03", "A04", "E01", "E02", "E03", "E04"];
    const shuffledBots = this.shuffleCopy(botIds);
    const batchCount = initialBurst
      ? Math.min(shuffledBots.length, this.randInt(2, 4))
      : Math.min(shuffledBots.length, Math.random() < 0.35 ? 1 : Math.random() < 0.72 ? 2 : 3);

    const visibleNodeIds = this.overlayManager.pickRandomVisibleDemoNodes(batchCount * 2 + 2);
    const fallbackFiles = this.shuffleCopy(files);
    const pickPath = (idx: number): string => {
      if (visibleNodeIds.length > 0) return visibleNodeIds[idx % visibleNodeIds.length];
      return fallbackFiles[idx % fallbackFiles.length].path;
    };
    const basenameOf = (p: string): string => p.split("/").pop()?.replace(/\.md$/i, "") || p;

    const stateSpecs = [
      { state: "reading" as const, direction: "read" as const, tools: ["read-note", "context-load", "verify-hash"], label: str.procReading },
      { state: "writing" as const, direction: "write" as const, tools: ["vault-sync", "note-draft", "link-weld", "merge-note"], label: str.procWriting },
      { state: "coding" as const, direction: "write" as const, tools: ["esbuild", "patch-apply", "refactor", "build-bundle"], label: str.procCoding },
      { state: "thinking" as const, direction: "read" as const, tools: ["planner", "architect", "plan-route"], label: str.procThinking },
      { state: "reviewing" as const, direction: "read" as const, tools: ["rubric-audit", "diff-review", "qa-gate"], label: str.procReviewing },
      { state: "searching" as const, direction: "read" as const, tools: ["graph-query", "index-scan", "tag-scan"], label: str.stateSearching },
      { state: "testing" as const, direction: "read" as const, tools: ["e2e-verify", "smoke-test", "unit-test"], label: str.stateTesting },
      { state: "waiting" as const, direction: "read" as const, tools: ["decision-card"], label: str.procWaiting },
    ];

    const taskTag = `DEMO-${String(this.randInt(10, 99))}`;
    for (let i = 0; i < batchCount; i++) {
      const bid = shuffledBots[i];
      const staggerMs = i === 0 ? 0 : this.randInt(180, initialBurst ? 950 : 620) * i;
      const inPath = pickPath(i * 2);
      const outPath = pickPath(i * 2 + 1);
      const isError = Math.random() < 0.07;
      const spec = this.pickRandomFrom(stateSpecs);
      const ttlMs = this.randInt(3600, 10800);

      // Optional organic inter-bot collaboration link (~30% chance, random peer)
      let parentBotId: string | undefined;
      let handoffTo: string | undefined;
      if (shuffledBots.length > 1 && Math.random() < 0.30) {
        const peer = shuffledBots[(i + this.randInt(1, shuffledBots.length - 1)) % shuffledBots.length];
        if (Math.random() < 0.5) parentBotId = peer;
        else handoffTo = peer;
      }

      const emitOne = () => {
        if (isError) {
          this.overlayManager.handleEvent({
            bot_id: bid,
            state: "error",
            stage: "error",
            direction: "write",
            tool_name: "guard-check",
            task_id: taskTag,
            output_path: outPath,
            process_label: Math.random() < 0.5 ? str.procProtected : `${ext.hcConflict} · ${ext.hcBroken}`,
            status_text: basenameOf(outPath),
            ttl_ms: ttlMs,
            is_test: true,
          });
          return;
        }
        const primaryPath = spec.direction === "write" ? outPath : inPath;
        this.overlayManager.handleEvent({
          bot_id: bid,
          state: spec.state,
          direction: spec.direction,
          tool_name: this.pickRandomFrom(spec.tools),
          task_id: taskTag,
          parent_bot_id: parentBotId,
          handoff_to: handoffTo,
          input_path: spec.direction === "read" || Math.random() < 0.45 ? inPath : undefined,
          output_path: spec.direction === "write" ? outPath : undefined,
          process_label: spec.label,
          status_text: basenameOf(primaryPath),
          ttl_ms: ttlMs,
          is_test: true,
        });
      };

      if (staggerMs === 0) emitOne();
      else this.scheduleTestBurstTimeout(emitOne, staggerMs);
    }
  }

  private emitRandomCodexTestPulse(): void {
    const files = this.app.vault.getMarkdownFiles();
    if (files.length === 0) return;

    const rt = getRuntimeStrings(this.settings.language);
    const targetCount = Math.random() < 0.25 ? 1 : Math.random() < 0.57 ? 2 : Math.random() < 0.83 ? 3 : 4;
    const farNodes = this.overlayManager.pickVisibleDemoCluster(this.testPulseSeq++, targetCount);
    const fallbackFiles = this.shuffleCopy(files);
    const chosenPaths: string[] = [];
    for (let i = 0; i < targetCount; i++) {
      if (i < farNodes.length) chosenPaths.push(farNodes[i]);
      else chosenPaths.push(fallbackFiles[i % fallbackFiles.length].path);
    }
    const lbl = (p: string) => p.split("/").pop()?.replace(/\.md$/i, "") || p;

    const r = Math.random();
    let state: "reading" | "writing" | "command" | "thinking" | "waiting" | "error";
    let contextLoad: number;
    let label: string;
    let alertReason: string | undefined;

    if (r < 0.08) {
      state = "error";
      contextLoad = 0.88 + Math.random() * 0.12;
      label = rt.demoApprovalLabel;
      alertReason = rt.demoApprovalAlert;
    } else if (r < 0.20) {
      state = "waiting";
      contextLoad = 0.10 + Math.random() * 0.14;
      label = rt.demoApprovalLabel;
      alertReason = rt.demoApprovalAlert;
    } else if (r < 0.48) {
      state = "reading";
      contextLoad = 0.16 + Math.random() * 0.34;
      label = rt.demoHarvestLabel;
    } else if (r < 0.78) {
      state = "writing";
      contextLoad = 0.52 + Math.random() * 0.48;
      label = Math.random() < 0.5 ? rt.demoWriteFocusLabel : rt.demoBusWriteLabel;
    } else if (r < 0.90) {
      state = "command";
      contextLoad = 0.65 + Math.random() * 0.35;
      label = rt.demoCruiseLabel;
    } else {
      state = "thinking";
      contextLoad = 0.30 + Math.random() * 0.38;
      label = rt.demoCruiseLabel;
    }

    const targets = chosenPaths.map((p, idx) => {
      if (state === "error" && idx === 0) {
        return { query: p, mode: "error" as const, dashed: false, label: lbl(p) };
      }
      if (state === "waiting") {
        return { query: p, mode: "amber" as const, dashed: true, label: lbl(p) };
      }
      const modeRoll = Math.random();
      if (modeRoll < 0.18) {
        return { query: p, mode: "amber" as const, dashed: true, label: `${lbl(p)} (${rt.extRepoTag})` };
      }
      const preferWrite = state === "writing" || state === "command";
      const mode: "read" | "write" =
        (preferWrite ? modeRoll < 0.72 : modeRoll < 0.32) ? "write" : "read";
      return { query: p, mode, dashed: false, label: lbl(p) };
    });

    this.overlayManager.handleCodexSignal({
      state,
      contextLoad: Math.min(1, Math.max(0.08, contextLoad)),
      label,
      alertReason,
      isTest: true,
      ttlMs: this.randInt(3200, 7000),
      targets,
    });
  }

  public sendManualSelfTestPulse(): void {
    this.emitRandomBotTestPulse(true);
    this.emitRandomCodexTestPulse();
  }

  public async applyGraphPreset(preset: GraphLayoutPreset): Promise<void> {
    const adapter = this.app.vault.adapter;
    const graphPath = `${this.app.vault.configDir}/graph.json`;
    try {
      const exists = await adapter.exists(graphPath);
      const raw = exists ? await adapter.read(graphPath) : "{}";
      const cfg = JSON.parse(raw) as ObsidianGraphConfig;

      if (!this.settings.graphBackup) {
        const snap: GraphBackupSnapshot = {
          lineSizeMultiplier: cfg.lineSizeMultiplier,
          nodeSizeMultiplier: cfg.nodeSizeMultiplier,
          centerStrength: cfg.centerStrength,
          repelStrength: cfg.repelStrength,
          linkStrength: cfg.linkStrength,
          linkDistance: cfg.linkDistance,
        };
        this.settings.graphBackup = snap;
        await this.saveSettings();
      }

      const nodeCount = this.app.vault.getMarkdownFiles().length;
      const physics = computeAutoScaledTribalPhysics(nodeCount, preset);
      Object.assign(cfg, physics);

      await adapter.write(graphPath, JSON.stringify(cfg, null, 2));
      // Push live physics directly to open Graph views without reopening the tab!
      this.overlayManager.syncLivePhysicsToAllGraphs(physics);
      new Notice(getStrings(this.settings.language).noticeGraphSaved);
    } catch {
      // ignore fs errors gracefully
    }
  }

  public async restoreGraphBackup(): Promise<void> {
    if (!this.settings.graphBackup) return;
    const adapter = this.app.vault.adapter;
    const graphPath = `${this.app.vault.configDir}/graph.json`;
    try {
      const exists = await adapter.exists(graphPath);
      const raw = exists ? await adapter.read(graphPath) : "{}";
      const cfg = JSON.parse(raw) as ObsidianGraphConfig;
      Object.assign(cfg, this.settings.graphBackup);
      await adapter.write(graphPath, JSON.stringify(cfg, null, 2));
      this.overlayManager.syncLivePhysicsToAllGraphs(this.settings.graphBackup);
      new Notice(getStrings(this.settings.language).noticeGraphRestored);
    } catch {
      // ignore
    }
  }

  public async openNativeGraphWithOverlay(): Promise<void> {
    if (!this.settings.overlayEnabled) {
      this.settings.overlayEnabled = true;
      await this.saveSettings();
    }

    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType("graph")[0];
    if (!leaf) {
      leaf = workspace.getLeaf("tab");
      if (leaf) {
        await leaf.setViewState({ type: "graph", active: true });
      }
    } else {
      await workspace.revealLeaf(leaf);
    }

    this.scheduleTimeout(() => {
      this.overlayManager.syncLeaves();
      this.overlayManager.expandAllDocks();
    }, 120);
  }

  async loadSettings(): Promise<void> {
    const data = (await this.loadData()) as Partial<ConstellationSettings> | null;
    this.settings = Object.assign({}, DEFAULT_SETTINGS, data || {});
    if (!Array.isArray(this.settings.agents)) {
      this.settings.agents = [];
    } else {
      const cleaned = this.settings.agents.filter((a) => a && a.id !== "local-edit");
      if (cleaned.length !== this.settings.agents.length) {
        this.settings.agents = cleaned;
        await this.saveData(this.settings);
      }
    }
    if (!Array.isArray(this.settings.protectedPaths)) {
      this.settings.protectedPaths = [];
    }
    if (!this.settings.nodeHeat7d || typeof this.settings.nodeHeat7d !== "object") {
      this.settings.nodeHeat7d = {};
    }
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }
}

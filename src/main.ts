import { Notice, Plugin, TAbstractFile, TFile } from "obsidian";
import { ConstellationEventServer } from "./eventServer";
import { computeAutoScaledTribalPhysics } from "./graphLayout";
import { getExtStrings, getStrings } from "./i18n";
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
  public overlayManager!: NativeGraphOverlayManager;
  private statusBarEl: HTMLElement | null = null;
  private testScenarioIdx = 0;
  private testLoopTimer: number | null = null;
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
      isTestLoopRunning: () => this.testLoopTimer !== null,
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

    this.statusBarEl = this.addStatusBarItem();
    this.statusBarEl.addClass("t1p-statusbar-item");
    this.statusBarEl.addEventListener("click", () => {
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

    this.addSettingTab(new ConstellationSettingTab(this.app, this));

    this.registerEvent(
      this.app.workspace.on("layout-change", () => {
        this.overlayManager.syncLeaves();
      })
    );

    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => {
        this.overlayManager.syncLeaves();
      })
    );

    const handleVaultChange = (file: TAbstractFile, action: "create" | "modify") => {
      if (!this.settings.watchVaultWrites) return;
      if (!(file instanceof TFile) || file.extension !== "md") return;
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

    this.app.workspace.onLayoutReady(() => {
      this.overlayManager.syncLeaves();
      this.updateStatusBar();
    });
  }

  onunload(): void {
    this.stopContinuousTestLoop(false);
    for (const id of this.pendingTimers) window.clearTimeout(id);
    this.pendingTimers.clear();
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

  public toggleContinuousTestLoop(): void {
    if (this.testLoopTimer !== null) {
      this.stopContinuousTestLoop(true);
      return;
    }
    this.testScenarioIdx = 0;
    this.testLoopTimer = window.setInterval(() => {
      if (this.overlayManager.isFrozen()) return;
      this.sendManualSelfTestPulse();
    }, 5200);
    this.sendManualSelfTestPulse();
    this.overlayManager.broadcastDomSync();
  }

  public stopContinuousTestLoop(clearSessions = true): void {
    if (this.testLoopTimer !== null) {
      window.clearInterval(this.testLoopTimer);
      this.testLoopTimer = null;
    }
    if (clearSessions && this.overlayManager) {
      this.overlayManager.clearTestBucketAndVisuals();
    }
    this.overlayManager?.broadcastDomSync();
  }

  public sendManualSelfTestPulse(): void {
    const str = getStrings(this.settings.language);
    const ext = getExtStrings(this.settings.language);
    const files = this.app.vault.getMarkdownFiles();
    if (files.length === 0) return;
    const agents = this.settings.agents;
    const startIdx = Math.floor(Math.random() * files.length);
    const pickNotes: TFile[] = [];
    const maxNotes = Math.min(10, files.length);
    const step = Math.max(1, Math.floor(files.length / Math.max(maxNotes, 1)));
    for (let i = 0; i < maxNotes; i++) {
      pickNotes.push(files[(startIdx + i * step) % files.length]);
    }
    const noteAt = (i: number) => pickNotes[i % pickNotes.length];

    const totalBots = agents.length > 0 ? agents.length : 8;
    const shift = this.testScenarioIdx % totalBots;
    const pickBot = (offset: number) =>
      agents.length > 0 ? agents[(shift + offset) % agents.length].id : `A0${(offset % 8) + 1}`;

    const scenario = this.testScenarioIdx % 5;
    this.testScenarioIdx += 1;

    const usedBots = new Set<string>();
    const emit = (ev: Parameters<NativeGraphOverlayManager["handleEvent"]>[0]) => {
      const bid = String(ev.bot_id || "");
      if (!bid || usedBots.has(bid)) return;
      usedBots.add(bid);
      this.overlayManager.handleEvent({ ...ev, is_test: true });
    };

    const [n0, n1, n2, n3, n4, n5, n6, n7] = [
      noteAt(0), noteAt(1), noteAt(2), noteAt(3),
      noteAt(4), noteAt(5), noteAt(6), noteAt(7),
    ];
    const [b0, b1, b2, b3, b4, b5, b6, b7] = [
      pickBot(0), pickBot(1), pickBot(2), pickBot(3),
      pickBot(4), pickBot(5), pickBot(6), pickBot(7),
    ];

    if (scenario === 0) {
      emit({ bot_id: b0, state: "thinking", direction: "read", tool_name: "planner", task_id: "DEMO-01", input_path: n0.path, handoff_to: totalBots > 1 ? b1 : undefined, process_label: str.procThinking, status_text: n0.basename, ttl_ms: 9500 });
      emit({ bot_id: b1, state: "coding", direction: "write", tool_name: "esbuild", task_id: "DEMO-01", parent_bot_id: b0, input_path: n0.path, output_path: n1.path, process_label: str.procCoding, status_text: n1.basename, ttl_ms: 9500 });
      emit({ bot_id: b2, state: "writing", direction: "write", tool_name: "vault-sync", task_id: "DEMO-01", input_path: n1.path, output_path: n2.path, handoff_to: totalBots > 4 ? b4 : undefined, process_label: str.procWriting, status_text: n2.basename, ttl_ms: 9500 });
      emit({ bot_id: b3, state: "reading", direction: "read", tool_name: "read-note", task_id: "DEMO-01", input_path: n3.path, process_label: str.procReading, status_text: n3.basename, ttl_ms: 9000 });
      emit({ bot_id: b4, state: "reviewing", direction: "read", tool_name: "rubric-audit", task_id: "DEMO-01", parent_bot_id: b2, input_path: n4.path, process_label: str.procReviewing, status_text: n4.basename, ttl_ms: 9000 });
      emit({ bot_id: b5, state: "searching", direction: "read", tool_name: "graph-query", task_id: "DEMO-01", input_path: n5.path, process_label: str.stateSearching, status_text: n5.basename, ttl_ms: 9000 });
      emit({ bot_id: b6, state: "testing", direction: "read", tool_name: "e2e-verify", task_id: "DEMO-01", input_path: n6.path, process_label: str.stateTesting, status_text: n6.basename, ttl_ms: 9000 });
    } else if (scenario === 1) {
      emit({ bot_id: b0, state: "writing", direction: "write", tool_name: "handoff", task_id: "DEMO-02", input_path: n0.path, output_path: n1.path, handoff_to: totalBots > 1 ? b1 : undefined, process_label: str.procWriting, status_text: n1.basename, ttl_ms: 9500 });
      emit({ bot_id: b1, state: "reading", direction: "read", tool_name: "read-note", task_id: "DEMO-02", parent_bot_id: b0, input_path: n2.path, process_label: str.procReading, status_text: n2.basename, ttl_ms: 9500 });
      emit({ bot_id: b2, state: "coding", direction: "write", tool_name: "patch-apply", task_id: "DEMO-02", output_path: n3.path, handoff_to: totalBots > 5 ? b5 : undefined, process_label: str.procCoding, status_text: n3.basename, ttl_ms: 9500 });
      emit({ bot_id: b3, state: "reviewing", direction: "read", tool_name: "rubric-audit", task_id: "DEMO-02", input_path: n4.path, process_label: str.procReviewing, status_text: n4.basename, ttl_ms: 9000 });
      emit({ bot_id: b4, state: "thinking", direction: "read", tool_name: "architect", task_id: "DEMO-02", input_path: n5.path, process_label: str.procThinking, status_text: n5.basename, ttl_ms: 9000 });
      emit({ bot_id: b5, state: "testing", direction: "read", tool_name: "smoke-test", task_id: "DEMO-02", parent_bot_id: b2, input_path: n6.path, process_label: str.stateTesting, status_text: n6.basename, ttl_ms: 9000 });
      emit({ bot_id: b6, state: "searching", direction: "read", tool_name: "index-scan", task_id: "DEMO-02", input_path: n7.path, process_label: str.stateSearching, status_text: n7.basename, ttl_ms: 9000 });
    } else if (scenario === 2) {
      emit({ bot_id: b0, state: "waiting", direction: "read", tool_name: "decision-card", task_id: "DEMO-03", input_path: n2.path, process_label: str.procWaiting, status_text: n2.basename, ttl_ms: 9500 });
      emit({ bot_id: b1, state: "writing", direction: "write", tool_name: "note-draft", task_id: "DEMO-03", output_path: n1.path, handoff_to: totalBots > 3 ? b3 : undefined, process_label: str.procWriting, status_text: n1.basename, ttl_ms: 9500 });
      emit({ bot_id: b2, state: "error", stage: "error", direction: "write", tool_name: "guard-check", task_id: "DEMO-03", output_path: n0.path, process_label: str.procProtected, status_text: n0.basename, ttl_ms: 9500 });
      emit({ bot_id: b3, state: "reviewing", direction: "read", tool_name: "diff-review", task_id: "DEMO-03", parent_bot_id: b1, input_path: n3.path, process_label: str.procReviewing, status_text: n3.basename, ttl_ms: 9000 });
      emit({ bot_id: b4, state: "coding", direction: "write", tool_name: "hotfix", task_id: "DEMO-03", output_path: n4.path, process_label: str.procCoding, status_text: n4.basename, ttl_ms: 9000 });
      emit({ bot_id: b5, state: "reading", direction: "read", tool_name: "context-load", task_id: "DEMO-03", input_path: n5.path, process_label: str.procReading, status_text: n5.basename, ttl_ms: 9000 });
    } else if (scenario === 3) {
      emit({ bot_id: b0, state: "writing", direction: "write", tool_name: "kb-update", task_id: "DEMO-04", output_path: n0.path, handoff_to: totalBots > 2 ? b2 : undefined, process_label: str.procWriting, status_text: n0.basename, ttl_ms: 9500 });
      emit({ bot_id: b1, state: "testing", direction: "read", tool_name: "e2e-verify", task_id: "DEMO-04", input_path: n1.path, process_label: str.stateTesting, status_text: n1.basename, ttl_ms: 9500 });
      emit({ bot_id: b2, state: "reviewing", direction: "read", tool_name: "qa-gate", task_id: "DEMO-04", parent_bot_id: b0, input_path: n2.path, process_label: str.procReviewing, status_text: n2.basename, ttl_ms: 9500 });
      emit({ bot_id: b3, state: "searching", direction: "read", tool_name: "graph-query", task_id: "DEMO-04", input_path: n3.path, process_label: str.stateSearching, status_text: n3.basename, ttl_ms: 9500 });
      emit({ bot_id: b4, state: "coding", direction: "write", tool_name: "build-bundle", task_id: "DEMO-04", output_path: n4.path, handoff_to: totalBots > 6 ? b6 : undefined, process_label: str.procCoding, status_text: n4.basename, ttl_ms: 9500 });
      emit({ bot_id: b5, state: "thinking", direction: "read", tool_name: "plan-route", task_id: "DEMO-04", input_path: n5.path, process_label: str.procThinking, status_text: n5.basename, ttl_ms: 9000 });
      emit({ bot_id: b6, state: "reading", direction: "read", tool_name: "verify-hash", task_id: "DEMO-04", parent_bot_id: b4, input_path: n6.path, process_label: str.procReading, status_text: n6.basename, ttl_ms: 9000 });
      emit({ bot_id: b7, state: "writing", direction: "write", tool_name: "link-weld", task_id: "DEMO-04", input_path: n6.path, output_path: n7.path, process_label: str.procWriting, status_text: n7.basename, ttl_ms: 9000 });
    } else {
      emit({ bot_id: b0, state: "writing", direction: "write", tool_name: "diff-sync", task_id: "DEMO-05", output_path: n0.path, process_label: `+18/-4 · ${ext.hcTasks} 3/4`, status_text: n0.basename, ttl_ms: 9000 });
      emit({ bot_id: b1, state: "writing", direction: "write", tool_name: "merge-note", task_id: "DEMO-05", output_path: n0.path, handoff_to: totalBots > 2 ? b2 : undefined, process_label: str.procWriting, status_text: n0.basename, ttl_ms: 9000 });
      emit({ bot_id: b2, state: "writing", direction: "write", tool_name: "conflict-demo", task_id: "DEMO-05", output_path: n0.path, process_label: `${ext.hcConflict} · ${ext.hcBroken}`, status_text: n0.basename, ttl_ms: 9000 });
      emit({ bot_id: b3, state: "reading", direction: "read", tool_name: "read-note", task_id: "DEMO-05", input_path: n1.path, process_label: str.procReading, status_text: n1.basename, ttl_ms: 9000 });
      emit({ bot_id: b4, state: "coding", direction: "write", tool_name: "refactor", task_id: "DEMO-05", output_path: n2.path, process_label: str.procCoding, status_text: n2.basename, ttl_ms: 9000 });
      emit({ bot_id: b5, state: "testing", direction: "read", tool_name: "unit-test", task_id: "DEMO-05", input_path: n3.path, process_label: str.stateTesting, status_text: n3.basename, ttl_ms: 9000 });
      emit({ bot_id: b6, state: "searching", direction: "read", tool_name: "tag-scan", task_id: "DEMO-05", input_path: n4.path, process_label: str.stateSearching, status_text: n4.basename, ttl_ms: 9000 });
    }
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

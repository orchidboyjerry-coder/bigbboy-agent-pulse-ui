import { Notice, Plugin, TAbstractFile, TFile } from "obsidian";
import { ConstellationEventServer, SyncAgentPayload } from "./eventServer";
import { NativeGraphOverlayManager } from "./nativeGraphOverlay";
import { ConstellationSettingTab } from "./settings";
import {
  ConstellationEvent,
  ConstellationSettings,
  DEFAULT_SETTINGS,
} from "./types";

export default class BigBBoyAgentPulsePlugin extends Plugin {
  public settings: ConstellationSettings = { ...DEFAULT_SETTINGS, agents: [] };
  public eventServer!: ConstellationEventServer;
  public overlayManager!: NativeGraphOverlayManager;
  private loadedAt = 0;

  async onload(): Promise<void> {
    this.loadedAt = Date.now();
    await this.loadSettings();

    // Clean up any legacy standalone view tabs
    this.app.workspace.detachLeavesOfType("t1-agent-constellation-view");

    this.overlayManager = new NativeGraphOverlayManager(
      this.app,
      () => this.settings,
      () => this.saveSettings()
    );

    this.addRibbonIcon("network", "打开 Agent Pulse 原生图谱叠加层", () => {
      void this.openNativeGraphWithOverlay();
    });

    this.addCommand({
      id: "open-agent-pulse-native-graph",
      name: "打开原生关系图谱并显示 Agent Pulse 叠加层",
      callback: () => {
        void this.openNativeGraphWithOverlay();
      },
    });

    this.addCommand({
      id: "toggle-agent-pulse-overlay",
      name: "开启/关闭原生关系图谱 Agent 叠加层",
      callback: async () => {
        this.settings.overlayEnabled = !this.settings.overlayEnabled;
        await this.saveSettings();
        this.overlayManager.syncLeaves();
        new Notice(
          this.settings.overlayEnabled
            ? "已开启原生关系图谱 Agent 叠加层"
            : "已关闭原生关系图谱 Agent 叠加层"
        );
      },
    });

    this.eventServer = new ConstellationEventServer({
      getPort: () => this.settings.port,
      getHealthInfo: () => {
        const diag = this.overlayManager.getHealthDiagnostics();
        return {
          version: this.manifest.version,
          notesCount: this.app.vault.getMarkdownFiles().length,
          agentsCount: this.settings.agents.length,
          activeBotId: this.overlayManager.getActiveBotId(),
          activeBotIds: this.overlayManager.getActiveBotIds(),
          attachedGraphs: diag.attachedGraphs,
          nativeNodesCount: diag.nativeNodesCount,
          coordTier: diag.coordTier,
        };
      },
      onEvent: (evt: ConstellationEvent) => {
        this.overlayManager.ingestEvent(evt);
      },
      onSyncAgents: (agents: SyncAgentPayload[], replace: boolean) => {
        this.overlayManager.syncAgentsRoster(agents, replace);
      },
    });
    this.eventServer.start();

    this.app.workspace.onLayoutReady(() => {
      this.overlayManager.syncLeaves();
    });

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

    const handleVaultWrite = (file: TAbstractFile, verb: "新建笔记" | "更新笔记") => {
      if (!this.settings.watchVaultWrites) return;
      if (Date.now() - this.loadedAt < 2000) return;
      if (!(file instanceof TFile) || file.extension !== "md") return;
      const firstAgent = this.settings.agents[0];
      const botId = firstAgent ? firstAgent.id : "Vault";
      const botName = firstAgent ? firstAgent.name : "Vault 监听";
      this.overlayManager.ingestEvent({
        bot_id: botId,
        bot_name: botName,
        stage: "write",
        direction: "write",
        input_path: file.path,
        process_label: `库内变动 · ${verb}`,
        output_path: file.path,
        target_notes: [file.path],
        status: `${botName} · 检测到${verb}：${file.basename}`,
        ttl_ms: 15000,
      });
    };

    this.registerEvent(
      this.app.vault.on("create", (file) => handleVaultWrite(file, "新建笔记"))
    );
    this.registerEvent(
      this.app.vault.on("modify", (file) => handleVaultWrite(file, "更新笔记"))
    );

    this.addSettingTab(new ConstellationSettingTab(this.app, this));
  }

  onunload(): void {
    if (this.eventServer) {
      this.eventServer.stop();
    }
    if (this.overlayManager) {
      this.overlayManager.destroyAll();
    }
  }

  public restartEventServer(): void {
    this.eventServer?.start();
  }

  public syncOverlaySettings(): void {
    this.overlayManager?.syncLeaves();
    this.overlayManager?.syncAllDom();
  }

  public async openNativeGraphWithOverlay(): Promise<void> {
    if (!this.settings.overlayEnabled) {
      this.settings.overlayEnabled = true;
      await this.saveSettings();
    }

    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType("graph")[0];
    if (!leaf) {
      const cmdApi = (this.app as unknown as {
        commands?: { executeCommandById?: (id: string) => boolean };
      }).commands;
      const executed = cmdApi?.executeCommandById?.("graph:open");
      if (!executed) {
        leaf = workspace.getLeaf(true);
        await leaf.setViewState({ type: "graph", active: true });
      }
    } else {
      await workspace.revealLeaf(leaf);
    }

    window.setTimeout(() => {
      this.overlayManager.syncLeaves();
      this.overlayManager.expandAllDocks();
    }, 120);
  }

  async loadSettings(): Promise<void> {
    const data = (await this.loadData()) as Partial<ConstellationSettings> | null;
    this.settings = Object.assign({}, DEFAULT_SETTINGS, data || {});
    if (!Array.isArray(this.settings.agents)) {
      this.settings.agents = [];
    }
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }
}

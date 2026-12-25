import { App, PluginSettingTab, Setting } from "obsidian";
import type BigBBoyAgentPulsePlugin from "./main";
import { hexToRgbString, pickPaletteColor } from "./types";

export class ConstellationSettingTab extends PluginSettingTab {
  private plugin: BigBBoyAgentPulsePlugin;

  constructor(app: App, plugin: BigBBoyAgentPulsePlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName(`BigBBoy Agent Pulse UI（v${this.plugin.manifest.version}）`)
      .setHeading();

    new Setting(containerEl)
      .setName("在 Obsidian 原生关系图谱上开启 Agent 实时叠加层")
      .setDesc("直接叠加在原生关系图谱上，100% 沿用你的真实笔记节点、颜色分组与力导向弹簧拖拽。")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.overlayEnabled).onChange(async (value) => {
          this.plugin.settings.overlayEnabled = value;
          await this.plugin.saveSettings();
          this.plugin.syncOverlaySettings();
        })
      );

    new Setting(containerEl)
      .setName("活跃节点置顶显示标题背板")
      .setDesc("被 Bot 连中的节点自动置顶显示标题背板，防止光束压字。")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.showNodeLabelsOnActive).onChange(async (value) => {
          this.plugin.settings.showNodeLabelsOnActive = value;
          await this.plugin.saveSettings();
          this.plugin.syncOverlaySettings();
        })
      );

    new Setting(containerEl)
      .setName("轻量化淡细原生连线")
      .setDesc("把 Obsidian 原生节点连线柔化成极淡细丝，平时不显杂乱，鼠标悬停或 Bot 光束脉冲时更醒目。")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.softGraphLinks).onChange(async (value) => {
          this.plugin.settings.softGraphLinks = value;
          await this.plugin.saveSettings();
          this.plugin.syncOverlaySettings();
        })
      );

    new Setting(containerEl)
      .setName("打开图谱时自动舒展铺满左侧画面")
      .setDesc("自动扣除右侧 Agent 面板宽度，将节点群居中缩放到约 82% 可用画面（也可随时点面板顶部「适配」一键回正）。")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.autoFitGraphViewport).onChange(async (value) => {
          this.plugin.settings.autoFitGraphViewport = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("监听库内真实笔记变动")
      .setDesc("Vault 内有真实 .md 笔记新建或修改时，自动在原生关系图谱上打出写入光流。")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.watchVaultWrites).onChange(async (value) => {
          this.plugin.settings.watchVaultWrites = value;
          await this.plugin.saveSettings();
        })
      );

    const statusText = this.plugin.eventServer.isListening()
      ? `运行中：http://127.0.0.1:${this.plugin.eventServer.getBoundPort()}（/health、/agents/sync、/event）`
      : this.plugin.eventServer.getLastError() || "未监听";

    new Setting(containerEl)
      .setName("本地事件接收端口（127.0.0.1）")
      .setDesc(`任意用户的 Grok Bot 或本地 Agent 只需推送事件到此端口即可自动接入并映射头像。当前状态：${statusText}`)
      .addText((text) =>
        text
          .setPlaceholder("18923")
          .setValue(String(this.plugin.settings.port))
          .onChange(async (value) => {
            const parsed = Number.parseInt(value.trim(), 10);
            if (!Number.isNaN(parsed) && parsed >= 1024 && parsed <= 65535) {
              this.plugin.settings.port = parsed;
              await this.plugin.saveSettings();
              this.plugin.restartEventServer();
            }
          })
      );

    new Setting(containerEl)
      .setName(`已接入的 Agent 列表（共 ${this.plugin.settings.agents.length} 个，支持自动同步与手动管理）`)
      .setHeading();

    new Setting(containerEl)
      .setName("新增一个 Agent")
      .setDesc("也可直接通过 POST /agents/sync 或 POST /event 自动注册并传入真实头像 URL / data:image。")
      .addButton((btn) =>
        btn
          .setButtonText("+ 新增 Agent")
          .setCta()
          .onClick(async () => {
            const idx = this.plugin.settings.agents.length;
            const pal = pickPaletteColor(idx);
            this.plugin.settings.agents.push({
              id: `Agent-${idx + 1}`,
              name: `🤖 Agent ${idx + 1}`,
              duty: "自定义 Agent",
              color: pal.color,
              accentRgb: pal.rgb,
            });
            await this.plugin.saveSettings();
            this.plugin.syncOverlaySettings();
            this.display();
          })
      );

    this.plugin.settings.agents.forEach((agent, idx) => {
      new Setting(containerEl)
        .setName(`${agent.name}（ID: ${agent.id}）`)
        .setDesc("可填写名称、职责与真实头像 URL（支持 https:// 或 data:image）")
        .addText((t) =>
          t
            .setPlaceholder("名称")
            .setValue(agent.name)
            .onChange(async (v) => {
              agent.name = v.trim() || agent.id;
              await this.plugin.saveSettings();
              this.plugin.syncOverlaySettings();
            })
        )
        .addText((t) =>
          t
            .setPlaceholder("头像 URL（可选）")
            .setValue(agent.avatarUrl || "")
            .onChange(async (v) => {
              agent.avatarUrl = v.trim() || undefined;
              await this.plugin.saveSettings();
              this.plugin.syncOverlaySettings();
            })
        )
        .addText((t) =>
          t
            .setPlaceholder("#10b981")
            .setValue(agent.color)
            .onChange(async (v) => {
              if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v.trim())) {
                agent.color = v.trim();
                agent.accentRgb = hexToRgbString(agent.color);
                await this.plugin.saveSettings();
                this.plugin.syncOverlaySettings();
              }
            })
        )
        .addExtraButton((btn) =>
          btn
            .setIcon("trash")
            .setTooltip("移除此 Agent")
            .onClick(async () => {
              this.plugin.settings.agents.splice(idx, 1);
              await this.plugin.saveSettings();
              this.plugin.syncOverlaySettings();
              this.display();
            })
        );
    });
  }
}

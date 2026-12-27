import { App, Notice, PluginSettingTab, Setting, requestUrl } from "obsidian";
import { getExtStrings, getRuntimeStrings, getStrings } from "./i18n";
import type BigBBoyAgentPulsePlugin from "./main";
import { DockSide, hexToRgbString, pickPaletteColor } from "./types";

export class ConstellationSettingTab extends PluginSettingTab {
  private plugin: BigBBoyAgentPulsePlugin;

  constructor(app: App, plugin: BigBBoyAgentPulsePlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  private copySnippet(label: string, text: string): void {
    void navigator.clipboard.writeText(text).then(() => {
      new Notice(getStrings(this.plugin.settings.language).noticeCopied(label));
    });
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    const str = getStrings(this.plugin.settings.language);

    new Setting(containerEl)
      .setName(str.settingsHeading(this.plugin.manifest.version))
      .setHeading();

    // ⚡ 30-Second Quick Onboarding Wizard (top of Settings for Marketplace users)
    const wizardCard = containerEl.createDiv({ cls: "t1p-wizard-card" });
    const wPort = this.plugin.settings.port || 18923;
    const wTok = this.plugin.settings.authToken?.trim();
    const wAuthCurl = wTok ? ` -H "Authorization: Bearer ${wTok}"` : "";
    const wAuthPy = wTok ? `, "Authorization": "Bearer ${wTok}"` : "";
    const wCurl = `curl -s -X POST http://127.0.0.1:${wPort}/event -H "Content-Type: application/json"${wAuthCurl} -d '{"bot_id":"Agent-1","state":"writing","phase":"progress","output_path":"README.md","process_label":"Updating note"}'`;
    const wHook = JSON.stringify(
      {
        hooks: {
          PostToolUse: [
            {
              matcher: "Write|Edit",
              hooks: [
                {
                  type: "command",
                  command: `curl -s -X POST http://127.0.0.1:${wPort}/event -H "Content-Type: application/json"${wAuthCurl} -d '{"bot_id":"Claude-Code","state":"writing","output_path":"$CLAUDE_FILE_PATH","tool_name":"Write"}'`,
                },
              ],
            },
          ],
        },
      },
      null,
      2
    );
    const wPy = `import urllib.request, json\nreq = urllib.request.Request("http://127.0.0.1:${wPort}/event", data=json.dumps({"bot_id":"Agent-1","state":"writing","output_path":"README.md","process_label":"Updating note"}).encode(), headers={"Content-Type":"application/json"${wAuthPy}})\nurllib.request.urlopen(req, timeout=2)`;

    new Setting(wizardCard).setName(str.wizardHeading).setHeading();
    const statusBox = wizardCard.createDiv({ cls: "t1p-wizard-status" });
    const diagInit = this.plugin.overlayManager.getDiagnostics();
    const initOk = this.plugin.eventServer.isListening();
    statusBox.addClass(initOk ? "is-ok" : "is-err");
    statusBox.setText(
      initOk
        ? str.wizardStatusListening(
            this.plugin.eventServer.getBoundPort(),
            diagInit.activeAgents.length,
            diagInit.nativeNodesCount,
            diagInit.vaultNotesCount
          )
        : str.wizardStatusOffline(this.plugin.eventServer.getLastError() || str.healthOff)
    );

    const runHealthCheck = async () => {
      statusBox.removeClass("is-ok", "is-err");
      statusBox.setText(str.wizardStatusChecking(wPort));
      try {
        const res = await requestUrl({ url: `http://127.0.0.1:${wPort}/health`, method: "GET", throw: false });
        const data = (res.json || {}) as { ok?: boolean; port?: number };
        const d = this.plugin.overlayManager.getDiagnostics();
        if (res.status >= 200 && res.status < 300 && data?.ok !== false) {
          statusBox.addClass("is-ok");
          statusBox.setText(
            str.wizardHealthOk(wPort, d.activeAgents.length, d.nativeNodesCount, d.vaultNotesCount)
          );
        } else {
          statusBox.addClass("is-err");
          statusBox.setText(str.wizardHealthErr(res.status, wPort));
        }
      } catch (err) {
        statusBox.addClass("is-err");
        statusBox.setText(str.wizardHealthUnreachable(wPort, err instanceof Error ? err.message : String(err)));
      }
    };

    const sendRealTestPulse = async () => {
      const files = this.app.vault.getMarkdownFiles();
      const targetNote = files[0]?.path || "README.md";
      const payload = {
        bot_id: "QuickStart",
        bot_name: "QuickStart Bot",
        state: "writing",
        direction: "write",
        phase: "progress",
        output_path: targetNote,
        process_label: "QuickStart Test Pulse",
        ttl_ms: 8000,
      };
      try {
        const headers: Record<string, string> = { "Content-Type": "application/json" };
        if (wTok) headers["Authorization"] = `Bearer ${wTok}`;
        const res = await requestUrl({
          url: `http://127.0.0.1:${wPort}/event`,
          method: "POST",
          headers,
          body: JSON.stringify(payload),
          throw: false,
        });
        if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`);
      } catch {
        this.plugin.overlayManager.handleEvent(payload);
      }
      new Notice(str.noticeSelfTestSent);
      await runHealthCheck();
    };

    new Setting(wizardCard)
      .setName(str.wizardLiveDiagHeading)
      .addButton((b) => b.setButtonText(str.wizardHealthBtn).onClick(() => void runHealthCheck()))
      .addButton((b) =>
        b.setCta().setButtonText(str.wizardPulseBtn).onClick(() => void sendRealTestPulse())
      );

    new Setting(wizardCard)
      .setName(str.wizardQuickCopyHeading)
      .addButton((b) => b.setButtonText(str.wizardCopyCurl).onClick(() => this.copySnippet("curl", wCurl)))
      .addButton((b) =>
        b.setButtonText(str.wizardCopyHook).onClick(() => this.copySnippet("Codex / Claude Hook", wHook))
      )
      .addButton((b) => b.setButtonText(str.wizardCopyPy).onClick(() => this.copySnippet("Python", wPy)));

    new Setting(containerEl)
      .setName(str.setLang)
      .setDesc(str.setLangDesc)
      .addDropdown((dd) =>
        dd
          .addOption("auto", "Auto (Obsidian)")
          .addOption("zh", "简体中文")
          .addOption("en", "English")
          .addOption("ja", "日本語")
          .addOption("ko", "한국어")
          .addOption("de", "Deutsch")
          .addOption("fr", "Français")
          .addOption("es", "Español")
          .addOption("pt", "Português (BR)")
          .setValue(this.plugin.settings.language || "auto")
          .onChange(async (value) => {
            this.plugin.settings.language = value;
            await this.plugin.saveSettings();
            this.plugin.syncOverlaySettings();
            this.display();
          })
      );

    new Setting(containerEl)
      .setName(str.setOverlay)
      .setDesc(str.setOverlayDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.overlayEnabled).onChange(async (value) => {
          this.plugin.settings.overlayEnabled = value;
          await this.plugin.saveSettings();
          this.plugin.syncOverlaySettings();
        })
      );

    new Setting(containerEl)
      .setName(str.setLocalGraph)
      .setDesc(str.setLocalGraphDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.enableLocalGraph).onChange(async (value) => {
          this.plugin.settings.enableLocalGraph = value;
          await this.plugin.saveSettings();
          this.plugin.syncOverlaySettings();
        })
      );

    new Setting(containerEl)
      .setName(str.setDockSide)
      .setDesc(str.setDockSideDesc)
      .addDropdown((dd) =>
        dd
          .addOption("right", str.sideRight)
          .addOption("left", str.sideLeft)
          .setValue(this.plugin.settings.dockSide || "right")
          .onChange(async (value) => {
            this.plugin.settings.dockSide = value as DockSide;
            await this.plugin.saveSettings();
            this.plugin.syncOverlaySettings();
          })
      );

    new Setting(containerEl)
      .setName(str.setSoftLinks)
      .setDesc(str.setSoftLinksDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.softGraphLinks).onChange(async (value) => {
          this.plugin.settings.softGraphLinks = value;
          await this.plugin.saveSettings();
          this.plugin.syncOverlaySettings();
        })
      );

    new Setting(containerEl)
      .setName(str.setAutoFit)
      .setDesc(str.setAutoFitDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.autoFitGraphViewport).onChange(async (value) => {
          this.plugin.settings.autoFitGraphViewport = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName(str.setAfterglow)
      .setDesc(str.setAfterglowDesc)
      .addText((text) =>
        text
          .setPlaceholder("4")
          .setValue(String(this.plugin.settings.afterglowMinutes ?? 4))
          .onChange(async (value) => {
            const parsed = Number.parseFloat(value.trim());
            if (!Number.isNaN(parsed) && parsed >= 0 && parsed <= 120) {
              this.plugin.settings.afterglowMinutes = parsed;
              await this.plugin.saveSettings();
            }
          })
      );

    const ext = getExtStrings(this.plugin.settings.language);
    new Setting(containerEl)
      .setName(`${ext.tpMassDel} (%)`)
      .setDesc(`${ext.tpMassDel} (default: 35%)`)
      .addText((text) =>
        text
          .setValue(String(this.plugin.settings.massDeletionPct ?? 35))
          .onChange(async (val) => {
            const n = Number(val);
            if (!Number.isNaN(n) && n >= 10 && n <= 95) {
              this.plugin.settings.massDeletionPct = n;
              await this.plugin.saveSettings();
            }
          })
      );

    new Setting(containerEl)
      .setName(`${ext.hcBloated} (${ext.hcWords})`)
      .setDesc(`${ext.auditSubBloated} (default: 3000)`)
      .addText((text) =>
        text
          .setValue(String(this.plugin.settings.bloatedWords ?? 3000))
          .onChange(async (val) => {
            const n = Number(val);
            if (!Number.isNaN(n) && n >= 500 && n <= 50000) {
              this.plugin.settings.bloatedWords = n;
              await this.plugin.saveSettings();
            }
          })
      );

    new Setting(containerEl)
      .setName(`${ext.hcStale} (days)`)
      .setDesc(`${ext.auditSubBrokenStale} (default: 30)`)
      .addText((text) =>
        text
          .setValue(String(this.plugin.settings.staleDays ?? 30))
          .onChange(async (val) => {
            const n = Number(val);
            if (!Number.isNaN(n) && n >= 7 && n <= 365) {
              this.plugin.settings.staleDays = n;
              await this.plugin.saveSettings();
            }
          })
      );

    new Setting(containerEl)
      .setName(`${ext.hcSecret} — Exempt Folders`)
      .setDesc(`${ext.hcSecret} (comma-separated)`)
      .addText((text) =>
        text
          .setValue((this.plugin.settings.exemptFolders || []).join(", "))
          .onChange(async (val) => {
            this.plugin.settings.exemptFolders = val
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean);
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName(str.setStalledSec)
      .setDesc(str.setStalledSecDesc)
      .addText((text) =>
        text
          .setPlaceholder("90")
          .setValue(String(this.plugin.settings.stalledAfterSec ?? 90))
          .onChange(async (value) => {
            const parsed = Number.parseInt(value.trim(), 10);
            if (!Number.isNaN(parsed) && parsed >= 15 && parsed <= 3600) {
              this.plugin.settings.stalledAfterSec = parsed;
              await this.plugin.saveSettings();
            }
          })
      );

    new Setting(containerEl)
      .setName(str.setWatchVault)
      .setDesc(str.setWatchVaultDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.watchVaultWrites).onChange(async (value) => {
          this.plugin.settings.watchVaultWrites = value;
          await this.plugin.saveSettings();
        })
      );

    // Collapsible advanced visual toggles
    const advDetails = containerEl.createEl("details", { cls: "t1p-settings-details" });
    advDetails.createEl("summary", { text: str.setAdvVisualHeading });

    new Setting(advDetails)
      .setName(str.setLabels)
      .setDesc(str.setLabelsDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.showNodeLabelsOnActive).onChange(async (value) => {
          this.plugin.settings.showNodeLabelsOnActive = value;
          await this.plugin.saveSettings();
          this.plugin.syncOverlaySettings();
        })
      );


    new Setting(advDetails)
      .setName(str.setHandoff)
      .setDesc(str.setHandoffDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.enableHandoffArcs).onChange(async (value) => {
          this.plugin.settings.enableHandoffArcs = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(advDetails)
      .setName(getExtStrings(this.plugin.settings.language).idlePatrolName)
      .setDesc(getExtStrings(this.plugin.settings.language).idlePatrolDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.enableIdlePatrol !== false).onChange(async (value) => {
          this.plugin.settings.enableIdlePatrol = value;
          await this.plugin.saveSettings();
          this.plugin.syncOverlaySettings();
        })
      );

    new Setting(advDetails)
      .setName(getExtStrings(this.plugin.settings.language).nodeHealthMarkersName)
      .setDesc(getExtStrings(this.plugin.settings.language).nodeHealthMarkersDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.enableNodeHealthMarkers !== false).onChange(async (value) => {
          this.plugin.settings.enableNodeHealthMarkers = value;
          await this.plugin.saveSettings();
          this.plugin.syncOverlaySettings();
        })
      );

    new Setting(advDetails)
      .setName(str.setRadar)
      .setDesc(str.setRadarDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.enableOffscreenRadar).onChange(async (value) => {
          this.plugin.settings.enableOffscreenRadar = value;
          await this.plugin.saveSettings();
        })
      );

    // Local Event Server Port & Security
    const statusText = this.plugin.eventServer.isListening()
      ? `http://127.0.0.1:${this.plugin.eventServer.getBoundPort()} (/health, /agents/sync, /event, /events/batch)`
      : this.plugin.eventServer.getLastError() || "Not listening";

    let pendingPort = String(this.plugin.settings.port);
    new Setting(containerEl)
      .setName(str.setPort)
      .setDesc(str.setPortDesc(statusText))
      .addText((text) =>
        text
          .setPlaceholder("18923")
          .setValue(pendingPort)
          .onChange((value) => {
            pendingPort = value.trim();
          })
      )
      .addButton((btn) =>
        btn.setButtonText(str.applyPort).onClick(async () => {
          const parsed = Number.parseInt(pendingPort, 10);
          if (!Number.isNaN(parsed) && parsed >= 1024 && parsed <= 65535) {
            this.plugin.settings.port = parsed;
            await this.plugin.saveSettings();
            this.plugin.restartEventServer();
            new Notice(str.noticePortApplied(parsed));
            this.display();
          }
        })
      );

    new Setting(containerEl)
      .setName(str.setToken)
      .setDesc(str.setTokenDesc)
      .addText((text) =>
        text
          .setPlaceholder("(optional)")
          .setValue(this.plugin.settings.authToken || "")
          .onChange(async (value) => {
            this.plugin.settings.authToken = value.trim();
            await this.plugin.saveSettings();
          })
      )
      .addButton((btn) =>
        btn.setButtonText(str.genToken).onClick(async () => {
          const rand = Array.from(crypto.getRandomValues(new Uint8Array(16)))
            .map((b) => b.toString(16).padStart(2, "0"))
            .join("");
          this.plugin.settings.authToken = rand;
          await this.plugin.saveSettings();
          this.display();
        })
      );

    new Setting(containerEl)
      .setName(str.setJsonl)
      .setDesc(str.setJsonlDesc)
      .addText((text) =>
        text
          .setPlaceholder("/path/to/events.jsonl")
          .setValue(this.plugin.settings.jsonlPath || "")
          .onChange(async (value) => {
            this.plugin.settings.jsonlPath = value.trim();
            await this.plugin.saveSettings();
            this.plugin.syncOverlaySettings();
          })
      );

    new Setting(containerEl)
      .setName(str.setProtected)
      .setDesc(str.setProtectedDesc)
      .addTextArea((ta) =>
        ta
          .setPlaceholder("locked-folder/\nbrain/core-rules")
          .setValue((this.plugin.settings.protectedPaths || []).join("\n"))
          .onChange(async (value) => {
            this.plugin.settings.protectedPaths = value
              .split(/\r?\n/)
              .map((s) => s.trim())
              .filter(Boolean);
            await this.plugin.saveSettings();
          })
      );


    const rt = getRuntimeStrings(this.plugin.settings.language);
    new Setting(containerEl)
      .setName(rt.setReportFolder)
      .setDesc(rt.setReportFolderDesc)
      .addText((text) =>
        text
          .setPlaceholder("Agent-Pulse-Reports")
          .setValue(this.plugin.settings.reportFolder ?? "Agent-Pulse-Reports")
          .onChange(async (value) => {
            this.plugin.settings.reportFolder = value.trim();
            await this.plugin.saveSettings();
          })
      );

    // 30-Second One-Click AI Integration Snippets & Live Diagnostics
    new Setting(containerEl).setName(str.secQuickConnect).setHeading();
    const port = this.plugin.settings.port || 18923;
    const tok = this.plugin.settings.authToken?.trim();
    const authHdrCurl = tok ? ` -H "Authorization: Bearer ${tok}"` : "";
    const authHdrPy = tok ? `, "Authorization": "Bearer ${tok}"` : "";
    const authHdrPs = tok ? ` -Headers @{Authorization="Bearer ${tok}"}` : "";

    const curlSnippet = `curl -s -X POST http://127.0.0.1:${port}/event -H "Content-Type: application/json"${authHdrCurl} -d '{"bot_id":"Agent-1","state":"writing","phase":"progress","output_path":"README.md","process_label":"Updating note"}'`;
    const psSnippet = `Invoke-RestMethod -Uri "http://127.0.0.1:${port}/event" -Method Post -ContentType "application/json"${authHdrPs} -Body (@{bot_id="Agent-1";state="writing";phase="progress";output_path="README.md";process_label="Updating note"} | ConvertTo-Json)`;
    const pySnippet = `import urllib.request, json\nreq = urllib.request.Request("http://127.0.0.1:${port}/event", data=json.dumps({"bot_id":"Agent-1","state":"writing","output_path":"README.md","process_label":"Updating note"}).encode(), headers={"Content-Type":"application/json"${authHdrPy}})\nurllib.request.urlopen(req, timeout=2)`;
    const claudeHookSnippet = JSON.stringify(
      {
        hooks: {
          PostToolUse: [
            {
              matcher: "Write|Edit",
              hooks: [
                {
                  type: "command",
                  command: `curl -s -X POST http://127.0.0.1:${port}/event -H "Content-Type: application/json"${authHdrCurl} -d '{"bot_id":"Claude-Code","state":"writing","output_path":"$CLAUDE_FILE_PATH","tool_name":"Write"}'`,
                },
              ],
            },
          ],
        },
      },
      null,
      2
    );
    const codexHookSnippet = JSON.stringify(
      {
        bot_id: "Codex",
        state: "writing",
        phase: "progress",
        output_path: "<changed-note.md>",
        tool_name: "codex-apply",
        task_id: "TASK-01",
      },
      null,
      2
    );
    const grokBotSnippet = JSON.stringify(
      {
        bot_id: "A01",
        bot_name: "Grok Bot",
        state: "writing",
        phase: "progress",
        input_path: "brain/index.md",
        output_path: "brain/snapshot.md",
        handoff_to: "E01",
        task_id: "R-PULSE",
      },
      null,
      2
    );

    new Setting(containerEl)
      .setName(str.quickConnectDesc)
      .addButton((b) =>
        b.setButtonText("Grok Bot").onClick(() => this.copySnippet("Grok Bot", grokBotSnippet))
      )
      .addButton((b) =>
        b
          .setButtonText("Claude Code")
          .onClick(() => this.copySnippet("Claude Code Hook", claudeHookSnippet))
      )
      .addButton((b) =>
        b.setButtonText("Codex").onClick(() => this.copySnippet("Codex Hook", codexHookSnippet))
      );

    new Setting(containerEl)
      .setName("CLI / SDK")
      .addButton((b) => b.setButtonText("Python").onClick(() => this.copySnippet("Python", pySnippet)))
      .addButton((b) =>
        b.setButtonText("PowerShell").onClick(() => this.copySnippet("PowerShell", psSnippet))
      )
      .addButton((b) => b.setButtonText("cURL").onClick(() => this.copySnippet("cURL", curlSnippet)))
      .addButton((b) =>
        b.setButtonText(str.btnCopyDiag).onClick(() => {
          const diag = {
            plugin: "bigbboy-agent-pulse-ui",
            version: this.plugin.manifest.version,
            listening: this.plugin.eventServer.isListening(),
            port: this.plugin.eventServer.getBoundPort(),
            lastPacketAt: this.plugin.eventServer.getLastPacketAt(),
            ...this.plugin.overlayManager.getDiagnostics(),
          };
          this.copySnippet(str.btnCopyDiag, JSON.stringify(diag, null, 2));
        })
      )
      .addButton((b) =>
        b
          .setButtonText(str.btnSelfTest)
          .setCta()
          .onClick(() => this.plugin.sendManualSelfTestPulse())
      );

    // Tribal Galaxy Layout Presets
    new Setting(containerEl).setName(str.secPresets).setHeading();
    new Setting(containerEl)
      .setName("graph.json")
      .addButton((b) =>
        b
          .setButtonText(str.presetTribal)
          .setCta()
          .onClick(() => void this.plugin.applyGraphPreset("compact"))
      )
      .addButton((b) =>
        b.setButtonText(str.presetCompact).onClick(() => void this.plugin.applyGraphPreset("compact"))
      )
      .addButton((b) =>
        b.setButtonText(str.presetRestore).onClick(() => void this.plugin.restoreGraphBackup())
      );

    // Connected Agents List
    new Setting(containerEl).setName(str.secAgents(this.plugin.settings.agents.length)).setHeading();

    new Setting(containerEl)
      .setName(str.addAgent)
      .setDesc(str.addAgentDesc)
      .addButton((btn) =>
        btn
          .setButtonText(str.btnAddAgent)
          .setCta()
          .onClick(async () => {
            const idx = this.plugin.settings.agents.length;
            const pal = pickPaletteColor(idx);
            this.plugin.settings.agents.push({
              id: `Agent-${idx + 1}`,
              name: `Agent ${idx + 1}`,
              duty: "Workspace Assistant",
              avatarUrl: "",
              color: pal.color,
              accentRgb: pal.rgb,
            });
            await this.plugin.saveSettings();
            this.plugin.syncOverlaySettings();
            this.display();
          })
      );

    this.plugin.settings.agents.forEach((agent, index) => {
      const row = new Setting(containerEl).setName(agent.name || agent.id).setDesc(`ID: ${agent.id}`);

      row.addText((text) =>
        text
          .setPlaceholder("Name")
          .setValue(agent.name)
          .onChange(async (val) => {
            agent.name = val.trim() || agent.id;
            await this.plugin.saveSettings();
            this.plugin.syncOverlaySettings();
          })
      );

      row.addText((text) =>
        text
          .setPlaceholder("https:// or data:image/...")
          .setValue(agent.avatarUrl || "")
          .onChange(async (val) => {
            agent.avatarUrl = val.trim();
            await this.plugin.saveSettings();
            this.plugin.syncOverlaySettings();
          })
      );

      row.addColorPicker((picker) =>
        picker.setValue(agent.color || "#0284c7").onChange(async (val) => {
          agent.color = val;
          agent.accentRgb = hexToRgbString(val);
          await this.plugin.saveSettings();
          this.plugin.syncOverlaySettings();
        })
      );

      row.addButton((btn) =>
        btn
          .setButtonText(str.btnDelete)
          .setWarning()
          .onClick(async () => {
            this.plugin.settings.agents.splice(index, 1);
            await this.plugin.saveSettings();
            this.plugin.syncOverlaySettings();
            this.display();
          })
      );
    });
  }
}

import { App, EventRef, TAbstractFile, TFile } from "obsidian";
import { ConstellationSettings } from "./types";
import { getExtStrings } from "./i18n";

export interface TelemetryActorEntry {
  botId: string;
  botName: string;
  color: string;
  action: "read" | "write" | "think" | "error";
  ts: number;
}

export type MonitorRoleHint = "lead" | "exec" | "knowledge" | "qa" | "guard";

export interface TelemetryMonitorPulse {
  roleHint: MonitorRoleHint;
  nodePath: string;
  state: "reading" | "writing" | "reviewing" | "thinking" | "waiting" | "error";
  direction: "read" | "write";
  label: string;
  ttlMs?: number;
}

export interface AttachmentArrival {
  path: string;
  name: string;
  ext: string;
  ts: number;
}

export interface NodeTelemetrySnapshot {
  path: string;
  words: number;
  lines: number;
  deltaLines: number;
  deltaWords: number;
  lastLifecycle: "created" | "modified" | "renamed" | "deleted" | "";
  lastModifiedAt: number;
  lastChangeSource: "human" | "bot" | "external" | "";
  outLinks: number;
  inLinks: number;
  brokenLinks: number;
  isOrphan: boolean;
  tags: string[];
  frontmatterStatus: string;
  frontmatterPriority: string;
  frontmatterOwner: string;
  tasksTotal: number;
  tasksDone: number;
  tasksOpen: number;
  tasksOverdue: number;
  concurrentConflict: boolean;
  conflictActors: string[];
  isProtected: boolean;
  hasSecretRisk: boolean;
  readCount: number;
  writeCount: number;
  errorCount: number;
  isErrorHotspot: boolean;
  isStale: boolean;
  isEmptyStub: boolean;
  isHumanFocused: boolean;
  aiUnread: boolean;
  unpersistedWrite: boolean;
  ghostExternalEdit: boolean;
  isBloated: boolean;
  lastNewLinkAt: number;
  firstIssueLine: number;
  lastContextBundleSize: number;
  recentActors: TelemetryActorEntry[];
}

export interface VaultTelemetrySummary {
  totalNotes: number;
  humanFocusNode: string | null;
  conflictNodes: number;
  brokenLinkNodes: number;
  orphanNodes: number;
  staleNodes: number;
  emptyStubNodes: number;
  errorHotspotNodes: number;
  secretRiskNodes: number;
  openTasksTotal: number;
  overdueTasksTotal: number;
  recentAttachments: AttachmentArrival[];
}

const STALE_THRESHOLD_MS = 30 * 24 * 60 * 60 * 1000;
const CONFLICT_WINDOW_MS = 8000;
const ATTACHMENT_EXTS = new Set([
  "png",
  "jpg",
  "jpeg",
  "webp",
  "gif",
  "svg",
  "pdf",
  "mp4",
  "mov",
  "csv",
  "xlsx",
  "docx",
  "pptx",
]);

const SECRET_PATTERNS: RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{20,}\b/,
  /\bghp_[A-Za-z0-9]{25,}\b/,
  /\bgho_[A-Za-z0-9]{25,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /\bxox[baprs]-[A-Za-z0-9-]{16,}\b/,
];

function countWordsAndLines(content: string): { words: number; lines: number } {
  if (!content) return { words: 0, lines: 0 };
  const lines = content.split(/\r?\n/).length;
  const cjk = (content.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) || []).length;
  const latin = (
    content
      .replace(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, " ")
      .match(/[A-Za-z0-9_'-]+/g) || []
  ).length;
  return { words: cjk + latin, lines };
}

export function localDateIso(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function detectSecretRisk(content: string): boolean {
  if (!content || content.length < 16) return false;
  const cleaned = content
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\b[0-9a-fA-F]{64}\b/g, " ")
    .replace(/\b[0-9a-fA-F]{40}\b/g, " ")
    .replace(/\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b/g, " ");
  for (const re of SECRET_PATTERNS) {
    if (re.test(cleaned)) return true;
  }
  return false;
}

function findFirstIssueLine(content: string, todayIso: string): number {
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (/- \[ \].*?(?:📅|due:|@due\()?\s*(\d{4}-\d{2}-\d{2})/i.test(ln)) {
      const m = ln.match(/(\d{4}-\d{2}-\d{2})/);
      if (m && m[1] < todayIso) return i;
    }
    if (detectSecretRisk(ln)) return i;
  }
  return 0;
}

function countOverdueTasks(content: string, todayIso: string): number {
  let overdue = 0;
  const lines = content.split(/\r?\n/);
  for (const line of lines) {
    if (!/^\s*[-*+]\s+\[\s\]/.test(line)) continue;
    const m = line.match(/(?:📅|due:|@due\()\s*(\d{4}-\d{2}-\d{2})/i);
    if (m && m[1] < todayIso) {
      overdue++;
    }
  }
  return overdue;
}

export class NodeTelemetryStore {
  private app: App;
  private getSettings: () => ConstellationSettings;
  private onChanged?: () => void;
  private onMonitorPulse?: (pulse: TelemetryMonitorPulse) => void;
  private editHistory = new Map<string, number[]>();
  private pendingBotWrites = new Map<string, { botId: string; mtime: number; words: number; timer: ReturnType<typeof setTimeout> }>();
  private patrolRan = false;
  public onStreamEvent?: (evt: Record<string, unknown>) => void;

  private nodes = new Map<string, NodeTelemetrySnapshot>();
  private eventRefs: EventRef[] = [];
  private debounceTimers = new Map<string, number>();
  private linkRebuildTimer: number | null = null;
  private humanFocusPath: string | null = null;
  private lastHumanEditAt = new Map<string, number>();
  private lastBotWriteAt = new Map<string, { botId: string; botName: string; ts: number }>();
  private recentAttachments: AttachmentArrival[] = [];
  private initialized = false;

  constructor(
    app: App,
    getSettings: () => ConstellationSettings,
    onChanged?: () => void,
    onMonitorPulse?: (pulse: TelemetryMonitorPulse) => void
  ) {
    this.app = app;
    this.getSettings = getSettings;
    this.onChanged = onChanged;
    this.onMonitorPulse = onMonitorPulse;
  }

  public init(): void {
    if (this.initialized) return;
    this.initialized = true;

    this.refreshHumanFocus();
    this.scheduleFullMetadataScan(300);

    this.eventRefs.push(
      this.app.vault.on("create", (file) => this.handleVaultCreate(file))
    );
    this.eventRefs.push(
      this.app.vault.on("modify", (file) => this.handleVaultModify(file))
    );
    this.eventRefs.push(
      this.app.vault.on("rename", (file, oldPath) => this.handleVaultRename(file, oldPath))
    );
    this.eventRefs.push(
      this.app.vault.on("delete", (file) => this.handleVaultDelete(file))
    );
    this.eventRefs.push(
      this.app.metadataCache.on("changed", (file) => {
        if (file instanceof TFile && file.extension === "md") {
          this.scheduleFileScan(file, 300);
          this.scheduleLinkIndexRebuild(450);
        }
      })
    );
    this.eventRefs.push(
      this.app.metadataCache.on("resolved", () => {
        this.scheduleLinkIndexRebuild(350);
      })
    );
    this.eventRefs.push(
      this.app.workspace.on("active-leaf-change", () => {
        this.refreshHumanFocus();
      })
    );
    this.eventRefs.push(
      this.app.workspace.on("file-open", () => {
        this.refreshHumanFocus();
      })
    );
  }

  public destroy(): void {
    for (const ref of this.eventRefs) {
      this.app.vault.offref(ref);
      this.app.metadataCache.offref(ref);
      this.app.workspace.offref(ref);
    }
    this.eventRefs = [];
    for (const id of this.debounceTimers.values()) {
      window.clearTimeout(id);
    }
    this.debounceTimers.clear();
    if (this.linkRebuildTimer !== null) {
      window.clearTimeout(this.linkRebuildTimer);
      this.linkRebuildTimer = null;
    }
    this.initialized = false;
  }

  public getHumanFocusPath(): string | null {
    return this.humanFocusPath;
  }

  public getSnapshot(nodeId: string): NodeTelemetrySnapshot | null {
    const direct = this.nodes.get(nodeId);
    if (direct) return direct;
    const norm = nodeId.replace(/\\/g, "/");
    return this.nodes.get(norm) || null;
  }

  public getAllSnapshots(): Record<string, NodeTelemetrySnapshot> {
    const out: Record<string, NodeTelemetrySnapshot> = {};
    for (const [k, v] of this.nodes.entries()) {
      out[k] = v;
    }
    return out;
  }

  public getSummary(): VaultTelemetrySummary {
    let conflictNodes = 0;
    let brokenLinkNodes = 0;
    let orphanNodes = 0;
    let staleNodes = 0;
    let emptyStubNodes = 0;
    let errorHotspotNodes = 0;
    let secretRiskNodes = 0;
    let openTasksTotal = 0;
    let overdueTasksTotal = 0;

    for (const snap of this.nodes.values()) {
      if (snap.concurrentConflict) conflictNodes++;
      if (snap.brokenLinks > 0) brokenLinkNodes++;
      if (snap.isOrphan) orphanNodes++;
      if (snap.isStale) staleNodes++;
      if (snap.isEmptyStub) emptyStubNodes++;
      if (snap.isErrorHotspot) errorHotspotNodes++;
      if (snap.hasSecretRisk) secretRiskNodes++;
      openTasksTotal += snap.tasksOpen;
      overdueTasksTotal += snap.tasksOverdue;
    }

    return {
      totalNotes: this.nodes.size,
      humanFocusNode: this.humanFocusPath,
      conflictNodes,
      brokenLinkNodes,
      orphanNodes,
      staleNodes,
      emptyStubNodes,
      errorHotspotNodes,
      secretRiskNodes,
      openTasksTotal,
      overdueTasksTotal,
      recentAttachments: this.recentAttachments.slice(0, 10),
    };
  }

  public recordBotEvent(
    nodePath: string,
    botId: string,
    botName: string,
    color: string,
    action: "read" | "write" | "think" | "error",
    contextBundleSize = 1
  ): void {
    const norm = nodePath.replace(/\\/g, "/");
    const snap = this.ensureNode(norm);
    const now = Date.now();

    if (action === "read") snap.readCount++;
    else if (action === "write") snap.writeCount++;
    else if (action === "error") snap.errorCount++;

    snap.isErrorHotspot = snap.errorCount >= 2;
    snap.lastContextBundleSize = Math.max(snap.lastContextBundleSize, contextBundleSize);

    // Update recent actors (dedup consecutive same bot)
    const filtered = snap.recentActors.filter((a) => a.botId !== botId);
    filtered.unshift({ botId, botName, color, action, ts: now });
    snap.recentActors = filtered.slice(0, 4);

    if (action === "write") {
      snap.lastChangeSource = "bot";
      snap.ghostExternalEdit = false;
      snap.unpersistedWrite = false;
      if (this.humanFocusPath !== norm) {
        snap.aiUnread = true;
      }
      const existingPending = this.pendingBotWrites.get(norm);
      if (existingPending) clearTimeout(existingPending.timer);
      const snapMtime = snap.lastModifiedAt;
      const snapWords = snap.words;
      const timer = setTimeout(() => {
        const cur = this.nodes.get(norm);
        this.pendingBotWrites.delete(norm);
        if (cur && cur.lastModifiedAt === snapMtime && cur.words === snapWords) {
          cur.unpersistedWrite = true;
          const ext = getExtStrings(this.getSettings().language);
          this.onMonitorPulse?.({
            roleHint: "qa",
            nodePath: norm,
            state: "waiting",
            direction: "read",
            label: ext.tpUnpersisted,
            ttlMs: 10000,
          });
          this.onChanged?.();
        }
      }, 6500);
      this.pendingBotWrites.set(norm, { botId, mtime: snapMtime, words: snapWords, timer });
      const prevBot = this.lastBotWriteAt.get(norm);
      const prevHumanTs = this.lastHumanEditAt.get(norm) || 0;
      const actors: string[] = [];

      if (prevBot && prevBot.botId !== botId && now - prevBot.ts <= CONFLICT_WINDOW_MS) {
        actors.push(prevBot.botName, botName);
      }
      if (
        (this.humanFocusPath === norm || now - prevHumanTs <= CONFLICT_WINDOW_MS) &&
        prevHumanTs > 0 &&
        now - prevHumanTs <= CONFLICT_WINDOW_MS
      ) {
        if (!actors.includes("Jerry")) actors.push("Jerry");
        if (!actors.includes(botName)) actors.push(botName);
      }

      if (actors.length >= 2) {
        snap.concurrentConflict = true;
        snap.conflictActors = actors;
      } else {
        snap.concurrentConflict = false;
        snap.conflictActors = [];
      }
      this.lastBotWriteAt.set(norm, { botId, botName, ts: now });
    }

    this.onChanged?.();
  }

  private ensureNode(path: string): NodeTelemetrySnapshot {
    let snap = this.nodes.get(path);
    if (!snap) {
      snap = {
        path,
        words: 0,
        lines: 0,
        deltaLines: 0,
        deltaWords: 0,
        lastLifecycle: "",
        lastModifiedAt: 0,
        lastChangeSource: "",
        outLinks: 0,
        inLinks: 0,
        brokenLinks: 0,
        isOrphan: false,
        tags: [],
        frontmatterStatus: "",
        frontmatterPriority: "",
        frontmatterOwner: "",
        tasksTotal: 0,
        tasksDone: 0,
        tasksOpen: 0,
        tasksOverdue: 0,
        concurrentConflict: false,
        conflictActors: [],
        isProtected: this.isPathProtected(path),
        hasSecretRisk: false,
        readCount: 0,
        writeCount: 0,
        errorCount: 0,
        isErrorHotspot: false,
        isStale: false,
        isEmptyStub: false,
        isHumanFocused: this.humanFocusPath === path,
        aiUnread: false,
        unpersistedWrite: false,
        ghostExternalEdit: false,
        isBloated: false,
        lastNewLinkAt: 0,
        firstIssueLine: 0,
        lastContextBundleSize: 0,
        recentActors: [],
      };
      this.nodes.set(path, snap);
    }
    return snap;
  }

  private isPathProtected(path: string): boolean {
    const protectedPaths = this.getSettings().protectedPaths || [];
    const low = path.toLowerCase();
    return protectedPaths.some((p) => p && low.includes(p.toLowerCase()));
  }

  private refreshHumanFocus(): void {
    const activeFile = this.app.workspace.getActiveFile();
    const nextPath =
      activeFile && activeFile.extension === "md"
        ? activeFile.path.replace(/\\/g, "/")
        : null;
    if (nextPath === this.humanFocusPath) return;

    if (this.humanFocusPath) {
      const prev = this.nodes.get(this.humanFocusPath);
      if (prev) prev.isHumanFocused = false;
    }
    this.humanFocusPath = nextPath;
    if (nextPath) {
      const cur = this.ensureNode(nextPath);
      cur.isHumanFocused = true;
      cur.aiUnread = false;
      const ext = getExtStrings(this.getSettings().language);
      this.onMonitorPulse?.({
        roleHint: "lead",
        nodePath: nextPath,
        state: "reading",
        direction: "read",
        label: ext.tpFocus,
        ttlMs: 8500,
      });
      this.onStreamEvent?.({ type: "human_focus", node: nextPath, ts: Date.now() });
    }
    this.onChanged?.();
  }

  private handleVaultCreate(file: TAbstractFile): void {
    if (!(file instanceof TFile)) return;
    const norm = file.path.replace(/\\/g, "/");
    const ext = file.extension.toLowerCase();

    if (ATTACHMENT_EXTS.has(ext)) {
      this.recentAttachments.unshift({
        path: norm,
        name: file.name,
        ext,
        ts: Date.now(),
      });
      this.recentAttachments = this.recentAttachments.slice(0, 16);
      this.onChanged?.();
      return;
    }

    if (ext !== "md") return;
    const snap = this.ensureNode(norm);
    snap.lastLifecycle = "created";
    snap.lastModifiedAt = file.stat.mtime || Date.now();
    this.onMonitorPulse?.({
      roleHint: "exec",
      nodePath: norm,
      state: "writing",
      direction: "write",
      label: getExtStrings(this.getSettings().language).tpCreated,
      ttlMs: 12000,
    });
    this.scheduleFileScan(file, 250);
    this.scheduleLinkIndexRebuild(450);
  }

  private handleVaultModify(file: TAbstractFile): void {
    if (!(file instanceof TFile) || file.extension !== "md") return;
    const norm = file.path.replace(/\\/g, "/");
    const snap = this.ensureNode(norm);
    const now = Date.now();
    snap.lastLifecycle = "modified";
    snap.lastModifiedAt = file.stat.mtime || now;

    // Attribution: human vs bot vs external
    const prevBot = this.lastBotWriteAt.get(norm);
    if (prevBot && now - prevBot.ts <= 3000) {
      snap.lastChangeSource = "bot";
    } else if (this.humanFocusPath === norm) {
      snap.lastChangeSource = "human";
      this.lastHumanEditAt.set(norm, now);
      if (prevBot && now - prevBot.ts <= CONFLICT_WINDOW_MS) {
        snap.concurrentConflict = true;
        snap.conflictActors = ["Jerry", prevBot.botName];
      }
    } else {
      snap.lastChangeSource = "external";
    }

    this.scheduleFileScan(file, 300);
  }

  private handleVaultRename(file: TAbstractFile, oldPath: string): void {
    if (!(file instanceof TFile) || file.extension !== "md") return;
    const oldNorm = oldPath.replace(/\\/g, "/");
    const newNorm = file.path.replace(/\\/g, "/");
    const existing = this.nodes.get(oldNorm);
    if (existing) {
      this.nodes.delete(oldNorm);
      existing.path = newNorm;
      existing.lastLifecycle = "renamed";
      existing.isProtected = this.isPathProtected(newNorm);
      this.nodes.set(newNorm, existing);
    } else {
      const snap = this.ensureNode(newNorm);
      snap.lastLifecycle = "renamed";
    }
    this.onMonitorPulse?.({
      roleHint: "knowledge",
      nodePath: newNorm,
      state: "writing",
      direction: "write",
      label: getExtStrings(this.getSettings().language).tpRenamed,
      ttlMs: 12000,
    });
    this.scheduleLinkIndexRebuild(400);
    this.onChanged?.();
  }

  private handleVaultDelete(file: TAbstractFile): void {
    if (!(file instanceof TFile) || file.extension !== "md") return;
    const norm = file.path.replace(/\\/g, "/");
    this.nodes.delete(norm);
    this.scheduleLinkIndexRebuild(400);
    this.onChanged?.();
  }

  private scheduleFileScan(file: TFile, delayMs: number): void {
    const key = file.path.replace(/\\/g, "/");
    const prev = this.debounceTimers.get(key);
    if (prev !== undefined) window.clearTimeout(prev);
    const id = window.setTimeout(() => {
      this.debounceTimers.delete(key);
      void this.scanSingleFile(file);
    }, delayMs);
    this.debounceTimers.set(key, id);
  }

  private scheduleFullMetadataScan(delayMs: number): void {
    if (this.linkRebuildTimer !== null) window.clearTimeout(this.linkRebuildTimer);
    this.linkRebuildTimer = window.setTimeout(() => {
      this.linkRebuildTimer = null;
      this.rebuildLinkAndCacheIndex();
      // Lightweight async content scan for task overdue / words / secret guardrails in small batches
      const files = this.app.vault.getMarkdownFiles();
      void this.scanFilesGradually(files);
    }, delayMs);
  }

  private scheduleLinkIndexRebuild(delayMs: number): void {
    if (this.linkRebuildTimer !== null) window.clearTimeout(this.linkRebuildTimer);
    this.linkRebuildTimer = window.setTimeout(() => {
      this.linkRebuildTimer = null;
      this.rebuildLinkAndCacheIndex();
      this.onChanged?.();
    }, delayMs);
  }

  private async scanFilesGradually(files: TFile[]): Promise<void> {
    const batchSize = 24;
    for (let i = 0; i < files.length; i += batchSize) {
      if (!this.initialized) return;
      const chunk = files.slice(i, i + batchSize);
      await Promise.all(chunk.map((f) => this.scanSingleFile(f, true)));
      await new Promise((r) => window.setTimeout(r, 15));
    }
    if (!this.patrolRan) {
      this.patrolRan = true;
      this.runInitialHealthPatrol();
    }
    this.onChanged?.();
  }

  private runInitialHealthPatrol(): void {
    if (!this.onMonitorPulse) return;
    const pulses: TelemetryMonitorPulse[] = [];
    for (const snap of this.nodes.values()) {
      if (pulses.length >= 4) break;
      if (snap.hasSecretRisk) {
        pulses.push({
          roleHint: "guard",
          nodePath: snap.path,
          state: "error",
          direction: "read",
          label: getExtStrings(this.getSettings().language).tpPatrolSecret,
          ttlMs: 12000,
        });
      } else if (snap.tasksOverdue > 0) {
        pulses.push({
          roleHint: "qa",
          nodePath: snap.path,
          state: "waiting",
          direction: "read",
          label: `${getExtStrings(this.getSettings().language).tpPatrolOverdue}×${snap.tasksOverdue}`,
          ttlMs: 12000,
        });
      } else if (snap.brokenLinks > 0) {
        pulses.push({
          roleHint: "knowledge",
          nodePath: snap.path,
          state: "thinking",
          direction: "read",
          label: `${getExtStrings(this.getSettings().language).tpPatrolBroken}×${snap.brokenLinks}`,
          ttlMs: 12000,
        });
      }
    }
    for (const p of pulses) {
      this.onMonitorPulse(p);
    }
  }

  private async scanSingleFile(file: TFile, initialScan = false): Promise<void> {
    const norm = file.path.replace(/\\/g, "/");
    const snap = this.ensureNode(norm);

    const settings = this.getSettings();
    const ext = getExtStrings(settings.language);
    const exemptList = (settings.exemptFolders || []).map((f) => f.trim().toLowerCase()).filter(Boolean);
    const isExempt = exemptList.some((ex) => norm.toLowerCase().includes(ex));
    const massDelRatio = Math.max(0.1, Math.min(0.95, (settings.massDeletionPct ?? 50) / 100));
    const oscLimit = Math.max(2, settings.oscillationThreshold ?? 5);
    const staleMs = Math.max(1, settings.staleDays ?? 30) * 86400 * 1000;
    const stubLimit = Math.max(1, settings.emptyStubWords ?? 15);
    const bloatLimit = Math.max(500, settings.bloatedWords ?? 3000);

    // Capture previous values BEFORE applyMetadataCache updates snap!
    const prevWords = snap.words;
    const prevTasksDone = snap.tasksDone;
    const prevStatus = snap.frontmatterStatus;
    const prevBroken = snap.brokenLinks;
    const prevOutLinks = snap.outLinks;

    this.applyMetadataCache(file, snap);
    if (!initialScan && snap.outLinks > prevOutLinks) {
      snap.lastNewLinkAt = Date.now();
    }

    let massDeletion = false;
    try {
      const content = await this.app.vault.cachedRead(file);
      const { words, lines } = countWordsAndLines(content);
      if (!initialScan && (prevWords > 0 || snap.lines > 0)) {
        snap.deltaWords = words - prevWords;
        snap.deltaLines = lines - snap.lines;
        if (!isExempt && prevWords >= 30 && (words === 0 || (prevWords - words) / prevWords >= massDelRatio)) {
          massDeletion = true;
        }
      }
      snap.words = words;
      snap.lines = lines;
      snap.isEmptyStub = !isExempt && words < stubLimit;
      snap.isBloated = !isExempt && words >= bloatLimit;
      snap.hasSecretRisk = !isExempt && detectSecretRisk(content);
      const todayIso = localDateIso();
      snap.tasksOverdue = countOverdueTasks(content, todayIso);
      snap.firstIssueLine = findFirstIssueLine(content, todayIso);
    } catch {
      // Ignore transient read race on deleted/moved files
    }

    const mtime = file.stat?.mtime || 0;
    const mtimeChanged = mtime > 0 && mtime !== snap.lastModifiedAt;
    snap.lastModifiedAt = mtime;
    snap.isStale = !isExempt && mtime > 0 && Date.now() - mtime > staleMs;
    snap.isProtected = this.isPathProtected(norm);
    snap.isHumanFocused = this.humanFocusPath === norm;

    if (!initialScan) {
      if (mtimeChanged || snap.deltaWords !== 0) {
        snap.unpersistedWrite = false;
        const pend = this.pendingBotWrites.get(norm);
        if (pend) {
          clearTimeout(pend.timer);
          this.pendingBotWrites.delete(norm);
        }
      }
      const now = Date.now();
      const recentBotWrite = snap.recentActors.some((b) => b.action === "write" && now - b.ts < 10000);
      snap.ghostExternalEdit = !snap.isHumanFocused && !recentBotWrite && (mtimeChanged || snap.deltaWords !== 0);

      const hist = (this.editHistory.get(norm) || []).filter((ts) => now - ts <= 60000);
      hist.push(now);
      this.editHistory.set(norm, hist);

      if (snap.hasSecretRisk) {
        this.onMonitorPulse?.({ roleHint: "guard", nodePath: norm, state: "error", direction: "read", label: ext.tpSecret, ttlMs: 12000 });
        this.onStreamEvent?.({ type: "secret_risk", node: norm, ts: now });
      } else if (snap.isProtected) {
        this.onMonitorPulse?.({ roleHint: "guard", nodePath: norm, state: "error", direction: "read", label: ext.tpProtected, ttlMs: 12000 });
      } else if (snap.concurrentConflict) {
        this.onMonitorPulse?.({ roleHint: "guard", nodePath: norm, state: "error", direction: "read", label: ext.tpConflict, ttlMs: 12000 });
        this.onStreamEvent?.({ type: "conflict", node: norm, ts: now });
      } else if (massDeletion) {
        this.onMonitorPulse?.({ roleHint: "guard", nodePath: norm, state: "error", direction: "read", label: ext.tpMassDel, ttlMs: 12000 });
      } else if (hist.length >= oscLimit) {
        this.onMonitorPulse?.({ roleHint: "qa", nodePath: norm, state: "waiting", direction: "read", label: `${ext.tpOscillation} ×${hist.length}`, ttlMs: 12000 });
      } else if (snap.tasksDone > prevTasksDone && snap.tasksTotal > 0) {
        this.onMonitorPulse?.({ roleHint: "exec", nodePath: norm, state: "writing", direction: "write", label: `${ext.tpTaskDone} ${snap.tasksDone}/${snap.tasksTotal}`, ttlMs: 12000 });
        this.onStreamEvent?.({ type: "task_done", node: norm, done: snap.tasksDone, total: snap.tasksTotal, ts: now });
      } else if (snap.frontmatterStatus && snap.frontmatterStatus !== prevStatus) {
        this.onMonitorPulse?.({ roleHint: "knowledge", nodePath: norm, state: "writing", direction: "write", label: `${ext.tpStatus} ${snap.frontmatterStatus}`, ttlMs: 12000 });
      } else if (snap.brokenLinks > prevBroken) {
        this.onMonitorPulse?.({ roleHint: "knowledge", nodePath: norm, state: "waiting", direction: "read", label: `${ext.tpBroken} ×${snap.brokenLinks}`, ttlMs: 12000 });
        this.onStreamEvent?.({ type: "broken_link", node: norm, count: snap.brokenLinks, ts: now });
      } else if (snap.ghostExternalEdit) {
        this.onMonitorPulse?.({ roleHint: "guard", nodePath: norm, state: "waiting", direction: "read", label: ext.tpGhost, ttlMs: 10000 });
      } else if (snap.deltaLines !== 0 || snap.deltaWords !== 0) {
        const diffLbl =
          snap.deltaLines !== 0
            ? `${snap.deltaLines > 0 ? "+" : ""}${snap.deltaLines}${ext.tpEditLines}`
            : `${snap.deltaWords > 0 ? "+" : ""}${snap.deltaWords}${ext.tpEditWords}`;
        this.onMonitorPulse?.({ roleHint: "exec", nodePath: norm, state: "writing", direction: "write", label: diffLbl, ttlMs: 12000 });
      }
      this.onChanged?.();
    }
  }

  private applyMetadataCache(file: TFile, snap: NodeTelemetrySnapshot): void {
    const cache = this.app.metadataCache.getFileCache(file);
    if (!cache) return;

    // Tags
    const tagSet = new Set<string>();
    if (cache.tags) {
      for (const t of cache.tags) tagSet.add(t.tag);
    }
    const fm = cache.frontmatter as Record<string, unknown> | undefined;
    if (fm) {
      const fmTags = fm.tags ?? fm.tag;
      if (Array.isArray(fmTags)) {
        for (const t of fmTags) {
          if (typeof t === "string" && t.trim()) {
            tagSet.add(t.startsWith("#") ? t : `#${t}`);
          }
        }
      } else if (typeof fmTags === "string" && fmTags.trim()) {
        tagSet.add(fmTags.startsWith("#") ? fmTags : `#${fmTags}`);
      }
      snap.frontmatterStatus = typeof fm.status === "string" ? fm.status.trim() : "";
      snap.frontmatterPriority = typeof fm.priority === "string" ? fm.priority.trim() : "";
      snap.frontmatterOwner = typeof fm.owner === "string" ? fm.owner.trim() : "";
    } else {
      snap.frontmatterStatus = "";
      snap.frontmatterPriority = "";
      snap.frontmatterOwner = "";
    }
    snap.tags = Array.from(tagSet).slice(0, 6);

    // Tasks / Checklists
    let total = 0;
    let done = 0;
    if (cache.listItems) {
      for (const item of cache.listItems) {
        if (typeof item.task === "string") {
          total++;
          if (item.task !== " ") done++;
        }
      }
    }
    snap.tasksTotal = total;
    snap.tasksDone = done;
    snap.tasksOpen = Math.max(0, total - done);
  }

  private rebuildLinkAndCacheIndex(): void {
    const files = this.app.vault.getMarkdownFiles();
    const resolved = this.app.metadataCache.resolvedLinks || {};
    const unresolved = this.app.metadataCache.unresolvedLinks || {};
    const inCount = new Map<string, number>();

    for (const src of Object.keys(resolved)) {
      const targets = resolved[src];
      if (!targets) continue;
      for (const dst of Object.keys(targets)) {
        inCount.set(dst, (inCount.get(dst) || 0) + 1);
      }
    }

    const now = Date.now();
    for (const file of files) {
      const norm = file.path.replace(/\\/g, "/");
      const snap = this.ensureNode(norm);
      this.applyMetadataCache(file, snap);

      const outMap = resolved[file.path] || resolved[norm] || {};
      const unresMap = unresolved[file.path] || unresolved[norm] || {};
      snap.outLinks = Object.keys(outMap).length;
      snap.inLinks = inCount.get(file.path) || inCount.get(norm) || 0;
      snap.brokenLinks = Object.keys(unresMap).length;
      snap.isOrphan = snap.outLinks === 0 && snap.inLinks === 0;
      snap.lastModifiedAt = file.stat?.mtime || snap.lastModifiedAt;
      snap.isStale = snap.lastModifiedAt > 0 && now - snap.lastModifiedAt > STALE_THRESHOLD_MS;
      snap.isProtected = this.isPathProtected(norm);
      snap.isHumanFocused = this.humanFocusPath === norm;
    }
  }

  public getGraphContext(nodePath: string): Record<string, unknown> | null {
    const norm = nodePath.replace(/\\/g, "/");
    const snap = this.getSnapshot(norm);
    if (!snap) return null;
    const resolved = this.app.metadataCache.resolvedLinks || {};
    const unresolved = this.app.metadataCache.unresolvedLinks || {};
    const outgoing = Object.keys(resolved[snap.path] || {});
    const incoming: string[] = [];
    for (const [srcPath, targets] of Object.entries(resolved)) {
      if (targets && targets[snap.path]) incoming.push(srcPath);
    }
    const brokenTargets = Object.keys(unresolved[snap.path] || {});
    return {
      path: snap.path,
      words: snap.words,
      lines: snap.lines,
      status: snap.frontmatterStatus || null,
      tags: snap.tags,
      tasks: { done: snap.tasksDone, total: snap.tasksTotal, overdue: snap.tasksOverdue },
      incoming,
      outgoing,
      brokenTargets,
      recentActors: snap.recentActors,
      flags: {
        aiUnread: snap.aiUnread,
        concurrentConflict: snap.concurrentConflict,
        isProtected: snap.isProtected,
        hasSecretRisk: snap.hasSecretRisk,
        isStale: snap.isStale,
        isBloated: snap.isBloated,
      },
    };
  }

  public generateDailyWarReport(): string {
    const today = localDateIso();
    const touched: NodeTelemetrySnapshot[] = [];
    let totalWrites = 0;
    let totalReads = 0;
    let totalErrors = 0;
    const alerts: string[] = [];

    for (const snap of this.nodes.values()) {
      if (snap.readCount > 0 || snap.writeCount > 0 || snap.errorCount > 0 || snap.deltaWords !== 0) {
        touched.push(snap);
        totalWrites += snap.writeCount;
        totalReads += snap.readCount;
        totalErrors += snap.errorCount;
      }
      const ext = getExtStrings(this.getSettings().language);
      if (snap.hasSecretRisk) alerts.push(`- [${ext.hcSecret}] [[${snap.path}]]`);
      if (snap.concurrentConflict) alerts.push(`- [${ext.hcConflict}] [[${snap.path}]]`);
      if (snap.unpersistedWrite) alerts.push(`- [${ext.hcUnpersisted}] [[${snap.path}]]`);
      if (snap.brokenLinks > 0) alerts.push(`- [${ext.hcBroken} ×${snap.brokenLinks}] [[${snap.path}]]`);
    }
    touched.sort((a, b) => (b.writeCount * 3 + b.readCount) - (a.writeCount * 3 + a.readCount));
    const ext = getExtStrings(this.getSettings().language);

    const lines: string[] = [
      `# ${ext.ctxReport} (${today})`,
      ``,
      `- Nodes: ${touched.length} | W: ${totalWrites} | R: ${totalReads} | E: ${totalErrors}`,
      ``,
      `## ${ext.auditShort}`,
    ];
    if (touched.length === 0) {
      lines.push(`- (0)`);
    } else {
      for (const s of touched.slice(0, 25)) {
        const diff = s.deltaWords !== 0 ? ` (${s.deltaWords > 0 ? "+" : ""}${s.deltaWords} ${ext.hcWords})` : "";
        const task = s.tasksTotal > 0 ? ` · ${ext.hcTasks} ${s.tasksDone}/${s.tasksTotal}` : "";
        lines.push(`- [[${s.path}]]${diff} · W:${s.writeCount} R:${s.readCount}${task}`);
      }
    }
    if (alerts.length > 0) {
      lines.push(``, `## Alerts`, ...alerts.slice(0, 20));
    }
    return lines.join("\n");
  }
}

import { linkDegrees } from "./vaultHealth";
import { eraseText, kernel, putText, words } from "./pulseKernel";
import { matchesRules, securityRules } from "./v24Guard";
import { observeNote } from "./scanReads";
import { App, EventRef, TAbstractFile, TFile } from "obsidian";
import { ConstellationSettings, isPathProtected as sharedIsPathProtected } from "./types";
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

const ALERTS = ["none", "secret", "protected", "conflict", "removed", "oscillation", "done", "status", "broken", "external", "diff"] as const;

function telemetryFlags(settings: ConstellationSettings, exempt: boolean, words: number, previous: number, age: number) {
  return kernel().telemetry_flags(words, previous, age, +exempt,
    settings.emptyStubWords ?? 15, settings.bloatedWords ?? 3000, settings.staleDays ?? 30, settings.massDeletionPct ?? 50);
}

function activeTargets(links: Record<string, number> | undefined, source?: string) {
  return links ? Object.keys(links).filter(to => to !== source && links[to] > 0) : [];
}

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


export function localDateIso(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function detectSecretRisk(content: string): boolean {
  if (!content || content.length < 16) return false;
  const re = securityRules().telemetry;
  if (!re.test(content)) return false;
  const cleaned = content
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\b[0-9a-fA-F]{64}\b/g, " ")
    .replace(/\b[0-9a-fA-F]{40}\b/g, " ")
    .replace(/\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b/g, " ");
  return re.test(cleaned);
}

function measureNote(content: string, today: string) {
  // The scanner returns JS code-unit positions, never the text of a match.
  words(4);
  putText(content, today);
  try { kernel().note_metrics(content.length, today.length, 0); }
  finally { eraseText(content.length + today.length); }
  const v = words(4);
  let first = v[2];
  const raw = securityRules().telemetry.test(content);
  if (raw) {
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length && i < first; i++)if (detectSecretRisk(lines[i])) { first = i; break; }
  }
  return { words: v[0], lines: v[1], overdue: v[3], first: first === 0xffffffff ? 0 : first, risk: raw && detectSecretRisk(content) };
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
  private startupPending = false;
  private pendingEdits = new WeakSet<TFile>();
  private generation = 0;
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
    this.startupPending = true;
    this.patrolRan = false;
    this.scheduleLinkIndexRebuild(300);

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
    for (const pending of this.pendingBotWrites.values()) clearTimeout(pending.timer);
    this.pendingBotWrites.clear();
    this.pendingEdits = new WeakSet();
    this.initialized = false;
    this.generation++;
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
        if (this.initialized && cur === snap && cur.lastModifiedAt === snapMtime && cur.words === snapWords) {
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
        actors.push(getExtStrings(this.getSettings().language).hcHumanEdit);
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
    return sharedIsPathProtected(path, this.getSettings().protectedPaths || []);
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
    this.pendingEdits.add(file);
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
        snap.conflictActors = [getExtStrings(this.getSettings().language).hcHumanEdit, prevBot.botName];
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
    this.cancelPathTimers(oldNorm);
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
    this.scheduleFileScan(file, 300);
    this.scheduleLinkIndexRebuild(400);
    this.onChanged?.();
  }

  private handleVaultDelete(file: TAbstractFile): void {
    if (!(file instanceof TFile) || file.extension !== "md") return;
    const norm = file.path.replace(/\\/g, "/");
    this.cancelPathTimers(norm);
    this.nodes.delete(norm);
    this.scheduleLinkIndexRebuild(400);
    this.onChanged?.();
  }

  private cancelPathTimers(path: string): void {
    const debounce = this.debounceTimers.get(path);
    if (debounce !== undefined) window.clearTimeout(debounce);
    this.debounceTimers.delete(path);
    const pending = this.pendingBotWrites.get(path);
    if (pending) clearTimeout(pending.timer);
    this.pendingBotWrites.delete(path);
    this.editHistory.delete(path);
    this.lastHumanEditAt.delete(path);
    this.lastBotWriteAt.delete(path);
  }

  private scheduleFileScan(file: TFile, delayMs: number): void {
    if (this.startupPending) return;
    const key = file.path.replace(/\\/g, "/");
    const prev = this.debounceTimers.get(key);
    if (prev !== undefined) window.clearTimeout(prev);
    const id = window.setTimeout(() => {
      this.debounceTimers.delete(key);
      void this.scanSingleFile(file);
    }, delayMs);
    this.debounceTimers.set(key, id);
  }

  private scheduleLinkIndexRebuild(delayMs: number): void {
    // The first deadline covers the current vault, including any changes
    // during startup. A burst of metadata events must never replace it.
    if (this.linkRebuildTimer !== null) {
      if (this.startupPending) return;
      window.clearTimeout(this.linkRebuildTimer);
    }
    this.linkRebuildTimer = window.setTimeout(() => {
      this.linkRebuildTimer = null;
      const initial = this.startupPending;
      this.startupPending = false;
      const files = this.rebuildLinkAndCacheIndex(initial);
      if (initial) void this.scanFilesGradually(files);
      else this.onChanged?.();
    }, delayMs);
  }

  private async scanFilesGradually(files: TFile[]): Promise<void> {
    const batchSize = 24, gen = this.generation;
    for (let i = 0; i < files.length; i += batchSize) {
      if (!this.initialized || gen !== this.generation) return;
      const chunk = files.slice(i, i + batchSize);
      await Promise.all(chunk.map(f => this.scanSingleFile(f, true)));
      if (i + batchSize < files.length) await new Promise(r => window.setTimeout(r, 15));
    }
    if (!this.initialized || gen !== this.generation) return;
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
    const gen = this.generation;
    const current = () => this.initialized && gen === this.generation &&
      this.app.vault.getAbstractFileByPath(norm) === file && !this.debounceTimers.has(norm);
    if (!current()) return;
    let content: string;
    try { content = await observeNote(this.app, file); }
    catch { return; } // Expired or deleted. Never publish the previous version.
    if (!current()) return;

    const snap = this.ensureNode(norm);
    const settings = this.getSettings();
    const ext = getExtStrings(settings.language);
    const prevWords = snap.words, prevTasksDone = snap.tasksDone;
    const prevStatus = snap.frontmatterStatus, prevBroken = snap.brokenLinks;
    if (!initialScan) {
      this.applyMetadataCache(file, snap);
      this.applyLinks(snap, activeTargets(this.app.metadataCache.resolvedLinks?.[norm], norm).length, false);
    }
    const stats = measureNote(content, localDateIso());
    const { words, lines } = stats;
    const mtime = file.stat?.mtime || 0;
    const edited = this.pendingEdits.delete(file);
    const changed = edited || (mtime > 0 && mtime !== snap.lastModifiedAt);
    const exempt = matchesRules(norm, settings.exemptFolders || [], false);
    const flags = telemetryFlags(settings, exempt, words, prevWords, mtime ? Date.now() - mtime : 0);
    const comparable = !initialScan && (prevWords > 0 || snap.lines > 0);
    snap.deltaWords = comparable ? words - prevWords : 0;
    snap.deltaLines = comparable ? lines - snap.lines : 0;
    snap.words = words;
    snap.lines = lines;
    snap.isEmptyStub = !!(flags & 1);
    snap.isBloated = !!(flags & 2);
    snap.isStale = !!(flags & 4);
    snap.hasSecretRisk = stats.risk && !exempt;
    snap.tasksOverdue = stats.overdue;
    snap.firstIssueLine = stats.first;
    snap.lastModifiedAt = mtime;
    snap.isProtected = this.isPathProtected(norm);
    snap.isHumanFocused = this.humanFocusPath === norm;

    if (!initialScan) {
      if (changed || snap.deltaWords !== 0) {
        snap.unpersistedWrite = false;
        const pend = this.pendingBotWrites.get(norm);
        if (pend) {
          clearTimeout(pend.timer);
          this.pendingBotWrites.delete(norm);
        }
      }
      const now = Date.now();
      const recentBotWrite = snap.recentActors.some((b) => b.action === "write" && now - b.ts < 10000);
      snap.ghostExternalEdit = !snap.isHumanFocused && !recentBotWrite && (changed || snap.deltaWords !== 0);

      const hist = (this.editHistory.get(norm) || []).filter((ts) => now - ts <= 60000);
      if (edited) hist.push(now);
      if (hist.length) this.editHistory.set(norm, hist); else this.editHistory.delete(norm);
      const alert = ALERTS[kernel().telemetry_alert(+snap.hasSecretRisk, +snap.isProtected, +snap.concurrentConflict,
        +((flags & 8) !== 0), edited ? hist.length : 0, settings.oscillationThreshold ?? 5,
        +(snap.tasksDone > prevTasksDone), +(!!snap.frontmatterStatus && snap.frontmatterStatus !== prevStatus),
        +(snap.brokenLinks > prevBroken), +snap.ghostExternalEdit, +(!!snap.deltaLines || !!snap.deltaWords))];

      if (alert === "secret") {
        this.onMonitorPulse?.({ roleHint: "guard", nodePath: norm, state: "error", direction: "read", label: ext.tpSecret, ttlMs: 12000 });
        this.onStreamEvent?.({ type: "secret_risk", node: norm, ts: now });
      } else if (alert === "protected") {
        this.onMonitorPulse?.({ roleHint: "guard", nodePath: norm, state: "error", direction: "read", label: ext.tpProtected, ttlMs: 12000 });
      } else if (alert === "conflict") {
        this.onMonitorPulse?.({ roleHint: "guard", nodePath: norm, state: "error", direction: "read", label: ext.tpConflict, ttlMs: 12000 });
        this.onStreamEvent?.({ type: "conflict", node: norm, ts: now });
      } else if (alert === "removed") {
        this.onMonitorPulse?.({ roleHint: "guard", nodePath: norm, state: "error", direction: "read", label: ext.tpMassDel, ttlMs: 12000 });
      } else if (alert === "oscillation") {
        this.onMonitorPulse?.({ roleHint: "qa", nodePath: norm, state: "waiting", direction: "read", label: `${ext.tpOscillation} ×${hist.length}`, ttlMs: 12000 });
      } else if (alert === "done") {
        this.onMonitorPulse?.({ roleHint: "exec", nodePath: norm, state: "writing", direction: "write", label: `${ext.tpTaskDone} ${snap.tasksDone}/${snap.tasksTotal}`, ttlMs: 12000 });
        this.onStreamEvent?.({ type: "task_done", node: norm, done: snap.tasksDone, total: snap.tasksTotal, ts: now });
      } else if (alert === "status") {
        this.onMonitorPulse?.({ roleHint: "knowledge", nodePath: norm, state: "writing", direction: "write", label: `${ext.tpStatus} ${snap.frontmatterStatus}`, ttlMs: 12000 });
      } else if (alert === "broken") {
        this.onMonitorPulse?.({ roleHint: "knowledge", nodePath: norm, state: "waiting", direction: "read", label: `${ext.tpBroken} ×${snap.brokenLinks}`, ttlMs: 12000 });
        this.onStreamEvent?.({ type: "broken_link", node: norm, count: snap.brokenLinks, ts: now });
      } else if (alert === "external") {
        this.onMonitorPulse?.({ roleHint: "guard", nodePath: norm, state: "waiting", direction: "read", label: ext.tpGhost, ttlMs: 10000 });
      } else if (alert === "diff") {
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

  private applyLinks(snap: NodeTelemetrySnapshot, count: number, initial: boolean): void {
    if (!initial && count > snap.outLinks) snap.lastNewLinkAt = Date.now();
    snap.outLinks = count;
    snap.isOrphan = !count && !snap.inLinks;
    snap.brokenLinks = activeTargets(this.app.metadataCache.unresolvedLinks?.[snap.path]).length;
  }

  private rebuildLinkAndCacheIndex(initial: boolean): TFile[] {
    const files = this.app.vault.getMarkdownFiles();
    const { incoming, outgoing } = linkDegrees(this.app.metadataCache.resolvedLinks, files);
    const now = Date.now(), settings = this.getSettings();
    for (const file of files) {
      const norm = file.path.replace(/\\/g, "/");
      const snap = this.ensureNode(norm);
      this.applyMetadataCache(file, snap);
      snap.inLinks = incoming.get(norm) || 0;
      this.applyLinks(snap, outgoing.get(norm) || 0, initial);
      snap.lastModifiedAt = file.stat?.mtime || snap.lastModifiedAt;
      if (!initial) {
        const age = snap.lastModifiedAt ? now - snap.lastModifiedAt : 0;
        const exempt = matchesRules(norm, settings.exemptFolders || [], false);
        snap.isStale = !!(telemetryFlags(settings, exempt, snap.words, snap.words, age) & 4);
      }
      snap.isProtected = this.isPathProtected(norm);
      snap.isHumanFocused = this.humanFocusPath === norm;
    }
    return files;
  }

  public getGraphContext(nodePath: string): Record<string, unknown> | null {
    const norm = nodePath.replace(/\\/g, "/");
    const snap = this.getSnapshot(norm);
    if (!snap) return null;
    const resolved = this.app.metadataCache.resolvedLinks || {};
    const unresolved = this.app.metadataCache.unresolvedLinks || {};
    const outgoing = activeTargets(resolved[snap.path], snap.path);
    const incoming: string[] = [];
    for (const [srcPath, targets] of Object.entries(resolved)) {
      if (targets && srcPath !== snap.path && targets[snap.path] > 0) incoming.push(srcPath);
    }
    const brokenTargets = activeTargets(unresolved[snap.path]);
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

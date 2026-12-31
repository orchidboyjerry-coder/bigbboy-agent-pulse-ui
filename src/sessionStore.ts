import { kernel, ranked, floats, putText, eraseText, textPrefix } from "./pulseKernel";
import { isOfflineEvent } from "./v25Model";
import { scanState } from "./scanReads";
import { App, Notice, TFile } from "obsidian";
import { getStrings } from "./i18n";
import {
  ActivityRecord,
  AgentProfile,
  BeamDirection,
  BotSession,
  ConstellationEvent,
  ConstellationSettings,
  MissingLinkCandidate,
  NodeTouchEntry,
  NormalizedEvent,
  basenameOf,
  hexToRgbString,
  normalizeEvent,
  normalizePathSlash,
  pickPaletteColor,
} from "./types";

const MAX_TRAIL_ITEMS = 80;
const MAX_REPLAY_BUFFER = 120;
const REPLAY_WINDOW_MS = 5 * 60 * 1000;
const MAX_RETIRED_TASKS = 512;
const MAX_NODE_TOUCH_HISTORY = 30;
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const CO_OCCUR_WINDOW_MS = 5 * 60 * 1000;

// Recent task IDs are exact. Under pressure retain only a short fingerprint
// and expiry for older ones, not the original text, packets or note paths.
// This secondary map is allocated only on spill. Both sets have hard limits.
class RetirementWindow {
  private recent = new Map<string,{at:number;done:boolean}>();
  private spill?: Map<number,number>;
  private fingerprint(id: string) {
    putText(id);
    try { return kernel().retired_fingerprint(id.length) }
    finally { eraseText(id.length) }
  }
  lookup(id: string, now: number) {
    const record = this.recent.get(id);
    if (record) return now - record.at < REPLAY_WINDOW_MS ? record : undefined;
    if (!this.spill?.size) return;
    const marker = this.spill.get(this.fingerprint(id));
    if (marker && Math.abs(marker) > now) return {done: marker > 0};
  }
  remember(id:string, at:number, done:boolean) {
    this.recent.delete(id);
    this.recent.set(id,{at,done});
    if (this.recent.size <= MAX_RETIRED_TASKS) return;
    const first = this.recent.keys().next().value!;
    const oldest = this.recent.get(first)!;
    this.recent.delete(first);
    const expires=oldest.at + REPLAY_WINDOW_MS;
    if (expires <= at) return;
    const table=this.spill ??= new Map();
    const compact = this.fingerprint(first);
    table.delete(compact);
    table.set(compact, oldest.done ? expires : -expires);
    if (table.size > 8192) table.delete(table.keys().next().value!);
  }
  sweep(now: number) {
    for (const [key,record] of this.recent) {
      if (now - record.at < REPLAY_WINDOW_MS) break;
      this.recent.delete(key);
    }
    if (this.spill) {
      for (const [key,expires] of this.spill) {
        if (Math.abs(expires)>now) break;
        this.spill.delete(key);
      }
      if (!this.spill.size) this.spill=undefined;
    }
  }
  clear() { this.recent.clear(); this.spill=undefined }
}

export interface SessionStoreCallbacks {
  getSettings: () => ConstellationSettings;
  saveSettings: () => Promise<void>;
  isTestLoopRunning: () => boolean;
  isFrozen: () => boolean;
  onSessionEvent: (
    session: BotSession,
    normalized: NormalizedEvent,
    fromReplay: boolean
  ) => void;
  onHandoff: (
    fromBotId: string,
    toBotId: string,
    color: string,
    rgb: string,
    isTest: boolean
  ) => void;
  onStateChanged: () => void;
}

export class SessionStore {
  private app: App;
  private cb: SessionStoreCallbacks;

  // Strict dual-bucket isolation
  private realSessions = new Map<string, BotSession>();
  private testSessions = new Map<string, BotSession>();
  private realTrail: ActivityRecord[] = [];
  private testTrail: ActivityRecord[] = [];

  // Only populated by real (non-test) events
  private recentEventPaths = new Map<string, number>();

  // Implicit Read A -> Write B co-occurrence tracker
  private recentReadsByBot = new Map<string, { path: string; ts: number; taskId?: string }[]>();
  private realMissingLinks = new Map<string, MissingLinkCandidate>();
  private testMissingLinks = new Map<string, MissingLinkCandidate>();

  private replayBuffer: ActivityRecord[] = [];
  private demoReplay: ActivityRecord[] = [];
  private replaySlots?: { real: Map<string, BotSession>; test: Map<string, BotSession> };
  private nodeTouchHistory = new Map<string, NodeTouchEntry[]>();
  private demoTouches = new Map<string, NodeTouchEntry[]>();
  private pathIndex?: { revision: number; entries: Map<string, { file: TFile; path: string } | null> };

  private touches(test = this.cb.isTestLoopRunning()) {
    return test ? this.demoTouches : this.nodeTouchHistory;
  }
  // Keep task identities, not packets. Progress bursts do not evict terminal markers.
  private retired = [new RetirementWindow(), new RetirementWindow()];
  private playback?: {
    times: number[]; cursor: number; start: number; pausedAt?: number; timer?: number;
    frame: (i: number, silent: boolean, seekEnd?: number) => void; reset?: () => void;
  };
  private heatSaveTimer: number | null = null;
  private nextHeatSweep = 0;
  // Hover and solo may request different actors on every animation frame.
  // Keep only their short display lists, never the per-node event arrays.
  private recentNodes = new Map<string, {revision: number; paths: string[]}>();

  constructor(app: App, cb: SessionStoreCallbacks) {
    this.app = app;
    this.cb = cb;
  }

  public isReplaying(): boolean {
    return !!this.playback;
  }

  public getReplayProgress(): number {
    const p = this.playback;
    if (!p) return 0;
    const duration = p.times[p.times.length - 1];
    return duration ? kernel().interpolate(0, 1, (p.pausedAt ?? Date.now()) - p.start, duration) : 1;
  }

  public getNodeTouchHistory(nodePath: string): NodeTouchEntry[] {
    const clean = normalizePathSlash(this.resolveVaultPath(nodePath));
    const history = this.touches();
    return history.get(clean) || history.get(normalizePathSlash(nodePath)) || [];
  }

  public getNodeTotalTouchCount(nodePath: string): number {
    const clean = normalizePathSlash(this.resolveVaultPath(nodePath));
    const hist = this.getNodeTouchHistory(clean);
    if (this.cb.isTestLoopRunning()) return hist.length;
    const heat = this.cb.getSettings().nodeHeat7d?.[clean];
    const heatCount = heat ? (heat.r || 0) + (heat.w || 0) : 0;
    return Math.max(hist.length, heatCount);
  }

  public getBotsForNode(nodePath: string): string[] {
    const clean = normalizePathSlash(this.resolveVaultPath(nodePath));
    const cleanLower = clean.toLowerCase();
    const out = new Set<string>();
    for (const entry of this.getNodeTouchHistory(clean)) {
      if (entry.botId && entry.botId !== "local-edit") out.add(entry.botId);
    }
    for (const sess of this.getActiveSessions().values()) {
      const targets = [
        sess.outputPath,
        sess.inputPath,
        ...(sess.readTargets || []),
        ...(sess.writeTargets || []),
        ...(sess.targetQueries || []),
      ];
      for (const t of targets) {
        if (!t) continue;
        if (normalizePathSlash(this.resolveVaultPath(t)).toLowerCase() === cleanLower) {
          if (sess.bot.id && sess.bot.id !== "local-edit") out.add(sess.bot.id);
          break;
        }
      }
    }
    return Array.from(out);
  }

  public getRecentNodesForBot(botId: string, limit = 8): string[] {
    const revision = scanState(this.app).revision;
    const key = (this.cb.isTestLoopRunning() ? "test:" : "live:") + botId;
    const cacheable = limit >= 0 && limit <= 24;
    const old = this.recentNodes.get(key);
    if (cacheable && old?.revision === revision) return old.paths.slice(0, limit);
    const seen = new Map<string, number>();
    for (const [nodePath, entries] of this.touches()) {
      for (const e of entries) {
        if (e.botId === botId) {
          const prev = seen.get(nodePath) || 0;
          if (e.ts > prev) seen.set(nodePath, e.ts);
          break;
        }
      }
    }
    for (const rec of this.getActivityTrail()) {
      if (rec.botId === botId && rec.notePath) {
        const clean = normalizePathSlash(this.resolveVaultPath(rec.notePath));
        const prev = seen.get(clean) || 0;
        if (rec.ts > prev) seen.set(clean, rec.ts);
      }
    }
    // Stable ties follow the original order of the history map.
    const rows = ranked([...seen.keys()], () => "", p => seen.get(p)!, undefined, false, cacheable ? 24 : seen.size);
    if (cacheable) {
      this.recentNodes.set(key, {revision, paths:rows});
      if (this.recentNodes.size > 4) this.recentNodes.delete(this.recentNodes.keys().next().value!);
    }
    return rows.slice(0, limit);
  }

  public handleNoteDeleted(rawPath: string): void {
    const clean = normalizePathSlash(rawPath);
    if (!clean) return;
    const lower = clean.toLowerCase();
    this.pathIndex = undefined;
    this.updateSessionPaths(lower, "");
    this.recentNodes.clear();
    for (const source of [this.testMissingLinks, this.realMissingLinks]) {
      for (const [id,c] of source) {
        if (c.fromPath.toLowerCase() === lower || c.toPath.toLowerCase() === lower) source.delete(id);
      }
    }
    for (const history of [this.nodeTouchHistory, this.demoTouches]) {
      for (const key of history.keys()) if (key.toLowerCase() === lower) history.delete(key);
    }
    this.recentEventPaths.delete(lower);
    const heatMap = this.cb.getSettings().nodeHeat7d;
    if (heatMap && heatMap[clean]) {
      delete heatMap[clean];
    }
    for (const [botId, arr] of this.recentReadsByBot) {
      const next = arr.filter((item) => normalizePathSlash(item.path).toLowerCase() !== lower);
      if (next.length !== arr.length) this.recentReadsByBot.set(botId, next);
    }
    const keep = (r: ActivityRecord) => !r.notePath || normalizePathSlash(r.notePath).toLowerCase() !== lower;
    this.realTrail = this.realTrail.filter(keep);
    this.testTrail = this.testTrail.filter(keep);
  }

  public handleNoteRenamed(oldRawPath: string, newRawPath: string): void {
    const oldClean = normalizePathSlash(oldRawPath);
    const newClean = normalizePathSlash(newRawPath);
    if (!oldClean || !newClean || oldClean === newClean) return;
    const oldLower = oldClean.toLowerCase();

    this.recentNodes.clear();
    // Migrate touch history
    this.pathIndex = undefined;
    for (const history of [this.nodeTouchHistory, this.demoTouches]) {
      const oldHist = history.get(oldClean);
      if (!oldHist) continue;
      const merged = [...(history.get(newClean) || []), ...oldHist]
        .sort((a, b) => b.ts - a.ts)
        .slice(0, MAX_NODE_TOUCH_HISTORY);
      history.set(newClean, merged);
      history.delete(oldClean);
    }

    // Migrate 7-day heat
    const heatMap = this.cb.getSettings().nodeHeat7d;
    if (heatMap && heatMap[oldClean]) {
      const oldH = heatMap[oldClean];
      const curH = heatMap[newClean];
      heatMap[newClean] = curH
        ? {
            r: (curH.r || 0) + (oldH.r || 0),
            w: (curH.w || 0) + (oldH.w || 0),
            ts: Math.max(curH.ts || 0, oldH.ts || 0),
          }
        : oldH;
      delete heatMap[oldClean];
    }

    // Migrate recentEventPaths
    const evTs = this.recentEventPaths.get(oldLower);
    if (evTs !== undefined) {
      this.recentEventPaths.delete(oldLower);
      this.recentEventPaths.set(newClean.toLowerCase(), evTs);
    }

    // Migrate recentReadsByBot
    for (const arr of this.recentReadsByBot.values()) {
      for (const item of arr) {
        if (normalizePathSlash(item.path).toLowerCase() === oldLower) {
          item.path = newClean;
        }
      }
    }

    // Migrate trail & active session references
    for (const rec of [...this.realTrail, ...this.testTrail]) {
      if (rec.notePath && normalizePathSlash(rec.notePath).toLowerCase() === oldLower) {
        rec.notePath = newClean;
      }
    }
    this.updateSessionPaths(oldLower, newClean);
  }

  // Remove references on deletion too. A later file at the same path
  // must not silently inherit a running or visually retained task.
  private updateSessionPaths(oldLower: string, replacement: string): void {
    const update = (path: string) => normalizePathSlash(path).toLowerCase() === oldLower ? replacement : path;
    for (const bucket of [this.realSessions, this.testSessions, this.replaySlots?.real, this.replaySlots?.test]) {
      if (!bucket) continue;
      for (const sess of bucket.values()) {
        sess.outputPath = update(sess.outputPath);
        sess.inputPath = update(sess.inputPath);
        sess.readTargets = sess.readTargets.map(update).filter(Boolean);
        sess.writeTargets = sess.writeTargets.map(update).filter(Boolean);
        sess.targetQueries = sess.targetQueries.map(update).filter(Boolean);
        sess.contextPaths = sess.contextPaths?.map(update).filter(Boolean);
      }
    }
  }

  private recordNodeTouch(
    rawPath: string,
    bot: AgentProfile,
    action: "read" | "write" | "think" | "error",
    processLabel: string,
    ts: number,
    test: boolean
  ): void {
    const clean = normalizePathSlash(rawPath);
    if (!clean) return;
    const history = this.touches(test);
    let arr = history.get(clean);
    if (!arr) {
      arr = [];
      history.set(clean, arr);
    }
    arr.unshift({
      botId: bot.id,
      botName: bot.name,
      botColor: bot.color,
      action,
      processLabel,
      ts,
    });
    if (arr.length > MAX_NODE_TOUCH_HISTORY) {
      arr.length = MAX_NODE_TOUCH_HISTORY;
    }
  }

  public getActiveSessions(): Map<string, BotSession> {
    if (this.replaySlots) return this.cb.isTestLoopRunning() ? this.replaySlots.test : this.replaySlots.real;
    return this.cb.isTestLoopRunning() ? this.testSessions : this.realSessions;
  }

  public beginReplaySlots(): void {
    this.replaySlots = { real: new Map(), test: new Map() };
  }

  public endReplaySlots(): void {
    this.replaySlots = undefined;
  }

  public getRealSessions(): Map<string, BotSession> {
    return this.realSessions;
  }

  public getTestSessions(): Map<string, BotSession> {
    return this.testSessions;
  }

  public getActivityTrail(): ActivityRecord[] {
    return this.cb.isTestLoopRunning() ? this.testTrail : this.realTrail;
  }

  private offlineIds = new Set<string>();
  public getOfflineBotIds(): Set<string> {
    return this.offlineIds;
  }

  public getRealTrail(): ActivityRecord[] {
    return this.realTrail;
  }

  public getMissingLinkCandidates(): MissingLinkCandidate[] {
    const out: MissingLinkCandidate[] = [];
    if (this.cb.isTestLoopRunning()) {
      for (const c of this.testMissingLinks.values()) {
        if (!c.dismissed && !this.hasExistingLink(c.fromPath, c.toPath)) {
          out.push(c);
        }
      }
    }
    for (const c of this.realMissingLinks.values()) {
      if (!c.dismissed && c.count >= 2 && !this.hasExistingLink(c.fromPath, c.toPath)) {
        out.push(c);
      }
    }
    return out;
  }

  public dismissMissingLink(key: string): void {
    const r = this.realMissingLinks.get(key);
    if (r) r.dismissed = true;
    const t = this.testMissingLinks.get(key);
    if (t) t.dismissed = true;
    this.cb.onStateChanged();
  }

  public async appendMissingLink(fromPath: string, toPath: string): Promise<boolean> {
    const key = `${fromPath}->${toPath}`;
    if (this.cb.isTestLoopRunning() || this.testMissingLinks.has(key)) {
      this.dismissMissingLink(key);
      return false;
    }
    if (this.isProtectedPath([fromPath, toPath])) {
      new Notice(getStrings(this.cb.getSettings().language).procProtected);
      return false;
    }
    const file = this.app.vault.getAbstractFileByPath(fromPath);
    if (!(file instanceof TFile)) return false;
    const targetName = basenameOf(toPath);
    const linkText = `[[${targetName}]]`;
    try {
      await this.app.vault.process(file, (data) => {
        if (data.includes(linkText)) return data;
        const sep = data.endsWith("\n") ? "" : "\n";
        return `${data}${sep}\n- Related: ${linkText}\n`;
      });
      const key = `${fromPath}->${toPath}`;
      this.dismissMissingLink(key);
      const s = getStrings(this.cb.getSettings().language);
      new Notice(s.noticeLinkAdded(basenameOf(fromPath), targetName));
      return true;
    } catch {
      return false;
    }
  }

  public wasRecentlyReportedViaEvent(path: string, withinMs = 3000): boolean {
    const clean = normalizePathSlash(path).toLowerCase();
    const ts = this.recentEventPaths.get(clean);
    if (!ts) return false;
    return Date.now() - ts <= withinMs;
  }

  public resolvePathsViaMetadataCache(recordId?: string, aliases?: string[]): string[] {
    const hits: string[] = [];
    if (!recordId && (!aliases || aliases.length === 0)) return hits;
    const targetId = (recordId || "").trim().toLowerCase();
    const aliasSet = new Set(
      (aliases || []).map((a) => a.trim().toLowerCase()).filter(Boolean)
    );
    const files = this.app.vault.getMarkdownFiles();
    for (const f of files) {
      const fm = this.app.metadataCache.getFileCache(f)?.frontmatter as
        | Record<string, unknown>
        | undefined;
      if (!fm) continue;
      if (targetId) {
        const rec = String(fm["record_id"] || fm["project_id"] || "").trim().toLowerCase();
        if (rec && rec === targetId) {
          hits.push(f.path);
          continue;
        }
      }
      if (aliasSet.size > 0 && fm["aliases"]) {
        const fmAliases = Array.isArray(fm["aliases"]) ? fm["aliases"] : [fm["aliases"]];
        for (const a of fmAliases) {
          if (aliasSet.has(String(a || "").trim().toLowerCase())) {
            hits.push(f.path);
            break;
          }
        }
      }
    }
    return hits;
  }

  public resolveVaultPath(raw: string): string {
    const clean = normalizePathSlash(raw);
    if (!clean) return "";
    const exact = this.app.vault.getAbstractFileByPath(clean);
    if (exact instanceof TFile) return exact.path;
    const withMd = clean.endsWith(".md") ? clean : `${clean}.md`;
    const exactMd = this.app.vault.getAbstractFileByPath(withMd);
    if (exactMd instanceof TFile) return exactMd.path;
    // Only index fallback lookups. Never pick a first basename match, or
    // silently bind a cached filename to a different TFile after replacement.
    const revision = scanState(this.app).revision;
    if (this.pathIndex?.revision !== revision) {
      const entries = new Map<string, { file: TFile; path: string } | null>();
      for (const file of this.app.vault.getMarkdownFiles()) {
        const entry = { file, path: file.path };
        const base = file.basename.toLowerCase();
        entries.set(base, entries.has(base) ? null : entry);
        if (file.path.includes("/")) {
          const path = file.path.toLowerCase();
          entries.set(path, entries.has(path) ? null : entry);
        }
      }
      this.pathIndex = { revision, entries };
    }
    const key = clean.includes("/") ? withMd.toLowerCase() : basenameOf(clean).toLowerCase();
    const hit = this.pathIndex.entries.get(key);
    if (!hit) return clean;
    if (hit.file.path !== hit.path || this.app.vault.getAbstractFileByPath(hit.path) !== hit.file) {
      this.pathIndex = undefined;
      return clean;
    }
    return hit.path;
  }

  public hasExistingLink(fromPath: string, toPath: string): boolean {
    const resolved = this.app.metadataCache.resolvedLinks;
    if (!resolved) return false;
    const fromLinks = resolved[fromPath];
    if (fromLinks && fromLinks[toPath] && fromLinks[toPath] > 0) return true;
    const toLinks = resolved[toPath];
    if (toLinks && toLinks[fromPath] && toLinks[fromPath] > 0) return true;
    return false;
  }

  public getOneHopNeighbors(nodePath: string): string[] {
    const resolved = this.app.metadataCache.resolvedLinks?.[nodePath];
    if (!resolved) return [];
    return Object.keys(resolved)
      .filter((k) => resolved[k] > 0)
      .slice(0, 6);
  }

  public async syncAgents(incoming: AgentProfile[], replace: boolean): Promise<void> {
    const settings = this.cb.getSettings();
    if (replace) {
      settings.agents = incoming;
    } else {
      const existingMap = new Map(settings.agents.map((a) => [a.id.toLowerCase(), a]));
      for (const item of incoming) {
        const key = item.id.toLowerCase();
        const prev = existingMap.get(key);
        if (prev) {
          prev.name = item.name || prev.name;
          prev.duty = item.duty || prev.duty;
          if (item.avatarUrl) prev.avatarUrl = item.avatarUrl;
          if (item.color) {
            prev.color = item.color;
            prev.accentRgb = item.accentRgb || hexToRgbString(item.color);
          }
          if (item.aliases) prev.aliases = item.aliases;
        } else {
          settings.agents.push(item);
          existingMap.set(key, item);
        }
      }
    }
    await this.cb.saveSettings();
    this.cb.onStateChanged();
  }

  public resolveOrRegisterAgent(norm: NormalizedEvent, persist = true): AgentProfile {
    if (norm.isLocalEdit || norm.botId === "local-edit") {
      const color = norm.color || "#64748b";
      return {
        id: "local-edit",
        name: norm.botName || getStrings(this.cb.getSettings().language).localEditName,
        duty: norm.duty || getStrings(this.cb.getSettings().language).localEditDuty,
        avatarUrl: "",
        color,
        accentRgb: hexToRgbString(color),
      };
    }

    const settings = this.cb.getSettings();
    const rawId = norm.botId;
    const rawLower = rawId.toLowerCase();
    const found = settings.agents.find(
      (a) =>
        a.id.toLowerCase() === rawLower ||
        a.name.toLowerCase() === rawLower ||
        (Array.isArray(a.aliases) && a.aliases.some((al) => al.toLowerCase() === rawLower))
    );

    if (found) {
      let dirty = false;
      if (!persist || norm.isTest) return found;
      if (norm.avatarUrl && norm.avatarUrl !== found.avatarUrl) {
        found.avatarUrl = norm.avatarUrl;
        dirty = true;
      }
      if (norm.botName && found.name === found.id) {
        found.name = norm.botName;
        dirty = true;
      }
      if (dirty) {
        void this.cb.saveSettings();
      }
      return found;
    }

    const pal = pickPaletteColor(settings.agents.length);
    const color =
      typeof norm.color === "string" && norm.color.trim().startsWith("#")
        ? norm.color.trim()
        : pal.color;
    const created: AgentProfile = {
      id: rawId,
      name: (norm.botName || rawId).trim(),
      duty: (norm.duty || "").trim(),
      avatarUrl: norm.avatarUrl || "",
      color,
      accentRgb: hexToRgbString(color),
    };
    if (!persist || norm.isTest || rawLower === "codex" || norm.state === "idle") return created;
    settings.agents.push(created);
    void this.cb.saveSettings();
    return created;
  }

  public isProtectedPath(paths: string[]): boolean {
    const prefixes = (this.cb.getSettings().protectedPaths || [])
      .map((p) => normalizePathSlash(p).toLowerCase())
      .filter(Boolean);
    if (prefixes.length === 0 || paths.length === 0) return false;

    for (const p of paths) {
      const clean = normalizePathSlash(p).toLowerCase();
      if (!clean) continue;
      for (const pref of prefixes) {
        if (clean === pref || clean.startsWith(`${pref}/`)) {
          return true;
        }
      }
    }
    return false;
  }

  /** True only when downstream live effects belong to this event. */
  public handleEvent(raw: ConstellationEvent, fromReplay = false, silent = false, norm = normalizeEvent(raw)): boolean {
    if (!norm.botId) return false;

    // Never auto-stop continuous demo loop on local telemetry or background real events;
    // dual-bucket isolation keeps realSessions updated quietly until the user clicks Stop Demo.

    // Resolve aliases before filtering. A discarded packet must not update the roster.
    let bot = this.resolveOrRegisterAgent(norm, false);
    const now = Date.now();
    const replay = fromReplay && this.replaySlots;
    const bucket = replay ? (norm.isTest ? replay.test : replay.real) : (norm.isTest ? this.testSessions : this.realSessions);
    const trail = norm.isTest ? this.testTrail : this.realTrail;
    const current = bucket.get(bot.id);
    const explicitlySameTask = typeof norm.taskId === "string" && !!norm.taskId.trim() && norm.taskId === current?.taskId;
    const previous = !fromReplay && norm.taskId ? trail.find(r => r.botId === bot.id &&
      r.taskId === norm.taskId && now - r.ts < REPLAY_WINDOW_MS) : undefined;
    const retired = this.retired[norm.isTest ? 1 : 0];
    const identity = (id: string) => JSON.stringify([bot.id, id]);
    const retire = (id:string,done:boolean) => retired.remember(identity(id),now,done);
    const record = !fromReplay && norm.taskId ? retired.lookup(identity(norm.taskId),now) : undefined;
    const emitted = typeof raw.timestamp === "string" ? Date.parse(raw.timestamp) : NaN;
    const offline = isOfflineEvent(raw);
    const sequenceTime = norm.startedAt ?? (norm.taskId && norm.phase==="start" && Number.isFinite(emitted) ? emitted : undefined);
    const packetTime = offline && Number.isFinite(emitted) ? Math.max(emitted, sequenceTime ?? emitted) : sequenceTime;
    const action = kernel().bot_action(+!!norm.taskId, +!!current?.taskId, +(!!current?.taskId && current.taskId === norm.taskId),
      +(norm.state === "idle"), +(norm.phase === "start"), +(!!current && packetTime !== undefined && packetTime < current.startedAt),
      +!!previous, +(previous?.state === "idle"), +!!record,
      +!!record?.done, +fromReplay, +offline);
    if (!action) return false;
    if (action === 3) {
      // Group legacy progress in the current timeline, but preserve the
      // original packet so replay cannot mistake it for an addressed update.
      norm.taskId = current?.taskId;
    }
    if (action === 4 || action === 5) {
      if (norm.taskId && !fromReplay) {
        retire(norm.taskId, true);
        const notePath = norm.outputPath || norm.inputPath || previous?.notePath || "";
        const record: ActivityRecord = {
          id: now + "-" + norm.taskId, ts: now, botId: bot.id, botName: bot.name,
          botColor: bot.color, botRgb: bot.accentRgb, state: "idle",
          direction: previous ? previous.direction : "read", isError: norm.isError, isProtectedAlert: false,
          isTest: norm.isTest, notePath, noteLabel: textPrefix(norm.workSummary, 160) || norm.statusText ||
            (notePath ? basenameOf(notePath) : norm.taskId), taskId: norm.taskId, event: raw,
        };
        this.recordActivity(record, trail);
      }
      if (action === 4) bucket.delete(bot.id);
      if (!silent && action === 4) this.cb.onStateChanged();
      return action === 4;
    }
    if (action === 2 && current?.taskId) retire(current.taskId, false);
    if (!fromReplay) bot = this.resolveOrRegisterAgent(norm);

    if (!norm.isTest && !fromReplay) {
      if (offline) {
        this.offlineIds.add(bot.id);
        bucket.delete(bot.id);
        this.cb.onStateChanged();
        return true;
      }
      this.offlineIds.delete(bot.id);
    }

    const metaPaths = norm.state==="unknown" ? [] : this.resolvePathsViaMetadataCache(norm.recordId, norm.aliases);
    for (const mp of metaPaths) {
      if (!norm.targetQueries.includes(mp)) norm.targetQueries.push(mp);
      if (norm.isWriteAction) {
        if (!norm.writeTargets.includes(mp)) norm.writeTargets.push(mp);
      } else {
        if (!norm.readTargets.includes(mp)) norm.readTargets.push(mp);
      }
    }

    // Resolve each distinct reference once per packet. Direction, heat,
    // co-occurrence and rendering must all use the same canonical filename.
    const paths = new Map<string, string>();
    const resolve = (p: string) => {
      if (!paths.has(p)) paths.set(p, this.resolveVaultPath(p));
      return paths.get(p)!;
    };
    const resolvedReads = [...new Set(norm.readTargets.map(resolve).filter(Boolean))];
    const resolvedWrites = [...new Set(norm.writeTargets.map(resolve).filter(Boolean))];
    const isProtectedAlert = norm.isWriteAction && this.isProtectedPath(resolvedWrites);

    if (!norm.isTest && !fromReplay) {
      for (const t of resolvedWrites) {
        const clean = normalizePathSlash(t).toLowerCase();
        if (clean) this.recentEventPaths.set(clean, now);
      }
      for (const r of resolvedReads) {
        this.recordNodeHeat(r, "read", now);
      }
      for (const w of resolvedWrites) {
        this.recordNodeHeat(w, "write", now);
      }
    }

    if (!fromReplay) this.trackCoOccurrence(bot.id, norm, now, resolvedReads, resolvedWrites);

    const settings = this.cb.getSettings();
    const expiry = kernel().task_ttl(norm.ttlMs || 0, settings.liveTtlMs || 60000);
    const ttlMs = kernel().monitor_ttl(expiry, settings.stalledAfterSec ?? 90,
      +(!!norm.ttlMs || norm.isTest || norm.isLocalEdit || norm.state === "error" || norm.state === "waiting"));

    const prev = bucket.get(bot.id);
    const sameTask =
      prev &&
      (!norm.taskId || !prev.taskId || norm.taskId === prev.taskId) &&
      norm.phase !== "start";
    const startedAt = sequenceTime ?? (sameTask ? prev.startedAt : now);

    const str = getStrings(settings.language);
    const direction: BeamDirection = norm.direction === "write" ? "write" : "read";
    const processLabel =
      norm.processLabel ||
      (norm.state === "unknown" ? "—" : norm.state === "error" ? str.stateError : norm.state === "testing" ? str.stateTesting : isProtectedAlert
        ? str.procProtected
        : norm.state === "reading" || norm.state === "searching"
          ? str.procReading
          : norm.state === "reviewing"
            ? str.procReviewing
            : norm.state === "thinking"
              ? str.procThinking
              : norm.state === "coding"
                ? str.procCoding
                : norm.state === "waiting"
                  ? str.procWaiting
                  : str.procWriting);

    // Keep only this same task's visual context on a pathless progress
    // report. Never turn that context into a read, write, touch or heat event.
    const targetQueries = [...new Set(norm.targetQueries.map(resolve).filter(Boolean))];
    const targetsSpecified = targetQueries.length > 0 || raw.target_paths !== undefined ||
      raw.target_notes !== undefined || raw.context_paths !== undefined ||
      raw.input_path !== undefined || raw.output_path !== undefined || raw.source_note !== undefined ||
      raw.output_note !== undefined || raw.target_path !== undefined || !!norm.recordId || !!norm.aliases?.length;
    const declaredAction = raw.state || raw.activity || raw.status || raw.stage;
    const unknownAction = norm.state === "unknown" && !!declaredAction && declaredAction !== "unknown";
    const keepContext = current && kernel().beam_keep_context(+explicitlySameTask, current.expiresAt - now,
      +(norm.phase === "progress"), +targetsSpecified, +unknownAction);
    const contextPaths = keepContext
      ? [...new Set([...current.targetQueries, ...(current.contextPaths || [])])]
      : norm.state === "unknown" ? [] : [...new Set([
          ...(Array.isArray(raw.context_paths) ? raw.context_paths.map(p => resolve(String(p || ""))).filter(Boolean) : []),
          ...resolvedReads,
        ])];

    const session: BotSession = {
      bot,
      state: norm.state,
      direction,
      isError: norm.isError || isProtectedAlert,
      isProtectedAlert,
      isStalled: false,
      inputLabel: norm.inputLabel,
      inputPath: norm.inputPath,
      contextPaths,
      processLabel,
      outputLabel: norm.outputLabel,
      outputPath: norm.outputPath,
      statusText: norm.statusText || processLabel,
      workSummary: norm.workSummary || "",
      isTest: norm.isTest,
      taskId: norm.taskId,
      toolName: norm.toolName,
      readTargets: resolvedReads,
      writeTargets: resolvedWrites,
      targetQueries,
      recordId: norm.recordId,
      aliases: norm.aliases,
      startedAt,
      updatedAt: now,
      expiresAt: now + ttlMs,
    };

    bucket.set(bot.id, session);

    if (!fromReplay) {
      const notePath = norm.outputPath || norm.inputPath || norm.targetQueries[0] || "";
      const record: ActivityRecord = {
        id: `${now}-${Math.random().toString(36).slice(2, 7)}`,
        ts: now,
        botId: bot.id,
        botName: bot.name,
        botColor: bot.color,
        botRgb: bot.accentRgb,
        state: norm.state,
        direction,
        isError: session.isError,
        isProtectedAlert,
        isTest: norm.isTest,
        notePath,
        noteLabel: notePath ? basenameOf(notePath) : processLabel,
        taskId: norm.taskId,
        handoffFrom: norm.parentBotId,
        handoffTo: norm.handoffTo,
        event: raw,
      };
      this.recordActivity(record, trail);

      const touchAction: "read" | "write" | "think" | "error" =
        session.isError || session.isProtectedAlert || session.state === "error" || session.state === "waiting"
          ? "error"
          : session.state === "thinking" || session.state === "coding"
            ? "think"
            : direction === "write"
              ? "write"
              : "read";
      const touchedSet = new Set([...resolvedReads, ...resolvedWrites]);
      for (const tp of touchedSet) {
        if (tp) this.recordNodeTouch(tp, bot,
          touchAction==="write" && !resolvedWrites.includes(tp)?"read":touchAction, processLabel, now, norm.isTest);
      }
    }

    if (silent) return true;
    if (settings.enableHandoffArcs) {
      if (norm.handoffTo) {
        this.cb.onHandoff(bot.id, norm.handoffTo, bot.color, bot.accentRgb, norm.isTest);
      } else if (norm.parentBotId) {
        this.cb.onHandoff(norm.parentBotId, bot.id, bot.color, bot.accentRgb, norm.isTest);
      }
    }

    this.cb.onSessionEvent(session, norm, fromReplay);
    this.cb.onStateChanged();
    return true;
  }

  private recordActivity(record: ActivityRecord, trail: ActivityRecord[]): void {
    this.recentNodes.clear();
    trail.unshift(record);
    if (trail.length > MAX_TRAIL_ITEMS) trail.length = MAX_TRAIL_ITEMS;
    const buffer = record.isTest ? this.demoReplay : this.replayBuffer;
    buffer.push(record);
    const cutoff = record.ts - REPLAY_WINDOW_MS;
    while (buffer.length > MAX_REPLAY_BUFFER || (buffer[0]?.ts ?? Infinity) < cutoff) {
      buffer.shift();
    }
  }

  private trackCoOccurrence(botId: string, norm: NormalizedEvent, now: number, reads: string[], writes: string[]): void {
    const slot = (norm.isTest ? "test:" : "live:") + botId;
    const prior = this.recentReadsByBot.get(slot) || [];
    const v = floats(2 * prior.length);
    for (let i = 0; i < prior.length; i++) {
      v[i * 2] = prior[i].ts;
      v[i * 2 + 1] = +!!(prior[i].taskId && norm.taskId && prior[i].taskId !== norm.taskId);
    }
    const n = kernel().eligible_reads(prior.length, now, CO_OCCUR_WINDOW_MS);
    const keep: typeof prior = [], history: typeof prior = [];
    for (let i = 0; i < n; i++) {
      const item = prior[Math.abs(v[i]) - 1];
      keep.push(item);
      if (v[i] > 0) history.push(item);
    }
    for (const path of reads) {
      const item = { path, ts: now, taskId: norm.taskId };
      keep.push(item); history.push(item);
    }
    this.recentReadsByBot.set(slot, keep.slice(-12));

    if (writes.length === 0) return;

    const targetMap = norm.isTest ? this.testMissingLinks : this.realMissingLinks;
    for (const w of writes) {
      for (const item of history) {
        if (item.path === w) continue;
        if (this.hasExistingLink(item.path, w)) continue;
        const key = `${item.path}->${w}`;
        const prev = targetMap.get(key);
        if (prev) {
          if (norm.isTest) { targetMap.delete(key); targetMap.set(key, prev); }
          prev.count += 1;
          prev.lastTs = now;
        } else {
          targetMap.set(key, {
            key,
            fromPath: item.path,
            toPath: w,
            count: 1,
            lastTs: now,
            isTest: norm.isTest,
          });
          // Synthetic read/write pairs can otherwise fill a quadratic graph in a
          // continuous demo. Keep the newest display sample, never evict real work.
          if (norm.isTest && targetMap.size > MAX_REPLAY_BUFFER) {
            targetMap.delete(targetMap.keys().next().value!);
          }
        }
      }
    }
  }

  private recordNodeHeat(path: string, dir: BeamDirection, now: number): void {
    if (!path) return;
    const settings = this.cb.getSettings();
    if (!settings.nodeHeat7d) settings.nodeHeat7d = {};
    const map = settings.nodeHeat7d;
    const prev = map[path];
    if (prev && now - prev.ts <= SEVEN_DAYS_MS) {
      if (dir === "write") prev.w += 1;
      else prev.r += 1;
      prev.ts = now;
    } else {
      map[path] = { r: dir === "read" ? 1 : 0, w: dir === "write" ? 1 : 0, ts: now };
    }

    // Per-target updates are O(1). Expired heat is already excluded by
    // heat_scores at read time. Sweep storage at most once per minute.
    if (now >= this.nextHeatSweep || now < this.nextHeatSweep - 60000) {
      this.nextHeatSweep = now + 60000;
      const paths = Object.keys(map);
      const stamps = floats(paths.length);
      for (let i = 0; i < paths.length; i++) stamps[i] = map[paths[i]]?.ts ?? -Infinity;
      const kept = kernel().admitted(paths.length, now, SEVEN_DAYS_MS, 1);
      for (let i=0, j=0; i<paths.length; i++) {
        if (j < kept && stamps[j] === i) j++;
        else delete map[paths[i]];
      }
    }

    if (this.heatSaveTimer === null) {
      this.heatSaveTimer = window.setTimeout(() => {
        this.heatSaveTimer = null;
        void this.cb.saveSettings();
      }, 10000);
    }
  }

  public getNodeHeatMap(): Map<string, number> {
    const out = new Map<string, number>();
    const now = Date.now();
    const raw = this.cb.getSettings().nodeHeat7d || {};
    const rows = Object.entries(raw);
    const v = floats(rows.length * 3);
    for (let i = 0; i < rows.length; i++) {
      const t = rows[i][1]; v[3 * i] = t?.ts ?? -Infinity;
      v[3 * i + 1] = t?.r || 0; v[3 * i + 2] = t?.w || 0;
    }
    kernel().heat_scores(rows.length, now, SEVEN_DAYS_MS);
    for (let i = 0; i < rows.length; i++)if (v[i] > 0) out.set(rows[i][0], v[i]);
    return out;
  }

  public sweepExpiredSessions(): { expired: boolean; stalledChanged: boolean; hasActive: boolean } {
    const now = Date.now();
    for (const bucket of this.retired) bucket.sweep(now);
    const stalledSec = this.cb.getSettings().stalledAfterSec ?? 90;
    let expired = false;
    let stalledChanged = false;

    const sweepBucket = (bucket: Map<string, BotSession>) => {
      if (!bucket.size) return;
      const v = floats(bucket.size * 3);
      let i = 0;
      for (const s of bucket.values()) {
        v[i++] = s.expiresAt; v[i++] = s.updatedAt; v[i++] = +(s.isTest || s.state === "waiting" || s.state === "error");
      }
      kernel().stale_sessions(bucket.size, now, stalledSec);
      i = 0;
      for (const [id, s] of bucket) {
        const decision = v[i++];
        if (decision < 0) { bucket.delete(id); expired = true; }
        else if (!!decision !== s.isStalled) { s.isStalled = !!decision; stalledChanged = true; }
      }
    };

    if (!this.cb.isFrozen()) {
      sweepBucket(this.realSessions);
      sweepBucket(this.testSessions);
    }

    for (const [p, ts] of this.recentEventPaths) {
      if (now - ts > 15000) this.recentEventPaths.delete(p);
    }

    return {
      expired,
      stalledChanged,
      hasActive: this.getActiveSessions().size > 0,
    };
  }

  public getStalledCount(): number {
    let count = 0;
    for (const s of this.getActiveSessions().values()) {
      if (s.isStalled) count += 1;
    }
    return count;
  }

  public clearTestBucket(): void {
    this.recentNodes.clear();
    this.retired[1].clear();
    for (const slot of this.recentReadsByBot.keys()) if (slot.startsWith("test:")) this.recentReadsByBot.delete(slot);
    this.testSessions.clear();
    this.testTrail = [];
    this.demoReplay.length = 0;
    this.demoTouches.clear();
    this.testMissingLinks.clear();
    this.cb.onStateChanged();
  }

  public getReplayBufferSnapshot(filterTaskId?: string): ActivityRecord[] {
    const cutoff = Date.now() - REPLAY_WINDOW_MS;
    const buffer = this.cb.isTestLoopRunning() ? this.demoReplay : this.replayBuffer;
    let items = buffer.filter(
      (r) => r.ts >= cutoff && (!filterTaskId || r.taskId === filterTaskId)
    );
    if (items.length === 0) {
      items = this.getActivityTrail()
        .filter((r) => !filterTaskId || r.taskId === filterTaskId)
        .slice(0, 30)
        .reverse();
    }
    return items.slice(-MAX_REPLAY_BUFFER);
  }

  public isReplayPaused(): boolean {
    return this.playback?.pausedAt !== undefined;
  }

  public pauseReplay(pause: boolean): void {
    const p = this.playback;
    if (!p || pause === this.isReplayPaused()) return;
    if (pause) {
      if (p.timer !== undefined) window.clearTimeout(p.timer);
      p.pausedAt = Date.now();
    } else {
      p.start += Date.now() - p.pausedAt!;
      p.pausedAt = undefined;
      this.advanceReplay();
    }
    this.cb.onStateChanged();
  }

  public seekReplay(fraction: number): void {
    const p = this.playback;
    if (!p || !Number.isFinite(fraction)) return;
    if (p.timer !== undefined) window.clearTimeout(p.timer);
    const elapsed = kernel().interpolate(0, p.times[p.times.length - 1], fraction, 1);
    const now = Date.now();
    p.start = now - elapsed;
    if (p.pausedAt !== undefined) p.pausedAt = now;
    p.reset?.();
    this.beginReplaySlots();
    floats(p.times.length).set(p.times);
    p.cursor = kernel().due(p.times.length, 0, elapsed);
    for (let i = 0; i < p.cursor; i++) p.frame(i, i < p.cursor - 1, p.cursor);
    this.advanceReplay();
    this.cb.onStateChanged();
  }

  public stopReplay(): void {
    const p = this.playback;
    if (!p) return;
    this.playback = undefined;
    if (p.timer !== undefined) window.clearTimeout(p.timer);
    this.endReplaySlots();
    p.reset?.();
    this.cb.onStateChanged();
  }

  /** One clock for both the activity trail and the combined timeline, including the last-frame hold. */
  public playTimeline(items: readonly { ts: number }[], duration: number,
      frame: (index: number, silent: boolean, seekEnd?: number) => void, reset?: () => void): void {
    if (!items.length) return;
    this.stopReplay();
    const schedule = floats(items.length);
    for (let i = 0; i < items.length; i++)schedule[i] = items[i].ts;
    kernel().timeline(items.length, duration);
    const times = Array.from(schedule.subarray(0, items.length));
    this.beginReplaySlots();
    this.playback = { times, frame, reset, cursor: 0, start: Date.now() };
    this.cb.onStateChanged();
    this.advanceReplay();
  }

  private advanceReplay(): void {
    const p = this.playback;
    if (!p || p.pausedAt !== undefined) return;
    const elapsed = Date.now() - p.start;
    floats(p.times.length).set(p.times);
    const end = kernel().due(p.times.length, p.cursor, elapsed);
    while (p.cursor < end) {
      p.frame(p.cursor++, false);
      if (this.playback !== p || p.pausedAt !== undefined) return;
    }
    const next = p.times[p.cursor] ?? p.times[p.times.length - 1] + 900;
    if (elapsed >= next) this.stopReplay();
    else p.timer = window.setTimeout(() => this.advanceReplay(), next - elapsed);
  }

  public replayRecentActivity(filterTaskId?: string): void {
    if (this.playback) return this.stopReplay();
    const str = getStrings(this.cb.getSettings().language);
    const items = this.getReplayBufferSnapshot(filterTaskId);
    if (!items.length) {
      new Notice(str.noticeNoReplayHistory);
      return;
    }
    new Notice(str.noticeReplayStarted(items.length));
    this.playTimeline(items, Math.min(10000, Math.max(2400, items.length * 420)), (idx, silent) => {
      const rec = items[idx];
      this.handleEvent({ ...rec.event, is_test: rec.isTest, ttl_ms: 3600 }, true, silent);
    });
  }
  public destroy(): void {
    this.stopReplay();
    for (const bucket of this.retired) bucket.clear();
    this.recentReadsByBot.clear();
    this.recentNodes.clear();
    this.recentEventPaths.clear();
    this.realMissingLinks.clear();
    this.testMissingLinks.clear();
    this.realTrail.length = this.testTrail.length = 0;
    this.replayBuffer.length = this.demoReplay.length = 0;
    this.offlineIds.clear();
    if (this.heatSaveTimer !== null) {
      window.clearTimeout(this.heatSaveTimer);
      this.heatSaveTimer = null;
    }
    this.realSessions.clear();
    this.testSessions.clear();
    this.nodeTouchHistory.clear();
    this.demoTouches.clear();
    this.pathIndex = undefined;
  }
}

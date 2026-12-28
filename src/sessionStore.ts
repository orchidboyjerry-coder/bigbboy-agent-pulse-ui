import { isOfflineEvent } from "./v25Model";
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
const MAX_NODE_TOUCH_HISTORY = 30;
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const CO_OCCUR_WINDOW_MS = 5 * 60 * 1000;

export interface SessionStoreCallbacks {
  getSettings: () => ConstellationSettings;
  saveSettings: () => Promise<void>;
  isTestLoopRunning: () => boolean;
  onAutoStopTest: () => void;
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
  private nodeTouchHistory = new Map<string, NodeTouchEntry[]>();
  private replayTimers: number[] = [];
  private replaying = false;
  private replayProgress = 0;
  private heatSaveTimer: number | null = null;

  constructor(app: App, cb: SessionStoreCallbacks) {
    this.app = app;
    this.cb = cb;
  }

  public isReplaying(): boolean {
    return this.replaying;
  }

  public getReplayProgress(): number {
    return this.replaying ? this.replayProgress : 0;
  }

  public getNodeTouchHistory(nodePath: string): NodeTouchEntry[] {
    const clean = normalizePathSlash(this.resolveVaultPath(nodePath));
    return this.nodeTouchHistory.get(clean) || this.nodeTouchHistory.get(normalizePathSlash(nodePath)) || [];
  }

  public getNodeTotalTouchCount(nodePath: string): number {
    const clean = normalizePathSlash(this.resolveVaultPath(nodePath));
    const hist = this.getNodeTouchHistory(clean);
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
    const seen = new Map<string, number>();
    for (const [nodePath, entries] of this.nodeTouchHistory.entries()) {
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
    return Array.from(seen.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([p]) => p);
  }

  public handleNoteDeleted(rawPath: string): void {
    const clean = normalizePathSlash(rawPath);
    if (!clean) return;
    const lower = clean.toLowerCase();
    this.nodeTouchHistory.delete(clean);
    for (const key of Array.from(this.nodeTouchHistory.keys())) {
      if (key.toLowerCase() === lower) this.nodeTouchHistory.delete(key);
    }
    this.recentEventPaths.delete(lower);
    const heatMap = this.cb.getSettings().nodeHeat7d;
    if (heatMap && heatMap[clean]) {
      delete heatMap[clean];
    }
    for (const [botId, arr] of this.recentReadsByBot.entries()) {
      const next = arr.filter((item) => normalizePathSlash(item.path).toLowerCase() !== lower);
      if (next.length !== arr.length) this.recentReadsByBot.set(botId, next);
    }
    this.realTrail = this.realTrail.filter(
      (r) => !r.notePath || normalizePathSlash(r.notePath).toLowerCase() !== lower
    );
  }

  public handleNoteRenamed(oldRawPath: string, newRawPath: string): void {
    const oldClean = normalizePathSlash(oldRawPath);
    const newClean = normalizePathSlash(newRawPath);
    if (!oldClean || !newClean || oldClean === newClean) return;
    const oldLower = oldClean.toLowerCase();

    // Migrate touch history
    const oldHist = this.nodeTouchHistory.get(oldClean);
    if (oldHist) {
      const merged = [...(this.nodeTouchHistory.get(newClean) || []), ...oldHist]
        .sort((a, b) => b.ts - a.ts)
        .slice(0, MAX_NODE_TOUCH_HISTORY);
      this.nodeTouchHistory.set(newClean, merged);
      this.nodeTouchHistory.delete(oldClean);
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
      this.recentEventPaths.set(newClean.toLowerCase(), evTs);
      this.recentEventPaths.delete(oldLower);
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
    for (const rec of this.realTrail) {
      if (rec.notePath && normalizePathSlash(rec.notePath).toLowerCase() === oldLower) {
        rec.notePath = newClean;
      }
    }
    for (const sess of this.realSessions.values()) {
      if (sess.outputPath && normalizePathSlash(sess.outputPath).toLowerCase() === oldLower) sess.outputPath = newClean;
      if (sess.inputPath && normalizePathSlash(sess.inputPath).toLowerCase() === oldLower) sess.inputPath = newClean;
      sess.readTargets = sess.readTargets.map((p) => (normalizePathSlash(p).toLowerCase() === oldLower ? newClean : p));
      sess.writeTargets = sess.writeTargets.map((p) => (normalizePathSlash(p).toLowerCase() === oldLower ? newClean : p));
      sess.targetQueries = sess.targetQueries.map((p) => (normalizePathSlash(p).toLowerCase() === oldLower ? newClean : p));
    }
  }

  private recordNodeTouch(
    rawPath: string,
    bot: AgentProfile,
    action: "read" | "write" | "think" | "error",
    processLabel: string,
    ts: number
  ): void {
    const clean = normalizePathSlash(this.resolveVaultPath(rawPath));
    if (!clean) return;
    let arr = this.nodeTouchHistory.get(clean);
    if (!arr) {
      arr = [];
      this.nodeTouchHistory.set(clean, arr);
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
    return this.cb.isTestLoopRunning() ? this.testSessions : this.realSessions;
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
    const baseLower = basenameOf(clean).toLowerCase();
    const files = this.app.vault.getMarkdownFiles();
    const byBase = files.find((f) => f.basename.toLowerCase() === baseLower);
    return byBase ? byBase.path : clean;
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

  public resolveOrRegisterAgent(norm: NormalizedEvent): AgentProfile {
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

  public handleEvent(raw: ConstellationEvent, fromReplay = false): void {
    const norm = normalizeEvent(raw);
    if (!norm.botId) return;

    // Never auto-stop continuous demo loop on local telemetry or background real events;
    // dual-bucket isolation keeps realSessions updated quietly until the user clicks Stop Demo.

    const bot = this.resolveOrRegisterAgent(norm);
    const now = Date.now();
    const bucket = norm.isTest ? this.testSessions : this.realSessions;

    if (!norm.isTest && !fromReplay) {
      if (isOfflineEvent(raw)) {
        this.offlineIds.add(bot.id);
        bucket.delete(bot.id);
        this.cb.onStateChanged();
        return;
      }
      this.offlineIds.delete(bot.id);
    }
    if (norm.state === "idle") {
      bucket.delete(bot.id);
      this.cb.onStateChanged();
      return;
    }

    const metaPaths = this.resolvePathsViaMetadataCache(norm.recordId, norm.aliases);
    for (const mp of metaPaths) {
      if (!norm.targetQueries.includes(mp)) norm.targetQueries.push(mp);
      if (norm.isWriteAction) {
        if (!norm.writeTargets.includes(mp)) norm.writeTargets.push(mp);
      } else {
        if (!norm.readTargets.includes(mp)) norm.readTargets.push(mp);
      }
    }

    const resolvedWrites = norm.writeTargets.map((p) => this.resolveVaultPath(p));
    const isProtectedAlert = norm.isWriteAction && this.isProtectedPath(resolvedWrites);

    if (!norm.isTest && !fromReplay) {
      for (const t of [...norm.readTargets, ...norm.writeTargets, ...metaPaths]) {
        const clean = normalizePathSlash(this.resolveVaultPath(t)).toLowerCase();
        if (clean) this.recentEventPaths.set(clean, now);
      }
      for (const r of norm.readTargets) {
        this.recordNodeHeat(this.resolveVaultPath(r), "read", now);
      }
      for (const w of resolvedWrites) {
        this.recordNodeHeat(w, "write", now);
      }
    }

    this.trackCoOccurrence(bot.id, norm, now);

    const settings = this.cb.getSettings();
    const defaultTtl = Math.max(4000, settings.liveTtlMs || 60000);
    const ttlMs = Math.max(2500, Math.min(300000, norm.ttlMs || defaultTtl));

    const prev = bucket.get(bot.id);
    const sameTask =
      prev &&
      (!norm.taskId || !prev.taskId || norm.taskId === prev.taskId) &&
      norm.phase !== "start";
    const startedAt = norm.startedAt || (sameTask ? prev.startedAt : now);

    const str = getStrings(settings.language);
    const direction: BeamDirection = norm.direction === "write" ? "write" : "read";
    const processLabel =
      norm.processLabel ||
      (isProtectedAlert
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

    const session: BotSession = {
      bot,
      state: norm.state,
      direction,
      isError: norm.isError || isProtectedAlert,
      isProtectedAlert,
      isStalled: false,
      inputLabel: norm.inputLabel,
      inputPath: norm.inputPath,
      contextPaths: Array.from(new Set([
        ...((Array.isArray(raw.context_paths) ? raw.context_paths : []).map((p) => this.resolveVaultPath(String(p || ""))).filter(Boolean)),
        ...(norm.inputPath ? [norm.inputPath] : []),
        ...norm.readTargets,
      ])),
      processLabel,
      outputLabel: norm.outputLabel,
      outputPath: norm.outputPath,
      statusText: norm.statusText || processLabel,
      workSummary: norm.workSummary || "",
      isTest: norm.isTest,
      taskId: norm.taskId,
      toolName: norm.toolName,
      readTargets: norm.readTargets,
      writeTargets: norm.writeTargets,
      targetQueries: norm.targetQueries,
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
      const trail = norm.isTest ? this.testTrail : this.realTrail;
      trail.unshift(record);
      if (trail.length > MAX_TRAIL_ITEMS) trail.length = MAX_TRAIL_ITEMS;

      this.replayBuffer.push(record);
      const cutoff = now - REPLAY_WINDOW_MS;
      while (this.replayBuffer.length > MAX_REPLAY_BUFFER || (this.replayBuffer.length > 0 && this.replayBuffer[0].ts < cutoff)) {
        this.replayBuffer.shift();
      }

      const touchAction: "read" | "write" | "think" | "error" =
        session.isError || session.isProtectedAlert || session.state === "error" || session.state === "waiting"
          ? "error"
          : session.state === "thinking" || session.state === "coding"
            ? "think"
            : direction === "write"
              ? "write"
              : "read";
      const touchedSet = new Set<string>([
        ...norm.readTargets,
        ...resolvedWrites,
        ...(norm.outputPath ? [norm.outputPath] : []),
        ...(norm.inputPath ? [norm.inputPath] : []),
      ]);
      for (const tp of touchedSet) {
        if (tp) this.recordNodeTouch(tp, bot, touchAction, processLabel, now);
      }
    }

    if (settings.enableHandoffArcs) {
      if (norm.handoffTo) {
        this.cb.onHandoff(bot.id, norm.handoffTo, bot.color, bot.accentRgb, norm.isTest);
      } else if (norm.parentBotId) {
        this.cb.onHandoff(norm.parentBotId, bot.id, bot.color, bot.accentRgb, norm.isTest);
      }
    }

    this.cb.onSessionEvent(session, norm, fromReplay);
    this.cb.onStateChanged();
  }

  private trackCoOccurrence(botId: string, norm: NormalizedEvent, now: number): void {
    const reads = norm.readTargets.map((p) => this.resolveVaultPath(p)).filter(Boolean);
    const writes = norm.writeTargets.map((p) => this.resolveVaultPath(p)).filter(Boolean);

    const history = (this.recentReadsByBot.get(botId) || []).filter(
      (item) => now - item.ts <= CO_OCCUR_WINDOW_MS
    );

    for (const r of reads) {
      history.push({ path: r, ts: now, taskId: norm.taskId });
    }
    this.recentReadsByBot.set(botId, history.slice(-12));

    if (writes.length === 0) return;

    const targetMap = norm.isTest ? this.testMissingLinks : this.realMissingLinks;
    for (const w of writes) {
      for (const item of history) {
        if (item.path === w) continue;
        if (item.taskId && norm.taskId && item.taskId !== norm.taskId) continue;
        if (this.hasExistingLink(item.path, w)) continue;
        const key = `${item.path}->${w}`;
        const prev = targetMap.get(key);
        if (prev) {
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

    for (const [k, v] of Object.entries(map)) {
      if (!v || now - v.ts > SEVEN_DAYS_MS) {
        delete map[k];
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
    for (const [k, v] of Object.entries(raw)) {
      if (!v || now - v.ts > SEVEN_DAYS_MS) continue;
      const score = (v.r || 0) + (v.w || 0) * 1.6;
      if (score > 0) out.set(k, score);
    }
    return out;
  }

  public sweepExpiredSessions(): { expired: boolean; stalledChanged: boolean; hasActive: boolean } {
    const now = Date.now();
    const stalledMs = Math.max(15, this.cb.getSettings().stalledAfterSec ?? 90) * 1000;
    let expired = false;
    let stalledChanged = false;

    const sweepBucket = (bucket: Map<string, BotSession>) => {
      for (const [id, sess] of Array.from(bucket.entries())) {
        if (sess.expiresAt <= now) {
          bucket.delete(id);
          expired = true;
          continue;
        }
        const shouldStall =
          !sess.isTest &&
          sess.state !== "waiting" &&
          sess.state !== "error" &&
          now - sess.updatedAt >= stalledMs;
        if (shouldStall !== sess.isStalled) {
          sess.isStalled = shouldStall;
          stalledChanged = true;
        }
      }
    };

    if (!this.cb.isFrozen()) {
      sweepBucket(this.realSessions);
      sweepBucket(this.testSessions);
    }

    for (const [p, ts] of Array.from(this.recentEventPaths.entries())) {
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
    this.testSessions.clear();
    this.testTrail = [];
    this.testMissingLinks.clear();
    this.cb.onStateChanged();
  }

  public getReplayBufferSnapshot(filterTaskId?: string): ActivityRecord[] {
    const cutoff = Date.now() - REPLAY_WINDOW_MS;
    let items = this.replayBuffer.filter(
      (r) => r.ts >= cutoff && (!filterTaskId || r.taskId === filterTaskId)
    );
    if (items.length === 0) {
      items = [...this.realTrail, ...this.testTrail]
        .filter((r) => !filterTaskId || r.taskId === filterTaskId)
        .slice(0, 30)
        .reverse();
    }
    return items.slice(-MAX_REPLAY_BUFFER);
  }

  public stopReplay(): void {
    for (const id of this.replayTimers) window.clearTimeout(id);
    this.replayTimers = [];
    const wasReplaying = this.replaying;
    this.replaying = false;
    this.replayProgress = 0;
    if (wasReplaying) {
      this.cb.onStateChanged();
    }
  }

  public replayRecentActivity(filterTaskId?: string): void {
    const str = getStrings(this.cb.getSettings().language);
    if (this.replaying) {
      this.stopReplay();
      return;
    }
    if (this.cb.isTestLoopRunning()) {
      this.cb.onAutoStopTest();
    }

    const now = Date.now();
    const cutoff = now - REPLAY_WINDOW_MS;
    let items = this.replayBuffer.filter(
      (r) => r.ts >= cutoff && (!filterTaskId || r.taskId === filterTaskId)
    );

    if (items.length === 0) {
      items = [...this.realTrail, ...this.testTrail]
        .filter((r) => !filterTaskId || r.taskId === filterTaskId)
        .slice(0, 30)
        .reverse();
    }

    if (items.length === 0) {
      new Notice(str.noticeNoReplayHistory);
      return;
    }

    items = items.slice(-MAX_REPLAY_BUFFER);
    this.replaying = true;
    this.replayProgress = 0.02;
    this.cb.onStateChanged();
    new Notice(str.noticeReplayStarted(items.length));

    const totalMs = Math.min(10000, Math.max(2400, items.length * 420));
    const firstTs = items[0].ts;
    const spanTs = Math.max(1, items[items.length - 1].ts - firstTs);

    items.forEach((rec, idx) => {
      const delayMs =
        items.length === 1
          ? 0
          : spanTs > 500
            ? Math.round(((rec.ts - firstTs) / spanTs) * totalMs)
            : Math.round((idx / (items.length - 1)) * totalMs);

      const timerId = window.setTimeout(() => {
        if (this.cb.isFrozen() || !this.replaying) return;
        this.replayProgress = Math.min(1, (idx + 1) / items.length);
        this.handleEvent({ ...rec.event, is_test: false, ttl_ms: 3600 }, true);
        if (idx === items.length - 1) {
          const endTimer = window.setTimeout(() => {
            this.replaying = false;
            this.replayProgress = 0;
            this.cb.onStateChanged();
          }, 900);
          this.replayTimers.push(endTimer);
        }
      }, delayMs);
      this.replayTimers.push(timerId);
    });
  }

  public destroy(): void {
    this.stopReplay();
    if (this.heatSaveTimer !== null) {
      window.clearTimeout(this.heatSaveTimer);
      this.heatSaveTimer = null;
    }
    this.realSessions.clear();
    this.testSessions.clear();
  }
}

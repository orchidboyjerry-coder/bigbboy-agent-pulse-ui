import { kernel, lineWindow } from "./pulseKernel";
/**
 * Phase 1 — Unified local coding-agent watcher (read-only).
 *
 * Codex uses its dedicated CodexSessionWatcher for thread and turn ownership; this module
 * receives Codex activity from that watcher without scanning its logs a second time and adds
 * toggleable tail watchers for Claude Code, Cursor Agent, Windsurf, Aider, Gemini CLI,
 * OpenCode and GitHub Copilot CLI. Missing directories are silently ignored.
 */
import type * as FsNS from "node:fs";
import type * as OsNS from "node:os";
import type * as PathNS from "node:path";

// Node builtins are loaded lazily through the host require so browser-targeted test bundles
// (which cannot resolve "node:*") never see a static Node import. Obsidian desktop always has require.
type NodeRequire = (id: string) => unknown;
function nodeRequire(): NodeRequire | null {
  const g = globalThis as unknown as {
    require?: NodeRequire;
    process?: { getBuiltinModule?: (id: string) => unknown };
  };
  if (typeof g.require === "function") return g.require;
  const gbm = g.process?.getBuiltinModule;
  if (typeof gbm === "function") return (id: string) => gbm.call(g.process, id);
  return typeof require === "function" ? (require as unknown as NodeRequire) : null;
}
let fsCache: typeof FsNS | null = null;
let osCache: typeof OsNS | null = null;
let pathCache: typeof PathNS | null = null;
function fsMod(): typeof FsNS {
  if (!fsCache) { const r = nodeRequire(); if (!r) throw new Error("fs unavailable"); fsCache = r("fs") as typeof FsNS; }
  return fsCache;
}
function osMod(): typeof OsNS {
  if (!osCache) { const r = nodeRequire(); if (!r) throw new Error("os unavailable"); osCache = r("os") as typeof OsNS; }
  return osCache;
}
function pathMod(): typeof PathNS {
  if (!pathCache) { const r = nodeRequire(); if (!r) throw new Error("path unavailable"); pathCache = r("path") as typeof PathNS; }
  return pathCache;
}
const fs = {
  promises: {
    readdir: (...a: [string, { withFileTypes: true }]) => (fsMod().promises.readdir as (...x: unknown[]) => Promise<Array<{ name: string; isDirectory(): boolean; isFile(): boolean }>>)(...a),
    stat: (...a: Parameters<typeof FsNS.promises.stat>) => (fsMod().promises.stat as (...x: unknown[]) => Promise<{ mtimeMs: number; size: number | bigint }>)(...a),
    open: (...a: Parameters<typeof FsNS.promises.open>) => fsMod().promises.open(...a),
  },
};
const os = { homedir: () => osMod().homedir() };
const path = { join: (...a: string[]) => pathMod().join(...a) };

import type { App } from "obsidian";
import type { CodexJellyfishSignal } from "./codexJellyfish";
import { extractVaultNotes, inferCommandMode } from "./codexNoteExtract";

export type LocalAgentId =
  | "codex"
  | "claude"
  | "cursor"
  | "windsurf"
  | "aider"
  | "gemini"
  | "opencode"
  | "copilot";

export const LOCAL_AGENT_IDS: LocalAgentId[] = ["codex", "claude", "cursor", "windsurf", "aider", "gemini", "opencode", "copilot"];

export const LOCAL_AGENT_NAMES: Record<LocalAgentId, string> = {
  codex: "Codex",
  claude: "Claude Code",
  cursor: "Cursor Agent",
  windsurf: "Windsurf",
  aider: "Aider",
  gemini: "Gemini CLI",
  opencode: "OpenCode",
  copilot: "GitHub Copilot CLI",
};

export interface LocalAgentConfig {
  enabled: Partial<Record<LocalAgentId, boolean>>;
  dirs: Partial<Record<LocalAgentId, string>>;
  codexSessionsDir?: string;
}

export function defaultAgentDirs(home = os.homedir(), env: NodeJS.ProcessEnv = process.env): Record<LocalAgentId, string[]> {
  const xdgData = env.XDG_DATA_HOME || path.join(home, ".local", "share");
  return {
    codex: [path.join(env.CODEX_HOME || path.join(home, ".codex"), "sessions")],
    claude: [path.join(env.CLAUDE_CONFIG_DIR || path.join(home, ".claude"), "projects")],
    cursor: [path.join(home, ".cursor", "projects"), path.join(home, ".cursor", "chats")],
    windsurf: [path.join(home, ".codeium", "windsurf"), path.join(home, ".windsurf")],
    aider: [home],
    gemini: [path.join(home, ".gemini", "tmp")],
    opencode: [path.join(xdgData, "opencode")],
    copilot: [path.join(home, ".copilot", "session-state"), path.join(home, ".copilot")],
  };
}

const LOG_EXT = /\.(jsonl|json|md|log|txt)$/i;
const MAX_READ = 32 * 1024;
const RECENT_LOG_MS = 6 * 3600_000;

export interface ParsedAgentLine {
  state: CodexJellyfishSignal["state"];
  mode: "read" | "write" | "amber" | "error";
  text: string;
}

const WRITE_TOOLS = /\b(write|edit|multiedit|notebookedit|apply_patch|str_replace|str_replace_editor|create_file|write_file|edit_file|replace|patch|save)\b/i;
const READ_TOOLS = /\b(read|grep|glob|search|view|cat|list_dir|read_file|codebase_search|web_fetch)\b/i;

/** Parse one log line from any supported agent into a coarse activity signal. */
export function parseAgentLine(agent: LocalAgentId, line: string): ParsedAgentLine | null {
  const raw = (line || "").trim();
  if (!raw) return null;
  if (agent === "aider") {
    // Aider markdown chat history: "#### user" prompts, "> " tool output, assistant text.
    if (/^####\s/.test(raw)) return { state: "thinking", mode: "amber", text: raw };
    const applied = raw.match(/^>\s*(Applied edit to|Created|Wrote)\s+(.+)$/i);
    if (applied) return { state: "writing", mode: "write", text: applied[2] };
    if (/\.md\b/i.test(raw)) return { state: "reading", mode: "read", text: raw };
    return null;
  }
  let obj: Record<string, unknown> | null = null;
  if (raw.startsWith("{")) {
    try { obj = JSON.parse(raw) as Record<string, unknown>; } catch { obj = null; }
  }
  const text = raw.length > 8192 ? raw.slice(0, 8192) : raw;
  if (obj) {
    const flat = JSON.stringify(obj).slice(0, 8192);
    const errFlag = obj.is_error === true || obj.error !== undefined || /"status"\s*:\s*"(error|failed)"/i.test(flat);
    const toolNames: string[] = [];
    const collect = (v: unknown, depth: number) => {
      if (depth > 6 || !v || typeof v !== "object") return;
      if (Array.isArray(v)) { for (const x of v) collect(x, depth + 1); return; }
      const o = v as Record<string, unknown>;
      for (const k of ["name", "tool", "toolName", "tool_name", "function"]) {
        if (typeof o[k] === "string") toolNames.push(o[k] as string);
      }
      for (const x of Object.values(o)) collect(x, depth + 1);
    };
    collect(obj, 0);
    const joined = toolNames.join(" ");
    const mode = kernel().agent_mode(+errFlag, +/\.md\b/i.test(flat), +WRITE_TOOLS.test(joined),
      +/\b(bash|shell|run_command|execute|terminal)\b/i.test(joined), +READ_TOOLS.test(joined));
    if (mode === 4) return { state: "error", mode: "error", text: flat };
    if (mode === 2) return { state: "writing", mode: "write", text: flat };
    if (mode === 3) return { ...inferCommandMode(flat), text: flat };
    if (mode === 1) return { state: "reading", mode: "read", text: flat };
    if (mode === 5) return { state: "thinking", mode: "amber", text: flat };
    return null;
  }
  if (!/\.md\b/i.test(text)) return null;
  const m = inferCommandMode(text);
  return { state: m.state, mode: m.mode, text };
}

interface Tracked {
  offset: number;
  seenAt: number;
  remainder?: Buffer;
  skipping?: boolean;
}

export interface AgentActivity {
  agent: LocalAgentId;
  at: number;
  state: CodexJellyfishSignal["state"];
  paths: string[];
  mode: ParsedAgentLine["mode"];
}

export class LocalCodingAgentWatcher {
  private tracked = new Map<string, Tracked>();
  private timer: number | null = null;
  private generation = 0;
  private cfg: LocalAgentConfig = { enabled: {}, dirs: {} };
  private last = new Map<LocalAgentId, AgentActivity>();


  constructor(
    private app: App,
    private onSignal: (signal: CodexJellyfishSignal, agent: LocalAgentId) => void,
    private getLanguage: () => string = () => "zh"
  ) {}

  public configure(cfg: LocalAgentConfig): void {
    this.cfg = cfg;
    const anyOn = LOCAL_AGENT_IDS.some((a) => a !== "codex" && this.isEnabled(a));
    if (anyOn && this.timer === null) {
      this.timer = window.setInterval(() => { if (!this.scanInFlight) void this.scan(); }, 2200);
      void this.scan();
    } else if (!anyOn) {
      this.stop();
    }
  }

  public isEnabled(a: LocalAgentId): boolean {
    const v = this.cfg.enabled[a];
    return v === undefined ? a === "codex" : v;
  }

  public stop(): void {
    this.generation++;
    this.rescanQueued = false;
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    this.tracked.clear();
  }

  private dirsFor(a: LocalAgentId): string[] {
    const custom = (this.cfg.dirs[a] || "").trim();
    if (custom) return [custom.replace(/^~(?=$|[\\/])/, os.homedir())];
    if (a === "codex" && this.cfg.codexSessionsDir?.trim()) return [this.cfg.codexSessionsDir.trim()];
    return defaultAgentDirs()[a];
  }

  private vaultBase(): string {
    try {
      const ad = this.app.vault.adapter as unknown as { getBasePath?: () => string };
      return typeof ad.getBasePath === "function" ? ad.getBasePath() : "";
    } catch { return ""; }
  }

  private async listFiles(a: LocalAgentId, dir: string): Promise<Array<{ p: string; m: number; s: number }>> {
    const out: Array<{ p: string; m: number; s: number }> = [];
    const cutoff = Date.now() - RECENT_LOG_MS;
    const generation = this.generation;
    const maxDepth = a === "aider" ? 0 : 5;
    const walk = async (d: string, depth: number) => {
      if (depth > maxDepth || generation !== this.generation) return;
      let ents: Array<{ name: string; isDirectory(): boolean; isFile(): boolean }>;
      try { ents = await fs.promises.readdir(d, { withFileTypes: true }); } catch { return; }
      for (const e of ents) {
        if (generation !== this.generation) return;
        const full = path.join(d, e.name);
        if (e.isDirectory()) {
          if (e.name === "node_modules" || e.name.startsWith(".") && depth > 0) continue;
          await walk(full, depth + 1);
        } else if (e.isFile()) {
          if (a === "aider" ? !/^\.aider\.chat\.history\.md$/i.test(e.name) : !LOG_EXT.test(e.name)) continue;
          try {
            const st = await fs.promises.stat(full);
            if (st.mtimeMs < cutoff || (out.length === 3 && st.mtimeMs <= out[2].m)) continue;
            out.push({ p: full, m: st.mtimeMs, s: Number(st.size) });
            out.sort((x, y) => y.m - x.m);
            if (out.length > 3) out.pop();
          } catch { /* ignore */ }
        }
      }
    };
    await walk(dir, 0);
    return out;
  }

  private scanInFlight: Promise<void> | null = null;
  private rescanQueued = false;

  /** Concurrent callers await the in-flight scan; a request arriving mid-scan queues exactly one follow-up pass. */
  public scan(): Promise<void> {
    if (this.scanInFlight) {
      this.rescanQueued = true;
      return this.scanInFlight.then(() => (this.rescanQueued ? this.scan() : undefined));
    }
    this.scanInFlight = this.runScan().finally(() => {
      this.scanInFlight = null;
    });
    return this.scanInFlight;
  }

  private async runScan(): Promise<void> {
    this.rescanQueued = false;
    const generation = this.generation;
    const started = Date.now();
    for (const a of LOCAL_AGENT_IDS) {
      if (a === "codex" || !this.isEnabled(a)) continue;
      for (const dir of this.dirsFor(a)) {
        if (generation !== this.generation) return;
        let files: Array<{ p: string; m: number; s: number }>;
        try { files = await this.listFiles(a, dir); } catch { continue; }
        for (const f of files) {
          if (generation !== this.generation) return;
          await this.tail(a, f, generation);
        }
      }
    }
    if (generation !== this.generation) return;
    for (const [key,tr] of this.tracked) {
      if (started - tr.seenAt > RECENT_LOG_MS) this.tracked.delete(key);
      else if (tr.seenAt < started && tr.remainder) {
        // A dormant file needs only its cursor. Resume at the first incomplete
        // byte, so a split UTF-8 sequence survives a change of active log.
        tr.offset -= tr.remainder.length;
        tr.remainder = undefined;
      }
    }
  }

  private async tail(a: LocalAgentId, f: { p: string; m: number; s: number }, generation: number): Promise<void> {
    const key = a + "\u0000" + f.p;
    const tr = this.tracked.get(key);
    if (!tr) {
      this.tracked.set(key, { offset: f.s, seenAt: Date.now() });
      return; // start at EOF: only new activity
    }
    tr.seenAt = Date.now();
    if (f.s < tr.offset) { tr.offset = f.s; tr.remainder = undefined; tr.skipping = false; return; }
    if (f.s === tr.offset) return;
    if (f.s - tr.offset > 256 * 1024) { tr.offset = f.s - MAX_READ; tr.remainder = undefined; tr.skipping = true; }
    const len = Math.min(f.s - tr.offset, MAX_READ);
    let fh: FsNS.promises.FileHandle | null = null;
    try {
      fh = await fs.promises.open(f.p, "r");
      const buf = Buffer.allocUnsafe(len);
      const res = await fh.read(buf, 0, len, tr.offset);
      if (generation !== this.generation) return;
      const slice = buf.subarray(0, res.bytesRead);
      const part = lineWindow(slice, tr.skipping, tr.remainder?.length, MAX_READ * 4);
      const chunk = slice.subarray(part.start, part.end);
      const data = part.end && tr.remainder ? Buffer.concat([tr.remainder, chunk]) : chunk;
      if (part.end) tr.remainder = undefined;
      tr.skipping = part.skip;
      const tail = slice.subarray(part.end);
      if (part.skip) tr.remainder = undefined;
      else if (tail.length) tr.remainder = tr.remainder ? Buffer.concat([tr.remainder, tail]) : Buffer.from(tail);
      tr.offset += res.bytesRead;
      if (data.length) this.consume(a, data.toString("utf8").split(/\r?\n/));
    } catch {
      // Keep the last complete cursor on a transient lock.
    } finally {
      if (fh) await fh.close().catch(() => {});
    }
  }

  public consume(a: LocalAgentId, lines: string[]): void {
    let notes: string[] | undefined;
    const base = this.vaultBase();
    for (const ln of lines) {
      const p = parseAgentLine(a, ln);
      if (!p) continue;
      const paths = /\.md/i.test(p.text)
        ? extractVaultNotes(p.text, base, notes ??= this.app.vault.getMarkdownFiles().map(x => x.path))
        : [];
      const prev = this.last.get(a);
      const now = Date.now();
      if (paths.length === 0 && p.state !== "error") {
        this.last.set(a, { agent: a, at: now, state: p.state, paths: prev?.paths || [], mode: p.mode });
        continue;
      }
      this.last.set(a, { agent: a, at: now, state: p.state, paths, mode: p.mode });
      this.onSignal(
        {
          state: p.state,
          targets: paths.map((q) => ({ query: q, mode: p.mode, label: q.split("/").pop() })),
          label: LOCAL_AGENT_NAMES[a],
          isTest: false,
          ttlMs: 12000,
        },
        a
      );
    }
  }

  /** Record Codex activity from the existing Codex signal path. */
  public noteCodexSignal(signal: CodexJellyfishSignal): void {
    if (signal.isTest) return;
    this.last.set("codex", {
      agent: "codex",
      at: Date.now(),
      state: signal.state,
      paths: (signal.targets || []).map((t) => t.query),
      mode: signal.state === "writing" ? "write" : "read",
    });
  }

  public recentOthers(): AgentActivity[] {
    return [...this.last.values()].filter(s=>s.agent!=="codex" && this.isEnabled(s.agent) && Date.now()-s.at<120000);
  }

  public getActiveAgent(withinMs = 120_000): AgentActivity | null {
    let best: AgentActivity | null = null;
    const now = Date.now();
    for (const v of this.last.values()) {
      if (!this.isEnabled(v.agent)) continue;
      if (now - v.at > withinMs) continue;
      if (!best || v.at > best.at) best = v;
    }
    return best;
  }

  /** Recent write by an active local coding agent on a note (for conflict detection). */
  public recentAgentWrite(pathname: string, withinMs: number): AgentActivity | null {
    const now = Date.now();
    const target = pathname.toLowerCase();
    const tb = target.split("/").pop() || target;
    for (const v of this.last.values()) {
      if (v.mode !== "write" || now - v.at > withinMs || !this.isEnabled(v.agent)) continue;
      if (v.paths.some((p) => { const q = p.replace(/\\/g, "/").toLowerCase(); return q === target || (q.split("/").pop() || "") === tb; })) return v;
    }
    return null;
  }

  public getLanguageCode(): string { return this.getLanguage(); }
}

export function effectiveAgentEnabled(
  s: { phase1Preset?: string; localAgentEnabled?: Partial<Record<string, boolean>>; enableCodexWatcher?: boolean },
  a: LocalAgentId
): boolean {
  const v = s.localAgentEnabled?.[a];
  if (typeof v === "boolean") return v;
  if (a === "codex") return s.enableCodexWatcher !== false;
  const preset = s.phase1Preset || "standard";
  if (preset === "full") return true;
  if (preset === "minimal") return false;
  return a === "claude";
}

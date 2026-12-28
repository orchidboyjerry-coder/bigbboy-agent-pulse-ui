import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { App } from "obsidian";
import type { CodexJellyfishSignal, CodexTargetMode } from "./codexJellyfish";
import { basenameOf, isPathProtected } from "./types";
import { getRuntimeStrings } from "./i18n";

interface TrackedSessionFile {
  filePath: string;
  sessionId: string;
  offset: number;
  remainder: string;
  cwd: string;
  eventCount: number;
  lastMtimeMs: number;
  lastEmitAt: number;
  lastEmitKey: string;
}

export interface CodexWatcherStatus {
  enabled: boolean;
  sessionsDir: string;
  dirExists: boolean;
  watchedCount: number;
  lastEventAt: number;
}

const MAX_READ_BYTES = 32 * 1024;
const MAX_LINE_CHARS = 24 * 1024;
const MAX_REMAINDER_CHARS = 16 * 1024;

function normalizeSlash(p: string): string {
  return (p || "").replace(/\\/g, "/");
}

function truncateText(text: string, maxLen = 52): string {
  const clean = (text || "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

function folderLabel(cwd: string): string {
  const clean = normalizeSlash(cwd).replace(/\/+$/, "");
  if (!clean) return "";
  const parts = clean.split("/");
  return parts[parts.length - 1] || "";
}

export function extractVaultNotes(
  rawText: string,
  vaultBasePath: string,
  vaultNotePaths: string[]
): string[] {
  if (!rawText) return [];
  const sample = rawText.length > 4096 ? rawText.slice(0, 4096) : rawText;
  const normalized = normalizeSlash(sample);
  const found: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (p: string) => {
    const key = p.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      found.push(p);
    }
  };

  if (vaultBasePath) {
    const base = normalizeSlash(vaultBasePath).replace(/\/+$/, "");
    const lowerText = normalized.toLowerCase();
    const lowerBase = base.toLowerCase() + "/";
    let pos = 0;
    while (pos < lowerText.length && found.length < 4) {
      const idx = lowerText.indexOf(lowerBase, pos);
      if (idx < 0) break;
      const rest = normalized.slice(idx + lowerBase.length);
      const mdMatch = rest.match(/^([^"'`\r\n|;&<>]+?\.md)(?=$|[\s"'`|;&<>),\]])/i);
      if (mdMatch?.[1]) {
        const cand = mdMatch[1].replace(/^\/+/, "");
        const exact = vaultNotePaths.find((p) => p.toLowerCase() === cand.toLowerCase());
        pushUnique(exact || cand);
      }
      pos = idx + lowerBase.length;
    }
  }

  if (vaultNotePaths.length > 0 && found.length < 4) {
    const lowerNorm = normalized.toLowerCase();
    const matchCandidate = (rawCand: string): boolean => {
      const cleanTok = rawCand.trim().replace(/^\.?\//, "").toLowerCase();
      if (!cleanTok || !cleanTok.endsWith(".md")) return false;
      const exact = vaultNotePaths.find((p) => p.toLowerCase() === cleanTok);
      if (exact) {
        pushUnique(exact);
        return true;
      }
      const baseName = cleanTok.split("/").pop() || "";
      if (baseName.length >= 4) {
        const byName = vaultNotePaths.find(
          (p) => (p.split("/").pop() || "").toLowerCase() === baseName
        );
        if (byName) {
          pushUnique(byName);
          return true;
        }
      }
      return false;
    };

    // Support Emoji, CJK, Chinese punctuation, parentheses, brackets, and spaces in relative .md paths
    const mdTokens = normalized.match(/[^\r\n"'`|;&<>?*=]+?\.md(?=$|[\s"'`|;&<>),\]])/gi);
    if (mdTokens) {
      for (const token of mdTokens) {
        if (found.length >= 4) break;
        const trimmed = token.trim();
        if (matchCandidate(trimmed)) continue;
        // If command prefixes precede a spaced filename (e.g. "rg foo notes/My Project Index.md"),
        // progressively trim leading space-delimited command words.
        let rest = trimmed;
        while (rest.includes(" ")) {
          const sp = rest.indexOf(" ");
          rest = rest.slice(sp + 1).trimStart();
          if (matchCandidate(rest)) break;
        }
      }
    }

    // Fallback direct substring match for vault notes with Emoji/spaces when embedded in unquoted CLI text
    if (found.length < 4 && lowerNorm.includes(".md")) {
      for (const p of vaultNotePaths) {
        if (found.length >= 4) break;
        const lp = p.toLowerCase();
        const lb = (lp.split("/").pop() || "");
        if (lowerNorm.includes(lp) || (lb.length >= 5 && lowerNorm.includes(lb))) {
          pushUnique(p);
        }
      }
    }
  }
  return found.slice(0, 4);
}

function matchProjectAnchor(cwd: string, vaultNotePaths: string[]): string | null {
  if (!cwd || vaultNotePaths.length === 0) return null;
  const folder = folderLabel(cwd).toLowerCase();
  if (!folder) return null;

  const projectNotes = vaultNotePaths.filter((p) => {
    const l = p.toLowerCase();
    return l.includes("projects/") || l.includes("进度快照") || l.includes("索引");
  });

  const tokens = folder.split(/[-_\s]+/).filter((t) => t.length >= 2);
  for (const pool of [projectNotes, vaultNotePaths]) {
    for (const note of pool) {
      if (note.toLowerCase().includes(folder)) return note;
    }
    for (const tok of tokens) {
      for (const note of pool) {
        if (note.toLowerCase().includes(tok)) return note;
      }
    }
  }
  return null;
}

function isProtectedHit(rawText: string, protectedPaths: string[]): boolean {
  return isPathProtected((rawText || "").slice(0, 4096), protectedPaths);
}

export function inferCommandMode(command: string): { mode: CodexTargetMode; state: CodexJellyfishSignal["state"] } {
  const c = (command || "").slice(0, 1024).toLowerCase();
  // Check write / redirect / patch FIRST so mixed read+write commands classify accurately as write
  const hasWriteCmd =
    /\b(apply_patch|set-content|out-file|add-content|new-item|remove-item|copy-item|move-item|sed\s+-i|tee|mv|cp|mkdir|rm)\b/.test(
      c
    );
  const hasRedirect = /(?:^|[\s"'\w)\]])>{1,2}(?![=&])\s*[^\s&|;]/.test(c);
  if (hasWriteCmd || hasRedirect) {
    return { mode: "write", state: "writing" };
  }
  if (
    /\b(rg|grep|find|ls|dir|cat|head|tail|type|get-content|get-childitem|git\s+(status|log|diff|show))\b/.test(
      c
    )
  ) {
    return { mode: "read", state: "reading" };
  }
  return { mode: "amber", state: "command" };
}

export class CodexSessionWatcher {
  private app: App;
  private onSignal: (signal: CodexJellyfishSignal) => void;
  private getProtectedPaths: () => string[];
  private getLanguage: () => string;

  private enabled = false;
  private sessionsDir = "";
  private tracked = new Map<string, TrackedSessionFile>();
  private scanTimer: number | null = null;
  private scanning = false;
  private lastEventAt = 0;

  constructor(
    app: App,
    onSignal: (signal: CodexJellyfishSignal) => void,
    getProtectedPaths: () => string[],
    getLanguage: () => string = () => "auto"
  ) {
    this.app = app;
    this.onSignal = onSignal;
    this.getProtectedPaths = getProtectedPaths;
    this.getLanguage = getLanguage;
  }

  public getDefaultSessionsDir(): string {
    try {
      const codexHome = process.env.CODEX_HOME;
      if (codexHome) return path.join(codexHome, "sessions");
      return path.join(os.homedir(), ".codex", "sessions");
    } catch {
      return "";
    }
  }

  public configure(enabled: boolean, customDir?: string): void {
    const nextDir = (customDir || "").trim() || this.getDefaultSessionsDir();
    if (this.enabled === enabled && this.sessionsDir === nextDir) return;
    this.stop();
    this.enabled = enabled;
    this.sessionsDir = nextDir;
    if (enabled && nextDir) {
      this.start();
    }
  }

  public getStatus(): CodexWatcherStatus {
    let exists = false;
    try {
      exists = Boolean(this.sessionsDir && fs.existsSync(this.sessionsDir));
    } catch {
      exists = false;
    }
    return {
      enabled: this.enabled,
      sessionsDir: this.sessionsDir,
      dirExists: exists,
      watchedCount: this.tracked.size,
      lastEventAt: this.lastEventAt,
    };
  }

  private start(): void {
    void this.discoverAndTail(true);
    this.scanTimer = window.setInterval(() => {
      void this.discoverAndTail(false);
    }, 1800);
  }

  public stop(): void {
    if (this.scanTimer !== null) {
      window.clearInterval(this.scanTimer);
      this.scanTimer = null;
    }
    this.tracked.clear();
    this.scanning = false;
  }

  private getVaultBasePath(): string {
    try {
      const adapter = this.app.vault.adapter as unknown as { getBasePath?: () => string };
      return typeof adapter.getBasePath === "function" ? adapter.getBasePath() : "";
    } catch {
      return "";
    }
  }

  private async collectRecentJsonl(
    rootDir: string,
    maxFiles = 4
  ): Promise<Array<{ filePath: string; mtimeMs: number; size: number }>> {
    const found: Array<{ filePath: string; mtimeMs: number; size: number }> = [];
    const cutoffMs = Date.now() - 24 * 60 * 60 * 1000;
    const walk = async (dir: string, depth: number): Promise<void> => {
      if (depth > 4 || !this.enabled) return;
      let entries: fs.Dirent[];
      try {
        entries = await fs.promises.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const ent of entries) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) {
          await walk(full, depth + 1);
        } else if (ent.isFile() && ent.name.toLowerCase().endsWith(".jsonl")) {
          try {
            const st = await fs.promises.stat(full);
            if (st.mtimeMs >= cutoffMs) {
              found.push({ filePath: full, mtimeMs: st.mtimeMs, size: Number(st.size) });
            }
          } catch {
            // ignore
          }
        }
      }
    };
    await walk(rootDir, 0);
    found.sort((a, b) => b.mtimeMs - a.mtimeMs);
    return found.slice(0, maxFiles);
  }

  private async discoverAndTail(initial: boolean): Promise<void> {
    if (!this.enabled || !this.sessionsDir || this.scanning) return;
    this.scanning = true;
    try {
      try {
        await fs.promises.access(this.sessionsDir);
      } catch {
        return;
      }

      const recent = await this.collectRecentJsonl(this.sessionsDir, 3);
      const activeSet = new Set(recent.map((r) => r.filePath));
      for (const oldPath of this.tracked.keys()) {
        if (!activeSet.has(oldPath)) this.tracked.delete(oldPath);
      }

      for (const item of recent) {
        if (!this.enabled) return;
        let tr = this.tracked.get(item.filePath);
        if (!tr) {
          tr = {
            filePath: item.filePath,
            sessionId: path.basename(item.filePath, ".jsonl"),
            offset: item.size,
            remainder: "",
            cwd: "",
            eventCount: 0,
            lastMtimeMs: item.mtimeMs,
            lastEmitAt: 0,
            lastEmitKey: "",
          };
          this.tracked.set(item.filePath, tr);
          if (initial) continue;
        }

        if (item.size < tr.offset) {
          tr.offset = item.size;
          tr.remainder = "";
          continue;
        }
        if (item.size === tr.offset) continue;

        // If a massive burst (e.g. > 256KB screenshot/dump) landed, jump near EOF to stay zero-lag & OOM-proof
        if (item.size - tr.offset > 256 * 1024) {
          tr.offset = Math.max(0, item.size - MAX_READ_BYTES);
          tr.remainder = "";
        }

        const bytesToRead = Math.min(item.size - tr.offset, MAX_READ_BYTES);
        if (bytesToRead <= 0) continue;

        const buf = Buffer.allocUnsafe(bytesToRead);
        let fh: fs.promises.FileHandle | null = null;
        try {
          fh = await fs.promises.open(item.filePath, "r");
          const res = await fh.read(buf, 0, bytesToRead, tr.offset);
          tr.lastMtimeMs = item.mtimeMs;
          if (res.bytesRead <= 0) continue;

          const slice = buf.subarray(0, res.bytesRead);
          const lastNl = slice.lastIndexOf(0x0a);
          if (lastNl >= 0) {
            // Advance offset strictly to a complete newline boundary so multi-byte UTF-8 paths are never split
            tr.offset += lastNl + 1;
            const chunk = slice.subarray(0, lastNl + 1).toString("utf8");
            const text = tr.remainder + chunk;
            tr.remainder = "";
            const lines = text.split(/\r?\n/);
            this.processLines(tr, lines);
          } else if (res.bytesRead < MAX_READ_BYTES) {
            // Partial trailing line at EOF; only decode when small and no multi-byte split is forced
            tr.offset += res.bytesRead;
            const chunk = slice.toString("utf8");
            const nextRem = tr.remainder + chunk;
            tr.remainder = nextRem.length > MAX_REMAINDER_CHARS ? "" : nextRem;
          } else {
            // Single oversized line (> MAX_READ_BYTES, e.g. base64 dump): skip safely without OOM
            tr.offset += res.bytesRead;
            tr.remainder = "";
          }
        } catch {
          // ignore transient lock or >2GiB edge safely
          tr.offset = item.size;
          tr.remainder = "";
        } finally {
          if (fh) {
            try {
              await fh.close();
            } catch {
              // ignore
            }
          }
        }
      }
    } finally {
      this.scanning = false;
    }
  }

  private processLines(tr: TrackedSessionFile, lines: string[]): void {
    const vaultBase = this.getVaultBasePath();
    const vaultNotes = this.app.vault.getMarkdownFiles().map((f) => f.path);
    const protectedPaths = this.getProtectedPaths();

    for (const rawLine of lines) {
      const line = rawLine.trim();
      // Skip empty or giant base64/binary dump lines to prevent JSON.parse spikes
      if (!line || !line.startsWith("{") || line.length > MAX_LINE_CHARS) continue;
      let obj: Record<string, unknown>;
      try {
        obj = JSON.parse(line) as Record<string, unknown>;
      } catch {
        continue;
      }

      const payload = (obj.payload as Record<string, unknown> | undefined) || obj;
      const topType = String(obj.type || "").toLowerCase();
      const pType = String(payload.type || "").toLowerCase();

      if (typeof payload.cwd === "string" && payload.cwd) {
        tr.cwd = payload.cwd;
      }

      tr.eventCount = Math.min(100, tr.eventCount + 1);
      const contextLoad = Math.min(1, 0.25 + (tr.eventCount / 60) * 0.75);

      let signal: CodexJellyfishSignal | null = null;

      if (pType === "function_call" || pType === "custom_tool_call" || topType === "function_call") {
        const toolName = String(payload.name || payload.tool_name || "").toLowerCase();
        const rawArgs =
          typeof payload.arguments === "string"
            ? payload.arguments
            : typeof payload.input === "string"
              ? payload.input
              : JSON.stringify(payload.arguments || payload.input || "").slice(0, 4096);

        const vaultHits = extractVaultNotes(rawArgs, vaultBase, vaultNotes);
        const protHit = isProtectedHit(rawArgs, protectedPaths);

        let mode: CodexTargetMode = "read";
        let state: CodexJellyfishSignal["state"] = "reading";
        if (toolName.includes("patch") || toolName.includes("write") || toolName.includes("edit")) {
          mode = "write";
          state = "writing";
        } else if (toolName.includes("exec") || toolName.includes("shell") || toolName.includes("command")) {
          const inf = inferCommandMode(rawArgs);
          mode = inf.mode;
          state = inf.state;
        }

        const targets: CodexJellyfishSignal["targets"] = [];
        if (vaultHits.length > 0) {
          for (const note of vaultHits) {
            targets.push({
              query: note,
              mode: protHit ? "error" : mode,
              dashed: false,
              label: basenameOf(note),
              protectedHit: protHit,
            });
          }
        } else if (tr.cwd) {
          const anchor = matchProjectAnchor(tr.cwd, vaultNotes);
          if (anchor) {
            targets.push({
              query: anchor,
              mode: protHit ? "error" : "amber",
              dashed: true,
              label: `${folderLabel(tr.cwd)} (${getRuntimeStrings(this.getLanguage()).extRepoTag})`,
              protectedHit: protHit,
            });
          }
        }

        signal = {
          state: protHit ? "error" : state,
          targets,
          contextLoad,
          label: truncateText(`${toolName || "codex"} · ${folderLabel(tr.cwd) || "Vault"}`),
          cwd: tr.cwd,
          isExternalRepo: vaultHits.length === 0,
          protectedHit: protHit,
          isTest: false,
          ttlMs: 11000,
        };
      } else if (pType === "function_call_output" || pType === "custom_tool_call_output") {
        const out = String(payload.output || "").slice(0, 1024);
        const exitMatch = out.match(/exit[_ ]code[:=\s]+(-?\d+)/i);
        if (exitMatch && Number(exitMatch[1]) !== 0) {
          const anchor = matchProjectAnchor(tr.cwd, vaultNotes);
          signal = {
            state: "error",
            targets: anchor ? [{ query: anchor, mode: "error", dashed: true, label: basenameOf(anchor) }] : [],
            contextLoad,
            label: getRuntimeStrings(this.getLanguage()).watcherExitLabel(exitMatch[1]),
            alertReason: getRuntimeStrings(this.getLanguage()).watcherExitAlert(exitMatch[1]),
            isTest: false,
            ttlMs: 15000,
          };
        }
      } else if (pType === "reasoning" || pType === "agent_reasoning") {
        const anchor = matchProjectAnchor(tr.cwd, vaultNotes);
        signal = {
          state: "thinking",
          targets: anchor ? [{ query: anchor, mode: "read", dashed: true, label: basenameOf(anchor) }] : [],
          contextLoad,
          label: getRuntimeStrings(this.getLanguage()).watcherReasoning(folderLabel(tr.cwd) || "Codex"),
          isTest: false,
          ttlMs: 9000,
        };
      } else if (pType.includes("approval")) {
        signal = {
          state: "waiting",
          targets: [],
          contextLoad,
          label: getRuntimeStrings(this.getLanguage()).watcherWaitingLabel,
          alertReason: getRuntimeStrings(this.getLanguage()).watcherWaitingAlert,
          isTest: false,
          ttlMs: 60000,
        };
      } else if (pType === "task_complete" || pType === "turn_complete") {
        signal = {
          state: "complete",
          targets: [],
          contextLoad,
          label: getRuntimeStrings(this.getLanguage()).watcherCompleteLabel,
          isTest: false,
          ttlMs: 5000,
        };
      }

      if (!signal) continue;
      const key = `${signal.state}:${signal.targets.map((t) => t.query).join(",")}:${signal.label}`;
      const now = Date.now();
      if (key === tr.lastEmitKey && now - tr.lastEmitAt < 450) continue;
      tr.lastEmitKey = key;
      tr.lastEmitAt = now;
      this.lastEventAt = now;
      this.onSignal(signal);
    }
  }
}

/**
 * Phase 1 — Deep Vault Health Inspection engine (pure, read-only, deterministic).
 *
 * Ten independently toggleable checks. The engine never mutates files and never returns,
 * stores or logs a detected secret value: secret findings carry only the rule name.
 */

export type HealthCheckId =
  | "brokenLinks"
  | "brokenAttachments"
  | "orphans"
  | "emptyNotes"
  | "yaml"
  | "duplicates"
  | "staleOverdue"
  | "secrets"
  | "protectedGuard"
  | "syncConflicts";

export const HEALTH_CHECK_IDS: HealthCheckId[] = [
  "brokenLinks",
  "brokenAttachments",
  "orphans",
  "emptyNotes",
  "yaml",
  "duplicates",
  "staleOverdue",
  "secrets",
  "protectedGuard",
  "syncConflicts",
];

export type HealthSeverity = "warn" | "alert";

export interface HealthFinding {
  path: string;
  check: HealthCheckId;
  /** Machine rule name, e.g. "openai-style-key". Never contains the matched secret. */
  rule: string;
  severity: HealthSeverity;
  /** Non-secret context (link target, key name, duplicate paths, date). */
  detail?: string;
  count?: number;
}

export interface HealthNoteInput {
  path: string;
  basename: string;
  mtime: number;
  size: number;
  content: string;
  /** Resolved outgoing targets (paths). */
  resolvedOut: string[];
  /** Unresolved link targets as written. */
  unresolved: string[];
  frontmatter?: Record<string, unknown> | null;
}

export interface HealthScanOptions {
  enabled: Record<HealthCheckId, boolean>;
  now: number;
  staleDays: number;
  requiredFrontmatterKeys: string[];
  protectedPaths: string[];
  /** Baseline stamps (mtime:size) of protected files captured at plugin start. */
  protectedBaseline?: Map<string, string>;
  /** All vault file paths (including attachments) for attachment resolution. */
  allFilePaths: string[];
  exemptFolders?: string[];
}

export const DAY_MS = 86_400_000;

const ATTACHMENT_EXT = /\.(png|jpe?g|gif|webp|svg|bmp|pdf|mp4|mov|webm|mp3|wav|ogg|m4a|zip|canvas|docx?|xlsx?|pptx?)$/i;

export const SECRET_RULES: Array<{ rule: string; re: RegExp }> = [
  { rule: "openai-style-key", re: /\bsk-(?:proj-|ant-|live-|or-)?[A-Za-z0-9_-]{20,}/ },
  { rule: "github-token", re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b/ },
  { rule: "github-fine-grained-pat", re: /\bgithub_pat_[A-Za-z0-9_]{30,}\b/ },
  { rule: "xai-api-key", re: /\bxai-[A-Za-z0-9]{20,}\b/ },
  { rule: "google-api-key", re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { rule: "aws-access-key-id", re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { rule: "slack-token", re: /\bxox[baprs]-[A-Za-z0-9-]{16,}\b/ },
  { rule: "private-key-block", re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED |PGP )?PRIVATE KEY(?: BLOCK)?-----/ },
];

/** Returns rule names only. The matched text is never returned. */
export function detectSecretRules(content: string): string[] {
  if (!content || content.length < 12) return [];
  const out: string[] = [];
  for (const r of SECRET_RULES) {
    if (r.re.test(content)) out.push(r.rule);
  }
  return out;
}

function norm(p: string): string {
  return (p || "").replace(/\\/g, "/").replace(/^\/+/, "");
}

export function isUnderProtectedPrefix(filePath: string, prefixes: string[]): boolean {
  if (!filePath || !prefixes || prefixes.length === 0) return false;
  const p = norm(filePath).toLowerCase();
  for (const raw of prefixes) {
    const r = norm(String(raw || "").trim()).replace(/\/+$/, "").toLowerCase();
    if (!r) continue;
    if (p === r || p.startsWith(r + "/")) return true;
  }
  return false;
}

export function isSyncConflictName(name: string): boolean {
  const n = (name || "").toLowerCase();
  return (
    /conflicted copy/.test(n) ||
    /sync[-_ ]conflict/.test(n) ||
    /\bconflict\b/.test(n) ||
    /\(conflict[^)]*\)/.test(n) ||
    /\.sync-conflict-/.test(n) ||
    /-conflict-\d/.test(n)
  );
}

export interface FrontmatterBlock {
  present: boolean;
  closed: boolean;
  body: string;
  startLine: number;
}

export function extractFrontmatter(content: string): FrontmatterBlock {
  const text = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
  if (!/^---[ \t]*\r?\n/.test(text)) return { present: false, closed: false, body: "", startLine: 0 };
  const rest = text.slice(text.indexOf("\n") + 1);
  const m = rest.match(/(^|\r?\n)(---|\.\.\.)[ \t]*(\r?\n|$)/);
  if (!m || m.index === undefined) return { present: true, closed: false, body: rest, startLine: 1 };
  return { present: true, closed: true, body: rest.slice(0, m.index + m[1].length), startLine: 1 };
}

/** Lightweight YAML syntax validation. Returns a rule name or null when OK. */
export function validateYamlSyntax(block: string): string | null {
  const lines = block.split(/\r?\n/);
  const seenTop = new Set<string>();
  let blockScalarIndent = -1;
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (!ln.trim() || /^\s*#/.test(ln)) continue;
    const indent = (ln.match(/^[ \t]*/) || [""])[0];
    if (blockScalarIndent >= 0) {
      if (indent.length > blockScalarIndent || !ln.trim()) continue;
      blockScalarIndent = -1;
    }
    if (indent.includes("\t")) return "yaml-tab-indent";
    const t = ln.trim();
    if (/^[|>][-+]?\d*$/.test((t.split(/:\s*/).slice(1).join(":") || "").trim()) && t.includes(":")) {
      blockScalarIndent = indent.length;
      continue;
    }
    if (/^-(\s|$)/.test(t)) {
      const item = t.replace(/^-\s*/, "");
      if (item && !/^["'\[{]/.test(item) && /:\s/.test(item) === false && /:[^\s/]/.test(item)) return "yaml-missing-space-after-colon";
      if (unbalancedQuotes(item)) return "yaml-unclosed-quote";
      continue;
    }
    const km = t.match(/^("[^"]+"|'[^']+'|[^:#]+?)\s*:(.*)$/);
    if (!km) {
      if (unbalancedQuotes(t)) return "yaml-unclosed-quote";
      if (/^[^:]+:\S/.test(t) && !/^[a-z]+:\/\//i.test(t)) return "yaml-missing-space-after-colon";
      return "yaml-invalid-line";
    }
    const value = km[2];
    if (value && !/^\s/.test(value) && value.trim()) return "yaml-missing-space-after-colon";
    if (unbalancedQuotes(value)) return "yaml-unclosed-quote";
    if (indent.length === 0) {
      const key = km[1].trim();
      if (seenTop.has(key)) return "yaml-duplicate-key";
      seenTop.add(key);
    }
  }
  return null;
}

function unbalancedQuotes(v: string): boolean {
  const s = (v || "").trim();
  if (!s) return false;
  if (s.startsWith('"')) {
    let closed = false;
    for (let i = 1; i < s.length; i++) {
      if (s[i] === "\\") { i++; continue; }
      if (s[i] === '"') { closed = true; break; }
    }
    return !closed;
  }
  if (s.startsWith("'")) {
    return !/^'(?:[^']|'')*'\s*(#.*)?$/.test(s);
  }
  return false;
}

export function parseFrontmatterKeys(block: string): Set<string> {
  const keys = new Set<string>();
  for (const ln of block.split(/\r?\n/)) {
    const m = ln.match(/^([^\s#:][^:]*?)\s*:/);
    if (m) keys.add(m[1].trim().replace(/^["']|["']$/g, ""));
  }
  return keys;
}

export function localIsoDate(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function findOverdueTodos(content: string, todayIso: string): string[] {
  const out: string[] = [];
  for (const line of content.split(/\r?\n/)) {
    if (!/^\s*[-*+]\s+\[\s\]/.test(line)) continue;
    const m = line.match(/(?:📅|⏳|due\s*:|deadline\s*:|@due\(|\bdue\b|\bdeadline\b)\s*[:：]?\s*(\d{4}-\d{2}-\d{2})/i);
    if (m && m[1] < todayIso) out.push(m[1]);
  }
  return out;
}

function isActiveStatus(fm: Record<string, unknown> | null | undefined, path: string): boolean {
  const st = String(fm?.status ?? "").trim().toLowerCase();
  if (["active", "in-progress", "in_progress", "doing", "wip", "\u8fdb\u884c\u4e2d", "\u6d3b\u8dc3"].includes(st)) return true;
  return false;
}

function folderOfPath(p: string): string {
  const i = p.lastIndexOf("/");
  return i < 0 ? "" : p.slice(0, i).toLowerCase();
}

function isExempt(p: string, exempt?: string[]): boolean {
  if (!exempt || exempt.length === 0) return false;
  const f = folderOfPath(p);
  return exempt.some((e) => e && f.split("/").includes(e.toLowerCase()));
}

function cleanLinkTarget(raw: string): string {
  return (raw || "").split("#")[0].split("|")[0].trim();
}

/** Inspect one note. `ctx` carries vault-wide indexes. */
export interface VaultIndex {
  incoming: Map<string, number>;
  byBasename: Map<string, string[]>;
  filePathsLower: Set<string>;
  fileBasenamesLower: Set<string>;
}

export function buildVaultIndex(notes: HealthNoteInput[], allFilePaths: string[]): VaultIndex {
  const incoming = new Map<string, number>();
  const byBasename = new Map<string, string[]>();
  for (const n of notes) {
    const k = n.basename.toLowerCase();
    const arr = byBasename.get(k) || [];
    arr.push(n.path);
    byBasename.set(k, arr);
    for (const t of n.resolvedOut) {
      if (t !== n.path) incoming.set(t, (incoming.get(t) || 0) + 1);
    }
  }
  const filePathsLower = new Set<string>();
  const fileBasenamesLower = new Set<string>();
  for (const p of allFilePaths) {
    const q = norm(p).toLowerCase();
    filePathsLower.add(q);
    fileBasenamesLower.add(q.split("/").pop() || q);
  }
  return { incoming, byBasename, filePathsLower, fileBasenamesLower };
}

export function inspectNote(n: HealthNoteInput, idx: VaultIndex, opt: HealthScanOptions): HealthFinding[] {
  const out: HealthFinding[] = [];
  const en = opt.enabled;
  const content = n.content || "";

  if (en.brokenLinks || en.brokenAttachments) {
    for (const raw of n.unresolved) {
      const t = cleanLinkTarget(raw);
      if (!t) continue;
      let decoded = t;
      try { decoded = decodeURIComponent(t); } catch { /* keep raw */ }
      if (ATTACHMENT_EXT.test(decoded)) {
        if (!en.brokenAttachments) continue;
        const low = norm(decoded).toLowerCase();
        const base = low.split("/").pop() || low;
        if (idx.filePathsLower.has(low) || idx.fileBasenamesLower.has(base)) continue;
        out.push({ path: n.path, check: "brokenAttachments", rule: "missing-attachment", severity: "warn", detail: decoded });
      } else {
        if (!en.brokenLinks) continue;
        out.push({ path: n.path, check: "brokenLinks", rule: "broken-wikilink", severity: "warn", detail: decoded });
      }
    }
  }

  if (en.orphans && !isExempt(n.path, opt.exemptFolders)) {
    const outCount = n.resolvedOut.filter((t) => t !== n.path).length + n.unresolved.length;
    const inCount = idx.incoming.get(n.path) || 0;
    if (outCount === 0 && inCount === 0) {
      out.push({ path: n.path, check: "orphans", rule: "orphan-note", severity: "warn" });
    }
  }

  if (en.emptyNotes && (n.size === 0 || content.trim().length === 0)) {
    out.push({ path: n.path, check: "emptyNotes", rule: "empty-note", severity: "warn" });
  }

  if (en.yaml) {
    const fm = extractFrontmatter(content);
    if (fm.present && !fm.closed) {
      out.push({ path: n.path, check: "yaml", rule: "yaml-unclosed", severity: "warn" });
    } else if (fm.present) {
      const err = validateYamlSyntax(fm.body);
      if (err) out.push({ path: n.path, check: "yaml", rule: err, severity: "warn" });
      else if (opt.requiredFrontmatterKeys.length > 0) {
        const keys = parseFrontmatterKeys(fm.body);
        const missing = opt.requiredFrontmatterKeys.filter((k) => k && !keys.has(k));
        if (missing.length > 0) out.push({ path: n.path, check: "yaml", rule: "yaml-missing-required-key", severity: "warn", detail: missing.join(", ") });
      }
    } else if (opt.requiredFrontmatterKeys.length > 0) {
      out.push({ path: n.path, check: "yaml", rule: "yaml-missing-required-key", severity: "warn", detail: opt.requiredFrontmatterKeys.join(", ") });
    }
  }

  if (en.duplicates) {
    const dups = idx.byBasename.get(n.basename.toLowerCase()) || [];
    if (dups.length > 1) {
      out.push({ path: n.path, check: "duplicates", rule: "duplicate-basename", severity: "warn", detail: dups.filter((p) => p !== n.path).slice(0, 4).join(" / "), count: dups.length });
    }
  }

  if (en.staleOverdue) {
    const days = Math.max(1, opt.staleDays || 30);
    if (isActiveStatus(n.frontmatter, n.path) && n.mtime > 0 && opt.now - n.mtime > days * DAY_MS) {
      out.push({ path: n.path, check: "staleOverdue", rule: "stale-active-note", severity: "warn", count: Math.floor((opt.now - n.mtime) / DAY_MS) });
    }
    const overdue = findOverdueTodos(content, localIsoDate(opt.now));
    if (overdue.length > 0) {
      out.push({ path: n.path, check: "staleOverdue", rule: "overdue-todo", severity: "warn", detail: overdue.sort()[0], count: overdue.length });
    }
  }

  if (en.secrets) {
    for (const rule of detectSecretRules(content)) {
      out.push({ path: n.path, check: "secrets", rule, severity: "alert" });
    }
  }

  if (en.protectedGuard && opt.protectedBaseline && isUnderProtectedPrefix(n.path, opt.protectedPaths)) {
    const base = opt.protectedBaseline.get(n.path);
    const stamp = `${n.mtime}:${n.size}`;
    if (base === undefined) {
      out.push({ path: n.path, check: "protectedGuard", rule: "protected-path-created", severity: "alert" });
    } else if (base !== stamp) {
      out.push({ path: n.path, check: "protectedGuard", rule: "protected-path-modified", severity: "alert" });
    }
  }

  if (en.syncConflicts && isSyncConflictName(n.basename)) {
    out.push({ path: n.path, check: "syncConflicts", rule: "sync-conflict-copy", severity: "warn" });
  }

  return out;
}

export function worstSeverity(findings: HealthFinding[]): HealthSeverity | null {
  let w: HealthSeverity | null = null;
  for (const f of findings) {
    if (f.severity === "alert") return "alert";
    w = "warn";
  }
  return w;
}

export type HealthPreset = "minimal" | "standard" | "full";

export function presetChecks(preset: HealthPreset): Record<HealthCheckId, boolean> {
  const all = (v: boolean) => Object.fromEntries(HEALTH_CHECK_IDS.map((k) => [k, v])) as Record<HealthCheckId, boolean>;
  if (preset === "full") return all(true);
  const r = all(false);
  if (preset === "minimal") {
    r.brokenLinks = true;
    r.secrets = true;
    r.protectedGuard = true;
    return r;
  }
  for (const k of HEALTH_CHECK_IDS) r[k] = k !== "orphans";
  return r;
}

/** Resolve the effective per-check toggles from settings (preset default + explicit overrides). */
export function effectiveHealthChecks(s: {
  phase1Preset?: string;
  healthChecks?: Partial<Record<string, boolean>>;
}): Record<HealthCheckId, boolean> {
  const preset = s.phase1Preset === "minimal" || s.phase1Preset === "full" ? s.phase1Preset : "standard";
  const base = presetChecks(preset);
  for (const k of HEALTH_CHECK_IDS) {
    const v = s.healthChecks?.[k];
    if (typeof v === "boolean") base[k] = v;
  }
  return base;
}

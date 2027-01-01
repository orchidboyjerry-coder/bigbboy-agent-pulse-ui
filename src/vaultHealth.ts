import { matchesRules, securityRules } from "./v24Guard";
import { putText, eraseText, kernel, words, plan } from "./pulseKernel";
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

export function detectSecretRules(content: string): string[] {
  if (!content || content.length < 12) return [];
  return securityRules().health.filter(r => r.re.test(content)).map(r => r.rule);
}

function norm(p: string): string {
  return (p || "").replace(/\\/g, "/").replace(/^\/+/, "");
}

export function isUnderProtectedPrefix(filePath: string, prefixes: string[]): boolean {
  return matchesRules(filePath, prefixes, true);
}

export function isSyncConflictName(name: string): boolean {
  const n = (name || "").toLowerCase();
  return (
    /conflicted copy/.test(n) ||
    /sync[-_ ]?conflict|\u540c\u6b65\u51b2\u7a81/.test(n) ||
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
  if (content.startsWith("---") || content.startsWith("\ufeff---")) {
    words(3); putText(content);
    try { kernel().frontmatter(content.length); }
    finally { eraseText(content.length); }
    const [start, end, closed] = words(3);
    if (start) return { present: true, closed: !!closed, body: content.slice(start, end), startLine: 1 };
  }
  return { present: false, closed: false, body: "", startLine: 0 };
}

/** Lightweight YAML syntax validation. Returns a rule name or null when OK. */
function analyzeYaml(block: string) {
  return plan<[string | null, string[]]>("yaml", block);
}

export function validateYamlSyntax(block: string): string | null { return analyzeYaml(block)[0]; }
export function patrolFormatIssue(content: string): string | null {
  if (!content.trim()) return "empty-note";
  const header = extractFrontmatter(content);
  if (!header.present) return null;
  return header.closed ? validateYamlSyntax(header.body) : "yaml-unclosed";
}
export function parseFrontmatterKeys(block: string): Set<string> { return new Set(analyzeYaml(block)[1]); }

export function localIsoDate(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function findOverdueTodos(content: string, todayIso: string): string[] {
  if (!content.includes("[")) return [];
  const size = 4 + Math.floor(content.length / 15);
  words(size); putText(content, todayIso);
  try { kernel().note_metrics(content.length, todayIso.length, 1); }
  finally { eraseText(content.length + todayIso.length); }
  const raw = words(size);
  return Array.from({ length: raw[3] }, (_, i) => content.slice(raw[4 + i], raw[4 + i] + 10));
}

function isActiveStatus(fm: Record<string, unknown> | null | undefined): boolean {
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

// File identities and counts only. The shared kernel does not receive titles or bodies.
export function linkDegrees(links:Record<string,Record<string,number>> | undefined, files:readonly {path:string}[], excludes?: (path: string) => boolean) {
  const index=new Map<string,number>(), incoming=new Map<string,number>(), outgoing=new Map<string,number>();
  files.forEach((f,i)=>index.set(f.path,i));
  const pairs:number[]=[];
  for(const [src,targets] of Object.entries(links ?? {})) {
    if (excludes?.(src)) continue;
    const from=index.get(src) ?? 0xffffffff;
    for(const dest of Object.keys(targets || {})) if(targets[dest]>0 && !excludes?.(dest))
      pairs.push(from,index.get(dest) ?? 0xffffffff);
  }
  const n=files.length;
  const data=words(2*n+pairs.length);
  data.set(pairs,2*n);
  kernel().note_degrees(n,pairs.length/2);
  files.forEach(({path},i)=>{
    if(data[i*2]) incoming.set(path,data[i*2]);
    if(data[i*2+1]) outgoing.set(path,data[i*2+1]);
  });
  return { incoming, outgoing };
}

type LinkRow = Pick<HealthNoteInput, "path" | "resolvedOut">;
export function incomingLinks(rows: LinkRow[], allowSelf: boolean) {
  let count = 0;
  for (const row of rows) count += row.resolvedOut.length;
  const v = words(count * 4);
  const targets = new Map<string, number>();
  let j = count * 2;
  for (const row of rows) for (const to of row.resolvedOut) {
    if (!targets.has(to)) targets.set(to, targets.size);
    const id = targets.get(to)!;
    v[j++] = row.path === to ? id : 0xffffffff;
    v[j++] = id;
  }
  kernel().incoming(count * 2, count, +allowSelf);
  for (const [key, i] of targets) {
    if (v[i]) targets.set(key, v[i]);
    else targets.delete(key);
  }
  return targets;
}

export function buildVaultIndex(notes: Pick<HealthNoteInput, "path" | "basename" | "resolvedOut">[], allFilePaths: string[]): VaultIndex {
  const incoming = incomingLinks(notes, false);
  const byBasename = new Map<string, string[]>();
  for (const n of notes) {
    const k = n.basename.toLowerCase();
    const arr = byBasename.get(k) || [];
    arr.push(n.path);
    byBasename.set(k, arr);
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

  const duplicate = en.duplicates ? idx.byBasename.get(n.basename.toLowerCase()) ?? [] : [];
  const orphan = en.orphans && !n.unresolved.length && !idx.incoming.get(n.path) &&
    !isExempt(n.path, opt.exemptFolders) && !n.resolvedOut.some(t => t !== n.path);
  const guard = en.protectedGuard && opt.protectedBaseline && isUnderProtectedPrefix(n.path, opt.protectedPaths);
  const base = guard ? opt.protectedBaseline!.get(n.path) : undefined;
  const changed = guard ? (base === undefined ? 1 : base === `${n.mtime}:${n.size}` ? 0 : 2) : 0;
  const flags = kernel().note_flags(checkMask(en), +orphan, +(en.emptyNotes && (n.size === 0 || !content.trim())),
    duplicate.length, +(en.staleOverdue && n.mtime > 0 && isActiveStatus(n.frontmatter)), opt.now - n.mtime,
    opt.staleDays || 30, changed, +(en.syncConflicts && isSyncConflictName(n.basename)));
  if (flags & 4) out.push({ path: n.path, check: "orphans", rule: "orphan-note", severity: "warn" });
  if (flags & 8) {
    out.push({ path: n.path, check: "emptyNotes", rule: "empty-note", severity: "warn" });
  }

  if (en.yaml) {
    const fm = extractFrontmatter(content);
    if (fm.present && !fm.closed) {
      out.push({ path: n.path, check: "yaml", rule: "yaml-unclosed", severity: "warn" });
    } else if (fm.present) {
      const [err, names] = analyzeYaml(fm.body);
      if (err) out.push({ path: n.path, check: "yaml", rule: err, severity: "warn" });
      else if (opt.requiredFrontmatterKeys.length > 0) {
        const keys = new Set(names);
        const missing = opt.requiredFrontmatterKeys.filter((k) => k && !keys.has(k));
        if (missing.length > 0) out.push({ path: n.path, check: "yaml", rule: "yaml-missing-required-key", severity: "warn", detail: missing.join(", ") });
      }
    } else if (opt.requiredFrontmatterKeys.length > 0) {
      out.push({ path: n.path, check: "yaml", rule: "yaml-missing-required-key", severity: "warn", detail: opt.requiredFrontmatterKeys.join(", ") });
    }
  }

  if (flags & 32) {
    const dups = duplicate;
      out.push({ path: n.path, check: "duplicates", rule: "duplicate-basename", severity: "warn", detail: dups.filter((p) => p !== n.path).slice(0, 4).join(" / "), count: dups.length });
  }
  if (en.staleOverdue) {
    if (flags & 64) {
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

  if (flags & 256) {
    out.push({ path: n.path, check: "protectedGuard", rule: changed === 1 ? "protected-path-created" : "protected-path-modified", severity: "alert" });
  }
  if (flags & 512) {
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

function checkMask(flags: Partial<Record<HealthCheckId, boolean>>) {
  let n = 0;
  for (let i = 0; i < HEALTH_CHECK_IDS.length; i++)if (flags[HEALTH_CHECK_IDS[i]]) n |= 1 << i;
  return n;
}
function resolveChecks(preset: HealthPreset, overrides: Partial<Record<string, boolean>> = {}) {
  let mask = 0;
  for (let i = 0; i < HEALTH_CHECK_IDS.length; i++)if (typeof overrides[HEALTH_CHECK_IDS[i]] === "boolean") mask |= 1 << i;
  const n = kernel().health_preset(preset === "minimal" ? 0 : preset === "full" ? 2 : 1, mask, checkMask(overrides));
  return Object.fromEntries(HEALTH_CHECK_IDS.map((key, i) => [key, !!(n & (1 << i))])) as Record<HealthCheckId, boolean>;
}
export function presetChecks(preset: HealthPreset) {
  return resolveChecks(preset);
}

/** Resolve the effective per-check toggles from settings (preset default + explicit overrides). */
export function effectiveHealthChecks(s: {
  phase1Preset?: string;
  healthChecks?: Partial<Record<string, boolean>>;
}): Record<HealthCheckId, boolean> {
  const preset = s.phase1Preset === "minimal" || s.phase1Preset === "full" ? s.phase1Preset : "standard";
  return resolveChecks(preset, s.healthChecks);
}

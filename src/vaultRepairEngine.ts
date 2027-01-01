import { getFeatureStrings, getRuntimeStrings } from "./i18n";
import type { LangCode } from "./i18n";
import { isPathProtected } from "./types";
import { App, TFile } from "obsidian";
import { detectSecretRisk } from "./nodeTelemetry";
import { plan, kernel, words } from "./pulseKernel";
import { linkDegrees } from "./vaultHealth";
import { healthFiles, healthScope } from "./healthScope";
import { fileKey, fileIdentity } from "./localNotes";

export { isPathProtected };

export type RepairTier = "auto" | "confirm" | "blocked";
export type RepairCategory = "links" | "structure" | "security" | "taxonomy";

export interface RepairCandidateAction {
  id: string;
  label: string;
  kind: "relink" | "append-link";
  fromToken?: string;
  toTarget: string;
}

export interface RepairIssue {
  id: string;
  path: string;
  title: string;
  category: RepairCategory;
  tier: RepairTier;
  code: string;
  summary: string;
  /** Plain-language explanation of WHY this item cannot be auto-fixed (for confirm/blocked tiers) */
  whyCannotAutoFix: string;
  /** Concrete next-step hint for the user */
  suggestedNextStep: string;
  /** Machine-executable auto-fix payload for tier === "auto" */
  autoFix?:
    | { kind: "strip-control-chars" }
    | { kind: "fix-yaml-tabs" }
    | { kind: "relink-exact"; fromRaw: string; toTarget: string }
    | { kind: "normalize-tag"; fromTag: string; toTag: string };
  /** Optional 0-based line index for exact-line jump */
  line?: number;
  /** Interactive 1-click choices for tier === "confirm" */
  candidates?: RepairCandidateAction[];
}

export interface RepairScanReport {
  scannedAt: number;
  totalNotes: number;
  issues: RepairIssue[];
  counts: {
    auto: number;
    confirm: number;
    blocked: number;
    total: number;
  };
  /** Highest severity tier per note path for 3-color graph overlay */
  nodeSeverity: Map<string, RepairTier>;
}

interface UndoEntry {
  path: string;
  beforeContent: string;
  fileKey?: string;
  edit?: { at: number; removed: number; inserted: string };
}

export interface RepairUndoResult extends RunStatus {
  restored: string[];
  conflicts: string[];
  unavailable: string[];
}

export interface RepairUndoSnapshot {
  createdAt: number;
  entries: UndoEntry[];
}

export interface AutoFixExecutionResult extends RunStatus {
  fixedCount: number;
  fixedPaths: string[];
  skippedProtected: number;
  skippedChanged: number;
  undoSnapshot: RepairUndoSnapshot;
}

function undoPath(app: App) {
  return `${app.vault.configDir || ".obsidian"}/plugins/bigbboy-agent-pulse-ui/last-repair-undo.json`;
}
export const MAX_UNDO_ROUNDS = 3;

interface ScanStamp { file: TFile; key: string; fingerprint: string; }
const scannedFiles = new WeakMap<RepairIssue, ScanStamp>();
type LinkChoice = [clean: string, action: number, count: number, ids: number[]];
function catalog(files: TFile[], tags: string[], queries: [string, boolean][]) {
  const [aliases, choices] = plan<[[string, string][], LinkChoice[]]>("repair-catalog",
    [queries.length ? files.map(f => f.basename) : [], tags, queries]);
  return { aliases: new Map(aliases), choices };
}

type Action = NonNullable<RepairIssue["autoFix"]> | RepairCandidateAction;
interface Target {
  file: TFile;
  path: string;
  name: string;
  raw?: string;
  key: string;
  fingerprint: string;
}
const destinations = new WeakMap<Action, Target>();

// Intersect Rust's editable text with the host's precise token locations.
// A missing cache is normal during startup. An available but inconsistent
// entry must not authorize another occurrence in the note.
function scoped(app: App, file: TFile, content: string, action: Action) {
  const cache = app.metadataCache?.getFileCache?.(file);
  if (!cache) return action;
  const positions: number[] = [];
  if (action.kind === "normalize-tag") {
    for (const t of cache.tags || []) {
      const at = t.position?.start?.offset;
      if (t.tag === action.fromTag && Number.isInteger(at) && content.startsWith(t.tag, at)) positions.push(at);
    }
  } else if (action.kind === "relink" || action.kind === "relink-exact") {
    for (const link of [...(cache.links || []), ...(cache.embeds || [])]) {
      const at = link.position?.start?.offset;
      if (!Number.isInteger(at) || !link.original || !content.startsWith(link.original, at)) continue;
      const prefix = link.original.startsWith("!") ? 1 : 0;
      if (link.original.startsWith("[[",prefix)) positions.push(at + prefix);
    }
  } else return action;
  return { ...action, positions: positions.sort((a,b) => a-b) };
}

type Protection = string[] | (() => string[]);
function locked(path: string, paths: Protection): boolean {
  return isPathProtected(path, typeof paths === "function" ? paths() : paths);
}

// Coordinate the complete read / process / undo-log transaction for one vault.
// A failed attempt cannot poison the next operation. No lock across vaults.
const pendingRepairs = new WeakMap<App["vault"], Promise<void>>();
function serial<T>(app: App, work: () => Promise<T>): Promise<T> {
  const vault = app.vault;
  const result = (pendingRepairs.get(vault) || Promise.resolve()).then(work);
  const end = result.then(() => { }, () => { });
  pendingRepairs.set(vault, end);
  void end.then(() => { if (pendingRepairs.get(vault) === end) pendingRepairs.delete(vault) });
  return result;
}

async function fingerprint(body: string) {
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    const bytes = await subtle.digest("SHA-256", new TextEncoder().encode(body));
    return String.fromCharCode(...new Uint8Array(bytes));
  }
  const desktop = typeof window !== "undefined" && (window as Window & { require?: NodeRequire }).require;
  if (!desktop) throw new Error("SHA-256 unavailable");
  return desktop("node:crypto").createHash("sha256").update(body).digest("latin1");
}
async function sameRevision(app: App, issues: RepairIssue[], file: TFile, content: string) {
  let digest: string | undefined;
  for (const it of issues) {
    const origin = scannedFiles.get(it);
    if (!origin) continue;
    if (!origin.key || origin.file !== file || file.path !== it.path || origin.key !== fileKey(app, file)) return false;
    digest ??= await fingerprint(content);
    if (digest !== origin.fingerprint) return false;
  }
  return true;
}
interface ProposedChange { next: string; count: number; edit: NonNullable<UndoEntry["edit"]> }
function undoText(entry: UndoEntry, current: string): string | null {
  return entry.edit ? plan<string | null>("undo", [entry.beforeContent, entry.edit, current]) : null;
}

// Abort a no-op or conflict without writing the same bytes or touching timestamps.
const skipWrite = Symbol("unchanged");
export function unsavedEdit(app: App, file: TFile, current: string): boolean {
  return (app.workspace?.getLeavesOfType("markdown") || []).some(leaf => {
    const view = leaf.view as import("obsidian").MarkdownView;
    return view.file === file && view.getMode?.() === "source" &&
      view.editor.getValue().replace(/\r\n/g, "\n") !== current.replace(/\r\n/g, "\n");
  });
}
// Only the names referenced by this batch are re-indexed. Content reads and
// physical IDs are limited to the exact source and destination files.
class RepairTargets {
  private byName?: Map<string, { rule: number; only?: TFile }>;
  private names = new Set<string>();
  private reference = new Map<TFile, {version:string; content:string; digest:string}>();
  private refs: import("obsidian").EventRef[] = [];
  private tagRef?: import("obsidian").EventRef;
  private aliases?: Map<string, string>;
  constructor(private app: App, actions: Action[]) {
    for (const a of actions) if (a.kind === "relink-exact") this.names.add(a.fromRaw);
    const vault = app.vault;
    const tags = actions.some(a => a.kind === "normalize-tag");
    if ((!tags && !actions.some(a => destinations.has(a))) || !vault.on || !vault.offref) return;
    const cache = app.metadataCache;
    if (tags && typeof cache?.on === "function" && typeof cache.offref === "function") {
      this.tagRef = cache.on("changed", () => { this.aliases = undefined });
    }
    const invalidate = (file: unknown) => {
      this.aliases = undefined;
      this.byName = undefined;
      if (file instanceof TFile) this.reference.delete(file);
    };
    this.refs.push(vault.on("create", invalidate), vault.on("delete", invalidate),
      vault.on("rename", invalidate), vault.on("modify", file => {
        this.aliases = undefined;
        if (file instanceof TFile) this.reference.delete(file);
      }));
  }
  close() {
    for (const ref of this.refs) this.app.vault.offref(ref);
    if (this.tagRef) this.app.metadataCache.offref(this.tagRef);
  }
  // A source fingerprint alone cannot certify the current preferred case.
  // Reuse the Rust scan rule against host metadata, without any body reads.
  private tagTarget(from: string) {
    if (!this.aliases || !this.tagRef) {
      const tags: string[] = [];
      for (const file of healthFiles(this.app)) {
        for (const item of this.app.metadataCache.getFileCache(file)?.tags || []) tags.push(item.tag);
      }
      this.aliases = catalog([], tags, []).aliases;
    }
    return this.aliases.get(from);
  }
  private unique(raw: string) {
    if (!this.byName || !this.refs.length) {
      const files = healthFiles(this.app);
      const inputs = Array.from(this.names, (n): [string,boolean] => [n,false]);
      const { choices } = catalog(files, [], inputs);
      this.byName = new Map(choices.map(([name,rule,,ids]) => [name,{rule, only:files[ids[0]]}]));
    }
    return this.byName.get(raw);
  }
  async verify(issue: RepairIssue, action: Action) {
    if (healthScope(this.app).excludes(issue.path)) return false;
    if (action.kind === "normalize-tag") return this.valid(issue, action);
    const ref = destinations.get(action);
    if (!ref) return action.kind !== "relink-exact" && action.kind !== "relink" &&
      !(action.kind === "append-link" && scannedFiles.has(issue));
    if (!ref.key || healthScope(this.app).excludes(ref.file.path)) return false;
    try {
      if (!this.reference.has(ref.file)) {
        const before = fileIdentity(this.app,ref.file);
        if (before.key !== ref.key) return false;
        const content = await this.app.vault.read(ref.file);
        const digest = await fingerprint(content);
        this.reference.set(ref.file, {version:before.version, content, digest});
      }
      return this.valid(issue,action);
    } catch { return false; }
  }
  valid(issue: RepairIssue, action: Action): boolean {
    if (action.kind === "normalize-tag") return this.tagTarget(action.fromTag) === action.toTag;
    const ref = destinations.get(action);
    if (!ref || !("toTarget" in action)) return true;
    const cache = this.app.metadataCache, prior = this.reference.get(ref.file);
    if (!prior || action.toTarget !== ref.name || ref.path !== ref.file.path ||
        this.app.vault.getAbstractFileByPath(ref.path) !== ref.file) return false;
    const mark = fileIdentity(this.app,ref.file);
    const auto = action.kind === "relink-exact";
    const choice = auto ? this.unique(action.fromRaw) : undefined;
    const resolver = cache.getFirstLinkpathDest?.bind(cache);
    const destination = resolver ? resolver(ref.name,issue.path) : ref.file;
    const outstanding = !ref.raw || (Object.prototype.hasOwnProperty.call(cache.unresolvedLinks?.[issue.path] || {}, ref.raw) &&
      !resolver?.(ref.raw.split(/[#|]/)[0].trim(),issue.path));
    return kernel().valid_relink(+auto,choice?.rule || 0,
      +(mark.key === ref.key && prior.version === mark.version && prior.digest === ref.fingerprint),
      +(destination === ref.file && (!auto || choice?.only === ref.file)), +outstanding,
      +(ref.raw === undefined && !!cache.resolvedLinks?.[issue.path]?.[ref.file.path]),
      +unsavedEdit(this.app,ref.file,prior.content)) !== 0;
  }
}

interface PlannedRepair {
  file: TFile;
  entry: UndoEntry;
  patch: ProposedChange;
  fixes: { issue: RepairIssue; action: Action }[];
}
async function prepareRepair(app: App, targets: RepairTargets, file: TFile,
  fixes: PlannedRepair["fixes"], guards: Protection): Promise<PlannedRepair | null> {
  const path = file.path;
  if (!fixes.length || locked(path, guards) || typeof app.vault.process !== "function") return null;
  const key = fileKey(app,file);
  const before = await app.vault.read(file);
  const issues = fixes.map(x => x.issue);
  if (unsavedEdit(app,file,before) || !await sameRevision(app,issues,file,before)) return null;
  const valid: PlannedRepair["fixes"] = [];
  for (const f of fixes) if (await targets.verify(f.issue, f.action)) valid.push(f);
  if (!valid.length || file.path !== path || fileKey(app,file) !== key) return null;
  const patch = plan<ProposedChange | null>("repair", [before, valid.map(f => scoped(app,file,before,f.action))]);
  if (!patch || patch.next === before) return null;
  const entry = {path, fileKey:key, beforeContent: before, edit:patch.edit};
  return { file, entry, patch, fixes: valid };
}

async function commitRepair(app: App, targets: RepairTargets, job: PlannedRepair, guards: Protection) {
  const {file, entry, patch, fixes} = job;
  const path = entry.path;
  await app.vault.process(file, current => {
    if (current !== entry.beforeContent || locked(path,guards) || unsavedEdit(app,file,current) ||
        file.path !== path || app.vault.getAbstractFileByPath(path) !== file ||
        fileKey(app,file) !== entry.fileKey || !fixes.every(x => targets.valid(x.issue,x.action))) throw skipWrite;
    return patch.next;
  });
}

function normPath(p: string): string {
  return p.replace(/\\/g, "/").replace(/^\/+/, "");
}

function findLineOfPattern(content: string, needle: string | RegExp): number | undefined {
  if (!content) return undefined;
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (typeof needle === "string") {
      if (lines[i].includes(needle)) return i;
    } else if (needle.test(lines[i])) {
      return i;
    }
  }
  return undefined;
}

/** Pure rolling undo stack helper (keeps at most maxRounds = 3 latest snapshots). */
export function pushRollingUndo(
  history: RepairUndoSnapshot[],
  snap: RepairUndoSnapshot,
  maxRounds = MAX_UNDO_ROUNDS
): RepairUndoSnapshot[] {
  const next = [...history, snap];
  return next.length > maxRounds ? next.slice(next.length - maxRounds) : next;
}

function severityRank(t: RepairTier): number {
  if (t === "blocked") return 3;
  if (t === "confirm") return 2;
  return 1;
}

function pushNodeSeverity(map: Map<string, RepairTier>, path: string, tier: RepairTier): void {
  const cur = map.get(path);
  if (!cur || severityRank(tier) > severityRank(cur)) {
    map.set(path, tier);
  }
}

function hasIllegalControlChars(text: string): boolean {
  if (text.charCodeAt(0) === 0xfeff) return true;
  // Exclude \t (0x09), \n (0x0A), \r (0x0D)
  return /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(text);
}

/**
 * Full read-only 4-category Vault health scan for Repair Mode.
 * Never mutates files; strictly respects protectedPaths.
 */
export async function scanVaultForRepair(
  app: App,
  protectedPaths: string[],
  lang: LangCode = "zh",
  read: (file:TFile) => Promise<string> = file => app.vault.cachedRead(file)
): Promise<RepairScanReport> {
  const F = getFeatureStrings(lang);
  const files = healthFiles(app);
  const { excludes } = healthScope(app);
  const issues: RepairIssue[] = [];
  const nodeSeverity = new Map<string, RepairTier>();

  // Build fast basename & lowercase indices for link resolution and duplicate detection
  const byBasename = new Map<string, TFile[]>();
  const folderFiles = new Map<string, TFile[]>();

  for (const f of files) {
    const base = f.basename;
    const list1 = byBasename.get(base) || [];
    list1.push(f);
    byBasename.set(base, list1);

    const dir = f.parent?.path || "";
    const fl = folderFiles.get(dir) || [];
    fl.push(f);
    folderFiles.set(dir, fl);
  }

  // Graph link maps (resolved & unresolved)
  const resolvedLinks = app.metadataCache.resolvedLinks || {};
  const unresolvedLinks = app.metadataCache.unresolvedLinks || {};
  const {incoming:incomingCount, outgoing:outgoingCount}=linkDegrees(resolvedLinks,files,excludes);
  const recommendations = new Map<string, TFile[]>();
  const candidates = (dir: string) => {
    const known = recommendations.get(dir);
    if (known) return known;
    const group = folderFiles.get(dir) ?? [], v = words(group.length * 2);
    for (let i = 0; i < group.length; i++) {
      const file = group[i];
      v[2 * i] = (incomingCount.get(file.path) || 0) + (outgoingCount.get(file.path) || 0);
      v[2 * i + 1] = +/索引|index|moc|总览|目录/i.test(file.basename);
    }
    const count = kernel().peer_candidates(group.length);
    const best = Array.from({ length: count }, (_, i) => group[v[i]]);
    recommendations.set(dir, best); return best;
  };

  // Duplicate basename conflicts
  for (const [base, dupFiles] of byBasename.entries()) {
    if (dupFiles.length < 2) continue;
    const pathPreview = dupFiles.slice(0, 3).map((d) => d.path).join(" / ");
    for (const df of dupFiles) {
      const prot = isPathProtected(df.path, protectedPaths);
      const tier: RepairTier = prot ? "blocked" : "confirm";
      issues.push({
        id: `dup:${df.path}`,
        path: df.path,
        title: df.basename,
        category: "links",
        tier,
        code: "duplicate-basename",
        summary: F.issDupSummary(dupFiles.length, base, pathPreview),
        whyCannotAutoFix: prot
          ? F.issDupWhyProt
          : F.issDupWhy,
        suggestedNextStep: F.issDupNext,
      });
      pushNodeSeverity(nodeSeverity, df.path, tier);
    }
  }

  // Pass 1: Collect tag casing frequencies across the whole vault
  const tags: string[] = [];
  const fileContents = new Map<string, string>();
  const readFiles = new Map<string, TFile>();

  for (const f of files) {
    let content = "";
    try {
      content = await read(f);
    } catch {
      continue;
    }
    fileContents.set(f.path, content);
    readFiles.set(f.path, f);

    for (const t of app.metadataCache.getFileCache(f)?.tags || []) tags.push(t.tag);
  }

  const requests: [string, boolean][] = [];
  const groups = new Map<TFile, number[]>();
  for (const file of files) {
    const names = Object.keys(unresolvedLinks[file.path] || {});
    if (!names.length) continue;
    const protectedFile = isPathProtected(file.path, protectedPaths);
    groups.set(file, names.map(name => requests.push([name, protectedFile])-1));
  }
  const { aliases, choices } = catalog(files, tags, requests);
  const recordIdFiles = new Map<string, TFile[]>();
  const targetFiles = new Map<Action, {file: TFile; raw?: string}>();

  // Pass 2: Per-file deep inspection across all 4 categories
  for (const f of files) {
    const content = fileContents.get(f.path);
    if (content === undefined) continue;
    const prot = isPathProtected(f.path, protectedPaths);
    const cache = app.metadataCache.getFileCache(f);

    // 1) Security: secret / token / password risk -> ALWAYS RED (blocked)
    if (detectSecretRisk(content)) {
      issues.push({
        id: `sec:${f.path}`,
        path: f.path,
        title: f.basename,
        category: "security",
        tier: "blocked",
        code: "secret-risk",
        summary: F.issSecretSummary,
        whyCannotAutoFix:
          F.issSecretWhy,
        suggestedNextStep: F.issSecretNext,
      });
      pushNodeSeverity(nodeSeverity, f.path, "blocked");
    }

    // 2) Structure: hidden control chars / BOM -> GREEN (auto) unless protected
    if (hasIllegalControlChars(content)) {
      const tier: RepairTier = prot ? "blocked" : "auto";
      issues.push({
        id: `ctrl:${f.path}`,
        path: f.path,
        title: f.basename,
        category: "structure",
        tier,
        code: "control-chars",
        summary: F.issCtrlSummary,
        whyCannotAutoFix: prot
          ? F.issCtrlWhyProt
          : "",
        suggestedNextStep: prot ? F.issCtrlNextProt : F.issCtrlNextAuto,
        autoFix: prot ? undefined : { kind: "strip-control-chars" },
      });
      pushNodeSeverity(nodeSeverity, f.path, tier);
    }

    // 3) Structure: empty stub note (0 bytes or whitespace-only) -> YELLOW (confirm)
    if (content.trim().length === 0) {
      const tier: RepairTier = prot ? "blocked" : "confirm";
      issues.push({
        id: `empty:${f.path}`,
        path: f.path,
        title: f.basename,
        category: "structure",
        tier,
        code: "empty-note",
        summary: F.issEmptySummary,
        whyCannotAutoFix:
          F.issEmptyWhy,
        suggestedNextStep: F.issEmptyNext,
      });
      pushNodeSeverity(nodeSeverity, f.path, tier);
    }

    // 3b) Structure: lingering Untitled / 未命名* draft note -> YELLOW (confirm)
    if (/^(untitled|未命名)(\s*\d*)?$/i.test(f.basename.trim())) {
      const tier: RepairTier = prot ? "blocked" : "confirm";
      issues.push({
        id: `draft:${f.path}`,
        path: f.path,
        title: f.basename,
        category: "structure",
        tier,
        code: "untitled-draft",
        summary: F.issDraftSummary,
        whyCannotAutoFix: F.issDraftWhy,
        suggestedNextStep: F.issDraftNext,
      });
      pushNodeSeverity(nodeSeverity, f.path, tier);
    }

    // Collect frontmatter record_id for duplicate key detection
    const rawRecId = cache?.frontmatter?.record_id;
    if (typeof rawRecId === "string" || typeof rawRecId === "number") {
      const recKey = String(rawRecId).trim();
      if (recKey) {
        const list = recordIdFiles.get(recKey) || [];
        list.push(f);
        recordIdFiles.set(recKey, list);
      }
    }

    // 4) Structure: YAML frontmatter syntax / tab indentation check
    if (content.startsWith("---") || content.startsWith("\ufeff---")) {
      // Only the first possible frontmatter block is needed for diagnosis.
      // A multiline quote can keep it open; then let the parser see the rest.
      const boundary = /\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(content);
      const prefix = boundary ? content.slice(0, boundary.index + boundary[0].length) : content;
      type Header = [number, number, boolean, number[]] | null;
      let h = plan<Header>("header", prefix);
      if (h && !h[2] && prefix !== content) h = plan<Header>("header", content);
      if (h && !h[2]) {
        issues.push({
          id: `yaml-unclosed:${f.path}`,
          path: f.path,
          title: f.basename,
          category: "structure",
          tier: prot ? "blocked" : "confirm",
          code: "yaml-unclosed",
          summary: F.issYamlUnclosedSummary,
          whyCannotAutoFix:
            F.issYamlUnclosedWhy,
          suggestedNextStep: F.issYamlUnclosedNext,
        });
        pushNodeSeverity(nodeSeverity, f.path, prot ? "blocked" : "confirm");
      } else {
        if (h?.[3].length) {
          const tier: RepairTier = prot ? "blocked" : "auto";
          issues.push({
            id: `yaml-tabs:${f.path}`,
            path: f.path,
            title: f.basename,
            category: "structure",
            tier,
            code: "yaml-tabs",
            line: h[3][0],
            summary: F.issYamlTabsSummary,
            whyCannotAutoFix: prot ? F.issYamlTabsWhyProt : "",
            suggestedNextStep: prot ? F.issYamlTabsNextProt : F.issYamlTabsNextAuto,
            autoFix: prot ? undefined : { kind: "fix-yaml-tabs" },
          });
          pushNodeSeverity(nodeSeverity, f.path, tier);
        }
      }
    }

    // 5) Structure: frontmatter claims done/completed, but body still has unchecked `- [ ]`
    const fmStatus = String(cache?.frontmatter?.status || "").toLowerCase();
    if (["done", "completed", "closed", "已完成", "已完结"].includes(fmStatus)) {
      const openTodos = (content.match(/^\s*-\s+\[\s\]\s+/gm) || []).length;
      if (openTodos > 0) {
        issues.push({
          id: `contradict:${f.path}`,
          path: f.path,
          title: f.basename,
          category: "structure",
          tier: "confirm",
          code: "status-contradiction",
          summary: F.issContradictSummary(String(cache?.frontmatter?.status ?? ""), openTodos),
          whyCannotAutoFix:
            F.issContradictWhy,
          suggestedNextStep: F.issContradictNext,
        });
        pushNodeSeverity(nodeSeverity, f.path, "confirm");
      }
    }

    // 6) Links: broken wikilinks & missing attachments
    for (const q of groups.get(f) || []) {
      const [cleanTarget, action, matches, ids] = choices[q];
      if (!cleanTarget) continue;
      const raw = requests[q][0];
      if (action === 1) {
        issues.push({
          id: `att:${f.path}:${cleanTarget}`,
          path: f.path,
          title: f.basename,
          category: "security",
          tier: "confirm",
          code: "missing-attachment",
          summary: F.issMissingAttSummary(cleanTarget),
          whyCannotAutoFix:
            F.issMissingAttWhy,
          suggestedNextStep: F.issMissingAttNext,
        });
        pushNodeSeverity(nodeSeverity, f.path, "confirm");
        continue;
      }

      if (action === 2) {
        const dest = files[ids[0]];
        const autoFix = { kind: "relink-exact" as const, fromRaw: cleanTarget, toTarget: dest.basename };
        targetFiles.set(autoFix, {file:dest, raw});
        issues.push({
          id: `relink:${f.path}:${cleanTarget}`,
          path: f.path,
          title: f.basename,
          category: "links",
          tier: "auto",
          code: "broken-link-unique",
          summary: F.issBrokenUniqueSummary(cleanTarget, dest.basename),
          whyCannotAutoFix: "",
          suggestedNextStep: F.issBrokenUniqueNext,
          autoFix,
        });
        pushNodeSeverity(nodeSeverity, f.path, "auto");
      } else if (action === 3) {
        const cands = ids.map((id,idx) => {
          const file=files[id], toTarget=file.path.replace(/\.md$/i,"");
          const action = {id:"c-"+idx, label:F.candRelink(toTarget), kind:"relink" as const, fromToken:cleanTarget, toTarget};
          targetFiles.set(action,{file,raw});
          return action;
        });
        issues.push({
          id: `ambig:${f.path}:${cleanTarget}`,
          path: f.path,
          title: f.basename,
          category: "links",
          tier: prot ? "blocked" : "confirm",
          code: "broken-link-ambiguous",
          summary: F.issBrokenAmbigSummary(cleanTarget, matches),
          whyCannotAutoFix: prot
            ? F.issBrokenAmbigWhyProt
            : F.issBrokenAmbigWhy,
          suggestedNextStep: F.issBrokenAmbigNext,
          candidates: prot ? undefined : cands,
        });
        pushNodeSeverity(nodeSeverity, f.path, prot ? "blocked" : "confirm");
      } else {
        // 0 matches in vault
        issues.push({
          id: `dead:${f.path}:${cleanTarget}`,
          path: f.path,
          title: f.basename,
          category: "links",
          tier: "confirm",
          code: "broken-link-missing",
          summary: F.issBrokenMissingSummary(cleanTarget),
          whyCannotAutoFix:
            F.issBrokenMissingWhy,
          suggestedNextStep: F.issBrokenMissingNext,
        });
        pushNodeSeverity(nodeSeverity, f.path, "confirm");
      }
    }

    // 7) Links: orphan node (0 incoming + 0 outgoing) -> YELLOW (confirm) with smart recommendations
    const inC = incomingCount.get(f.path) || 0;
    const outC = outgoingCount.get(f.path) || 0;
    if (inC === 0 && outC === 0 && content.trim().length > 0) {
      const dir = f.parent?.path || "";
      const peers = candidates(dir).filter(p => p.path !== f.path);
      const cands: RepairCandidateAction[] = peers.slice(0, 2).map((peer, idx) => ({
        id: `orb-${idx}`,
        label: F.candAppendLink(peer.basename),
        kind: "append-link",
        toTarget: peer.basename,
      }));
      cands.forEach((action,i) => targetFiles.set(action,{file:peers[i]}));
      issues.push({
        id: `orphan:${f.path}`,
        path: f.path,
        title: f.basename,
        category: "links",
        tier: prot ? "blocked" : "confirm",
        code: "orphan-node",
        summary: F.issOrphanSummary,
        whyCannotAutoFix: prot
          ? F.issOrphanWhyProt
          : F.issOrphanWhy,
        suggestedNextStep:
          cands.length > 0 && !prot
            ? F.issOrphanNextCand
            : F.issOrphanNextManual,
        candidates: prot ? undefined : cands,
      });
      pushNodeSeverity(nodeSeverity, f.path, prot ? "blocked" : "confirm");
    }

    // 8) Taxonomy: mixed-case duplicate tags -> GREEN (auto) unless protected
    const fileTags = cache?.tags || [];
    const seenTags = new Set<string>();
    for (const t of fileTags) {
      const rawTag = t.tag;
      const best = aliases.get(rawTag);
      if (best && best !== rawTag && !seenTags.has(rawTag)) {
        seenTags.add(rawTag);
        const tier: RepairTier = prot ? "blocked" : "auto";
        issues.push({
          id: `tag:${f.path}:${rawTag}`,
          path: f.path,
          title: f.basename,
          category: "taxonomy",
          tier,
          code: "mixed-case-tag",
          line: findLineOfPattern(content, rawTag),
          summary: F.issMixedTagSummary(rawTag, best),
          whyCannotAutoFix: prot ? F.issYamlTabsWhyProt : "",
          suggestedNextStep: prot ? F.issMixedTagNextProt : F.issMixedTagNextAuto(best),
          autoFix: prot ? undefined : { kind: "normalize-tag", fromTag: rawTag, toTag: best },
        });
        pushNodeSeverity(nodeSeverity, f.path, tier);
      }
    }
  }


  // ── Check 9: Duplicate frontmatter record_id conflicts -> YELLOW (confirm) ──
  for (const [recId, group] of recordIdFiles.entries()) {
    if (group.length < 2) continue;
    for (const gf of group) {
      const gProt = isPathProtected(gf.path, protectedPaths);
      const tier: RepairTier = gProt ? "blocked" : "confirm";
      issues.push({
        id: `dup-record-id:${recId}:${gf.path}`,
        path: gf.path,
        title: gf.basename,
        category: "structure",
        tier,
        code: "duplicate-record-id",
        summary: F.issDupRecordIdSummary(recId, group.length),
        whyCannotAutoFix: F.issDupRecordIdWhy,
        suggestedNextStep: F.issDupRecordIdNext,
      });
      pushNodeSeverity(nodeSeverity, gf.path, tier);
    }
  }

    // ── Check 10: Read-only cross-plugin broken-path check (.obsidian/plugins/*/data.json) ──
  const RT = getRuntimeStrings(lang);
  try {
    const pluginsDir = `${app.vault.configDir || ".obsidian"}/plugins`;
    const adapter = app.vault.adapter as unknown as {
      list?: (p: string) => Promise<{ files: string[]; folders: string[] }>;
      exists: (p: string) => Promise<boolean>;
      read: (p: string) => Promise<string>;
    };
    if (typeof adapter.list === "function" && (await adapter.exists(pluginsDir))) {
      const listing = await adapter.list(pluginsDir);
      const pluginFolders = (listing.folders || []).slice(0, 60);
      for (const folder of pluginFolders) {
        const pluginId = folder.split("/").pop() || folder;
        if (!pluginId || pluginId === "bigbboy-agent-pulse-ui") continue;
        const dataPath = `${folder}/data.json`;
        if (!(await adapter.exists(dataPath))) continue;
        let parsed: unknown;
        try {
          parsed = JSON.parse(await adapter.read(dataPath));
        } catch {
          continue;
        }
        const candidatePaths: string[] = [];
        const walk = (val: unknown, depth: number) => {
          if (depth > 4 || candidatePaths.length >= 24) return;
          if (typeof val === "string") {
            const trimmed = val.trim();
            if (trimmed.length >= 3 && trimmed.length <= 240 && !/^https?:\/\//i.test(trimmed) && !/^[a-zA-Z]:[\\/]/.test(trimmed)) {
              const hasPathSlash = trimmed.includes("/") && !trimmed.startsWith(".") && !/[\r\n\t<>|"?*]/.test(trimmed);
              if (trimmed.endsWith(".md") || hasPathSlash) {
                candidatePaths.push(trimmed);
              }
            }
          } else if (Array.isArray(val)) {
            for (const item of val.slice(0, 20)) walk(item, depth + 1);
          } else if (val && typeof val === "object") {
            for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
              if (/path|folder|dir|file|note|template|vault|captureTo|target|destination|output/i.test(k)) {
                walk(v, depth + 1);
              }
            }
          }
        };
        walk(parsed, 0);
        let reportedForPlugin = 0;
        const seenPluginPaths = new Set<string>();
        for (const bp of candidatePaths) {
          if (reportedForPlugin >= 5) break;
          const cleanBp = normPath(bp);
          if (!cleanBp || excludes(cleanBp) || cleanBp.includes("*") || cleanBp.includes("{{") || seenPluginPaths.has(cleanBp)) continue;
          seenPluginPaths.add(cleanBp);
          const existsInVault = await adapter.exists(cleanBp);
          if (!existsInVault) {
            issues.push({
              id: `plugin-path:${pluginId}:${cleanBp}`,
              path: dataPath,
              title: `${pluginId} · ${RT.issPluginPathTitle}`,
              category: "structure",
              tier: "blocked",
              code: "plugin-broken-path",
              summary: RT.issPluginPathSummary(pluginId, cleanBp),
              whyCannotAutoFix: RT.issPluginPathWhy,
              suggestedNextStep: RT.issPluginPathNext,
            });
            reportedForPlugin++;
          }
        }
      }
    }
  } catch {
    // Best-effort read-only check; never fails main vault scan
  }

  // Sort: blocked (red) first -> confirm (yellow) -> auto (green)
  issues.sort((a, b) => severityRank(b.tier) - severityRank(a.tier) || a.path.localeCompare(b.path));

  let auto = 0;
  let confirm = 0;
  let blocked = 0;
  const snapshots = new Map<TFile, ScanStamp>();
  async function snapshot(file: TFile) {
    let stamp = snapshots.get(file);
    if (!stamp) {
      let key = "";
      const body = fileContents.get(file.path);
      if (readFiles.get(file.path) === file && body !== undefined) {
        try { key = fileKey(app, file) } catch { /* concurrent deletion */ }
      }
      stamp = { file, key, fingerprint: key ? await fingerprint(body!) : "" };
      snapshots.set(file, stamp);
    }
    return stamp;
  }
  for (const it of issues) {
    if (it.autoFix || it.candidates?.length) {
      const file = readFiles.get(it.path);
      if (file) scannedFiles.set(it, await snapshot(file));
      for (const action of it.autoFix ? [it.autoFix] : it.candidates || []) {
        const ref = targetFiles.get(action);
        if (ref && "toTarget" in action) {
          const stamp = await snapshot(ref.file);
          destinations.set(action,{...stamp, raw: ref.raw, path: ref.file.path, name: action.toTarget});
        }
      }
    }
    if (it.tier === "auto") auto++;
    else if (it.tier === "confirm") confirm++;
    else blocked++;
  }

  return {
    scannedAt: Date.now(),
    totalNotes: files.length,
    issues,
    counts: { auto, confirm, blocked, total: issues.length },
    nodeSeverity,
  };
}

type UndoFault = "undoRead" | "undoDamaged" | "undoWrite" | "undoPending" | "undoStorage";
type UndoFile = { raw: string | null; history: RepairUndoSnapshot[] };
type RunStatus = { historyError?: UndoFault };
// Session-only identities cannot be replayed after a restart. If their adapter
// loses a write, shadow exactly the failed revision until it can be replaced.
const unsavedUndo = new WeakMap<App["vault"]["adapter"], UndoFile>();

function validRound(s: RepairUndoSnapshot) {
  return !!s && Number.isFinite(s.createdAt) && Array.isArray(s.entries) && s.entries.length > 0 &&
    s.entries.every(e => e && typeof e.path === "string" && !!e.path && typeof e.beforeContent === "string" &&
      (e.fileKey === undefined || typeof e.fileKey === "string") &&
      (e.edit === undefined || (e.edit && Number.isSafeInteger(e.edit.at) && e.edit.at >= 0 &&
        Number.isSafeInteger(e.edit.removed) && e.edit.removed >= 0 &&
        e.edit.at + e.edit.removed <= e.beforeContent.length && typeof e.edit.inserted === "string")));
}

// The current file is the only authority. A damaged entry invalidates the
// transaction rather than silently turning a three-round history into [].
async function readUndo(app: App): Promise<UndoFile | UndoFault> {
  const adapter = app.vault.adapter;
  const path = undoPath(app);
  if (!adapter?.exists || !adapter.read) return "undoStorage";
  let raw: string;
  try {
    if (!await adapter.exists(path)) return { raw: null, history: [] };
    raw = await adapter.read(path);
  } catch { return "undoRead"; }
  const saved = unsavedUndo.get(adapter);
  if (saved?.raw === raw) return {raw, history: saved.history.slice()};
  unsavedUndo.delete(adapter);
  let parsed;
  try { parsed = JSON.parse(raw) } catch { return "undoDamaged"; }
  const history: RepairUndoSnapshot[] = parsed?.history === undefined ? [parsed] : parsed.history;
  if (!Array.isArray(history) || !history.every(validRound)) return "undoDamaged";
  // A verified intent survives interruption between Vault.process and the
  // final history update. Ignore never-applied writes. Conflicts stay visible.
  // An interrupted undo may already have written the note. Only keep an
  // attempted entry retryable if the *same file revision* is still on disk.
  // Never apply the inverse again merely because text later looks identical.
  if (parsed.reverting !== undefined) {
    const last = history[history.length - 1];
    const versions: unknown[] = parsed.reverting;
    if (parsed.pending !== undefined || !last || !Array.isArray(versions) ||
        versions.length !== last.entries.length ||
        !versions.every(v => v === null || typeof v === "string")) return "undoDamaged";
    try {
      last.entries = last.entries.filter((e, i) => {
        if (versions[i] === null) return true;
        const f = app.vault.getAbstractFileByPath(e.path);
        if (!(f instanceof TFile)) return false;
        const mark = fileIdentity(app, f);
        return mark.key === e.fileKey && mark.version === versions[i];
      });
    } catch { return "undoRead"; }
    if (!last.entries.length) history.pop();
  }
  const pending: RepairUndoSnapshot | undefined = parsed.pending;
  if (pending !== undefined) {
    if (!validRound(pending)) return "undoDamaged";
    const entries: UndoEntry[] = [];
    for (const e of pending.entries) {
      const f = app.vault.getAbstractFileByPath(e.path);
      try {
        if (f instanceof TFile && fileKey(app,f)===e.fileKey &&
            await app.vault.read(f) === e.beforeContent) continue;
      } catch { return "undoRead"; }
      entries.push(e);
    }
    if (entries.length) history.push({createdAt:pending.createdAt, entries});
  }
  return {raw, history: history.slice(-MAX_UNDO_ROUNDS)};
}

async function storeUndo(app: App, state: UndoFile, pending?: RepairUndoSnapshot,
  reverting?: (string | null)[]): Promise<UndoFault | null> {
  const a=app.vault.adapter;
  const path = undoPath(app);
  if (!a?.write || !a.read || !a.exists) return "undoStorage";
  const next=JSON.stringify({history: state.history, pending, reverting});
  const same = async () => (await a.exists(path) ? await a.read(path) : null) === state.raw;
  try {
    if (!await same()) return "undoRead";
  } catch { return "undoRead"; }
  try {
    const desktop = typeof window !== "undefined" && (window as Window & { require?: NodeRequire }).require;
    const host = a as typeof a & {getFullPath?(path:string):string};
    if (desktop && host.getFullPath && typeof host.rename === "function") {
      // Verify bytes on the same volume before replacing a valid history.
      // A short write or a full disk leaves the previous file intact.
      const fs = (desktop("node:fs") as typeof import("node:fs")).promises;
      const target = host.getFullPath(path);
      const temp = target + "." + crypto.randomUUID() + ".tmp";
      let staged=false;
      try {
        const handle = await fs.open(temp, "wx");
        staged=true;
        try { await handle.writeFile(next,"utf8"); await handle.sync() }
        finally { await handle.close() }
        if (await fs.readFile(temp,"utf8") !== next) return "undoWrite";
        if (!await same()) return "undoRead";
        await fs.rename(temp, target);
        staged=false;
      } finally { if (staged) await fs.unlink(temp).catch(() => {}); }
    } else if (state.raw !== null && typeof a.process === "function") {
      await a.process(path, old => {
        if (old !== state.raw) throw skipWrite;
        return next;
      });
    } else {
      await a.write(path,next);
    }
    if (await a.read(path) !== next) return "undoWrite";
    unsavedUndo.delete(a);
    state.raw=next;
    return null;
  } catch (err) { return err === skipWrite ? "undoRead" : "undoWrite" }
}

export async function loadUndoHistoryFromPluginDir(app: App, onError?: (fault: UndoFault) => void): Promise<RepairUndoSnapshot[]> {
  const state = await readUndo(app);
  if (typeof state !== "string") return state.history;
  if (!onError) throw new Error(state);
  onError(state);
  return [];
}
export async function loadUndoSnapshotFromPluginDir(app: App): Promise<RepairUndoSnapshot | null> {
  const history = await loadUndoHistoryFromPluginDir(app);
  return history.length > 0 ? history[history.length - 1] : null;
}

async function executeRepairs(app: App, groups: Map<string, PlannedRepair["fixes"]>, paths: Protection,
  skippedProtected = 0): Promise<AutoFixExecutionResult> {
  const result: AutoFixExecutionResult = {fixedCount:0, fixedPaths:[], skippedProtected, skippedChanged:0,
    undoSnapshot:{createdAt:Date.now(),entries:[]}};
  if (!groups.size) return result;
  const state = await readUndo(app);
  if (typeof state === "string") return {...result,historyError:state};
  const targets = new RepairTargets(app, Array.from(groups.values()).flatMap(a => a.map(x=>x.action)));
  try {
    const jobs: PlannedRepair[] = [];
    for (const [path,fixes] of groups) {
      const file=app.vault.getAbstractFileByPath(path);
      const job = file instanceof TFile ?
        await prepareRepair(app,targets,file,fixes,paths).catch(() => null) : null;
      if (job) jobs.push(job);
      result.skippedChanged += fixes.length - (job?.fixes.length || 0);
    }
    if (!jobs.length) return result;
    const snap=result.undoSnapshot;
    const fault=await storeUndo(app,state,{createdAt:snap.createdAt,entries:jobs.map(j=>j.entry)});
    if (fault) return {...result,historyError:fault};
    for (const job of jobs) {
      try { await commitRepair(app,targets,job,paths) }
      catch (err) {
        if (err === skipWrite) { result.skippedChanged+=job.fixes.length; continue }
        // A failed response need not mean a failed physical write. Leave
        // the verified intent in place if disk state cannot be confirmed.
        try {
          if (await app.vault.read(job.file) !== job.patch.next) {
            result.skippedChanged+=job.fixes.length;
            continue;
          }
        } catch { return {...result,historyError:"undoPending"} }
      }
      snap.entries.push(job.entry);
      result.fixedPaths.push(job.entry.path);
      result.fixedCount+=job.patch.count;
    }
    if (snap.entries.length) state.history=pushRollingUndo(state.history,snap);
    if (await storeUndo(app,state)) result.historyError="undoPending";
    return result;
  } finally { targets.close() }
}

export async function applyAutoFixes(app: App, report: RepairScanReport, protectedPaths: Protection) {
  return serial(app, async () => {
    let skipped=0;
    const groups=new Map<string,PlannedRepair["fixes"]>();
    for (const issue of report.issues) {
      if (issue.tier!=="auto" || !issue.autoFix) continue;
      if (locked(issue.path,protectedPaths)) {skipped++; continue}
      const fixes=groups.get(issue.path) || [];
      fixes.push({issue,action:issue.autoFix});
      groups.set(issue.path,fixes);
    }
    return executeRepairs(app,groups,protectedPaths,skipped);
  });
}

/** A user-selected recommendation uses the same revision pins, destination
 * checks, serialized write and undo history as the vault repair panel. */
export interface ReviewedFile { file: TFile; path: string; key: string; body: string }
export async function applyReviewedLink(app: App, from: ReviewedFile, to: ReviewedFile, protectedPaths: Protection) {
  const name = to.path.replace(/\.md$/i, "");
  if (from.file === to.file || !name || /[#%|^\[\]\r\n]/.test(name) ||
      locked(to.path,protectedPaths) || locked(from.path,protectedPaths) ||
      app.metadataCache.getFirstLinkpathDest?.(name,from.path) !== to.file)
    return {ok:false,undoSnapshot:null};
  const action: RepairCandidateAction = { id: "review-link", kind:"append-link", label:name, toTarget:name };
  const issue: RepairIssue = { id: "orphan:"+from.path, path:from.path, title:from.file.basename,
    category:"links", tier:"confirm", code:"orphan-node", candidates:[action],
    summary:"", whyCannotAutoFix:"", suggestedNextStep:"" };
  scannedFiles.set(issue,{file:from.file,key:from.key,fingerprint:await fingerprint(from.body)});
  destinations.set(action,{file:to.file,path:to.path,name,key:to.key,fingerprint:await fingerprint(to.body)});
  const guards = () => {
    const paths = typeof protectedPaths === "function" ? protectedPaths() : protectedPaths;
    return locked(to.path,paths) ? [...paths,from.path] : paths;
  };
  return applyYellowCandidate(app,issue,action,guards,null);
}

export async function applyYellowCandidate(app: App, issue: RepairIssue, candidate: RepairCandidateAction,
  protectedPaths: Protection, existingUndo: RepairUndoSnapshot | null
): Promise<RunStatus & {ok:boolean; undoSnapshot: RepairUndoSnapshot | null}> {
  return serial(app, async () => {
    if (locked(issue.path,protectedPaths) || (issue.candidates && !issue.candidates.includes(candidate)))
      return {ok:false,undoSnapshot:existingUndo};
    const result = await executeRepairs(app,new Map([[issue.path,[{issue,action:candidate}]]]),protectedPaths);
    return {ok:result.fixedCount>0 && !result.historyError, historyError:result.historyError,
      undoSnapshot:result.fixedCount ? result.undoSnapshot : existingUndo};
  });
}

/**
 * 1-click rollback of the last repair round.
 */
export async function undoLastRepair(
  app: App,
  inMemorySnap: RepairUndoSnapshot | null,
  protectedPaths: Protection = [],
  report?: (result: RepairUndoResult) => void,
  expected?: RepairUndoSnapshot
): Promise<number> {
  return serial(app, async () => {
  const state = await readUndo(app);
  const result: RepairUndoResult = { restored: [], conflicts: [], unavailable: [] };
  if (typeof state === "string") { report?.({...result,historyError:state}); return 0; }
  const history=state.history;
  const snap=history[history.length-1] || (state.raw === null ? inMemorySnap : null);
  // A scoped undo must never consume a newer repair from another panel.
  if (expected && (!snap || expected.createdAt !== snap.createdAt ||
      JSON.stringify(expected.entries) !== JSON.stringify(snap.entries))) return 0;
  if (!snap || !snap.entries.length) {
    report?.(result);
    return 0;
  }
  // Disk identities survive an Obsidian restart. Persist a reverse intent
  // in the same history before writing any of these notes.
  const versions: (string | null)[] = [];
  for (const entry of snap.entries) {
    let version: string | null = null;
    const file = app.vault.getAbstractFileByPath(entry.path);
    if (file instanceof TFile && entry.edit && entry.fileKey && !entry.fileKey.startsWith("session-") &&
        !locked(entry.path, protectedPaths)) {
      try {
        const mark = fileIdentity(app, file);
        if (mark.key === entry.fileKey) {
          // A pre-existing conflict was never attempted. Preserve its entry
          // even when a later user edit changes the file's version.
          const text = await app.vault.read(file);
          if (!unsavedEdit(app, file, text) && undoText(entry, text) !== null) version = mark.version;
        }
      } catch { /* refuse to mutate an unverified revision below */ }
    }
    versions.push(version);
  }
  const durable = versions.some(v => v !== null);
  if (durable) {
    if (!history.length) history.push(snap);
    const fault = await storeUndo(app, state, undefined, versions);
    if (fault) { report?.({...result, historyError:fault}); return 0; }
  }
  const remaining: UndoEntry[] = [];
  for (const [index, entry] of snap.entries.entries()) {
    const path = entry?.path;
    const file = path && app.vault.getAbstractFileByPath(path);
    if (!entry?.fileKey || !entry.edit || !(file instanceof TFile) || !/\.md$/i.test(path) ||
        locked(path, protectedPaths) || typeof app.vault.process !== "function") {
      result.unavailable.push(path || "?");
      remaining.push(entry);
      continue;
    }
    try {
      await app.vault.process(file, current => {
        const mark = fileIdentity(app, file);
        if (file.path !== path || app.vault.getAbstractFileByPath(path) !== file ||
            mark.key !== entry.fileKey || (!mark.key.startsWith("session-") && versions[index] !== mark.version) ||
            locked(path,protectedPaths) ||
            unsavedEdit(app,file,current)) throw skipWrite;
        const next = undoText(entry,current);
        if (next === null) throw skipWrite;
        return next;
      });
      result.restored.push(path);
    } catch (err) {
      (err === skipWrite ? result.conflicts : result.unavailable).push(path);
      remaining.push(entry);
    }
  }
  if (result.restored.length || durable) {
    const next = history.slice(0,-1);
    if (remaining.length) next.push({ ...snap, entries: remaining });
    state.history=next;
    if (await storeUndo(app,state)) {
      if (!durable) unsavedUndo.set(app.vault.adapter, state);
      result.historyError="undoPending";
    }
  }
  report?.(result);
  return result.restored.length;
  });
}

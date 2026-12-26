import { getFeatureStrings, getRuntimeStrings } from "./i18n";
import type { LangCode } from "./i18n";
import { isPathProtected } from "./types";
import { App, TFile } from "obsidian";
import { detectSecretRisk } from "./nodeTelemetry";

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

export interface RepairUndoSnapshot {
  createdAt: number;
  entries: Array<{ path: string; beforeContent: string }>;
}

export interface AutoFixExecutionResult {
  fixedCount: number;
  fixedPaths: string[];
  skippedProtected: number;
  undoSnapshot: RepairUndoSnapshot;
}

const UNDO_FILE_REL = ".obsidian/plugins/bigbboy-agent-pulse-ui/last-repair-undo.json";
export const MAX_UNDO_ROUNDS = 3;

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

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasIllegalControlChars(text: string): boolean {
  if (text.charCodeAt(0) === 0xfeff) return true;
  // Exclude \t (0x09), \n (0x0A), \r (0x0D)
  return /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(text);
}

function stripIllegalControlChars(text: string): string {
  const noBom = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  return noBom.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
}

/**
 * Full read-only 4-category Vault health scan for Repair Mode.
 * Never mutates files; strictly respects protectedPaths.
 */
export async function scanVaultForRepair(
  app: App,
  protectedPaths: string[],
  lang: LangCode = "zh"
): Promise<RepairScanReport> {
  const F = getFeatureStrings(lang);
  const files = app.vault.getMarkdownFiles();
  const issues: RepairIssue[] = [];
  const nodeSeverity = new Map<string, RepairTier>();

  // Build fast basename & lowercase indices for link resolution and duplicate detection
  const byBasename = new Map<string, TFile[]>();
  const byBasenameLower = new Map<string, TFile[]>();
  const byPathLower = new Map<string, TFile>();
  const folderFiles = new Map<string, TFile[]>();

  for (const f of files) {
    const base = f.basename;
    const baseL = base.toLowerCase();
    const list1 = byBasename.get(base) || [];
    list1.push(f);
    byBasename.set(base, list1);

    const list2 = byBasenameLower.get(baseL) || [];
    list2.push(f);
    byBasenameLower.set(baseL, list2);

    byPathLower.set(normPath(f.path).toLowerCase(), f);
    const dir = f.parent?.path || "";
    const fl = folderFiles.get(dir) || [];
    fl.push(f);
    folderFiles.set(dir, fl);
  }

  // Graph link maps (resolved & unresolved)
  const resolvedLinks = app.metadataCache.resolvedLinks || {};
  const unresolvedLinks = app.metadataCache.unresolvedLinks || {};
  const incomingCount = new Map<string, number>();
  const outgoingCount = new Map<string, number>();

  for (const [src, targets] of Object.entries(resolvedLinks)) {
    const outKeys = Object.keys(targets || {});
    outgoingCount.set(src, (outgoingCount.get(src) || 0) + outKeys.length);
    for (const dst of outKeys) {
      incomingCount.set(dst, (incomingCount.get(dst) || 0) + 1);
    }
  }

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
  const tagCaseCounts = new Map<string, Map<string, number>>();
  const fileContents = new Map<string, string>();

  for (const f of files) {
    let content = "";
    try {
      content = await app.vault.cachedRead(f);
    } catch {
      continue;
    }
    fileContents.set(f.path, content);

    const cache = app.metadataCache.getFileCache(f);
    const tags = cache?.tags || [];
    for (const t of tags) {
      const rawTag = t.tag; // includes leading #
      const low = rawTag.toLowerCase();
      let sub = tagCaseCounts.get(low);
      if (!sub) {
        sub = new Map<string, number>();
        tagCaseCounts.set(low, sub);
      }
      sub.set(rawTag, (sub.get(rawTag) || 0) + 1);
    }
  }

  // Determine canonical casing for mixed-case tags
  const canonicalTag = new Map<string, string>();
  const recordIdFiles = new Map<string, TFile[]>();
  for (const [low, sub] of tagCaseCounts.entries()) {
    if (sub.size <= 1) continue;
    let bestTag = "";
    let bestCount = -1;
    for (const [variant, cnt] of sub.entries()) {
      if (cnt > bestCount) {
        bestCount = cnt;
        bestTag = variant;
      }
    }
    if (bestTag) canonicalTag.set(low, bestTag);
  }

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
    if (content.startsWith("---\n") || content.startsWith("---\r\n")) {
      const endMatch = content.slice(3).search(/\r?\n---(?:\r?\n|$)/);
      if (endMatch < 0) {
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
        const yamlBlock = content.slice(3, 3 + endMatch);
        if (/\n\t+/.test(yamlBlock)) {
          const tier: RepairTier = prot ? "blocked" : "auto";
          issues.push({
            id: `yaml-tabs:${f.path}`,
            path: f.path,
            title: f.basename,
            category: "structure",
            tier,
            code: "yaml-tabs",
          line: findLineOfPattern(content, /^\t/),
            summary: F.issYamlTabsSummary,
            whyCannotAutoFix: prot ? F.issYamlTabsWhyProt : "",
            suggestedNextStep: prot ? F.issYamlTabsNextProt : F.issYamlTabsNextAuto,
            autoFix: prot ? undefined : { kind: "fix-yaml-tabs" },
          });
          pushNodeSeverity(nodeSeverity, f.path, tier);
        }
      }
    }

    // 5) Structure (A03 truth check): frontmatter claims done/completed, but body still has unchecked `- [ ]`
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
    const unres = unresolvedLinks[f.path] || {};
    for (const rawTarget of Object.keys(unres)) {
      const cleanTarget = rawTarget.split("#")[0].split("|")[0].trim();
      if (!cleanTarget) continue;

      const isAttachment = /\.(png|jpe?g|gif|webp|svg|pdf|mp4|mov|mp3|wav|zip)$/i.test(cleanTarget);
      if (isAttachment) {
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

      const targetBase = cleanTarget.split("/").pop()?.replace(/\.md$/i, "") || cleanTarget;
      const exactLowerMatches = byBasenameLower.get(targetBase.toLowerCase()) || [];

      if (exactLowerMatches.length === 1 && !prot) {
        const dest = exactLowerMatches[0];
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
          autoFix: { kind: "relink-exact", fromRaw: cleanTarget, toTarget: dest.basename },
        });
        pushNodeSeverity(nodeSeverity, f.path, "auto");
      } else if (exactLowerMatches.length > 1) {
        const cands: RepairCandidateAction[] = exactLowerMatches.slice(0, 3).map((m, idx) => ({
          id: `c-${idx}`,
          label: F.candRelink(m.path.replace(/\.md$/i, "")),
          kind: "relink",
          fromToken: cleanTarget,
          toTarget: m.path.replace(/\.md$/i, ""),
        }));
        issues.push({
          id: `ambig:${f.path}:${cleanTarget}`,
          path: f.path,
          title: f.basename,
          category: "links",
          tier: prot ? "blocked" : "confirm",
          code: "broken-link-ambiguous",
          summary: F.issBrokenAmbigSummary(cleanTarget, exactLowerMatches.length),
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
      const peers = (folderFiles.get(dir) || []).filter((p) => p.path !== f.path);
      // Prefer index/MOC notes in the same folder, else top connected peers
      peers.sort((a, b) => {
        const aIdx = /索引|index|moc|总览|目录/i.test(a.basename) ? 100 : 0;
        const bIdx = /索引|index|moc|总览|目录/i.test(b.basename) ? 100 : 0;
        const aDeg = (incomingCount.get(a.path) || 0) + (outgoingCount.get(a.path) || 0);
        const bDeg = (incomingCount.get(b.path) || 0) + (outgoingCount.get(b.path) || 0);
        return bIdx + bDeg - (aIdx + aDeg);
      });
      const cands: RepairCandidateAction[] = peers.slice(0, 2).map((peer, idx) => ({
        id: `orb-${idx}`,
        label: F.candAppendLink(peer.basename),
        kind: "append-link",
        toTarget: peer.basename,
      }));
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
      const best = canonicalTag.get(rawTag.toLowerCase());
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
          if (!cleanBp || cleanBp.includes("*") || cleanBp.includes("{{") || seenPluginPaths.has(cleanBp)) continue;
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
  for (const it of issues) {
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

export async function loadUndoHistoryFromPluginDir(app: App): Promise<RepairUndoSnapshot[]> {
  try {
    const exists = await app.vault.adapter.exists(UNDO_FILE_REL);
    if (!exists) return [];
    const raw = await app.vault.adapter.read(UNDO_FILE_REL);
    const parsed = JSON.parse(raw) as
      | { history?: RepairUndoSnapshot[] }
      | RepairUndoSnapshot;
    if (parsed && "history" in parsed && Array.isArray(parsed.history)) {
      return parsed.history.filter((s) => s && Array.isArray(s.entries) && s.entries.length > 0).slice(-MAX_UNDO_ROUNDS);
    }
    const single = parsed as RepairUndoSnapshot;
    if (single && Array.isArray(single.entries) && single.entries.length > 0) {
      return [single];
    }
  } catch {
    // ignore
  }
  return [];
}

async function saveUndoHistoryToPluginDir(app: App, history: RepairUndoSnapshot[]): Promise<void> {
  try {
    const trimmed = history.slice(-MAX_UNDO_ROUNDS);
    if (trimmed.length === 0) {
      if (await app.vault.adapter.exists(UNDO_FILE_REL)) {
        await app.vault.adapter.remove(UNDO_FILE_REL);
      }
      return;
    }
    await app.vault.adapter.write(UNDO_FILE_REL, JSON.stringify({ history: trimmed }, null, 2));
  } catch {
    // Non-fatal: in-memory undo still works
  }
}

async function saveUndoSnapshotToPluginDir(app: App, snap: RepairUndoSnapshot): Promise<void> {
  const existing = await loadUndoHistoryFromPluginDir(app);
  const next = pushRollingUndo(existing, snap, MAX_UNDO_ROUNDS);
  await saveUndoHistoryToPluginDir(app, next);
}

export async function loadUndoSnapshotFromPluginDir(app: App): Promise<RepairUndoSnapshot | null> {
  const history = await loadUndoHistoryFromPluginDir(app);
  return history.length > 0 ? history[history.length - 1] : null;
}

/**
 * Apply all GREEN (tier === "auto") fixes atomically with full undo snapshot.
 * Strictly skips any protectedPaths.
 */
export async function applyAutoFixes(
  app: App,
  report: RepairScanReport,
  protectedPaths: string[]
): Promise<AutoFixExecutionResult> {
  const byPath = new Map<string, RepairIssue[]>();
  let skippedProtected = 0;

  for (const it of report.issues) {
    if (it.tier !== "auto" || !it.autoFix) continue;
    if (isPathProtected(it.path, protectedPaths)) {
      skippedProtected++;
      continue;
    }
    const list = byPath.get(it.path) || [];
    list.push(it);
    byPath.set(it.path, list);
  }

  const undoEntries: Array<{ path: string; beforeContent: string }> = [];
  const fixedPaths: string[] = [];
  let fixedCount = 0;

  for (const [filePath, fileIssues] of byPath.entries()) {
    const af = app.vault.getAbstractFileByPath(filePath);
    if (!(af instanceof TFile)) continue;

    let before = "";
    try {
      before = await app.vault.read(af);
    } catch {
      continue;
    }

    let next = before;
    let appliedInFile = 0;

    for (const it of fileIssues) {
      const fx = it.autoFix;
      if (!fx) continue;

      if (fx.kind === "strip-control-chars") {
        const cleaned = stripIllegalControlChars(next);
        if (cleaned !== next) {
          next = cleaned;
          appliedInFile++;
        }
      } else if (fx.kind === "fix-yaml-tabs") {
        const endMatch = next.slice(3).search(/\r?\n---(?:\r?\n|$)/);
        if (endMatch > 0) {
          const head = next.slice(0, 3 + endMatch).replace(/\t/g, "  ");
          const replaced = head + next.slice(3 + endMatch);
          if (replaced !== next) {
            next = replaced;
            appliedInFile++;
          }
        }
      } else if (fx.kind === "relink-exact") {
        const re = new RegExp(`\\[\\[${escapeRegExp(fx.fromRaw)}(\\|[^\\]]+|#[^\\]]+)?\\]\\]`, "g");
        const replaced = next.replace(re, (_m, suffix) => `[[${fx.toTarget}${suffix || ""}]]`);
        if (replaced !== next) {
          next = replaced;
          appliedInFile++;
        }
      } else if (fx.kind === "normalize-tag") {
        const re = new RegExp(`(^|[\\s(])${escapeRegExp(fx.fromTag)}(?=$|[\\s),.;!?])`, "gm");
        const replaced = next.replace(re, `$1${fx.toTag}`);
        if (replaced !== next) {
          next = replaced;
          appliedInFile++;
        }
      }
    }

    if (next !== before && appliedInFile > 0) {
      undoEntries.push({ path: filePath, beforeContent: before });
      await app.vault.modify(af, next);
      fixedPaths.push(filePath);
      fixedCount += appliedInFile;
    }
  }

  const undoSnapshot: RepairUndoSnapshot = {
    createdAt: Date.now(),
    entries: undoEntries,
  };
  if (undoEntries.length > 0) {
    await saveUndoSnapshotToPluginDir(app, undoSnapshot);
  }

  return { fixedCount, fixedPaths, skippedProtected, undoSnapshot };
}

/**
 * Apply a single user-confirmed YELLOW candidate action and record it for Undo.
 */
export async function applyYellowCandidate(
  app: App,
  issue: RepairIssue,
  candidate: RepairCandidateAction,
  protectedPaths: string[],
  existingUndo: RepairUndoSnapshot | null
): Promise<{ ok: boolean; undoSnapshot: RepairUndoSnapshot | null }> {
  if (isPathProtected(issue.path, protectedPaths)) {
    return { ok: false, undoSnapshot: existingUndo };
  }
  const af = app.vault.getAbstractFileByPath(issue.path);
  if (!(af instanceof TFile)) return { ok: false, undoSnapshot: existingUndo };

  const before = await app.vault.read(af);
  let next = before;

  if (candidate.kind === "relink" && candidate.fromToken) {
    const re = new RegExp(`\\[\\[${escapeRegExp(candidate.fromToken)}(\\|[^\\]]+|#[^\\]]+)?\\]\\]`, "g");
    next = next.replace(re, (_m, suffix) => `[[${candidate.toTarget}${suffix || ""}]]`);
  } else if (candidate.kind === "append-link") {
    const suffix = next.endsWith("\n") ? "" : "\n";
    next = `${next}${suffix}\n- [[${candidate.toTarget}]]\n`;
  }

  if (next === before) return { ok: false, undoSnapshot: existingUndo };

  const entries = existingUndo ? [...existingUndo.entries] : [];
  if (!entries.some((e) => e.path === issue.path)) {
    entries.push({ path: issue.path, beforeContent: before });
  }
  const snap: RepairUndoSnapshot = { createdAt: Date.now(), entries };
  await app.vault.modify(af, next);
  await saveUndoSnapshotToPluginDir(app, snap);
  return { ok: true, undoSnapshot: snap };
}

/**
 * 1-click rollback of the last repair round.
 */
export async function undoLastRepair(
  app: App,
  inMemorySnap: RepairUndoSnapshot | null,
  protectedPaths: string[] = []
): Promise<number> {
  const history = await loadUndoHistoryFromPluginDir(app);
  const snap = history.length > 0 ? history[history.length - 1] : inMemorySnap;
  if (!snap || snap.entries.length === 0) return 0;

  let restored = 0;
  for (const entry of snap.entries) {
    if (isPathProtected(entry.path, protectedPaths)) continue;
    const af = app.vault.getAbstractFileByPath(entry.path);
    if (af instanceof TFile) {
      await app.vault.modify(af, entry.beforeContent);
      restored++;
    }
  }
  if (history.length > 0) {
    await saveUndoHistoryToPluginDir(app, history.slice(0, -1));
  }
  return restored;
}

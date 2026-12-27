import type { AgentActivityState, BotSession } from "./types";
import { basenameOf } from "./types";
import { getExtStrings } from "./i18n";

export type CapsuleWorkKind =
  | "writing"
  | "reading"
  | "testing"
  | "reviewing"
  | "blocked"
  | "waiting"
  | "active";

/** Strip a leading run of emoji / pictographs / symbols and surrounding separators. */
export function stripLeadingGlyphs(text: string): string {
  return (text || "")
    .replace(/^[\s\p{Extended_Pictographic}\p{Emoji_Presentation}\uFE0F\u200D\u2190-\u21FF\u2300-\u27BF\u2B00-\u2BFF]+/u, "")
    .trim();
}

function normKey(text: string): string {
  return stripLeadingGlyphs(basenameOf(text || ""))
    .replace(/\.md$/i, "")
    .replace(/[\s\u3000]+/g, "")
    .toLowerCase();
}

/** All node-name keys this session is linked to (labels, basenames, queries). */
export function sessionNodeKeys(sess: BotSession): Set<string> {
  const keys = new Set<string>();
  const push = (v: string | undefined) => {
    const k = normKey(v || "");
    if (k) keys.add(k);
  };
  push(sess.inputLabel);
  push(sess.outputLabel);
  push(sess.inputPath);
  push(sess.outputPath);
  for (const q of sess.targetQueries || []) push(q);
  for (const q of sess.readTargets || []) push(q);
  for (const q of sess.writeTargets || []) push(q);
  return keys;
}

/**
 * Clean a candidate work description: drop a redundant leading node filename
 * (and separators) and reject it when it is blank or merely the node name.
 */
export function cleanWorkCandidate(candidate: string, nodeKeys: Set<string>): string {
  let text = (candidate || "").trim();
  if (!text) return "";
  if (nodeKeys.has(normKey(text))) return "";
  // Strip a leading node filename such as "<glyph> Node name: doing X" or "<glyph> Node name - doing X".
  const stripped = stripLeadingGlyphs(text);
  for (const key of nodeKeys) {
    // compare prefix ignoring glyphs: find separator
    const m = stripped.match(/^(.{1,80}?)\s*(?:[:\uFF1A\u00B7|\uFF5C\-\u2014\u2192>])\s*(.+)$/u);
    if (m && normKey(m[1]) === key && m[2].trim()) {
      text = m[2].trim();
      break;
    }
  }
  if (!text || nodeKeys.has(normKey(text))) return "";
  // Pure path-like token (contains slash and no spaces) is a filename, not work.
  if (/[\\/]/.test(text) && !/\s/.test(text)) return "";
  return stripLeadingGlyphs(text) || text;
}

export function classifyWorkKind(sess: BotSession): CapsuleWorkKind {
  if (sess.isError || sess.isProtectedAlert || sess.state === "error" || sess.isStalled) return "blocked";
  const st: AgentActivityState = sess.state;
  if (st === "waiting") return "waiting";
  if (st === "writing") return "writing";
  if (st === "reading" || st === "searching") return "reading";
  if (st === "testing") return "testing";
  if (st === "reviewing") return "reviewing";
  if (st === "coding") return "writing";
  return "active";
}

export function fallbackWorkPhrase(kind: CapsuleWorkKind, lang: string): string {
  const ext = getExtStrings(lang);
  switch (kind) {
    case "writing":
      return ext.workWriting;
    case "reading":
      return ext.workReading;
    case "testing":
      return ext.workTesting;
    case "reviewing":
      return ext.workReviewing;
    case "blocked":
      return ext.workBlocked;
    case "waiting":
      return ext.workWaiting;
    default:
      return ext.workActive;
  }
}

function hashOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** Demo/test mode: distinct concrete phrase per simulated bot (stable per bot id). */
export function demoWorkPhrase(botId: string, sess: BotSession, lang: string): string {
  const ext = getExtStrings(lang);
  if (sess.isError || sess.state === "error" || sess.isStalled) return ext.demoWork6;
  if (sess.state === "waiting") return ext.workWaiting;
  const pool = [ext.demoWork1, ext.demoWork2, ext.demoWork3, ext.demoWork4, ext.demoWork5];
  return pool[hashOf(botId || sess.bot.id) % pool.length];
}

/**
 * Second line of a Bot capsule: WHAT the Bot is doing on the linked node.
 * Never returns the bare target node filename.
 */
export function resolveCapsuleWorkLine(sess: BotSession, lang: string): string {
  const keys = sessionNodeKeys(sess);
  if (sess.isTest) {
    const explicit = cleanWorkCandidate(sess.workSummary || "", keys);
    if (explicit) return explicit;
    return demoWorkPhrase(sess.bot.id, sess, lang);
  }
  const candidates = [sess.workSummary || "", sess.statusText || "", sess.processLabel || ""];
  for (const c of candidates) {
    const cleaned = cleanWorkCandidate(c, keys);
    if (cleaned) return cleaned;
  }
  return fallbackWorkPhrase(classifyWorkKind(sess), lang);
}

export function patrolPhrase(index: number, lang: string): string {
  const ext = getExtStrings(lang);
  const pool = [
    ext.patrolNode,
    ext.patrolLinks,
    ext.patrolOrphan,
    ext.patrolRecent,
    ext.patrolWarnMissing,
    ext.patrolWarnOrphan,
    ext.patrolAnomaly,
    ext.patrolAnomalyOrphan,
  ];
  return pool[((index % pool.length) + pool.length) % pool.length];
}

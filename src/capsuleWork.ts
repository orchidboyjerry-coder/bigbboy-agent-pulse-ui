import { kernel, plan, putText, eraseText } from "./pulseKernel";
import type { BotSession } from "./types";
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
  if (nodeKeys.size) {
    const m = stripped.match(/^(.{1,80}?)\s*(?:[:\uFF1A\u00B7|\uFF5C\-\u2014\u2192>])\s*(.+)$/u);
    if (m && nodeKeys.has(normKey(m[1])) && m[2].trim()) text = m[2].trim();
  }
  if (!text || nodeKeys.has(normKey(text))) return "";
  // Pure path-like token (contains slash and no spaces) is a filename, not work.
  if (/[\\/]/.test(text) && !/\s/.test(text)) return "";
  return stripLeadingGlyphs(text) || text;
}

type WorkChoice = [CapsuleWorkKind, number];
// Only cache the finite state/presence combinations, never note text.
const choices = new Map<string, WorkChoice>();
function workChoice(sess: BotSession, mask: number, demo = sess.isTest) {
  const flags = +!!sess.isError | (+!!sess.isProtectedAlert << 1) | (+!!sess.isStalled << 2) | (+!!demo << 3);
  const key = (sess.state || "") + "/" + (flags * 8 + mask);
  const cached = choices.get(key);
  if (cached) return cached;
  const selected = plan<WorkChoice>("capsule", [sess.state || "", flags, mask]);
  if (choices.size < 256) choices.set(key, selected);
  return selected;
}

export function classifyWorkKind(sess: BotSession): CapsuleWorkKind {
  return workChoice(sess,0)[0];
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

function hashOf(s: string) {
  putText(s);
  try { return kernel().capsule_hash(s.length) >>> 0; }
  finally { eraseText(s.length); }
}

/** Demo/test mode: distinct concrete phrase per simulated bot (stable per bot id). */
function demoText(id: string, which: number, lang: string) {
  const ext = getExtStrings(lang);
  if (which === 4) return ext.demoWork6;
  if (which === 5) return ext.workWaiting;
  const pool = [ext.demoWork1, ext.demoWork2, ext.demoWork3, ext.demoWork4, ext.demoWork5];
  return pool[hashOf(id) % pool.length];
}
export function demoWorkPhrase(botId: string, sess: BotSession, lang: string): string {
  return demoText(botId || sess.bot.id,workChoice(sess,0,true)[1],lang);
}

/** Second line of a capsule. Only cleaned presence flags cross into Rust. */
export function resolveCapsuleWorkLine(sess: BotSession, lang: string): string {
  const keys = sessionNodeKeys(sess);
  const clean = [sess.workSummary,sess.statusText,sess.processLabel].map(v=>cleanWorkCandidate(v || "",keys));
  const mask = +!!clean[0] | (+!!clean[1]<<1) | (+!!clean[2]<<2);
  const [kind,source] = workChoice(sess,mask);
  if (source < 3) return clean[source];
  if (source === 6) return fallbackWorkPhrase(kind,lang);
  return demoText(sess.bot.id,source,lang);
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

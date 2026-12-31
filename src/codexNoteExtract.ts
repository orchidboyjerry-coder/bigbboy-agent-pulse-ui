import { textPrefix, kernel, words, putText, eraseText } from "./pulseKernel";
/** Pure note-path / command helpers shared with the Codex watcher logic (no Node imports, browser-bundle safe). */
import type { CodexJellyfishSignal, CodexTargetMode } from "./codexJellyfish";

function normalizeSlash(p: string): string {
  return (p || "").replace(/\\/g, "/");
}

export function extractVaultNotes(
  rawText: string,
  vaultBasePath: string,
  vaultNotePaths: string[]
): string[] {
  if (!rawText) return [];
  const sample = textPrefix(rawText, 4096);
  const normalized = normalizeSlash(sample);
  const lower = normalized.toLowerCase();
  if (!lower.includes(".md")) return [];
  // Keep the original ECMAScript token boundaries and vault-relative spelling.
  // The kernel resolves exact names, basename fallback, order and deduplication.
  const absolute: string[] = [];
  if (vaultBasePath) {
    const base = normalizeSlash(vaultBasePath).replace(/\/+$/, "").toLowerCase() + "/";
    let cursor = 0;
    while (cursor < lower.length) {
      const at = lower.indexOf(base, cursor);
      if (at < 0) break;
      cursor = at + base.length;
      const rest = normalized.slice(cursor);
      const mdMatch = rest.match(/^([^"'`\r\n|;&<>]+?\.md)(?=$|[\s"'`|;&<>),\]])/i);
      if (mdMatch) absolute.push(mdMatch[1].replace(/^\/+/, ""));
    }
  }
  const mdTokens = normalized.match(/[^\r\n"'`|;&<>?*=]+?\.md(?=$|[\s"'`|;&<>),\]])/gi);
  const fields = [...vaultNotePaths, ...absolute, ...(mdTokens ?? []).map(t => t.trim()), normalized];
  const v = words(Math.max(4, fields.length));
  let len = 0;
  const strings = fields.map((t, i) => {
    const value = t.toLowerCase(); len += value.length; v[i] = len; return value;
  });
  putText(strings.join(""));
  try {
    const count = kernel().note_hits(vaultNotePaths.length, absolute.length, mdTokens?.length ?? 0);
    const hits = words(fields.length);
    return Array.from({ length: count }, (_, i) => fields[hits[i]]);
  } finally { eraseText(len); }
}

export function inferCommandMode(command: string): { mode: CodexTargetMode; state: CodexJellyfishSignal["state"] } {
  const value = textPrefix(command || "", 1024).toLowerCase();
  putText(value);
  try {
    const mode = kernel().command_mode(value.length);
    if (mode === 2) return { mode: "write", state: "writing" };
    if (mode === 1) return { mode: "read", state: "reading" };
    return { mode: "amber", state: "command" };
  } finally { eraseText(value.length); }
}

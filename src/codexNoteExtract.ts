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


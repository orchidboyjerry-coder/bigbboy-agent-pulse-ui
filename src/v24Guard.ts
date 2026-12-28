/**
 * v2.4 built-in L3 read-only lock + mandatory export redaction.
 * L3 covers every UUID-named directory under a `项目` folder (the built-in project
 * directories) and the built-in locked files. These rules cannot be removed by settings.
 */

const UUID_SEG = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function norm(p: string): string {
  return String(p || "").replace(/\\/g, "/").replace(/^\/+/, "");
}

/** True for paths inside a UUID directory that lives under a `项目` folder. */
export function isL3UuidProjectPath(p: string): boolean {
  const segs = norm(p).split("/").filter(Boolean);
  const pi = segs.findIndex((s) => /项目$/.test(s));
  if (pi < 0) return false;
  for (let i = pi + 1; i < segs.length; i++) {
    if (UUID_SEG.test(segs[i])) return true;
  }
  return false;
}

/** True for a built-in locked file (basename mentions the internal lock tag together with 锁定 / locked). */
export function isL3Mc04LockedFile(p: string): boolean {
  const base = norm(p).split("/").pop() || "";
  return /mc04/i.test(base) && /(锁定|locked)/i.test(base);
}

export function isL3ProtectedPath(p: string): boolean {
  return isL3UuidProjectPath(p) || isL3Mc04LockedFile(p);
}

const SECRET_PATTERNS: RegExp[] = [
  /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{8,}/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{16,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{16,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{8,}/g,
  /\bAKIA[0-9A-Z]{12,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  /((?:api[_-]?key|token|secret|password|passwd|pwd|auth)\s*[:=]\s*)["']?[^\s"',;]{4,}/gi,
];

/** Redact secrets/tokens and absolute private paths from any diagnostic/report export. */
export function redactExportText(input: string): string {
  let s = String(input ?? "");
  for (const re of SECRET_PATTERNS) {
    s = s.replace(re, (...args: unknown[]) => {
      const groups = args.slice(1, -2);
      const prefix = typeof groups[0] === "string" && re.source.startsWith("((") ? groups[0] : "";
      return prefix + "[REDACTED]";
    });
  }
  // Windows absolute paths (C:\Users\..., E:\...) and UNC paths
  s = s.replace(/\b[A-Za-z]:[\\/][^\s"'`|)\]]*/g, "[PATH]");
  s = s.replace(/\\\\[^\s"'`|)\]]+/g, "[PATH]");
  // POSIX private roots
  s = s.replace(/(^|[\s"'(=])\/(?:home|Users|root|mnt|workspace|tmp|var|private)\/[^\s"'`|)\]]*/g, "$1[PATH]");
  return s;
}

import { eraseText, kernel, plan, putText, words } from "./pulseKernel";

interface Policies {
  credentials: string;
  edits: [string, string, string][];
  telemetry: string;
  health: [string, string][];
}

// V8 has native ECMAScript Unicode, word boundary and replacement semantics.
// Only the rules cross this boundary. Never serialize matched credentials.
function compilePolicies() {
  const rule = plan<Policies>("policies", null);
  return {
    send: new RegExp(rule.credentials, "i"),
    export: rule.edits.map(([source, flags, text]) => ({ re: new RegExp(source, flags), text })),
    telemetry: new RegExp(rule.telemetry),
    health: rule.health.map(([name, source]) => ({ rule: name, re: new RegExp(source) })),
  };
}
let rules: ReturnType<typeof compilePolicies> | undefined;
export function securityRules() { return rules ??= compilePolicies(); }

function mandatory(path: string) {
  if (!path) return 0;
  const s = String(path).toLowerCase();
  putText(s);
  try { return kernel().guard_path(s.length, 0, 0); }
  finally { eraseText(s.length); }
}

export function isL3UuidProjectPath(path: string) { return !!(mandatory(path) & 1); }
export function isL3Mc04LockedFile(path: string) { return !!(mandatory(path) & 2); }
export function isL3ProtectedPath(path: string) { return !!mandatory(path); }

/** Prefix-only health checks and the broader write lock have distinct semantics. */
export function matchesRules(path: string, rules: string[], prefixOnly: boolean) {
  if (!path || !rules?.length) return false;
  const clean = (s: string) => s.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
  const rule = (s: string) => clean(String(s || "").trim()).replace(/\/+$/, "");
  const name = prefixOnly ? clean(path) : rule(path);
  const ends = words(rules.length);
  let extra = "";
  for (let i = 0; i < rules.length; i++) {
    extra += rule(rules[i]);
    ends[i] = name.length + extra.length;
  }
  putText(name, extra);
  try { return !!kernel().guard_path(name.length, rules.length, prefixOnly ? 1 : 2); }
  finally { eraseText(name.length + extra.length); }
}

export function containsCredential(value: string): boolean {
  return securityRules().send.test(value);
}

export function redactExportText(input: string): string {
  let value = String(input ?? "");
  for (const { re, text } of securityRules().export) value = value.replace(re, text);
  return value;
}

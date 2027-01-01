import { desktopModule } from "./desktop";
import { plan } from "./pulseKernel";

// Match confirmed structured operations against this vault only.
export function verifiedVaultPaths(inputs: unknown[], base: string, cwd: string, exists: (query:string)=>boolean) {
  const path=desktopModule<typeof import("node:path")>("node:path");
  if (!base || !path.isAbsolute(base)) return [];
  const found = new Set<string>();
  for (const candidate of inputs) {
    if (!candidate || typeof candidate !== "string" || !/\.md$/i.test(candidate)) continue;
    if (!path.isAbsolute(candidate) && !path.isAbsolute(cwd)) continue;
    const relative = path.relative(base, path.resolve(cwd, candidate)).replace(/\\/g,"/");
    if (path.isAbsolute(relative) || relative.startsWith("../") || !exists(relative)) continue;
    found.add(relative);
  }
  return [...found];
}

export interface CodexMetrics {
  tokens?: number;
  contextTokens?: number;
  contextWindow?: number;
  contextLoad?: number;
  planDone?: number;
  planTotal?: number;
  tools?: number;
  toolMs?: number;
  retries?: number;
  children?: number;
  changed?: number;
  added?: number;
  removed?: number;
  errors?: number;
  approvals?: number;
}
export interface CodexSnapshot {
  id: string;
  threadId?: string;
  turnId?: string;
  state: string;
  label: string;
  startedAt: number;
  updatedAt: number;
  terminal: boolean;
  metrics?: CodexMetrics;
}
export function observe(target: { metrics?: CodexMetrics }, event: "usage" | "tool" | "diff" | "plan" | "error" | "approval", data?: unknown) {
  if (event === "plan") {
    if (!Array.isArray(data) || data.length > 1000) return;
    data = data.map(step => step?.status);
  }
  if (event === "diff" && (typeof data !== "string" || data.length > 512 * 1024)) data = undefined;
  try {
    const next = plan<CodexMetrics>("cx-monitor", [target.metrics, event, data]);
    target.metrics = Object.keys(next).length ? next : undefined;
  } catch {
    // A malformed optional update cannot prevent a terminal event or approval.
  }
}


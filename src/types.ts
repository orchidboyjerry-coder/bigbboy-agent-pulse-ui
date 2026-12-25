export type BeamDirection = "read" | "write";

export interface AgentProfile {
  id: string;
  name: string;
  duty: string;
  avatarUrl?: string;
  color: string;
  accentRgb: string;
  aliases?: string[];
}

export interface ConstellationEvent {
  bot_id: string;
  bot_name?: string;
  duty?: string;
  avatar_url?: string;
  avatar?: string;
  color?: string;
  /** Known stages: "input" | "read" | "process" | "processing" | "output" | "write" | "done" | "idle" | "error" */
  stage?: string;
  phase?: string;
  /** "read" | "write" */
  direction?: string;
  input_path?: string;
  input_label?: string;
  source_note?: string;
  process_label?: string;
  action_text?: string;
  output_path?: string;
  output_label?: string;
  output_note?: string;
  target_notes?: string[];
  target_paths?: string[];
  status?: string;
  status_text?: string;
  progress?: number;
  ttl_ms?: number;
  duration_ms?: number;
  ts?: number;
}

export interface ConstellationSettings {
  port: number;
  liveTtlMs: number;
  watchVaultWrites: boolean;
  overlayEnabled: boolean;
  showNodeLabelsOnActive: boolean;
  softGraphLinks: boolean;
  autoFitGraphViewport: boolean;
  agents: AgentProfile[];
}

export const AUTO_PALETTE: Array<{ color: string; rgb: string }> = [
  { color: "#10b981", rgb: "16, 185, 129" },
  { color: "#f59e0b", rgb: "245, 158, 11" },
  { color: "#0ea5e9", rgb: "14, 165, 233" },
  { color: "#6366f1", rgb: "99, 102, 241" },
  { color: "#ec4899", rgb: "236, 72, 153" },
  { color: "#06b6d4", rgb: "6, 182, 212" },
  { color: "#f97316", rgb: "249, 115, 22" },
  { color: "#14b8a6", rgb: "20, 184, 166" },
  { color: "#2563eb", rgb: "37, 99, 235" },
  { color: "#84cc16", rgb: "132, 204, 22" },
];

export const DEFAULT_SETTINGS: ConstellationSettings = {
  port: 18923,
  liveTtlMs: 90000,
  watchVaultWrites: true,
  overlayEnabled: true,
  showNodeLabelsOnActive: true,
  softGraphLinks: true,
  autoFitGraphViewport: true,
  agents: [],
};

export function hexToRgbString(hex: string): string {
  const clean = hex.trim().replace(/^#/, "");
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return `${r}, ${g}, ${b}`;
    }
  } else if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return `${r}, ${g}, ${b}`;
    }
  }
  return "14, 165, 233";
}

export function pickPaletteColor(index: number): { color: string; rgb: string } {
  const safe = Math.abs(index) % AUTO_PALETTE.length;
  return AUTO_PALETTE[safe];
}

export function extractFallbackGlyph(name: string, id: string): string {
  const trimmed = (name || id || "A").trim();
  const chars = Array.from(trimmed);
  if (chars.length === 0) return "A";
  // If starts with an emoji/non-ASCII symbol, use it directly
  const first = chars[0];
  if (first.codePointAt(0)! > 0x2000) {
    return first;
  }
  return chars.slice(0, 2).join("").toUpperCase();
}

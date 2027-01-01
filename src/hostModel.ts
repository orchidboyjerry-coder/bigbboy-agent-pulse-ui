export type HostRole = "brain" | "hand";
export type HostStatus = "searching" | "connected" | "offline" | "missing" | "disabled";
export type HostPreference = { enabled?: boolean; directory?: string };
export type HostPreferences = Record<string, HostPreference>;
export interface HostSnapshot {
  id: string;
  name: string;
  role: HostRole;
  status: HostStatus;
  detected: boolean;
  enabled: boolean;
  directory: string;
  icon: string;
  evidence: string[];
  /** Current local roster only. Null means the current account could not be verified. */
  bots?: readonly string[] | null;
  profile?: import("./grokRoster").GrokProfile | null;
  process?: { count:number; cpu?:number; memory?:number; foreground?:boolean; connections?:number };
  loaded?: boolean;
  project?: string;
  startedAt: number;
  detectedAt?: number;
}

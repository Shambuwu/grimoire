export type MatchRecordStatus = "in-progress" | "finished" | "interrupted";
export type MatchObservedFrom = "start" | "mid-match";
export type MatchFinishSource = "log-marker" | "manual";

export interface MatchBoardItem {
  instanceId: string;
  templateId: string | null;
  socketNumber: number;
  size: "small" | "medium" | "large" | "unknown";
  zone: "hand" | "stash" | "unknown";
}

export interface MatchRecord {
  schemaVersion: 1;
  id: string;
  status: MatchRecordStatus;
  observedFrom: MatchObservedFrom;
  startedAt: string | null;
  endedAt: string | null;
  finishSource?: MatchFinishSource;
  lastSeenAt: string;
  hero: string | null;
  rank: number | null;
  seasonId: number | null;
  /** Last player-side board observed in a GameSimHandler snapshot, not a guaranteed final board. */
  lastObservedBoard: MatchBoardItem[];
  /** Private join data used to resolve instance ids after a recorder restart. */
  purchasedTemplates: Record<string, string>;
}

export interface MatchHistoryState {
  matches: MatchRecord[];
  currentMatch: MatchRecord | null;
  logAvailable: boolean;
  lastCheckedAt: string | null;
  error: string | null;
}

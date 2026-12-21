import type { BridgeStatus, GameProcessStatus } from "./game-state";
import type { MatchRecordStatus } from "./match-history";

export type GrimoireLogLevel = "info" | "warn" | "error";

export interface GrimoireLogLine {
  timestamp: number;
  level: GrimoireLogLevel;
  message: string;
}

export interface MatchRecorderDiagnostics {
  logAvailable: boolean;
  lastCheckedAt: string | null;
  error: string | null;
  linesSeen: number;
  startMarkersSeen: number;
  endMarkersSeen: number;
  heroMarkersSeen: number;
  boardSnapshotsSeen: number;
  lastStartMarkerAt: string | null;
  lastEndMarkerAt: string | null;
  unterminatedEndMarkerPending: boolean;
  currentMatchId: string | null;
  currentMatchStatus: MatchRecordStatus | null;
  currentHero: string | null;
  currentBoardItems: number;
}

export interface OverlayRuntimeDiagnostics {
  created: boolean;
  visible: boolean;
  shortcut: string | null;
  shortcutRegistered: boolean;
  bounds: { x: number; y: number; width: number; height: number } | null;
  alwaysOnTop: boolean;
}

export interface GrimoireDiagnosticsReport {
  app: {
    name: "GRIMOIRE";
    version: string;
    generatedAt: string;
    platform: string;
    architecture: string;
  };
  overlay: OverlayRuntimeDiagnostics;
  gameProcess: GameProcessStatus;
  bridge: BridgeStatus;
  matchRecorder: MatchRecorderDiagnostics;
  recentLogs: GrimoireLogLine[];
}

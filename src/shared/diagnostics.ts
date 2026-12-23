import type { BridgeStatus, FieldAvailability, GameProcessStatus } from "./game-state";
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

export interface GameAdapterDiagnostics {
  snapshotAt: string | null;
  ageMs: number | null;
  adapter: string | null;
  gameDetected: boolean;
  phase: string | null;
  warnings: string[];
  fields: {
    hero: FieldAvailability;
    day: FieldAvailability;
    gold: FieldAvailability;
    health: FieldAvailability;
    maxHealth: FieldAvailability;
    wins: FieldAvailability;
    board: FieldAvailability;
    stash: FieldAvailability;
    shop: FieldAvailability;
  };
  itemCounts: {
    board: number | null;
    stash: number | null;
    shop: number | null;
  };
}

export type BridgeRejection = "schema-mismatch" | "invalid-snapshot" | "out-of-order" | "stale-snapshot" | "malformed-json";
export interface BridgeHealth {
  listener: "starting" | "listening" | "unavailable" | "stopped";
  lastRejection: { reason: BridgeRejection; at: string } | null;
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
  bridgeHealth: BridgeHealth;
  gameAdapter: GameAdapterDiagnostics;
  matchRecorder: MatchRecorderDiagnostics;
  recentLogs: GrimoireLogLine[];
}

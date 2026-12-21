export const GAME_STATE_SCHEMA_VERSION = 1 as const;
export type FieldAvailability = "available" | "unavailable" | "not-observed";

export interface Observed<T> {
  value: T | null;
  availability: FieldAvailability;
  source?: string;
}

export interface GameItem {
  instanceId: string;
  definitionId?: string;
  name: string;
  size?: number;
  tier?: string;
  enchantment?: string;
  location: "board" | "stash" | "shop";
  slotIndex?: number;
}

export interface GameStateSnapshot {
  schemaVersion: typeof GAME_STATE_SCHEMA_VERSION;
  kind: "snapshot";
  sequence: number;
  capturedAt: string;
  game: { detected: boolean; build?: string; phase: Observed<string> };
  run: {
    hero: Observed<string>; day: Observed<number>; gold: Observed<number>;
    health: Observed<number>; maxHealth: Observed<number>; wins: Observed<number>;
  };
  items: { board: Observed<GameItem[]>; stash: Observed<GameItem[]>; shop: Observed<GameItem[]> };
  diagnostics: { adapter: string; warnings: string[] };
}

export interface BridgeStatus {
  pluginConnected: boolean;
  pluginVersion: string | null;
  connectedAt: string | null;
  lastSnapshotAt: string | null;
}

export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GameProcessStatus {
  supported: boolean;
  running: boolean;
  /** True only while a The Bazaar game window is the foreground application. */
  foreground: boolean;
  /** Screen-coordinate bounds of the foreground game window when available. */
  windowBounds: WindowBounds | null;
  processName: string | null;
  checkedAt: string | null;
  error: string | null;
  foregroundError: string | null;
}

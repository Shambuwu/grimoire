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
  size?: number | null;
  tier?: string | null;
  enchantment?: string | null;
  location: "board" | "stash" | "shop";
  slotIndex?: number | null;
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

/** Game and desktop run on the same host; never treat an old packet as live. */
export const LIVE_SNAPSHOT_MAX_AGE_MS = 5000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

function isObserved(value: unknown, isValue: (value: unknown) => boolean): boolean {
  if (!isRecord(value) || (value.source !== undefined && !isString(value.source))) return false;
  if (value.availability === "available") return isValue(value.value);
  return (value.availability === "unavailable" || value.availability === "not-observed") &&
    value.value === null;
}

function isItem(value: unknown, location: GameItem["location"]): boolean {
  if (!isRecord(value)) return false;
  const optionalString = (field: unknown) => field === undefined || field === null || isString(field);
  const optionalInteger = (field: unknown) => field === undefined || field === null || isInteger(field);
  return isString(value.instanceId) && isString(value.name) &&
    (value.definitionId === undefined || isString(value.definitionId)) &&
    value.location === location &&
    optionalInteger(value.size) && optionalInteger(value.slotIndex) &&
    optionalString(value.tier) && optionalString(value.enchantment);
}

export function isGameStateSnapshot(value: unknown): value is GameStateSnapshot {
  if (!isRecord(value) || value.schemaVersion !== GAME_STATE_SCHEMA_VERSION || value.kind !== "snapshot" ||
      !isInteger(value.sequence) || value.sequence <= 0 || !isString(value.capturedAt)) return false;
  const capturedAt = Date.parse(value.capturedAt);
  if (!Number.isFinite(capturedAt) || new Date(capturedAt).toISOString() !== value.capturedAt) return false;

  const { game, run, items, diagnostics } = value;
  if (!isRecord(game) || !isRecord(run) || !isRecord(items) || !isRecord(diagnostics)) return false;
  if (typeof game.detected !== "boolean" ||
      (game.build !== undefined && !isString(game.build)) ||
      !isObserved(game.phase, isString) || !isObserved(run.hero, isString)) return false;
  for (const field of ["day", "gold", "health", "maxHealth", "wins"]) {
    if (!isObserved(run[field], isInteger)) return false;
  }
  for (const location of ["board", "stash", "shop"] as const) {
    if (!isObserved(items[location], (rows) =>
      Array.isArray(rows) && rows.every((item) => isItem(item, location)))) return false;
  }
  return isString(diagnostics.adapter) && Array.isArray(diagnostics.warnings) &&
    diagnostics.warnings.every(isString);
}

export function isFreshSnapshot(capturedAt: string, now = Date.now()): boolean {
  const age = now - Date.parse(capturedAt);
  return Number.isFinite(age) && age >= 0 && age < LIVE_SNAPSHOT_MAX_AGE_MS;
}

/** A snapshot must belong to the currently connected session, not a prior one. */
export function isLiveSnapshot(
  snapshot: GameStateSnapshot | null,
  status: BridgeStatus,
  now = Date.now()
): boolean {
  return status.pluginConnected && snapshot !== null && snapshot.game.detected &&
    status.lastSnapshotAt === snapshot.capturedAt && isFreshSnapshot(snapshot.capturedAt, now);
}

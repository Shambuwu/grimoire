import { GAME_STATE_SCHEMA_VERSION, type GameStateSnapshot } from "./game-state";

export function createDemoSnapshot(sequence = 1): GameStateSnapshot {
  const available = <T>(value: T) => ({ value, availability: "available" as const, source: "demo" });
  return {
    schemaVersion: GAME_STATE_SCHEMA_VERSION, kind: "snapshot", sequence,
    capturedAt: new Date().toISOString(),
    game: { detected: true, build: "DEMO", phase: available("Shopping") },
    run: {
      hero: available("Vanessa"), day: available(4), gold: available(12),
      health: available(28), maxHealth: available(40), wins: available(3)
    },
    items: {
      board: available([
        { instanceId: "demo-1", name: "Decorated Broadsword", size: 4, tier: "Silver", location: "board", slotIndex: 0 },
        { instanceId: "demo-2", name: "Rejuvenating Tonic", size: 2, tier: "Gold", location: "board", slotIndex: 1 },
        { instanceId: "demo-3", name: "Navigator's Compass", size: 1, tier: "Bronze", location: "board", slotIndex: 2 }
      ]),
      stash: available([{ instanceId: "demo-4", name: "Spare Parts", size: 1, location: "stash" }]),
      shop: available([
        { instanceId: "demo-5", name: "Weather Glass", size: 2, tier: "Silver", location: "shop", slotIndex: 0 },
        { instanceId: "demo-6", name: "Sailmaker's Needle", size: 1, tier: "Bronze", location: "shop", slotIndex: 1 }
      ])
    },
    diagnostics: { adapter: "demo-adapter", warnings: ["Demonstration values only. Not live game data."] }
  };
}

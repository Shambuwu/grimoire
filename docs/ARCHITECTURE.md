# Architecture

GRIMOIRE separates game-facing code from the desktop UI:

- `grimoire-plugin/`: BepInEx lifecycle, Harmony patches, game-version adapters, snapshot publishing.
- `src/main/`: Electron windows, local bridge server, IPC fan-out.
- `src/preload/`: context-isolated API exposed to renderer processes.
- `src/renderer/`: dashboard and transparent overlay.
- `src/shared/`: canonical versioned data contracts.

## Snapshot semantics

Every observed field uses an `Observed<T>` wrapper:

- `available`: adapter has a value.
- `unavailable`: adapter knows the field exists but cannot read it in this context.
- `not-observed`: adapter has not established how to observe the field.

Null is not treated as zero, an empty collection, or a negative result.

## Local bridge

The desktop bridge listens only on `127.0.0.1`. Messages are JSON and carry a schema version. Unknown schema versions and malformed snapshots are rejected. The plugin sends no secrets and exposes no game-control methods.

## Game adapter strategy

1. Inspect game assemblies from the installed build.
2. Identify authoritative model/state owners for player, hero, day, currency, health, board, stash, and shop.
3. Confirm when each value becomes stable and invalidated.
4. Add narrow Harmony patches or event subscriptions around those verified points.
5. Map internal game types into shared DTOs without leaking game assembly types across the boundary.
6. Record game build and adapter version in diagnostics.
7. Test transitions such as combat, shop, rewards, and reconnects.

Never rely on guessed Harmony target strings or hard-coded memory offsets.

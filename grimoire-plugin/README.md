# GRIMOIRE game plugin

BepInEx 5 plugin that reads the current The Bazaar runtime state and publishes snapshots to the GRIMOIRE desktop application.

## Requirements

- BepInEx 5.4.21 or newer
- .NET 8 SDK to build
- The Bazaar's Unity Mono runtime and managed game assemblies loaded by the game

## What it reads

The adapter resolves the current game types at runtime and reads them on Unity's main thread:

- `TheBazaar.Data` active run, current state, and combat status
- Player hero, day, victories, health, max health, and gold
- Player hand and stash through the game's card-container enumeration
- Current shop/selection entries through the game's entity table
- Item template IDs, instance IDs, sizes, tiers, enchantments, and sockets

The adapter publishes a complete versioned `GameStateSnapshot` every 500 ms. The payload follows `src/shared/game-state.ts`. If a member is absent or not readable, that field is marked `unavailable` or `not-observed`; values are not substituted with guesses.

The plugin uses reflection rather than compile-time game assembly references. This keeps the repository buildable without redistributing proprietary game binaries, but it means runtime member names can change after a game update. Check the bridge snapshot timestamp and adapter warnings in GRIMOIRE Diagnostics after updating The Bazaar.

## Bridge

The plugin connects only to `ws://127.0.0.1:47631`. It sends a versioned hello message and then the latest snapshot. It does not transmit launcher credentials, account secrets, or game snapshots to a remote endpoint.

## Build

```powershell
dotnet build .\Grimoire.Plugin.csproj --configuration Release
```

Output: `bin/Release/netstandard2.1/Grimoire.Plugin.dll`.

The desktop installer bundles this DLL. In GRIMOIRE, use **Settings → The Bazaar game plugin → Install / update game plugin** and select the game folder containing `TheBazaar.exe`. The plugin is copied into `BepInEx/plugins/GRIMOIRE`. Restart The Bazaar after installing or updating it.

### Inventory availability

A successful enumerable with zero item cards is an available empty inventory. A null/non-enumerable container result, unresolved entry, or unreadable item identity is unavailable, rather than silently publishing a partial or empty list. A selection containing resolved non-item entities may legitimately produce no item offers. The overlay withholds contextual rankings when the live board or stash cannot be read, while hero-level evidence can remain available. When no verified live snapshot is present, a running game with a readable Player.log and an in-progress record can supply **last-observed, partial** context, never current shop offers or a confirmed empty inventory. Real game validation is still required for reflected runtime shapes.

Offline synthetic reader contract checks: `dotnet run --project tests/plugin-reader/PluginReader.Tests.csproj --configuration Release` from the repository root.

The desktop Diagnostics panel distinguishes a stopped/unavailable bridge listener, an unsupported plugin protocol, a connected plugin with no fresh snapshots, a not-yet-detected game runtime, and partial run data. It reports the plugin version and the most recent rejection category/time, never raw packets. A valid snapshot clears the rejection, and the same freshness cutoff used by the advisor governs the status. The report is a timestamped snapshot; click Refresh to verify recovery.

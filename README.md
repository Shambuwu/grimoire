# GRIMOIRE

*KZS Edition · The Bazaar Companion*

**Knowledge is the sharpest bargain.**

GRIMOIRE is an unofficial desktop companion for The Bazaar. It includes an Electron dashboard, a transparent overlay, a local game bridge, run history, a compendium, and ten-win-build recommendations.

## Current implementation

- The Windows desktop app builds as an Electron installer.
- The transparent card watchlist appears only while The Bazaar is the foreground application.
- The overlay follows the monitor containing the game window.
- A bundled BepInEx 5 plugin reads live run basics, player attributes, board items, stash items, and shop selections from the game's runtime model.
- The plugin publishes versioned snapshots to the localhost-only desktop bridge.
- The recommendation service uses the public BazaarPlusPlus ten-win build corpus for hero-level top cards and build-conditioned co-occurrence suggestions.
- Run history additionally parses an allowlisted subset of Player.log lifecycle and card events.

The live adapter uses reflection against the current The Bazaar runtime model so GRIMOIRE does not need to ship or compile against proprietary game assemblies. Game updates can rename or move runtime members. Missing fields are marked unavailable and surfaced in diagnostics rather than fabricated.

## Game integration setup

1. Install BepInEx 5.4.21 or newer into The Bazaar's game directory.
2. Open GRIMOIRE and go to **Settings → The Bazaar game plugin**.
3. Choose the folder containing `TheBazaar.exe`. GRIMOIRE copies its plugin into `BepInEx/plugins/GRIMOIRE`.
4. Fully exit and restart The Bazaar.
5. Check **Settings → Diagnostics & bug report**. The Game Plugin indicator should show **LIVE SNAPSHOTS**.

The plugin only connects to `ws://127.0.0.1:47631`. It does not send game data to a remote service. Recommendation corpus downloads are performed by the desktop app.

## Development requirements

- Windows 10/11 for game process and foreground-window detection
- Node.js 22+
- .NET 8 SDK for building the BepInEx plugin
- BepInEx 5.4.21+ installed in the game for live data
- The Bazaar installed through its supported launcher

## Development

```powershell
npm ci
npm run dev
npm run dev:demo
npm run typecheck
dotnet build .\grimoire-plugin\Grimoire.Plugin.csproj --configuration Release
npm run dist
```

The Windows CI workflow installs the exact dependency versions from package-lock.json, builds the plugin and includes it in the installer. To update dependencies intentionally, use npm install and commit the regenerated lockfile together with package.json.

## Data quality and limitations

- Live fields are read from the game main thread every 500 ms. Fields unavailable in the current game state are explicitly marked unavailable or not observed.
- The plugin currently reads the player, run, board, stash, and current selection/shop model. It does not modify game state.
- The recommendation score is a relative evidence ranking, not a win probability or causal effect.
- Synergies represent card co-occurrence in successful builds, not a complete simulation of item rules or combat interactions.
- The build corpus is cached locally for up to 20 hours.
- Run history can miss log events that occurred before GRIMOIRE attached to Player.log. The game plugin supplies current state independently of the log parser.
- Runtime member names can change with game patches. Always check plugin snapshot freshness and adapter warnings in Diagnostics after a game update.

## Design principles

- No invented game data.
- Versioned plugin-to-desktop contract.
- Localhost-only bridge by default.
- Graceful operation when the game plugin or an individual game field is unavailable.
- User-driven plugin installation and updates.
- No launcher credentials or account secrets are sent through the bridge.

## Disclaimer

GRIMOIRE is an unofficial community project and is not affiliated with or endorsed by The Bazaar's developers or related rights holders. Use of mods and companion software is at your own discretion and subject to applicable terms and policies.

## License

MIT. Copyright (c) 2026 KZS.

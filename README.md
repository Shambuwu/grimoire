# GRIMOIRE

*KZS Edition · The Bazaar Companion*

**Knowledge is the sharpest bargain.**

GRIMOIRE is an unofficial desktop companion for The Bazaar. It is designed as an Electron dashboard and transparent overlay, backed by a separate BepInEx/Harmony game integration.

## Status

Foundation scaffold. The desktop shell and versioned bridge contract are planned; the live game adapter is not yet implemented. Concrete Harmony targets must be verified against the installed game assemblies before patches are added. No guessed game APIs or fabricated statistics are included.

## Architecture

- `src/main`: Electron main process and loopback bridge.
- `src/preload`: typed, context-isolated renderer API.
- `src/renderer`: dashboard and overlay.
- `src/shared`: versioned game-state schema.
- `grimoire-plugin`: BepInEx/Harmony C# integration.
- `docs`: architecture and integration notes.

## Planned features

- Run overview: hero, day, gold, health, board and stash.
- Shop reader and reroll state where observable.
- Inventory, item synergies, and searchable compendium.
- Item performance context and recommendations based on attributable data.
- Diagnostics for connection state, snapshot age, and unavailable fields.

Win rates and recommendations will identify their source, patch version, population, and sample size. Unknown values will remain unknown rather than being guessed.

## Requirements

- Windows 10/11 for game integration
- Node.js 20+
- .NET SDK compatible with the plugin target
- The Bazaar installed through its supported launcher

## Desktop development

```bash
npm install
npm run dev
npm run dev:demo
npm run typecheck
npm run build
```

## Design principles

- No invented game data.
- Versioned plugin-to-desktop contract.
- Localhost-only bridge by default.
- Graceful operation without the game plugin.
- User-driven updates, never silent installer execution.

## Disclaimer

GRIMOIRE is an unofficial community project and is not affiliated with or endorsed by The Bazaar's developers or related rights holders. Use of mods and companion software is at your own discretion and subject to applicable terms and policies.

## License

MIT. Copyright (c) 2026 KZS.

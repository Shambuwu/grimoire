# GRIMOIRE game plugin

BepInEx/Harmony integration boundary for GRIMOIRE.

## Status

Scaffold only. No game methods are patched yet. Inspect the installed game's managed assemblies and confirm exact target types, method signatures, lifecycle, and data ownership before adding Harmony patches. Keep version-sensitive reflection and Harmony code inside adapter classes.

## Target assumptions

This project currently assumes BepInEx 5 and .NET Standard 2.1. Confirm the actual mod loader and framework used by the current Bazaar build before treating these references as final.

Set MSBuild properties to the locations on your machine:

- `BepInExPath`: directory containing `BepInEx.dll`
- `HarmonyPath`: directory containing `0Harmony.dll`

```powershell
dotnet build .\Grimoire.Plugin.csproj -p:BepInExPath="C:\Games\TheBazaar\BepInEx\core" -p:HarmonyPath="C:\Games\TheBazaar\BepInEx\core"
```

The build produces `Grimoire.Plugin.dll` in `bin/Debug/netstandard2.1`. The plugin connects to `ws://127.0.0.1:47631` and sends versioned JSON messages. Do not send launcher credentials or account secrets through this bridge.

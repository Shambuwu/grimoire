using BepInEx;
using BepInEx.Logging;
using HarmonyLib;

namespace Grimoire.Plugin;

[BepInPlugin(PluginGuid, PluginName, PluginVersion)]
public sealed class GrimoirePlugin : BaseUnityPlugin
{
    public const string PluginGuid = "com.kzstudio.grimoire";
    public const string PluginName = "GRIMOIRE";
    public const string PluginVersion = "0.1.0";
    internal static ManualLogSource Log = null!;
    private Harmony? _harmony;
    private SnapshotPublisher? _publisher;

    private void Awake()
    {
        Log = Logger;
        _harmony = new Harmony(PluginGuid);
        _publisher = new SnapshotPublisher(Logger);
        _publisher.Start();
        Logger.LogInfo($"{PluginName} {PluginVersion} loaded. Game adapters are not configured.");
    }

    private void OnDestroy()
    {
        _publisher?.Dispose();
        _harmony?.UnpatchSelf();
    }
}

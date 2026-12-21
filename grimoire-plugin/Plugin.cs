using System;
using BepInEx;
using BepInEx.Logging;

namespace Grimoire.Plugin;

[BepInPlugin(PluginGuid, PluginName, PluginVersion)]
public sealed class GrimoirePlugin : BaseUnityPlugin
{
    public const string PluginGuid = "com.kzstudio.grimoire";
    public const string PluginName = "GRIMOIRE";
    public const string PluginVersion = "0.2.0";

    private SnapshotPublisher? _publisher;
    private GameStateReader? _reader;
    private DateTime _nextCaptureAt = DateTime.MinValue;
    private DateTime _nextWarningAt = DateTime.MinValue;
    private bool _missingGameTypeLogged;

    private void Awake()
    {
        _reader = new GameStateReader();
        _publisher = new SnapshotPublisher(Logger);
        _publisher.Start();
        Logger.LogInfo("GRIMOIRE live adapter loaded. Waiting for The Bazaar runtime state.");
    }

    private void Update()
    {
        if (DateTime.UtcNow < _nextCaptureAt)
            return;
        _nextCaptureAt = DateTime.UtcNow.AddMilliseconds(500);

        try
        {
            if (_reader == null || _publisher == null)
                return;
            _publisher.PublishSnapshot(_reader.Capture());
        }
        catch (Exception exception)
        {
            if (DateTime.UtcNow >= _nextWarningAt)
            {
                _nextWarningAt = DateTime.UtcNow.AddSeconds(15);
                Logger.LogWarning("Live state capture failed: " + exception.GetType().Name);
            }
        }
    }

    private void OnDestroy()
    {
        _publisher?.Dispose();
        _publisher = null;
        _reader = null;
    }
}

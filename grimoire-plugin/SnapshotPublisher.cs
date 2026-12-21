using System;
using System.Net.WebSockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using BepInEx.Logging;

namespace Grimoire.Plugin;

internal sealed class SnapshotPublisher : IDisposable
{
    private readonly ManualLogSource _log;
    private readonly CancellationTokenSource _stop = new CancellationTokenSource();
    private readonly object _snapshotLock = new object();
    private ClientWebSocket? _socket;
    private string? _latestSnapshot;
    private long _snapshotVersion;

    public SnapshotPublisher(ManualLogSource log) => _log = log;

    public void Start() => _ = RunAsync(_stop.Token);

    public void PublishSnapshot(string json)
    {
        if (string.IsNullOrWhiteSpace(json))
            return;
        lock (_snapshotLock)
        {
            _latestSnapshot = json;
            _snapshotVersion++;
        }
    }

    private async Task RunAsync(CancellationToken cancellationToken)
    {
        while (!cancellationToken.IsCancellationRequested)
        {
            try
            {
                using (var socket = new ClientWebSocket())
                {
                    _socket = socket;
                    await socket.ConnectAsync(new Uri("ws://127.0.0.1:47631"), cancellationToken);
                    await SendText(socket,
                        "{\"schemaVersion\":1,\"kind\":\"hello\",\"client\":\"grimoire-plugin\",\"pluginVersion\":\"0.2.0\"}",
                        cancellationToken);
                    _log.LogInfo("Connected to the GRIMOIRE desktop bridge.");

                    long lastSentVersion = -1;
                    while (socket.State == WebSocketState.Open && !cancellationToken.IsCancellationRequested)
                    {
                        string? snapshot;
                        long version;
                        lock (_snapshotLock)
                        {
                            snapshot = _latestSnapshot;
                            version = _snapshotVersion;
                        }

                        if (snapshot != null && version != lastSentVersion)
                        {
                            await SendText(socket, snapshot, cancellationToken);
                            lastSentVersion = version;
                        }
                        await Task.Delay(TimeSpan.FromMilliseconds(350), cancellationToken);
                    }
                }
            }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception exception)
            {
                _log.LogDebug("GRIMOIRE bridge unavailable: " + exception.GetType().Name);
                try { await Task.Delay(TimeSpan.FromSeconds(3), cancellationToken); }
                catch (OperationCanceledException) { break; }
            }
            finally
            {
                _socket = null;
            }
        }
    }

    private static Task SendText(ClientWebSocket socket, string text, CancellationToken cancellationToken)
    {
        var bytes = Encoding.UTF8.GetBytes(text);
        return socket.SendAsync(new ArraySegment<byte>(bytes), WebSocketMessageType.Text, true, cancellationToken);
    }

    public void Dispose()
    {
        _stop.Cancel();
        try { _socket?.Abort(); } catch { }
        try { _socket?.Dispose(); } catch { }
        _stop.Dispose();
    }
}

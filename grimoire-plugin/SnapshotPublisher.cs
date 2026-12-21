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
    private readonly CancellationTokenSource _stop = new();
    private ClientWebSocket? _socket;
    public SnapshotPublisher(ManualLogSource log) => _log = log;
    public void Start() => _ = RunAsync(_stop.Token);

    private async Task RunAsync(CancellationToken cancellationToken)
    {
        while (!cancellationToken.IsCancellationRequested)
        {
            try
            {
                using var socket = new ClientWebSocket();
                _socket = socket;
                await socket.ConnectAsync(new Uri("ws://127.0.0.1:47631"), cancellationToken);
                var hello = "{\"schemaVersion\":1,\"kind\":\"hello\",\"client\":\"grimoire-plugin\",\"pluginVersion\":\"0.1.0\"}";
                var bytes = Encoding.UTF8.GetBytes(hello);
                await socket.SendAsync(new ArraySegment<byte>(bytes), WebSocketMessageType.Text, true, cancellationToken);
                while (socket.State == WebSocketState.Open && !cancellationToken.IsCancellationRequested)
                    await Task.Delay(TimeSpan.FromSeconds(2), cancellationToken);
            }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) { break; }
            catch (Exception ex)
            {
                _log.LogDebug($"GRIMOIRE bridge unavailable: {ex.Message}");
                try { await Task.Delay(TimeSpan.FromSeconds(3), cancellationToken); }
                catch (OperationCanceledException) { break; }
            }
        }
    }

    public void Dispose()
    {
        _stop.Cancel();
        _socket?.Abort();
        _socket?.Dispose();
        _stop.Dispose();
    }
}

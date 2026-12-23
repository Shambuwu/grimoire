import { WebSocketServer, WebSocket } from "ws";
import {
  GAME_STATE_SCHEMA_VERSION,
  isGameStateSnapshot,
  isFreshSnapshot,
  type BridgeStatus,
  type GameStateSnapshot
} from "../shared/game-state.ts";

export class LocalGameBridge {
  private server: WebSocketServer | null = null;
  private latest: GameStateSnapshot | null = null;
  private listeners = new Set<(snapshot: GameStateSnapshot) => void>();
  private statusListeners = new Set<(status: BridgeStatus) => void>();
  private pluginSocket: WebSocket | null = null;
  private pluginVersion: string | null = null;
  private connectedAt: string | null = null;

  start(port = Number(process.env.GRIMOIRE_BRIDGE_PORT ?? 47631)) {
    if (this.server) return;
    this.server = new WebSocketServer({ host: "127.0.0.1", port, maxPayload: 1024 * 1024 });
    this.server.on("connection", socket => this.handleConnection(socket));
    this.server.on("error", error => console.error("[bridge] server error", error));
  }

  stop() {
    this.pluginSocket = null;
    this.pluginVersion = null;
    this.connectedAt = null;
    this.latest = null;
    this.publishStatus();
    this.server?.clients.forEach(socket => socket.terminate());
    this.server?.close();
    this.server = null;
  }

  getLatest() { return this.latest; }

  getStatus(): BridgeStatus {
    return {
      pluginConnected: this.pluginSocket !== null,
      pluginVersion: this.pluginVersion,
      connectedAt: this.connectedAt,
      lastSnapshotAt: this.latest?.capturedAt ?? null
    };
  }

  subscribe(listener: (snapshot: GameStateSnapshot) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  subscribeStatus(listener: (status: BridgeStatus) => void) {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  private publishStatus() {
    const status = this.getStatus();
    this.statusListeners.forEach(listener => listener(status));
  }

  private handleConnection(socket: WebSocket) {
    let lastSequence = 0;
    socket.on("message", raw => {
      try {
        const message: unknown = JSON.parse(raw.toString());
        if (typeof message !== "object" || message === null || Array.isArray(message)) return;
        const header = message as Record<string, unknown>;

        if (
          header.kind === "hello" &&
          header.client === "grimoire-plugin" &&
          header.schemaVersion === GAME_STATE_SCHEMA_VERSION
        ) {
          if (this.pluginSocket === socket) return;
          const previous = this.pluginSocket;
          this.pluginSocket = socket;
          this.pluginVersion = typeof header.pluginVersion === "string" ? header.pluginVersion : null;
          this.connectedAt = new Date().toISOString();
          this.latest = null;
          lastSequence = 0;
          this.publishStatus();
          previous?.close(1000, "Plugin session replaced");
          return;
        }

        // Only accept snapshots from the current handshaken session. Never
        // publish malformed, out-of-order or expired values to the renderers.
        if (this.pluginSocket !== socket || !isGameStateSnapshot(message) ||
            message.sequence <= lastSequence || !isFreshSnapshot(message.capturedAt)) return;
        lastSequence = message.sequence;
        this.latest = message;
        this.listeners.forEach(listener => listener(message));
        this.publishStatus();
      } catch {
        console.warn("[bridge] rejected malformed message");
      }
    });

    socket.on("error", error => console.warn("[bridge] socket error", error.message));
    socket.on("close", () => {
      if (this.pluginSocket !== socket) return;
      this.pluginSocket = null;
      this.pluginVersion = null;
      this.connectedAt = null;
      this.latest = null;
      this.publishStatus();
    });

    socket.send(JSON.stringify({
      kind: "bridge-status",
      connected: true,
      pluginConnected: this.pluginSocket !== null,
      lastSnapshotAt: this.latest?.capturedAt ?? null
    }));
  }
}

import { WebSocketServer, WebSocket } from "ws";
import {
  GAME_STATE_SCHEMA_VERSION,
  type BridgeStatus,
  type GameStateSnapshot
} from "../shared/game-state";

export class LocalGameBridge {
  private server: WebSocketServer | null = null;
  private latest: GameStateSnapshot | null = null;
  private listeners = new Set<(snapshot: GameStateSnapshot) => void>();
  private statusListeners = new Set<(status: BridgeStatus) => void>();
  private pluginSockets = new Map<WebSocket, string | null>();
  private connectedAt: string | null = null;

  start(port = Number(process.env.GRIMOIRE_BRIDGE_PORT ?? 47631)) {
    if (this.server) return;
    this.server = new WebSocketServer({ host: "127.0.0.1", port });
    this.server.on("connection", socket => this.handleConnection(socket));
    this.server.on("error", error => console.error("[bridge] server error", error));
  }

  stop() {
    this.pluginSockets.clear();
    this.connectedAt = null;
    this.publishStatus();
    this.server?.close();
    this.server = null;
  }

  getLatest() { return this.latest; }

  getStatus(): BridgeStatus {
    const versions = Array.from(this.pluginSockets.values());
    return {
      pluginConnected: versions.length > 0,
      pluginVersion: versions.length ? versions[versions.length - 1] : null,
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
    socket.on("message", raw => {
      try {
        const message = JSON.parse(raw.toString()) as {
          schemaVersion?: number;
          kind?: string;
          client?: string;
          pluginVersion?: string;
          sequence?: number;
          capturedAt?: string;
          game?: GameStateSnapshot["game"];
          run?: GameStateSnapshot["run"];
          items?: GameStateSnapshot["items"];
          diagnostics?: GameStateSnapshot["diagnostics"];
        };

        if (
          message.kind === "hello" &&
          message.client === "grimoire-plugin" &&
          message.schemaVersion === GAME_STATE_SCHEMA_VERSION
        ) {
          this.pluginSockets.set(socket, typeof message.pluginVersion === "string" ? message.pluginVersion : null);
          this.connectedAt = this.connectedAt ?? new Date().toISOString();
          this.publishStatus();
          return;
        }

        if (message.schemaVersion !== GAME_STATE_SCHEMA_VERSION || message.kind !== "snapshot") return;
        if (typeof message.sequence !== "number" || typeof message.capturedAt !== "string") return;
        if (!message.game || !message.run || !message.items || !message.diagnostics) return;

        const snapshot = message as GameStateSnapshot;
        this.latest = snapshot;
        this.listeners.forEach(listener => listener(snapshot));
        this.publishStatus();
      } catch (error) {
        console.warn("[bridge] rejected malformed message", error);
      }
    });

    socket.on("close", () => {
      if (this.pluginSockets.delete(socket)) {
        if (this.pluginSockets.size === 0) this.connectedAt = null;
        this.publishStatus();
      }
    });

    socket.send(JSON.stringify({
      kind: "bridge-status",
      connected: true,
      pluginConnected: this.pluginSockets.size > 0,
      lastSnapshotAt: this.latest?.capturedAt ?? null
    }));
  }
}

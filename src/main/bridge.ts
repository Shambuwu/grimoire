import { WebSocketServer, WebSocket } from "ws";
import { GAME_STATE_SCHEMA_VERSION, type GameStateSnapshot } from "../shared/game-state";

export class LocalGameBridge {
  private server: WebSocketServer | null = null;
  private latest: GameStateSnapshot | null = null;
  private listeners = new Set<(snapshot: GameStateSnapshot) => void>();

  start(port = Number(process.env.GRIMOIRE_BRIDGE_PORT ?? 47631)) {
    if (this.server) return;
    this.server = new WebSocketServer({ host: "127.0.0.1", port });
    this.server.on("connection", socket => this.handleConnection(socket));
    this.server.on("error", error => console.error("[bridge] server error", error));
  }
  stop() { this.server?.close(); this.server = null; }
  getLatest() { return this.latest; }
  subscribe(listener: (snapshot: GameStateSnapshot) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  private handleConnection(socket: WebSocket) {
    socket.on("message", raw => {
      try {
        const message = JSON.parse(raw.toString()) as Partial<GameStateSnapshot>;
        if (message.schemaVersion !== GAME_STATE_SCHEMA_VERSION || message.kind !== "snapshot") return;
        if (typeof message.sequence !== "number" || typeof message.capturedAt !== "string") return;
        if (!message.game || !message.run || !message.items || !message.diagnostics) return;
        const snapshot = message as GameStateSnapshot;
        this.latest = snapshot;
        this.listeners.forEach(listener => listener(snapshot));
      } catch (error) { console.warn("[bridge] rejected malformed message", error); }
    });
    socket.send(JSON.stringify({ kind: "bridge-status", connected: true, lastSnapshotAt: this.latest?.capturedAt ?? null }));
  }
}

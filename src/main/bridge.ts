import { WebSocketServer, WebSocket } from "ws";
import {
  GAME_STATE_SCHEMA_VERSION,
  isGameStateSnapshot,
  isFreshSnapshot,
  type BridgeStatus,
  type GameStateSnapshot
} from "../shared/game-state.ts";

import type { BridgeHealth, BridgeRejection } from "../shared/diagnostics";

export class LocalGameBridge {
  private server: WebSocketServer | null = null;
  private latest: GameStateSnapshot | null = null;
  private listeners = new Set<(snapshot: GameStateSnapshot) => void>();
  private statusListeners = new Set<(status: BridgeStatus) => void>();
  private pluginSocket: WebSocket | null = null;
  private pluginVersion: string | null = null;
  private connectedAt: string | null = null;
  private health: BridgeHealth = { listener: "stopped", lastRejection: null };

  start(port = Number(process.env.GRIMOIRE_BRIDGE_PORT ?? 47631)) {
    if (this.server) return;
    this.health = { listener: "starting", lastRejection: null };
    this.server = new WebSocketServer({ host: "127.0.0.1", port, maxPayload: 1024 * 1024 });
    this.server.on("connection", socket => this.handleConnection(socket));
    this.server.on("listening", () => { this.health.listener = "listening"; });
    this.server.on("error", error => {
      this.health.listener = "unavailable";
      console.error("[bridge] server error", error);
    });
  }

  stop() {
    this.health = { listener: "stopped", lastRejection: null };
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

  getHealth(): BridgeHealth {
    return { ...this.health, lastRejection: this.health.lastRejection && { ...this.health.lastRejection } };
  }

  private reject(reason: BridgeRejection) {
    // Never capture raw packets, arbitrary metadata or payload contents.
    this.health.lastRejection = { reason, at: new Date().toISOString() };
  }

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

        if (header.kind === "hello" && header.client === "grimoire-plugin") {
          if (header.schemaVersion !== GAME_STATE_SCHEMA_VERSION) {
            if (!this.pluginSocket || this.pluginSocket === socket) this.reject("schema-mismatch");
            return;
          }
          if (this.pluginSocket === socket) return;
          const previous = this.pluginSocket;
          this.pluginSocket = socket;
          this.pluginVersion = typeof header.pluginVersion === "string" ? header.pluginVersion : null;
          this.connectedAt = new Date().toISOString();
          this.latest = null;
          this.health.lastRejection = null;
          lastSequence = 0;
          this.publishStatus();
          previous?.close(1000, "Plugin session replaced");
          return;
        }

        // Only accept snapshots from the current handshaken session. Never
        // publish malformed, out-of-order or expired values to the renderers.
        if (this.pluginSocket !== socket) return;
        if (!isGameStateSnapshot(message)) { this.reject("invalid-snapshot"); return; }
        if (message.sequence <= lastSequence) { this.reject("out-of-order"); return; }
        if (!isFreshSnapshot(message.capturedAt)) { this.reject("stale-snapshot"); return; }
        this.health.lastRejection = null;
        lastSequence = message.sequence;
        this.latest = message;
        this.listeners.forEach(listener => listener(message));
        this.publishStatus();
      } catch {
        if (this.pluginSocket === socket) this.reject("malformed-json");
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

/// <reference types="vite/client" />
import type { BridgeStatus, GameStateSnapshot } from "../../shared/game-state";
declare global {
  interface Window {
    grimoire: {
      getState(): Promise<GameStateSnapshot | null>;
      onState(callback: (snapshot: GameStateSnapshot) => void): () => void;
      getBridgeStatus(): Promise<BridgeStatus>;
      onBridgeStatus(callback: (status: BridgeStatus) => void): () => void;
    };
  }
}

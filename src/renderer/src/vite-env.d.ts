/// <reference types="vite/client" />
import type { BridgeStatus, GameStateSnapshot } from "../../shared/game-state";
import type { BazaarCodexState } from "../../shared/codex";
declare global {
  interface Window {
    grimoire: {
      getCodex(): Promise<BazaarCodexState>;
      refreshCodex(): Promise<BazaarCodexState>;
      onCodexUpdate(callback: (state: BazaarCodexState) => void): () => void;
      getState(): Promise<GameStateSnapshot | null>;
      onState(callback: (snapshot: GameStateSnapshot) => void): () => void;
      getBridgeStatus(): Promise<BridgeStatus>;
      onBridgeStatus(callback: (status: BridgeStatus) => void): () => void;
    };
  }
}

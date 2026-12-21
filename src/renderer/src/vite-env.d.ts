/// <reference types="vite/client" />
import type { GameStateSnapshot } from "../../shared/game-state";
declare global {
  interface Window {
    grimoire: {
      getState(): Promise<GameStateSnapshot | null>;
      onState(callback: (snapshot: GameStateSnapshot) => void): () => void;
    };
  }
}

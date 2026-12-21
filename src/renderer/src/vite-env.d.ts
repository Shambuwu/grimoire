/// <reference types="vite/client" />
import type { BridgeStatus, GameProcessStatus, GameStateSnapshot } from "../../shared/game-state";
import type { BazaarCodexState } from "../../shared/codex";
import type { MatchHistoryState } from "../../shared/match-history";
import type { BazaarRecommendationState } from "../../shared/recommendations";
import type { GrimoireDiagnosticsReport, GrimoireLogLine, OverlayRuntimeDiagnostics } from "../../shared/diagnostics";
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
      getGameProcessStatus(): Promise<GameProcessStatus>;
      onGameProcessStatus(callback: (status: GameProcessStatus) => void): () => void;
      getMatchHistory(): Promise<MatchHistoryState>;
      refreshMatchHistory(): Promise<MatchHistoryState>;
      finishCurrentMatch(): Promise<MatchHistoryState | null>;
      onMatchHistoryUpdate(callback: (state: MatchHistoryState) => void): () => void;
      getDiagnostics(): Promise<GrimoireDiagnosticsReport>;
      getLogs(): Promise<GrimoireLogLine[]>;
      installGamePlugin(): Promise<{ status: "installed" | "cancelled" | "error"; message: string }>;
      getOverlayStatus(): Promise<OverlayRuntimeDiagnostics>;
      showOverlay(): Promise<OverlayRuntimeDiagnostics>;
      hideOverlay(): Promise<OverlayRuntimeDiagnostics>;
      onLog(callback: (line: GrimoireLogLine) => void): () => void;
      setOverlayInteractive(interactive: boolean): void;
      getRecommendations(hero: string | null, boardIds: string[], stashIds: string[], shopIds: string[]): Promise<BazaarRecommendationState | null>;
      refreshRecommendations(hero: string | null, boardIds: string[], stashIds: string[], shopIds: string[]): Promise<BazaarRecommendationState | null>;
      onRecommendationsUpdate(callback: (state: BazaarRecommendationState) => void): () => void;
    };
  }
}

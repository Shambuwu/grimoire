import { contextBridge, ipcRenderer } from "electron";
import type { BridgeStatus, GameProcessStatus, GameStateSnapshot } from "../shared/game-state";
import type { BazaarCodexState } from "../shared/codex";
import type { MatchHistoryState } from "../shared/match-history";
import type { BazaarRecommendationState } from "../shared/recommendations";

contextBridge.exposeInMainWorld("grimoire", {
  getCodex: (): Promise<BazaarCodexState> => ipcRenderer.invoke("grimoire:get-codex"),
  refreshCodex: (): Promise<BazaarCodexState> => ipcRenderer.invoke("grimoire:refresh-codex"),
  onCodexUpdate: (callback: (state: BazaarCodexState) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: BazaarCodexState) => callback(state);
    ipcRenderer.on("grimoire:codex-update", listener);
    return () => ipcRenderer.removeListener("grimoire:codex-update", listener);
  },
  getState: (): Promise<GameStateSnapshot | null> => ipcRenderer.invoke("grimoire:get-state"),
  onState: (callback: (snapshot: GameStateSnapshot) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, snapshot: GameStateSnapshot) => callback(snapshot);
    ipcRenderer.on("grimoire:state", listener);
    return () => ipcRenderer.removeListener("grimoire:state", listener);
  },
  getBridgeStatus: (): Promise<BridgeStatus> => ipcRenderer.invoke("grimoire:get-bridge-status"),
  onBridgeStatus: (callback: (status: BridgeStatus) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, status: BridgeStatus) => callback(status);
    ipcRenderer.on("grimoire:bridge-status", listener);
    return () => ipcRenderer.removeListener("grimoire:bridge-status", listener);
  },
  getGameProcessStatus: (): Promise<GameProcessStatus> => ipcRenderer.invoke("grimoire:get-game-process-status"),
  onGameProcessStatus: (callback: (status: GameProcessStatus) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, status: GameProcessStatus) => callback(status);
    ipcRenderer.on("grimoire:game-process-status", listener);
    return () => ipcRenderer.removeListener("grimoire:game-process-status", listener);
  },
  getMatchHistory: (): Promise<MatchHistoryState> => ipcRenderer.invoke("grimoire:get-match-history"),
  refreshMatchHistory: (): Promise<MatchHistoryState> => ipcRenderer.invoke("grimoire:refresh-match-history"),
  onMatchHistoryUpdate: (callback: (state: MatchHistoryState) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: MatchHistoryState) => callback(state);
    ipcRenderer.on("grimoire:match-history", listener);
    return () => ipcRenderer.removeListener("grimoire:match-history", listener);
  },
  setOverlayInteractive: (interactive: boolean): void => ipcRenderer.send("grimoire:set-overlay-interactive", interactive),
  getRecommendations: (hero: string | null, boardIds: string[], stashIds: string[]): Promise<BazaarRecommendationState | null> =>
    ipcRenderer.invoke("grimoire:get-recommendations", hero, boardIds, stashIds),
  refreshRecommendations: (hero: string | null, boardIds: string[], stashIds: string[]): Promise<BazaarRecommendationState | null> =>
    ipcRenderer.invoke("grimoire:refresh-recommendations", hero, boardIds, stashIds),
  onRecommendationsUpdate: (callback: (state: BazaarRecommendationState) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: BazaarRecommendationState) => callback(state);
    ipcRenderer.on("grimoire:recommendations-update", listener);
    return () => ipcRenderer.removeListener("grimoire:recommendations-update", listener);
  }
});

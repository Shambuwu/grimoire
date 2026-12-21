import { contextBridge, ipcRenderer } from "electron";
import type { BridgeStatus, GameStateSnapshot } from "../shared/game-state";
import type { BazaarCodexState } from "../shared/codex";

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
  }
});

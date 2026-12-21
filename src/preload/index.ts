import { contextBridge, ipcRenderer } from "electron";
import type { BridgeStatus, GameStateSnapshot } from "../shared/game-state";

contextBridge.exposeInMainWorld("grimoire", {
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

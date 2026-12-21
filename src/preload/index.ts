import { contextBridge, ipcRenderer } from "electron";
import type { GameStateSnapshot } from "../shared/game-state";

contextBridge.exposeInMainWorld("grimoire", {
  getState: (): Promise<GameStateSnapshot | null> => ipcRenderer.invoke("grimoire:get-state"),
  onState: (callback: (snapshot: GameStateSnapshot) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, snapshot: GameStateSnapshot) => callback(snapshot);
    ipcRenderer.on("grimoire:state", listener);
    return () => ipcRenderer.removeListener("grimoire:state", listener);
  }
});

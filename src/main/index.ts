import { app, BrowserWindow, globalShortcut, ipcMain, Menu } from "electron";
import { join } from "node:path";
import { LocalGameBridge } from "./bridge";
import { createDemoSnapshot } from "../shared/demo-state";
import { CodexService } from "./codex";
import { GameProcessMonitor } from "./game-process";
import { MatchHistoryService } from "./match-history";

let dashboard: BrowserWindow | null = null;
let overlay: BrowserWindow | null = null;
const bridge = new LocalGameBridge();
const gameProcessMonitor = new GameProcessMonitor();
let matchHistory: MatchHistoryService | null = null;
let codex: CodexService | null = null;

function createWindows() {
  const preload = join(__dirname, "../preload/index.cjs");
  dashboard = new BrowserWindow({
    width: 1180, height: 780, minWidth: 900, minHeight: 620, title: "GRIMOIRE", autoHideMenuBar: true,
    webPreferences: { preload, contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  overlay = new BrowserWindow({
    width: 420, height: 300, x: 40, y: 80, frame: false, transparent: true,
    resizable: true, alwaysOnTop: true, show: false, autoHideMenuBar: true,
    webPreferences: { preload, contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (devUrl) {
    void dashboard.loadURL(devUrl);
    void overlay.loadURL(`${devUrl}#/overlay`);
  } else {
    void dashboard.loadFile(join(__dirname, "../renderer/index.html"));
    void overlay.loadFile(join(__dirname, "../renderer/index.html"), { hash: "/overlay" });
  }
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  createWindows();
  bridge.start();
  gameProcessMonitor.start();
  matchHistory = new MatchHistoryService(app.getPath("userData"));
  matchHistory.start();
  codex = new CodexService(app.getPath("userData"));
  ipcMain.handle("grimoire:get-codex", () => codex?.getState());
  ipcMain.handle("grimoire:refresh-codex", () => codex?.refresh());
  ipcMain.handle("grimoire:get-state", () => bridge.getLatest());
  ipcMain.handle("grimoire:get-bridge-status", () => bridge.getStatus());
  ipcMain.handle("grimoire:get-game-process-status", () => gameProcessMonitor.getStatus());
  ipcMain.handle("grimoire:get-match-history", () => matchHistory?.getState() ?? Promise.resolve({
    matches: [], currentMatch: null, logAvailable: false, lastCheckedAt: null, error: "Match history is not ready."
  }));
  ipcMain.handle("grimoire:refresh-match-history", () => matchHistory?.refresh() ?? Promise.resolve({
    matches: [], currentMatch: null, logAvailable: false, lastCheckedAt: null, error: "Match history is not ready."
  }));

  bridge.subscribe(snapshot => {
    dashboard?.webContents.send("grimoire:state", snapshot);
    overlay?.webContents.send("grimoire:state", snapshot);
  });

  codex.subscribe(state => {
    dashboard?.webContents.send("grimoire:codex-update", state);
  });

  bridge.subscribeStatus(status => {
    dashboard?.webContents.send("grimoire:bridge-status", status);
    overlay?.webContents.send("grimoire:bridge-status", status);
  });

  gameProcessMonitor.subscribe(status => {
    dashboard?.webContents.send("grimoire:game-process-status", status);
    overlay?.webContents.send("grimoire:game-process-status", status);
  });

  matchHistory.subscribe(state => {
    dashboard?.webContents.send("grimoire:match-history", state);
  });

  if (process.env.GRIMOIRE_DEMO === "1") {
    let sequence = 1;
    setInterval(() => {
      const snapshot = createDemoSnapshot(sequence++);
      dashboard?.webContents.send("grimoire:state", snapshot);
      overlay?.webContents.send("grimoire:state", snapshot);
    }, 1000);
  }

  globalShortcut.register("Control+Shift+G", () => {
    if (overlay?.isVisible()) overlay.hide(); else overlay?.show();
  });
});

app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindows(); });
app.on("will-quit", () => { globalShortcut.unregisterAll(); matchHistory?.stop(); gameProcessMonitor.stop(); bridge.stop(); });
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });

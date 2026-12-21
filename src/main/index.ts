import { app, BrowserWindow, globalShortcut, ipcMain, Menu, screen } from "electron";
import { join } from "node:path";
import { LocalGameBridge } from "./bridge";
import { createDemoSnapshot } from "../shared/demo-state";
import { CodexService } from "./codex";
import { GameProcessMonitor } from "./game-process";
import { MatchHistoryService } from "./match-history";
import { BazaarRecommendationService } from "./recommendations";

let dashboard: BrowserWindow | null = null;
let overlay: BrowserWindow | null = null;
const bridge = new LocalGameBridge();
const gameProcessMonitor = new GameProcessMonitor();
let matchHistory: MatchHistoryService | null = null;
let recommendations: BazaarRecommendationService | null = null;
let codex: CodexService | null = null;

function createWindows() {
  const preload = join(__dirname, "../preload/index.cjs");
  dashboard = new BrowserWindow({
    width: 1180, height: 780, minWidth: 900, minHeight: 620, title: "GRIMOIRE", autoHideMenuBar: true,
    webPreferences: { preload, contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  const workArea = screen.getPrimaryDisplay().workArea;
  const overlayWidth = Math.min(1080, Math.max(860, workArea.width - 32));
  const overlayHeight = Math.min(760, Math.max(560, workArea.height - 48));
  overlay = new BrowserWindow({
    width: overlayWidth,
    height: overlayHeight,
    x: workArea.x + workArea.width - overlayWidth - 16,
    y: workArea.y + 24,
    minWidth: 860,
    minHeight: 560,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    hasShadow: false,
    resizable: true,
    alwaysOnTop: true,
    show: false,
    autoHideMenuBar: true,
    webPreferences: { preload, contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  // The companion must not steal clicks from The Bazaar. The renderer opts in
  // only while the pointer is over the interactive intelligence panel.
  overlay.setIgnoreMouseEvents(true, { forward: true });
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
  recommendations = new BazaarRecommendationService(app.getPath("userData"));
  recommendations.subscribe(state => {
    overlay?.webContents.send("grimoire:recommendations-update", state);
  });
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
  ipcMain.on("grimoire:set-overlay-interactive", (event, interactive: unknown) => {
    if (event.sender !== overlay?.webContents) return;
    overlay?.setIgnoreMouseEvents(interactive !== true, { forward: true });
  });
  ipcMain.handle("grimoire:get-recommendations", (_event, hero: unknown, board: unknown, stash: unknown) => {
    const safeHero = typeof hero === "string" ? hero : null;
    const safeIds = (value: unknown) => Array.isArray(value)
      ? value.filter((id): id is string => typeof id === "string").slice(0, 40)
      : [];
    return recommendations?.getRecommendations(safeHero, safeIds(board), safeIds(stash));
  });
  ipcMain.handle("grimoire:refresh-recommendations", async (_event, hero: unknown, board: unknown, stash: unknown) => {
    const safeHero = typeof hero === "string" ? hero : null;
    const safeIds = (value: unknown) => Array.isArray(value)
      ? value.filter((id): id is string => typeof id === "string").slice(0, 40)
      : [];
    if (!recommendations) return null;
    await recommendations.refresh();
    return recommendations.getRecommendations(safeHero, safeIds(board), safeIds(stash));
  });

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
    overlay?.webContents.send("grimoire:match-history", state);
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
    overlay?.setIgnoreMouseEvents(true, { forward: true });
    if (overlay?.isVisible()) overlay.hide(); else overlay?.show();
  });
});

app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindows(); });
app.on("will-quit", () => { globalShortcut.unregisterAll(); matchHistory?.stop(); gameProcessMonitor.stop(); bridge.stop(); });
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });

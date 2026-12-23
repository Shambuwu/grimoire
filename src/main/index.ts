import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, screen } from "electron";
import { access, copyFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { LocalGameBridge } from "./bridge";
import { createDemoSnapshot } from "../shared/demo-state";
import { CodexService } from "./codex";
import { GameProcessMonitor } from "./game-process";
import { MatchHistoryService } from "./match-history";
import { BazaarRecommendationService } from "./recommendations";
import { installLogCapture, getLogHistory, subscribeToLogs } from "./log-bus";
import type { GrimoireDiagnosticsReport, OverlayRuntimeDiagnostics } from "../shared/diagnostics";

let dashboard: BrowserWindow | null = null;
let overlay: BrowserWindow | null = null;
const bridge = new LocalGameBridge();
const gameProcessMonitor = new GameProcessMonitor();
let matchHistory: MatchHistoryService | null = null;
let recommendations: BazaarRecommendationService | null = null;
let codex: CodexService | null = null;
let overlayShortcut: string | null = null;
let overlayShortcutRegistered = false;
let overlayForegroundActive: boolean | null = null;

function positionOverlayForGame(): void {
  if (!overlay || overlay.isDestroyed()) return;
  const gameWindow = gameProcessMonitor.getStatus().windowBounds;
  const display = gameWindow
    ? screen.getDisplayMatching(gameWindow)
    : screen.getPrimaryDisplay();
  const bounds = display.bounds;
  const current = overlay.getBounds();
  if (
    current.x !== bounds.x || current.y !== bounds.y ||
    current.width !== bounds.width || current.height !== bounds.height
  ) {
    overlay.setBounds(bounds, false);
  }
}

const OVERLAY_SHORTCUTS = [
  "Control+Shift+G",
  "Alt+Shift+G",
  "Control+Alt+G"
];

function getOverlayDiagnostics(): OverlayRuntimeDiagnostics {
  const bounds = overlay && !overlay.isDestroyed() ? overlay.getBounds() : null;
  return {
    created: !!overlay && !overlay.isDestroyed(),
    visible: !!overlay && !overlay.isDestroyed() && overlay.isVisible(),
    shortcut: overlayShortcut,
    shortcutRegistered: overlayShortcutRegistered,
    bounds,
    alwaysOnTop: !!overlay && !overlay.isDestroyed() && overlay.isAlwaysOnTop()
  };
}

function showOverlay(): void {
  if (!overlay || overlay.isDestroyed()) return;
  if (!gameProcessMonitor.getStatus().foreground) {
    hideOverlay();
    return;
  }
  positionOverlayForGame();
  overlay.setIgnoreMouseEvents(true, { forward: true });
  overlay.setAlwaysOnTop(true, "screen-saver");
  overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlay.showInactive();
}

function hideOverlay(): void {
  if (!overlay || overlay.isDestroyed()) return;
  overlay.setIgnoreMouseEvents(true, { forward: true });
  overlay.hide();
}

function toggleOverlay(): void {
  if (!gameProcessMonitor.getStatus().foreground) {
    hideOverlay();
    return;
  }
  if (overlay?.isVisible()) hideOverlay();
  else showOverlay();
}

function getGameAdapterDiagnostics() {
  const snapshot = bridge.getLatest();
  const unavailable = "not-observed" as const;
  if (!snapshot) {
    return {
      snapshotAt: null,
      ageMs: null,
      adapter: null,
      gameDetected: false,
      phase: null,
      warnings: ["No game snapshot has been received yet."],
      fields: {
        hero: unavailable, day: unavailable, gold: unavailable, health: unavailable,
        maxHealth: unavailable, wins: unavailable, board: unavailable, stash: unavailable, shop: unavailable
      },
      itemCounts: { board: null, stash: null, shop: null }
    };
  }
  const parseCount = (field: typeof snapshot.items.board) =>
    field.availability === "available" ? field.value?.length ?? 0 : null;
  const parsedAt = Date.parse(snapshot.capturedAt);
  return {
    snapshotAt: snapshot.capturedAt,
    ageMs: Number.isFinite(parsedAt) ? Date.now() - parsedAt : null,
    adapter: snapshot.diagnostics.adapter,
    gameDetected: snapshot.game.detected,
    phase: snapshot.game.phase.value,
    warnings: snapshot.diagnostics.warnings.slice(0, 8),
    fields: {
      hero: snapshot.run.hero.availability,
      day: snapshot.run.day.availability,
      gold: snapshot.run.gold.availability,
      health: snapshot.run.health.availability,
      maxHealth: snapshot.run.maxHealth.availability,
      wins: snapshot.run.wins.availability,
      board: snapshot.items.board.availability,
      stash: snapshot.items.stash.availability,
      shop: snapshot.items.shop.availability
    },
    itemCounts: {
      board: parseCount(snapshot.items.board),
      stash: parseCount(snapshot.items.stash),
      shop: parseCount(snapshot.items.shop)
    }
  };
}

function diagnosticReport(): GrimoireDiagnosticsReport {
  return {
    app: {
      name: "GRIMOIRE",
      version: app.getVersion(),
      generatedAt: new Date().toISOString(),
      platform: process.platform,
      architecture: process.arch
    },
    overlay: getOverlayDiagnostics(),
    gameProcess: gameProcessMonitor.getStatus(),
    bridge: bridge.getStatus(),
    bridgeHealth: bridge.getHealth(),
    gameAdapter: getGameAdapterDiagnostics(),
    matchRecorder: matchHistory?.getDiagnostics() ?? {
      logAvailable: false,
      lastCheckedAt: null,
      error: "Match recorder is not ready.",
      linesSeen: 0,
      startMarkersSeen: 0,
      endMarkersSeen: 0,
      heroMarkersSeen: 0,
      boardSnapshotsSeen: 0,
      lastStartMarkerAt: null,
      lastEndMarkerAt: null,
      unterminatedEndMarkerPending: false,
      currentMatchId: null,
      currentMatchStatus: null,
      currentHero: null,
      currentBoardItems: 0
    },
    recentLogs: getLogHistory(250)
  };
}

async function installGamePlugin(): Promise<{ status: "installed" | "cancelled" | "error"; message: string }> {
  if (gameProcessMonitor.getStatus().running) {
    return {
      status: "error",
      message: "Close The Bazaar completely before installing or updating the plugin."
    };
  }
  const selection = await dialog.showOpenDialog({
    title: "Select The Bazaar installation folder",
    buttonLabel: "Select game folder",
    properties: ["openDirectory"]
  });
  if (selection.canceled || !selection.filePaths[0]) {
    return { status: "cancelled", message: "Plugin installation cancelled." };
  }

  const gamePath = selection.filePaths[0];
  const gameExecutables = [
    join(gamePath, "TheBazaar.exe"),
    join(gamePath, "TheBazaarWin64Shipping.exe")
  ];
  try {
    await Promise.any(gameExecutables.map((candidate) => access(candidate)));
  } catch {
    return {
      status: "error",
      message: "Select the game installation folder containing TheBazaar.exe."
    };
  }

  const bepinexCore = join(gamePath, "BepInEx", "core", "BepInEx.dll");
  const harmony = join(gamePath, "BepInEx", "core", "0Harmony.dll");
  try {
    await Promise.all([access(bepinexCore), access(harmony)]);
  } catch {
    return {
      status: "error",
      message: "BepInEx 5 was not found in that folder. Install BepInEx 5.4.21 or newer first, then retry."
    };
  }

  const packagedPlugin = join(process.resourcesPath, "game-plugin", "Grimoire.Plugin.dll");
  const developmentPlugin = join(
    app.getAppPath(), "grimoire-plugin", "bin", "Release", "netstandard2.1", "Grimoire.Plugin.dll"
  );
  const pluginSource = app.isPackaged ? packagedPlugin : developmentPlugin;
  try {
    await access(pluginSource);
  } catch {
    return {
      status: "error",
      message: "The GRIMOIRE game plugin is missing from this build. Rebuild the installer with the game adapter."
    };
  }

  const pluginDirectory = join(gamePath, "BepInEx", "plugins", "GRIMOIRE");
  const destination = join(pluginDirectory, "Grimoire.Plugin.dll");
  try {
    await mkdir(pluginDirectory, { recursive: true });
    await copyFile(pluginSource, destination);
    console.info("[game-plugin] installed or updated in selected BepInEx plugins directory");
    return {
      status: "installed",
      message: "Plugin installed. Fully exit and restart The Bazaar to load live game data."
    };
  } catch (error) {
    console.error("[game-plugin] installation failed", {
      error: error instanceof Error ? error.message : String(error)
    });
    return {
      status: "error",
      message: "Could not install the plugin. Check that the game is closed and the selected folder is writable."
    };
  }
}

function registerOverlayShortcut(): void {
  for (const accelerator of OVERLAY_SHORTCUTS) {
    if (globalShortcut.register(accelerator, toggleOverlay)) {
      overlayShortcut = accelerator;
      overlayShortcutRegistered = true;
      console.info(`[overlay] global shortcut registered: ${accelerator}`);
      return;
    }
  }
  overlayShortcut = null;
  overlayShortcutRegistered = false;
  console.warn("[overlay] no global shortcut could be registered; use Settings to show or hide the overlay");
}

function createWindows() {
  const preload = join(__dirname, "../preload/index.cjs");
  dashboard = new BrowserWindow({
    width: 1180, height: 780, minWidth: 900, minHeight: 620, title: "GRIMOIRE", autoHideMenuBar: true,
    webPreferences: { preload, contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  const workArea = screen.getPrimaryDisplay().workArea;
  // Use the entire work area so the left run view and right advisor dock anchor
  // to the edges of the game display rather than to a floating partial window.
  overlay = new BrowserWindow({
    x: workArea.x,
    y: workArea.y,
    width: workArea.width,
    height: workArea.height,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    focusable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    autoHideMenuBar: true,
    webPreferences: { preload, contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  // Mirror Reliquary's overlay behavior: above fullscreen applications, visible
  // on every workspace, shown without stealing keyboard focus, and click-through.
  overlay.setAlwaysOnTop(true, "screen-saver");
  overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlay.setIgnoreMouseEvents(true, { forward: true });
  const devUrl = process.env.ELECTRON_RENDERER_URL;
  overlay.webContents.once("did-finish-load", () => {
    console.info("[overlay] renderer loaded; waiting for The Bazaar to become the foreground application");
  });
  overlay.webContents.on("did-fail-load", (_event, code, description) => {
    console.error("[overlay] renderer failed to load", { code, description });
  });

  if (devUrl) {
    void dashboard.loadURL(devUrl);
    void overlay.loadURL(`${devUrl}#/overlay`);
  } else {
    void dashboard.loadFile(join(__dirname, "../renderer/index.html"));
    void overlay.loadFile(join(__dirname, "../renderer/index.html"), { hash: "/overlay" });
  }
}

app.whenReady().then(() => {
  installLogCapture();
  subscribeToLogs((line) => {
    dashboard?.webContents.send("grimoire:log", line);
  });
  console.info("[grimoire] main process ready", { version: app.getVersion(), platform: process.platform });
  Menu.setApplicationMenu(null);
  createWindows();
  bridge.start();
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
  ipcMain.handle("grimoire:finish-current-match", () => matchHistory?.finishCurrentMatch() ?? Promise.resolve(null));
  ipcMain.handle("grimoire:get-diagnostics", () => diagnosticReport());
  ipcMain.handle("grimoire:get-logs", () => getLogHistory(250));
  ipcMain.handle("grimoire:install-game-plugin", () => installGamePlugin());
  ipcMain.handle("grimoire:get-overlay-status", () => getOverlayDiagnostics());
  ipcMain.handle("grimoire:show-overlay", () => {
    showOverlay();
    return getOverlayDiagnostics();
  });
  ipcMain.handle("grimoire:hide-overlay", () => {
    hideOverlay();
    return getOverlayDiagnostics();
  });
  ipcMain.on("grimoire:set-overlay-interactive", (event, interactive: unknown) => {
    if (event.sender !== overlay?.webContents) return;
    overlay?.setIgnoreMouseEvents(interactive !== true, { forward: true });
  });
  ipcMain.handle("grimoire:get-recommendations", (_event, hero: unknown, board: unknown, stash: unknown, shop: unknown) => {
    const safeHero = typeof hero === "string" ? hero : null;
    const safeIds = (value: unknown) => Array.isArray(value)
      ? value.filter((id): id is string => typeof id === "string").slice(0, 40)
      : [];
    return recommendations?.getRecommendations(safeHero, safeIds(board), safeIds(stash), safeIds(shop));
  });
  ipcMain.handle("grimoire:refresh-recommendations", async (_event, hero: unknown, board: unknown, stash: unknown, shop: unknown) => {
    const safeHero = typeof hero === "string" ? hero : null;
    const safeIds = (value: unknown) => Array.isArray(value)
      ? value.filter((id): id is string => typeof id === "string").slice(0, 40)
      : [];
    if (!recommendations) return null;
    await recommendations.refresh();
    return recommendations.getRecommendations(safeHero, safeIds(board), safeIds(stash), safeIds(shop));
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

    if (status.foreground) positionOverlayForGame();

    if (overlayForegroundActive !== status.foreground) {
      overlayForegroundActive = status.foreground;
      if (status.foreground) {
        console.info("[overlay] The Bazaar is foreground; showing card recommendations");
        showOverlay();
      } else {
        console.info("[overlay] The Bazaar is not foreground; hiding overlay");
        hideOverlay();
      }
    }
  });
  gameProcessMonitor.start();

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

  registerOverlayShortcut();
  console.info("[overlay] window initialization complete", getOverlayDiagnostics());
});

app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindows(); });
app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  matchHistory?.stop();
  gameProcessMonitor.stop();
  bridge.stop();
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });

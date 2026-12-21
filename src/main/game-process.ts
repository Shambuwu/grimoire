import { execFile, spawn, type ChildProcess } from "node:child_process";
import { createInterface, type Interface as ReadlineInterface } from "node:readline";
import type { GameProcessStatus } from "../shared/game-state";

const GAME_PROCESS_NAMES = new Set([
  "thebazaar",
  "thebazaarwin64shipping"
]);

const FOREGROUND_PROCESS_SCRIPT = String.raw\`
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;

public static class GrimoireForegroundProbe
{
    [StructLayout(LayoutKind.Sequential)]
    private struct RECT
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);

    [DllImport("user32.dll")]
    private static extern bool GetWindowRect(IntPtr window, out RECT rect);

    public static string GetForegroundWindowSnapshot()
    {
        IntPtr window = GetForegroundWindow();
        if (window == IntPtr.Zero) return "";
        uint processId;
        GetWindowThreadProcessId(window, out processId);
        if (processId == 0) return "";
        try
        {
            string name = Process.GetProcessById((int)processId).ProcessName;
            RECT rect;
            if (!GetWindowRect(window, out rect)) return name;
            int width = Math.Max(0, rect.Right - rect.Left);
            int height = Math.Max(0, rect.Bottom - rect.Top);
            return string.Join("|", name,
                rect.Left.ToString(CultureInfo.InvariantCulture),
                rect.Top.ToString(CultureInfo.InvariantCulture),
                width.ToString(CultureInfo.InvariantCulture),
                height.ToString(CultureInfo.InvariantCulture));
        }
        catch
        {
            return "";
        }
    }
}
'@

while ($true) {
    try {
        [Console]::Out.WriteLine([GrimoireForegroundProbe]::GetForegroundWindowSnapshot())
    }
    catch {
        [Console]::Out.WriteLine('')
    }
    [Console]::Out.Flush()
    Start-Sleep -Milliseconds 350
}
\`;

function normalizeProcessName(value: string): string {
  return value
    .replace(/\.exe$/i, "")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();
}

function findGameProcess(taskList: string): string | null {
  for (const line of taskList.split(/\r?\n/)) {
    const imageName = /^"([^"]+)"/.exec(line)?.[1];
    if (!imageName) continue;
    if (GAME_PROCESS_NAMES.has(normalizeProcessName(imageName))) return imageName;
  }
  return null;
}

function readTaskList(): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      "tasklist.exe",
      ["/FO", "CSV", "/NH"],
      { windowsHide: true, timeout: 5000, encoding: "utf8" },
      (error, stdout) => error ? reject(error) : resolve(stdout)
    );
  });
}

export class GameProcessMonitor {
  private timer: ReturnType<typeof setInterval> | null = null;
  private polling = false;
  private foregroundWatcher: ChildProcess | null = null;
  private foregroundLines: ReadlineInterface | null = null;
  private listeners = new Set<(status: GameProcessStatus) => void>();
  private status: GameProcessStatus = {
    supported: process.platform === "win32",
    running: false,
    foreground: false,
    windowBounds: null,
    processName: null,
    checkedAt: null,
    error: null,
    foregroundError: null
  };

  start() {
    if (!this.status.supported) {
      this.status = {
        ...this.status,
        checkedAt: new Date().toISOString(),
        error: "Game process detection is currently supported on Windows."
      };
      this.publish();
      return;
    }
    void this.refresh();
    this.timer = setInterval(() => void this.refresh(), 2000);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.stopForegroundWatcher();
  }

  getStatus(): GameProcessStatus {
    return { ...this.status };
  }

  subscribe(listener: (status: GameProcessStatus) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private publish() {
    const status = this.getStatus();
    this.listeners.forEach(listener => listener(status));
  }

  private setForeground(
    foreground: boolean,
    foregroundError = this.status.foregroundError,
    windowBounds: GameProcessStatus["windowBounds"] = foreground ? this.status.windowBounds : null
  ) {
    const previous = this.status.windowBounds;
    const sameBounds = previous === windowBounds || (
      previous != null && windowBounds != null &&
      previous.x === windowBounds.x && previous.y === windowBounds.y &&
      previous.width === windowBounds.width && previous.height === windowBounds.height
    );
    if (
      this.status.foreground === foreground &&
      this.status.foregroundError === foregroundError &&
      sameBounds
    ) return;
    this.status = { ...this.status, foreground, foregroundError, windowBounds };
    this.publish();
  }

  private startForegroundWatcher() {
    if (this.foregroundWatcher || process.platform !== "win32") return;

    const watcher = spawn(
      "powershell.exe",
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", FOREGROUND_PROCESS_SCRIPT],
      { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }
    );
    this.foregroundWatcher = watcher;

    if (!watcher.stdout) {
      this.foregroundWatcher = null;
      this.setForeground(false, "Foreground process stream could not be opened.");
      watcher.kill();
      return;
    }

    const lines = createInterface({ input: watcher.stdout, crlfDelay: Infinity });
    this.foregroundLines = lines;
    lines.on("line", (line) => {
      if (this.foregroundWatcher !== watcher) return;
      const parts = line.trim().split("|");
      const processName = parts[0] ?? "";
      const foreground = GAME_PROCESS_NAMES.has(normalizeProcessName(processName));
      let windowBounds: GameProcessStatus["windowBounds"] = null;
      if (foreground && parts.length === 5) {
        const [x, y, width, height] = parts.slice(1).map(Number);
        if ([x, y, width, height].every(Number.isFinite) && width > 0 && height > 0) {
          windowBounds = { x, y, width, height };
        }
      }
      this.setForeground(foreground, null, windowBounds);
    });

    watcher.on("error", (error) => {
      if (this.foregroundWatcher !== watcher) return;
      this.foregroundWatcher = null;
      this.foregroundLines?.close();
      this.foregroundLines = null;
      this.setForeground(false, error.message);
      console.warn("[game-process] foreground detection failed", { message: error.message });
    });

    watcher.on("exit", (code) => {
      if (this.foregroundWatcher !== watcher) return;
      this.foregroundWatcher = null;
      this.foregroundLines?.close();
      this.foregroundLines = null;
      this.setForeground(false, code === 0 ? null : "Foreground process monitor stopped unexpectedly.");
    });
  }

  private stopForegroundWatcher() {
    const watcher = this.foregroundWatcher;
    this.foregroundWatcher = null;
    this.foregroundLines?.close();
    this.foregroundLines = null;
    if (watcher && !watcher.killed) watcher.kill();
    this.setForeground(false, null);
  }

  private async refresh() {
    if (this.polling || !this.status.supported) return;
    this.polling = true;
    try {
      const processName = findGameProcess(await readTaskList());
      this.status = {
        ...this.status,
        supported: true,
        running: processName !== null,
        processName,
        checkedAt: new Date().toISOString(),
        error: null
      };
      if (processName) this.startForegroundWatcher();
      else this.stopForegroundWatcher();
    } catch (error) {
      this.status = {
        ...this.status,
        checkedAt: new Date().toISOString(),
        error: error instanceof Error ? error.message : String(error)
      };
    } finally {
      this.polling = false;
      this.publish();
    }
  }
}

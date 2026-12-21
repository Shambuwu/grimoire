import { execFile } from "node:child_process";
import type { GameProcessStatus } from "../shared/game-state";

const GAME_PROCESS_NAMES = new Set([
  "thebazaar",
  "thebazaarwin64shipping"
]);

function findGameProcess(taskList: string): string | null {
  for (const line of taskList.split(/\r?\n/)) {
    const imageName = /^"([^"]+)"/.exec(line)?.[1];
    if (!imageName) continue;
    const normalized = imageName
      .replace(/\.exe$/i, "")
      .replace(/[^a-z0-9]/gi, "")
      .toLowerCase();
    if (GAME_PROCESS_NAMES.has(normalized)) return imageName;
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
  private listeners = new Set<(status: GameProcessStatus) => void>();
  private status: GameProcessStatus = {
    supported: process.platform === "win32",
    running: false,
    processName: null,
    checkedAt: null,
    error: null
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
    this.timer = setInterval(() => void this.refresh(), 2500);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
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

  private async refresh() {
    if (this.polling || !this.status.supported) return;
    this.polling = true;
    try {
      const processName = findGameProcess(await readTaskList());
      this.status = {
        supported: true,
        running: processName !== null,
        processName,
        checkedAt: new Date().toISOString(),
        error: null
      };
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

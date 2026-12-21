import { inspect } from "node:util";
import type { GrimoireLogLevel, GrimoireLogLine } from "../shared/diagnostics";

const MAX_LOG_LINES = 500;
const MAX_MESSAGE_LENGTH = 4000;
const lines: GrimoireLogLine[] = [];
const listeners = new Set<(line: GrimoireLogLine) => void>();
let installed = false;

function redact(value: string): string {
  return value
    .replace(/[A-Za-z]:\\Users\\[^\\/:*?"<>|\r\n]+/gi, "C:\\Users\\~")
    .replace(/\/(?:home|Users)\/[^/\s]+/g, "/home/~")
    .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]+=*/gi, "Bearer [REDACTED]")
    .replace(/\b(access_token|refresh_token|auth_token|steam_ticket|ticket|password|api[_-]?key|client[_-]?secret)\s*[:=]\s*[^\s,;]+/gi, "$1=[REDACTED]")
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[JWT REDACTED]")
    .slice(0, MAX_MESSAGE_LENGTH);
}

function format(args: unknown[]): string {
  return redact(args.map((value) => {
    if (typeof value === "string") return value;
    if (value instanceof Error) return value.stack ?? value.message;
    return inspect(value, {
      depth: 2,
      colors: false,
      maxArrayLength: 12,
      maxStringLength: 600,
      breakLength: 140
    });
  }).join(" "));
}

function record(level: GrimoireLogLevel, args: unknown[]): void {
  const line: GrimoireLogLine = {
    timestamp: Date.now(),
    level,
    message: format(args)
  };
  lines.push(line);
  if (lines.length > MAX_LOG_LINES) lines.splice(0, lines.length - MAX_LOG_LINES);
  for (const listener of listeners) {
    try {
      listener(line);
    } catch {
      // A diagnostics subscriber must never break the main process.
    }
  }
}

export function installLogCapture(): void {
  if (installed) return;
  installed = true;
  for (const level of ["log", "info", "warn", "error"] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      original(...args);
      record(level === "warn" ? "warn" : level === "error" ? "error" : "info", args);
    };
  }
}

export function getLogHistory(limit = 250): GrimoireLogLine[] {
  const count = Math.max(0, Math.min(MAX_LOG_LINES, Math.floor(limit)));
  return lines.slice(-count);
}

export function subscribeToLogs(listener: (line: GrimoireLogLine) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

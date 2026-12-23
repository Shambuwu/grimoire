import { randomUUID } from "node:crypto";
import { open, mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { StringDecoder } from "node:string_decoder";
import type {
  MatchBoardItem,
  MatchHistoryState,
  MatchRecord
} from "../shared/match-history";
import type { MatchRecorderDiagnostics } from "../shared/diagnostics";

/**
 * GRIMOIRE's local match recorder.
 *
 * The Bazaar's Unity Player.log can contain authentication material. This
 * reader therefore never stores or logs raw lines. It only extracts the small
 * allowlist below: run boundaries, hero, rank, season id, item instance/template
 * joins, and player-side board snapshots.
 *
 * The log is followed from its current end. Older lines are not replayed or
 * imported with invented timestamps. A match already underway when GRIMOIRE
 * starts is marked as a partial observation once a later in-run event arrives.
 */
const RUN_START_MARKER = "[StartRunAppState] Run initialization finalized.";
const RUN_END_MARKER = "Starting card reveal sequence";

const HERO_SOCKET_RE =
  /\[SocketBehavior\] Initializing Socket Connection:.*\| Hero: \[(?<hero>[^\]]+)\]/i;
const HERO_CHANGE_RE =
  /Changing EHero to (?<hero>[A-Za-z][A-Za-z0-9 _'-]*)/i;
const HERO_VO_RE =
  /LoadedBank result for VO_(?<hero>[A-Za-z][A-Za-z0-9_]*)/i;
const RANK_RE =
  /Changing leaderboard position from \d+ to (?<rank>\d+)/i;
const SEASON_RE = /[?&]seasonId=(?<season>\d+)/i;
const PURCHASE_RE =
  /Card Purchased:\s*InstanceId:\s*(?<instance>itm_[A-Za-z0-9_]+)\s*-\s*TemplateId\s*(?<template>[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b/i;
const BOARD_MARKER_RE = /\[GameSimHandler\].*Cards Spawned:/i;
const BOARD_ITEM_RE =
  /\[(?<instance>itm_[A-Za-z0-9_]+)\s*\[(?<owner>Player|Opponent)\]\s*\[(?<zone>Hand|Stash)\]\s*\[Socket_(?<socket>\d+)\]\s*\[(?<size>Small|Medium|Large)\]/gi;

const POLL_INTERVAL_MS = 650;
const MAX_READ_BYTES_PER_POLL = 2 * 1024 * 1024;

function defaultPlayerLogPath(): string {
  return process.env.GRIMOIRE_BAZAAR_LOG_PATH?.trim() ||
    join(homedir(), "AppData", "LocalLow", "Tempo Storm", "The Bazaar", "Player.log");
}

function safeHeroName(value: string): string {
  return value.trim().replace(/_/g, " ").replace(/\s+/g, " ");
}

function isMatchRecord(value: unknown): value is MatchRecord {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Partial<MatchRecord>;
  return record.schemaVersion === 1 &&
    typeof record.id === "string" &&
    (record.status === "in-progress" || record.status === "finished" || record.status === "interrupted") &&
    Array.isArray(record.lastObservedBoard) &&
    typeof record.lastSeenAt === "string";
}

export class MatchHistoryService {
  private readonly directory: string;
  private readonly logPath: string;
  private readonly records = new Map<string, MatchRecord>();
  private readonly listeners = new Set<(state: MatchHistoryState) => void>();

  private ready: Promise<void>;
  private timer: ReturnType<typeof setInterval> | null = null;
  private polling = false;
  private disposed = false;

  private fileOffset = 0;
  private fileInitialized = false;
  private fileIdentity: string | null = null;
  private decoder = new StringDecoder("utf8");
  private carry = "";
  private fileAvailable = false;
  private error: string | null = null;
  private lastCheckedAt: string | null = null;
  private lastKnownHero: string | null = null;
  private lastFinishedId: string | null = null;
  private currentMatch: MatchRecord | null = null;

  private linesSeen = 0;
  private startMarkersSeen = 0;
  private endMarkersSeen = 0;
  private heroMarkersSeen = 0;
  private boardSnapshotsSeen = 0;
  private lastStartMarkerAt: string | null = null;
  private lastEndMarkerAt: string | null = null;

  constructor(userDataPath: string) {
    this.directory = join(userDataPath, "matches");
    this.logPath = defaultPlayerLogPath();
    this.ready = this.initialize();
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.poll(), POLL_INTERVAL_MS);
    void this.poll();
  }

  stop(): void {
    this.disposed = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  subscribe(listener: (state: MatchHistoryState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async getState(): Promise<MatchHistoryState> {
    await this.ready;
    return this.buildState();
  }

  getDiagnostics(): MatchRecorderDiagnostics {
    return {
      logAvailable: this.fileAvailable,
      lastCheckedAt: this.lastCheckedAt,
      error: this.error,
      linesSeen: this.linesSeen,
      startMarkersSeen: this.startMarkersSeen,
      endMarkersSeen: this.endMarkersSeen,
      heroMarkersSeen: this.heroMarkersSeen,
      boardSnapshotsSeen: this.boardSnapshotsSeen,
      lastStartMarkerAt: this.lastStartMarkerAt,
      lastEndMarkerAt: this.lastEndMarkerAt,
      unterminatedEndMarkerPending: this.carry.includes(RUN_END_MARKER),
      currentMatchId: this.currentMatch?.id ?? null,
      currentMatchStatus: this.currentMatch?.status ?? null,
      currentHero: this.currentMatch?.hero ?? this.lastKnownHero,
      currentBoardItems: this.currentMatch?.lastObservedBoard.length ?? 0
    };
  }

  async finishCurrentMatch(): Promise<MatchHistoryState> {
    await this.ready;
    const match = this.currentMatch;
    if (!match) return this.buildState();

    const now = new Date().toISOString();
    match.status = "finished";
    match.finishSource = "manual";
    match.endedAt = now;
    match.lastSeenAt = now;
    if (!match.hero && this.lastKnownHero) match.hero = this.lastKnownHero;

    await this.persist(match);
    this.lastFinishedId = match.id;
    this.currentMatch = null;
    console.info("[match-history] current run manually marked finished");
    this.publish();
    return this.buildState();
  }

  async refresh(): Promise<MatchHistoryState> {
    await this.poll();
    return this.getState();
  }

  private async initialize(): Promise<void> {
    await mkdir(this.directory, { recursive: true });

    let names: string[] = [];
    try {
      names = await readdir(this.directory);
    } catch {
      // An empty archive is a valid first run.
    }

    for (const name of names) {
      if (!name.endsWith(".json") || name.endsWith(".tmp.json")) continue;
      try {
        const raw = await readFile(join(this.directory, name), "utf8");
        const parsed: unknown = JSON.parse(raw);
        if (!isMatchRecord(parsed)) continue;
        this.records.set(parsed.id, parsed);
      } catch {
        // Preserve the damaged file for inspection; do not make launch fail.
      }
    }

    const finished = [...this.records.values()]
      .filter((record) => record.status === "finished")
      .sort((a, b) => (b.endedAt ?? "").localeCompare(a.endedAt ?? ""));
    this.lastFinishedId = finished[0]?.id ?? null;

    const active = [...this.records.values()]
      .filter((record) => record.status === "in-progress")
      .sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));

    if (active.length) {
      this.currentMatch = active[0];
      this.lastKnownHero = this.currentMatch.hero;
      if (active.length > 1) {
        for (const orphan of active.slice(1)) {
          orphan.status = "interrupted";
          await this.persist(orphan);
        }
      }
    }

    this.publish();
  }

  private buildState(): MatchHistoryState {
    const matches = [...this.records.values()]
      .filter((record) => record.status !== "in-progress")
      .sort((a, b) => {
        const aTime = a.endedAt ?? a.lastSeenAt;
        const bTime = b.endedAt ?? b.lastSeenAt;
        return bTime.localeCompare(aTime);
      });

    return {
      matches,
      currentMatch: this.currentMatch,
      logAvailable: this.fileAvailable,
      lastCheckedAt: this.lastCheckedAt,
      error: this.error
    };
  }

  private publish(): void {
    const state = this.buildState();
    for (const listener of this.listeners) listener(state);
  }

  private async poll(): Promise<void> {
    if (this.polling || this.disposed) return;
    this.polling = true;

    try {
      await this.ready;
      let handle;
      try {
        // Read metadata from the same open handle used below. The path can
        // change to a replacement log between a path stat and an open.
        handle = await open(this.logPath, "r");
      } catch (error) {
        const code = (error as NodeJS.ErrnoException)?.code;
        this.fileAvailable = false;
        this.error = code === "ENOENT"
          ? null
          : "The Bazaar log could not be read. Check file permissions.";
        this.lastCheckedAt = new Date().toISOString();
        this.publish();
        return;
      }

      try {
        const info = await handle.stat();
        const identity = info.ino !== 0 ? `${info.dev}:${info.ino}`
          : info.birthtimeMs > 0 ? `birth:${info.birthtimeMs}` : null;
        const becameAvailable = !this.fileAvailable;
        this.fileAvailable = true;
        this.error = null;
        this.lastCheckedAt = new Date().toISOString();

        if (!this.fileInitialized) {
          // Do not turn old, untimestamped log lines into fake historical runs.
          this.fileOffset = info.size;
          this.fileInitialized = true;
          this.fileIdentity = identity;
          this.carry = "";
          this.decoder = new StringDecoder("utf8");
          console.info("[match-history] attached to Player.log tail; existing lines were not imported");
          this.publish();
          return;
        }

        const replaced = identity !== null && this.fileIdentity !== null && identity !== this.fileIdentity;
        this.fileIdentity = identity;
        if (replaced || info.size < this.fileOffset) {
          // A newly created log can already be larger than our old offset.
          // Never skip the beginning based on size alone, or carry partial data
          // across files.
          this.fileOffset = 0;
          this.carry = "";
          this.decoder = new StringDecoder("utf8");
          console.info("[match-history] Player.log rotated or truncated; following the new file");
        }

        if (info.size > this.fileOffset) {
          const bytesToRead = Math.min(info.size - this.fileOffset, MAX_READ_BYTES_PER_POLL);
          const buffer = Buffer.allocUnsafe(bytesToRead);
          const { bytesRead } = await handle.read(buffer, 0, bytesToRead, this.fileOffset);

          if (bytesRead > 0) {
            this.fileOffset += bytesRead;
            this.carry += this.decoder.write(buffer.subarray(0, bytesRead));
            const lines = this.carry.split(/\r\n|\n|\r/);
            this.carry = lines.pop() ?? "";
            for (const line of lines) {
              if (!line) continue;
              this.linesSeen += 1;
              await this.handleAllowlistedLine(line);
            }

            // Unity occasionally leaves its final log line without a newline.
            // Keep ordinary partial lines buffered, but a complete lifecycle
            // marker is sufficient evidence to process that line immediately.
            if (this.carry.includes(RUN_END_MARKER) || this.carry.includes(RUN_START_MARKER)) {
              const terminalMarkerLine = this.carry;
              this.carry = "";
              this.linesSeen += 1;
              await this.handleAllowlistedLine(terminalMarkerLine);
            }
          }
        }

        if (becameAvailable) {
          console.info("[match-history] Player.log became available");
          this.publish();
        }
      } finally {
        await handle.close();
      }
    } catch {
      this.error = "The match recorder encountered a local log-reading error.";
      this.lastCheckedAt = new Date().toISOString();
      this.publish();
    } finally {
      this.polling = false;
    }
  }

  private async handleAllowlistedLine(line: string): Promise<void> {
    // Never retain, return, or log the full line. It may contain a Steam ticket.
    const hero = HERO_SOCKET_RE.exec(line)?.groups?.hero ??
      HERO_CHANGE_RE.exec(line)?.groups?.hero ??
      HERO_VO_RE.exec(line)?.groups?.hero;
    if (hero) {
      this.heroMarkersSeen += 1;
      this.lastKnownHero = safeHeroName(hero);
      if (this.currentMatch && this.currentMatch.hero !== this.lastKnownHero) {
        this.currentMatch.hero = this.lastKnownHero;
        this.currentMatch.lastSeenAt = new Date().toISOString();
        await this.persist(this.currentMatch);
        this.publish();
      }
    }

    if (line.includes(RUN_START_MARKER)) {
      this.startMarkersSeen += 1;
      this.lastStartMarkerAt = new Date().toISOString();
      console.info("[match-history] run-start marker observed");
      if (this.currentMatch) {
        this.currentMatch.status = "interrupted";
        this.currentMatch.lastSeenAt = new Date().toISOString();
        await this.persist(this.currentMatch);
      }
      this.currentMatch = this.newMatch("start");
      await this.persist(this.currentMatch);
      this.publish();
      return;
    }

    const season = SEASON_RE.exec(line)?.groups?.season;
    if (season) {
      const target = this.currentMatch ?? this.lastFinishedRecord();
      if (target) {
        target.seasonId = Number(season);
        target.lastSeenAt = new Date().toISOString();
        await this.persist(target);
        this.publish();
      }
    }

    const rank = RANK_RE.exec(line)?.groups?.rank;
    if (rank) {
      const target = this.currentMatch ?? this.lastFinishedRecord();
      if (target) {
        target.rank = Number(rank);
        target.lastSeenAt = new Date().toISOString();
        await this.persist(target);
        this.publish();
      }
    }

    const purchase = PURCHASE_RE.exec(line);
    if (purchase?.groups?.instance && purchase.groups.template) {
      const match = this.ensureCurrentMatch();
      match.purchasedTemplates[purchase.groups.instance] = purchase.groups.template.toLowerCase();
      match.lastSeenAt = new Date().toISOString();
      await this.persist(match);
      this.publish();
    }

    if (BOARD_MARKER_RE.test(line)) {
      const board = this.parsePlayerBoard(line);
      if (board.length) {
        this.boardSnapshotsSeen += 1;
        const match = this.ensureCurrentMatch();
        match.lastObservedBoard = board.map((item) => ({
          ...item,
          templateId: match.purchasedTemplates[item.instanceId] ?? null
        }));
        match.lastSeenAt = new Date().toISOString();
        await this.persist(match);
        this.publish();
      }
    }

    if (line.includes(RUN_END_MARKER)) {
      this.endMarkersSeen += 1;
      this.lastEndMarkerAt = new Date().toISOString();
      const match = this.currentMatch;
      if (!match) {
        // A terminal marker without an active run must not fabricate a new
        // partial record, especially when the user has already archived it.
        console.warn("[match-history] run-end marker observed without an active run; ignored");
        this.publish();
        return;
      }
      match.status = "finished";
      match.finishSource = "log-marker";
      match.endedAt = this.lastEndMarkerAt;
      match.lastSeenAt = match.endedAt;
      if (!match.hero && this.lastKnownHero) match.hero = this.lastKnownHero;
      await this.persist(match);
      this.lastFinishedId = match.id;
      this.currentMatch = null;
      console.info("[match-history] run-end marker observed; run archived");
      this.publish();
    }
  }

  private parsePlayerBoard(line: string): MatchBoardItem[] {
    const board: MatchBoardItem[] = [];
    BOARD_ITEM_RE.lastIndex = 0;
    for (const match of line.matchAll(BOARD_ITEM_RE)) {
      const groups = match.groups;
      if (!groups || groups.owner.toLowerCase() !== "player") continue;
      const zone = groups.zone.toLowerCase();
      const size = groups.size.toLowerCase();
      board.push({
        instanceId: groups.instance,
        templateId: null,
        socketNumber: Number(groups.socket),
        size: size === "small" || size === "medium" || size === "large" ? size : "unknown",
        zone: zone === "hand" || zone === "stash" ? zone : "unknown"
      });
    }
    return board.sort((a, b) => a.socketNumber - b.socketNumber);
  }

  private ensureCurrentMatch(): MatchRecord {
    if (!this.currentMatch) {
      this.currentMatch = this.newMatch("mid-match");
      // A late attach is intentionally visible as partial, never backdated.
    }
    return this.currentMatch;
  }

  private newMatch(observedFrom: "start" | "mid-match"): MatchRecord {
    const now = new Date().toISOString();
    return {
      schemaVersion: 1,
      id: randomUUID(),
      status: "in-progress",
      observedFrom,
      startedAt: observedFrom === "start" ? now : null,
      endedAt: null,
      lastSeenAt: now,
      hero: this.lastKnownHero,
      rank: null,
      seasonId: null,
      lastObservedBoard: [],
      purchasedTemplates: {}
    };
  }

  private lastFinishedRecord(): MatchRecord | null {
    if (!this.lastFinishedId) return null;
    return this.records.get(this.lastFinishedId) ?? null;
  }

  private async persist(record: MatchRecord): Promise<void> {
    this.records.set(record.id, record);
    const target = join(this.directory, record.id + ".json");
    const temporary = join(this.directory, record.id + "." + process.pid + ".tmp");
    await writeFile(temporary, JSON.stringify(record), "utf8");
    await rename(temporary, target);
  }
}

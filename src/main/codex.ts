import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  BazaarCodexCard,
  BazaarCodexSnapshot,
  BazaarCodexState
} from "../shared/codex";

const CATALOG_BASE = "https://cdn.bazaarplusplus.com/card-art/";
const CATALOG_SOURCE = "https://github.com/BazaarPlusPlus/BazaarPlusPlus";
const CATALOG_TTL_MS = 2 * 60 * 60 * 1000;

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : [];
}

function asAttributes(value: unknown): Record<string, Record<string, number>> {
  if (!isRecord(value)) return {};
  const result: Record<string, Record<string, number>> = {};
  for (const [tier, values] of Object.entries(value)) {
    if (!isRecord(values)) continue;
    const valid: Record<string, number> = {};
    for (const [key, stat] of Object.entries(values)) {
      if (typeof stat === "number" && Number.isFinite(stat)) valid[key] = stat;
    }
    if (Object.keys(valid).length) result[tier] = valid;
  }
  return result;
}

function toDescription(value: unknown, baseTier: string | null): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((rawLine) => {
    if (!isRecord(rawLine) || !Array.isArray(rawLine.segments)) return [];
    if (rawLine.available === false || rawLine.resolved === "none") return [];
    const line = rawLine.segments.map((rawSegment) => {
      if (!isRecord(rawSegment)) return "";
      if (typeof rawSegment.text === "string") return rawSegment.text;
      if (typeof rawSegment.label === "string") return rawSegment.label;
      if (typeof rawSegment.keyword === "string") return rawSegment.keyword;
      if (isRecord(rawSegment.tiers)) {
        const value = baseTier ? rawSegment.tiers[baseTier] : undefined;
        return typeof value === "number" ? String(value) : "";
      }
      return "";
    }).join("").replace(/\s+/g, " ").trim();
    return line ? [line] : [];
  });
}

function normalizeCard(
  id: string,
  raw: unknown,
  artFile: unknown,
  fallbackName: unknown
): BazaarCodexCard | null {
  if (!isRecord(raw)) return null;
  const type = raw.type;
  if (type !== "Item" && type !== "Skill") return null;
  if (raw.codexVisible === false) return null;

  const name = asString(raw.title) ?? asString(fallbackName);
  if (!name) return null;

  const startingTier = asString(raw.startingTier);
  const art = asString(artFile);
  const imageUrl = art && /^[0-9a-f]{20}\.webp$/i.test(art)
    ? CATALOG_BASE + art
    : null;

  return {
    id,
    name,
    type,
    size: asString(raw.size),
    startingTier,
    heroes: asStringArray(raw.heroes),
    tags: asStringArray(raw.tags),
    imageUrl,
    description: toDescription(raw.lines, startingTier),
    attributes: asAttributes(raw.attributes),
    enchantments: isRecord(raw.enchantments) ? Object.keys(raw.enchantments) : []
  };
}

export class CodexService {
  private state: BazaarCodexState = { data: null, error: null, refreshing: false };
  private initialized = false;
  private refreshPromise: Promise<BazaarCodexState> | null = null;
  private listeners = new Set<(state: BazaarCodexState) => void>();

  constructor(private readonly userDataPath: string) {}

  subscribe(listener: (state: BazaarCodexState) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private publish() {
    const snapshot = this.getCurrentState();
    for (const listener of this.listeners) listener(snapshot);
  }

  private getCurrentState(): BazaarCodexState {
    return {
      data: this.state.data,
      error: this.state.error,
      refreshing: this.state.refreshing
    };
  }

  private get cachePath() {
    return join(this.userDataPath, "codex", "catalog.json");
  }

  async getState(): Promise<BazaarCodexState> {
    if (!this.initialized) {
      this.initialized = true;
      try {
        const cached = JSON.parse(await readFile(this.cachePath, "utf8")) as BazaarCodexSnapshot;
        if (cached?.schemaVersion === 1 && Array.isArray(cached.cards)) {
          this.state.data = cached;
        }
      } catch {
        // No cache yet, or a stale/corrupt cache. The network path below handles it.
      }
    }

    const age = this.state.data
      ? Date.now() - new Date(this.state.data.fetchedAt).getTime()
      : Number.POSITIVE_INFINITY;

    if (!this.state.data) return this.refresh();
    if (!Number.isFinite(age) || age > CATALOG_TTL_MS) void this.refresh();
    return this.getCurrentState();
  }

  async refresh(): Promise<BazaarCodexState> {
    if (this.refreshPromise) return this.refreshPromise;

    this.state.refreshing = true;
    this.state.error = null;
    this.publish();

    this.refreshPromise = this.fetchLatest()
      .then(async (snapshot) => {
        await mkdir(join(this.userDataPath, "codex"), { recursive: true });
        await writeFile(this.cachePath, JSON.stringify(snapshot), "utf8");
        this.state.data = snapshot;
        this.state.error = null;
        return this.getCurrentState();
      })
      .catch((error: unknown) => {
        this.state.error = error instanceof Error ? error.message : String(error);
        return this.getCurrentState();
      })
      .finally(() => {
        this.state.refreshing = false;
        this.refreshPromise = null;
        this.publish();
      });

    return this.refreshPromise;
  }

  private async fetchJson(url: string): Promise<unknown> {
    const response = await fetch(url, {
      headers: { "User-Agent": "GRIMOIRE-KZS/0.1.0", "Accept": "application/json" },
      signal: AbortSignal.timeout(20000)
    });
    if (!response.ok) throw new Error(`Card catalogue request failed (${response.status}): ${url}`);
    return response.json() as Promise<unknown>;
  }

  private async fetchLatest(): Promise<BazaarCodexSnapshot> {
    const rawIndex = await this.fetchJson(CATALOG_BASE + "index.json");
    if (!isRecord(rawIndex) || typeof rawIndex.version !== "number" || !isRecord(rawIndex.text)) {
      throw new Error("The published card catalogue has an unsupported index format.");
    }

    const englishTextFile = asString(rawIndex.text.en);
    if (!englishTextFile || !/^text-en-[0-9a-f]{20}\.json$/i.test(englishTextFile)) {
      throw new Error("The published card catalogue does not contain a valid English text file.");
    }

    const rawText = await this.fetchJson(CATALOG_BASE + englishTextFile);
    if (!isRecord(rawText) || typeof rawText.version !== "number" || !isRecord(rawText.cards)) {
      throw new Error("The published card text has an unsupported format.");
    }

    const art = isRecord(rawIndex.cards) ? rawIndex.cards : {};
    const names = isRecord(rawIndex.names) ? rawIndex.names : {};
    const cards: BazaarCodexCard[] = [];

    for (const [id, rawCard] of Object.entries(rawText.cards)) {
      const card = normalizeCard(id, rawCard, art[id], names[id]);
      if (card) cards.push(card);
    }

    if (cards.length === 0) {
      throw new Error("The card catalogue loaded, but contained no visible items or skills.");
    }

    cards.sort((a, b) => {
      const typeOrder = a.type.localeCompare(b.type);
      return typeOrder || a.name.localeCompare(b.name);
    });

    const game = isRecord(rawIndex.game) ? rawIndex.game : {};
    return {
      schemaVersion: 1,
      source: "BazaarPlusPlus Card Catalog",
      sourceUrl: CATALOG_SOURCE,
      catalogVersion: rawIndex.version,
      gameBuildId: asString(game.buildid),
      fetchedAt: new Date().toISOString(),
      cards
    };
  }
}

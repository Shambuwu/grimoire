import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type {
  BazaarCardContribution,
  BazaarCardRecommendation,
  BazaarRecommendationState
} from "../shared/recommendations";

const CORPUS_URL = "https://cdn.bazaarplusplus.com/metrics/v6/builds/latest.json";
const CACHE_TTL_MS = 20 * 60 * 60 * 1000;
const CACHE_SCHEMA = 1;
const MAX_RECOMMENDATIONS = 8;
const GUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const HERO_KEYS = new Map<string, string>([
  ["vanessa", "Vanessa"],
  ["pygmalien", "Pygmalien"],
  ["dooley", "Dooley"],
  ["mak", "Mak"],
  ["jules", "Jules"],
  ["karnok", "Karnok"],
  ["stelle", "Stelle"],
  ["thedragons", "TheDragons"],
  ["thedragon", "TheDragons"]
]);

interface BuildStats {
  completedRuns: number;
  tenWinRuns: number;
  tenWinRateBps: number;
  score: number;
}

interface CorpusBuild {
  cardIds: string[];
  stats: BuildStats;
}

interface HeroBuilds {
  builds: CorpusBuild[];
}

interface BuildCorpus {
  generatedAt: string;
  windowStart: string;
  windowEnd: string;
  heroes: Record<string, HeroBuilds>;
  buildCount: number;
}

interface DiskCache {
  schemaVersion: typeof CACHE_SCHEMA;
  cachedAt: number;
  corpus: BuildCorpus;
}

interface CardEvidence {
  cardId: string;
  weightedSupport: number;
  supportingBuilds: number;
  supportingTenWinRuns: number;
  supportingCompletedRuns: number;
  contributions: Map<string, {
    supportingBuilds: number;
    supportingTenWinRuns: number;
    supportingCompletedRuns: number;
  }>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function readInt(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max
    ? value
    : null;
}

function readDate(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(value + "T00:00:00Z");
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value
    ? null
    : value;
}

function normalizeHero(hero: string | null | undefined): string | null {
  if (!hero) return null;
  const key = hero.trim().replace(/[\s_-]/g, "").toLowerCase();
  return HERO_KEYS.get(key) ?? null;
}

function normalizeCardId(id: string): string {
  return id.toLowerCase();
}

const EXPECTED_HEROES = [
  "Dooley", "Jules", "Karnok", "Mak",
  "Pygmalien", "Stelle", "TheDragons", "Vanessa"
] as const;

function validateCardIndex(
  rawIndex: unknown,
  buildCardRefs: number[][],
  cardCount: number
): boolean {
  if (!Array.isArray(rawIndex)) return false;
  const parsed = new Map<number, number[]>();
  let previousCardRef = -1;

  for (const rawPair of rawIndex) {
    if (!Array.isArray(rawPair) || rawPair.length !== 2) return false;
    const cardRef = readInt(rawPair[0], 0, cardCount - 1);
    const rawBuildIds = rawPair[1];
    if (
      cardRef === null ||
      cardRef <= previousCardRef ||
      !Array.isArray(rawBuildIds) ||
      rawBuildIds.length === 0
    ) return false;

    const buildIds: number[] = [];
    let previousBuildId = -1;
    for (const rawBuildId of rawBuildIds) {
      const buildId = readInt(rawBuildId, 0, buildCardRefs.length - 1);
      if (
        buildId === null ||
        buildId <= previousBuildId ||
        !buildCardRefs[buildId].includes(cardRef)
      ) return false;
      buildIds.push(buildId);
      previousBuildId = buildId;
    }
    parsed.set(cardRef, buildIds);
    previousCardRef = cardRef;
  }

  const expected = new Map<number, number[]>();
  for (let buildId = 0; buildId < buildCardRefs.length; buildId++) {
    for (const cardRef of buildCardRefs[buildId]) {
      const rows = expected.get(cardRef) ?? [];
      rows.push(buildId);
      expected.set(cardRef, rows);
    }
  }

  if (expected.size !== parsed.size) return false;
  for (const [cardRef, expectedBuildIds] of expected) {
    const actualBuildIds = parsed.get(cardRef);
    if (!actualBuildIds || actualBuildIds.length !== expectedBuildIds.length) return false;
    if (actualBuildIds.some((id, index) => id !== expectedBuildIds[index])) return false;
  }
  return true;
}

function parseCorpus(value: unknown): BuildCorpus | null {
  if (!isRecord(value) || value.schema_version !== 2 || value.kind !== "ten_win_builds") return null;

  const generatedAt = typeof value.generated_at === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value.generated_at) &&
    !Number.isNaN(Date.parse(value.generated_at)) &&
    new Date(value.generated_at).toISOString().replace(".000Z", "Z") === value.generated_at
    ? value.generated_at
    : null;
  const window = isRecord(value.window) ? value.window : null;
  const windowStart = readDate(window?.start);
  const windowEnd = readDate(window?.end);
  const windowDays = readInt(window?.days, 1, 7);
  const cardRows = asArray(value.cards);
  const enchantmentRows = value.enchantments;
  const schema = isRecord(value.schemas) ? value.schemas : null;
  const heroRows = isRecord(value.heroes) ? value.heroes : null;

  if (
    !generatedAt ||
    !windowStart ||
    !windowEnd ||
    !windowDays ||
    windowEnd < windowStart ||
    Math.round((Date.parse(windowEnd + "T00:00:00Z") - Date.parse(windowStart + "T00:00:00Z")) / 86400000) + 1 !== windowDays ||
    !schema ||
    !heroRows ||
    JSON.stringify(schema.build) !== JSON.stringify(["card_refs", "layout", "stats"]) ||
    JSON.stringify(schema.layout) !== JSON.stringify(["card_ref", "slot", "tier", "enchant_ref", "size"]) ||
    JSON.stringify(schema.stats) !== JSON.stringify([
      "completed_run_count", "ten_win_run_count", "ten_win_rate_bps", "p75_ten_win_final_day", "score"
    ]) ||
    !Array.isArray(enchantmentRows) ||
    enchantmentRows.length === 0 ||
    enchantmentRows[0] !== null ||
    Object.keys(heroRows).length !== EXPECTED_HEROES.length ||
    EXPECTED_HEROES.some((hero) => !Object.prototype.hasOwnProperty.call(heroRows, hero))
  ) return null;

  const cardIds: string[] = [];
  const seenCards = new Set<string>();
  for (const id of cardRows) {
    if (
      typeof id !== "string" ||
      !GUID_PATTERN.test(id) ||
      id.toLowerCase() === "00000000-0000-0000-0000-000000000000"
    ) return null;
    const normalized = normalizeCardId(id);
    if (seenCards.has(normalized)) return null;
    seenCards.add(normalized);
    cardIds.push(normalized);
  }
  if (cardIds.length === 0) return null;

  const enchantmentNames: string[] = [];
  const seenEnchantments = new Set<string>();
  for (let index = 1; index < enchantmentRows.length; index++) {
    const name = enchantmentRows[index];
    if (typeof name !== "string" || !name.trim() || seenEnchantments.has(name.trim())) return null;
    seenEnchantments.add(name.trim());
    enchantmentNames.push(name.trim());
  }
  const enchantmentCount = enchantmentNames.length + 1;

  const heroes: Record<string, HeroBuilds> = {};
  let buildCount = 0;

  for (const hero of EXPECTED_HEROES) {
    const rawHeroData = heroRows[hero];
    if (
      !isRecord(rawHeroData) ||
      !Array.isArray(rawHeroData.builds) ||
      !Array.isArray(rawHeroData.card_index)
    ) return null;

    const builds: CorpusBuild[] = [];
    const buildCardRefs: number[][] = [];

    for (const rawBuild of rawHeroData.builds) {
      if (!Array.isArray(rawBuild) || rawBuild.length !== 3) return null;
      const rawRefs = rawBuild[0];
      const layoutRows = rawBuild[1];
      const rawStats = rawBuild[2];
      if (
        !Array.isArray(rawRefs) ||
        rawRefs.length === 0 ||
        !Array.isArray(layoutRows) ||
        layoutRows.length === 0 ||
        !Array.isArray(rawStats) ||
        rawStats.length !== 5
      ) return null;

      const refs: number[] = [];
      let previousCardRef = -1;
      for (const rawRef of rawRefs) {
        const cardRef = readInt(rawRef, 0, cardIds.length - 1);
        if (cardRef === null || cardRef < previousCardRef) return null;
        refs.push(cardRef);
        previousCardRef = cardRef;
      }

      const occupied = Array.from({ length: 10 }, () => false);
      const layoutRefs: number[] = [];
      for (const rawLayout of layoutRows) {
        if (!Array.isArray(rawLayout) || rawLayout.length !== 5) return null;
        const cardRef = readInt(rawLayout[0], 0, cardIds.length - 1);
        const slot = readInt(rawLayout[1], 0, 9);
        const tier = readInt(rawLayout[2], 1, 5);
        const enchantRef = readInt(rawLayout[3], 0, enchantmentCount - 1);
        const size = readInt(rawLayout[4], 1, 3);
        if (
          cardRef === null ||
          slot === null ||
          tier === null ||
          enchantRef === null ||
          size === null ||
          slot + size > 10
        ) return null;
        for (let socket = slot; socket < slot + size; socket++) {
          if (occupied[socket]) return null;
          occupied[socket] = true;
        }
        layoutRefs.push(cardRef);
      }
      if (!occupied.every(Boolean)) return null;
      const sortedLayoutRefs = [...layoutRefs].sort((a, b) => a - b);
      if (refs.length !== sortedLayoutRefs.length || refs.some((ref, index) => ref !== sortedLayoutRefs[index])) return null;

      const completedRuns = readInt(rawStats[0], 1);
      const tenWinRuns = readInt(rawStats[1], 1);
      const tenWinRateBps = readInt(rawStats[2], 0, 10000);
      const p75TenWinFinalDay = rawStats[3] === null ? null : readInt(rawStats[3], 0);
      const score = readInt(rawStats[4], 0, 1000000);
      if (
        completedRuns === null ||
        tenWinRuns === null ||
        tenWinRuns > completedRuns ||
        tenWinRateBps === null ||
        (rawStats[3] !== null && p75TenWinFinalDay === null) ||
        score === null
      ) return null;

      const uniqueRefs = [...new Set(refs)].sort((a, b) => a - b);
      buildCardRefs.push(uniqueRefs);
      builds.push({
        cardIds: uniqueRefs.map((ref) => cardIds[ref]),
        stats: { completedRuns, tenWinRuns, tenWinRateBps, score }
      });
    }

    if (!validateCardIndex(rawHeroData.card_index, buildCardRefs, cardIds.length)) return null;
    heroes[hero] = { builds };
    buildCount += builds.length;
  }

  if (buildCount === 0) return null;
  return { generatedAt, windowStart, windowEnd, heroes, buildCount };
}

/**
 * Weigh a corpus row using its ten-win run support, observed ten-win rate and
 * the analyzer's build score. This is a relative evidence weight, not a card
 * win probability. The returned UI score is normalized within its own list.
 */
function buildEvidenceWeight(stats: BuildStats): number {
  const successSignal = 0.5 + stats.tenWinRateBps / 20000;
  const qualitySignal = 0.75 + stats.score / 4000000;
  return stats.tenWinRuns * successSignal * qualitySignal;
}

function uniqueIds(values: string[]): string[] {
  return [...new Set(values.filter((id) => typeof id === "string" && GUID_PATTERN.test(id)).map(normalizeCardId))];
}

function rankEvidence(
  evidence: CardEvidence[],
  limit = MAX_RECOMMENDATIONS,
  candidates?: ReadonlySet<string>
): BazaarCardRecommendation[] {
  if (!evidence.length) return [];
  evidence.sort((a, b) =>
    b.weightedSupport - a.weightedSupport ||
    b.supportingTenWinRuns - a.supportingTenWinRuns ||
    a.cardId.localeCompare(b.cardId)
  );

  const maximum = evidence[0].weightedSupport || 1;
  // Keep the relative score anchored to the full evidence pool, but apply the
  // candidate filter before truncating so valid shop offers are not discarded.
  const ranked = candidates ? evidence.filter((item) => candidates.has(item.cardId)) : evidence;
  return ranked.slice(0, limit).map((item) => ({
    cardId: item.cardId,
    score: Math.max(1, Math.min(100, Math.round((item.weightedSupport / maximum) * 100))),
    supportingBuilds: item.supportingBuilds,
    supportingTenWinRuns: item.supportingTenWinRuns,
    supportingCompletedRuns: item.supportingCompletedRuns,
    tenWinRateBps: item.supportingCompletedRuns > 0
      ? Math.round((item.supportingTenWinRuns / item.supportingCompletedRuns) * 10000)
      : null,
    contributions: [...item.contributions.entries()]
      .map(([cardId, contribution]): BazaarCardContribution => ({
        cardId,
        supportingBuilds: contribution.supportingBuilds,
        supportingTenWinRuns: contribution.supportingTenWinRuns,
        supportingCompletedRuns: contribution.supportingCompletedRuns,
        tenWinRateBps: contribution.supportingCompletedRuns > 0
          ? Math.round((contribution.supportingTenWinRuns / contribution.supportingCompletedRuns) * 10000)
          : null
      }))
      .sort((a, b) =>
        b.supportingTenWinRuns - a.supportingTenWinRuns ||
        b.supportingBuilds - a.supportingBuilds
      )
  }));
}

function parseCachedCorpus(value: unknown): BuildCorpus | null {
  if (
    !isRecord(value) ||
    typeof value.generatedAt !== "string" ||
    typeof value.windowStart !== "string" ||
    typeof value.windowEnd !== "string" ||
    !isRecord(value.heroes) ||
    typeof value.buildCount !== "number"
  ) return null;

  const generatedAt = !Number.isNaN(Date.parse(value.generatedAt)) ? value.generatedAt : null;
  const windowStart = readDate(value.windowStart);
  const windowEnd = readDate(value.windowEnd);
  if (!generatedAt || !windowStart || !windowEnd) return null;

  const heroes: Record<string, HeroBuilds> = {};
  let buildCount = 0;
  for (const [rawHero, rawHeroData] of Object.entries(value.heroes)) {
    const hero = normalizeHero(rawHero);
    if (!hero || !isRecord(rawHeroData)) continue;
    const builds: CorpusBuild[] = [];
    for (const rawBuild of asArray(rawHeroData.builds)) {
      if (!isRecord(rawBuild) || !Array.isArray(rawBuild.cardIds) || !isRecord(rawBuild.stats)) continue;
      const cardIds = rawBuild.cardIds.filter(
        (id): id is string => typeof id === "string" && GUID_PATTERN.test(id)
      ).map(normalizeCardId);
      const stats = rawBuild.stats;
      const completedRuns = readInt(stats.completedRuns, 1);
      const tenWinRuns = readInt(stats.tenWinRuns, 1);
      const tenWinRateBps = readInt(stats.tenWinRateBps, 0, 10000);
      const score = readInt(stats.score, 0, 1000000);
      if (
        cardIds.length === 0 ||
        completedRuns === null ||
        tenWinRuns === null ||
        tenWinRuns > completedRuns ||
        tenWinRateBps === null ||
        score === null
      ) continue;
      builds.push({
        cardIds: [...new Set(cardIds)],
        stats: { completedRuns, tenWinRuns, tenWinRateBps, score }
      });
    }
    heroes[hero] = { builds };
    buildCount += builds.length;
  }

  if (buildCount === 0) return null;
  return { generatedAt, windowStart, windowEnd, heroes, buildCount };
}

function createEvidence(cardId: string): CardEvidence {
  return {
    cardId,
    weightedSupport: 0,
    supportingBuilds: 0,
    supportingTenWinRuns: 0,
    supportingCompletedRuns: 0,
    contributions: new Map()
  };
}

function deriveTopCards(
  builds: CorpusBuild[],
  ownedIds: Set<string>,
  candidates?: ReadonlySet<string>
): BazaarCardRecommendation[] {
  const byCard = new Map<string, CardEvidence>();
  for (const build of builds) {
    const weight = buildEvidenceWeight(build.stats);
    for (const cardId of build.cardIds) {
      if (ownedIds.has(cardId)) continue;
      const item = byCard.get(cardId) ?? createEvidence(cardId);
      item.weightedSupport += weight;
      item.supportingBuilds += 1;
      item.supportingTenWinRuns += build.stats.tenWinRuns;
      item.supportingCompletedRuns += build.stats.completedRuns;
      byCard.set(cardId, item);
    }
  }
  return rankEvidence([...byCard.values()], candidates?.size ?? MAX_RECOMMENDATIONS, candidates);
}

function deriveSynergies(
  builds: CorpusBuild[],
  boardIds: string[],
  stashIds: string[],
  ownedIds: Set<string>,
  candidates?: ReadonlySet<string>
): BazaarCardRecommendation[] {
  const selectedIds = uniqueIds([...boardIds, ...stashIds]);
  if (selectedIds.length === 0) return [];

  const knownIds = new Set(builds.flatMap((build) => build.cardIds));
  const coveredIds = selectedIds.filter((id) => knownIds.has(id));
  if (coveredIds.length === 0) return [];

  const allMatches = builds.filter((build) => coveredIds.every((id) => build.cardIds.includes(id)));
  const selectedBuilds = allMatches.length > 0
    ? allMatches
    : builds.filter((build) => coveredIds.some((id) => build.cardIds.includes(id)));

  const boardSet = new Set(boardIds.map(normalizeCardId));
  const stashSet = new Set(stashIds.map(normalizeCardId));
  const byCard = new Map<string, CardEvidence>();

  for (const build of selectedBuilds) {
    const matchedBoardCount = build.cardIds.filter((id) => boardSet.has(id)).length;
    const matchedStashCount = build.cardIds.filter((id) => stashSet.has(id)).length;
    const livePriority = matchedBoardCount * 3 + matchedStashCount * 2;
    const weight = buildEvidenceWeight(build.stats) * Math.max(1, livePriority);

    for (const cardId of build.cardIds) {
      if (ownedIds.has(cardId)) continue;
      const item = byCard.get(cardId) ?? createEvidence(cardId);
      item.weightedSupport += weight;
      item.supportingBuilds += 1;
      item.supportingTenWinRuns += build.stats.tenWinRuns;
      item.supportingCompletedRuns += build.stats.completedRuns;

      for (const sourceId of build.cardIds) {
        if (!ownedIds.has(sourceId)) continue;
        const contribution = item.contributions.get(sourceId) ?? {
          supportingBuilds: 0,
          supportingTenWinRuns: 0,
          supportingCompletedRuns: 0
        };
        contribution.supportingBuilds += 1;
        contribution.supportingTenWinRuns += build.stats.tenWinRuns;
        contribution.supportingCompletedRuns += build.stats.completedRuns;
        item.contributions.set(sourceId, contribution);
      }

      byCard.set(cardId, item);
    }
  }

  return rankEvidence([...byCard.values()], candidates?.size ?? MAX_RECOMMENDATIONS, candidates);
}

function deriveShopPicks(
  builds: CorpusBuild[],
  shopIds: string[],
  boardIds: string[],
  stashIds: string[],
  ownedIds: Set<string>
): BazaarCardRecommendation[] {
  const offers = uniqueIds(shopIds).filter((id) => !ownedIds.has(id));
  if (!offers.length || !builds.length) return [];

  const candidates = new Set(offers);
  const synergyById = new Map(
    deriveSynergies(builds, boardIds, stashIds, ownedIds, candidates).map((item) => [item.cardId, item] as const)
  );
  const topById = new Map(
    deriveTopCards(builds, ownedIds, candidates).map((item) => [item.cardId, item] as const)
  );

  const ranked = offers.flatMap((cardId) => {
    const evidence = synergyById.get(cardId) ?? topById.get(cardId);
    if (!evidence) return [];
    // A direct co-occurrence with the owned build is preferred over hero-level
    // popularity. The displayed score is then normalized only across offers.
    const buildFit = synergyById.has(cardId);
    return [{
      item: evidence,
      priority: (buildFit ? 100 : 0) + evidence.score,
      buildFit
    }];
  }).sort((a, b) =>
    b.priority - a.priority ||
    b.item.supportingTenWinRuns - a.item.supportingTenWinRuns ||
    a.item.cardId.localeCompare(b.item.cardId)
  );

  if (!ranked.length) return [];
  const maximum = ranked[0].priority || 1;
  return ranked.slice(0, MAX_RECOMMENDATIONS).map(({ item, priority }) => ({
    ...item,
    score: Math.max(1, Math.min(100, Math.round(priority / maximum * 100)))
  }));
}

function emptyState(
  hero: string | null,
  boardCardIds: string[],
  stashCardIds: string[],
  shopCardIds: string[],
  loading: boolean,
  error: string | null
): BazaarRecommendationState {
  return {
    hero,
    boardCardIds,
    stashCardIds,
    shopCardIds,
    shopPicks: [],
    synergies: [],
    topCards: [],
    corpusGeneratedAt: null,
    windowStart: null,
    windowEnd: null,
    corpusBuildCount: 0,
    stale: false,
    loading,
    error,
    source: "BazaarPlusPlus ten-win build corpus"
  };
}

export class BazaarRecommendationService {
  private readonly cachePath: string;
  private corpus: BuildCorpus | null = null;
  private latestQuery: {
    hero: string | null;
    boardCardIds: string[];
    stashCardIds: string[];
    shopCardIds: string[];
  } | null = null;
  private listeners = new Set<(state: BazaarRecommendationState) => void>();
  private cachedAt = 0;
  private initialized = false;
  private initializePromise: Promise<void> | null = null;
  private refreshPromise: Promise<void> | null = null;
  private lastError: string | null = null;
  private loading = false;

  constructor(userDataPath: string) {
    this.cachePath = join(userDataPath, "recommendations", "builds.json");
  }

  subscribe(listener: (state: BazaarRecommendationState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async getRecommendations(
    heroInput: string | null,
    boardInput: string[],
    stashInput: string[] = [],
    shopInput: string[] = []
  ): Promise<BazaarRecommendationState> {
    await this.initialize();
    const query = {
      hero: normalizeHero(heroInput),
      boardCardIds: uniqueIds(boardInput),
      stashCardIds: uniqueIds(stashInput),
      shopCardIds: uniqueIds(shopInput)
    };
    this.latestQuery = query;
    const stale = !this.corpus || Date.now() - this.cachedAt > CACHE_TTL_MS;

    if (!this.corpus) {
      await this.refresh();
    } else if (stale) {
      void this.refresh();
    }

    return this.stateForQuery(query);
  }

  private stateForQuery(query: {
    hero: string | null;
    boardCardIds: string[];
    stashCardIds: string[];
    shopCardIds: string[];
  }): BazaarRecommendationState {
    if (!this.corpus) {
      return emptyState(
        query.hero,
        query.boardCardIds,
        query.stashCardIds,
        query.shopCardIds,
        this.loading,
        this.lastError ?? "The public ten-win build feed is not available yet."
      );
    }

    const heroBuilds = query.hero ? this.corpus.heroes[query.hero]?.builds ?? [] : [];
    const ownedIds = new Set([...query.boardCardIds, ...query.stashCardIds]);
    return {
      hero: query.hero,
      boardCardIds: query.boardCardIds,
      stashCardIds: query.stashCardIds,
      shopCardIds: query.shopCardIds,
      shopPicks: deriveShopPicks(
        heroBuilds, query.shopCardIds, query.boardCardIds, query.stashCardIds, ownedIds
      ),
      synergies: deriveSynergies(heroBuilds, query.boardCardIds, query.stashCardIds, ownedIds),
      topCards: deriveTopCards(heroBuilds, ownedIds),
      corpusGeneratedAt: this.corpus.generatedAt,
      windowStart: this.corpus.windowStart,
      windowEnd: this.corpus.windowEnd,
      corpusBuildCount: heroBuilds.length,
      stale: Date.now() - this.cachedAt > CACHE_TTL_MS,
      loading: this.loading,
      error: this.lastError,
      source: "BazaarPlusPlus ten-win build corpus"
    };
  }

  private publish(): void {
    if (!this.latestQuery) return;
    const state = this.stateForQuery(this.latestQuery);
    for (const listener of this.listeners) listener(state);
  }

  async refresh(): Promise<void> {
    if (this.refreshPromise) return this.refreshPromise;
    this.loading = true;
    this.lastError = null;
    this.refreshPromise = this.fetchLatest()
      .then(async (corpus) => {
        await mkdir(dirname(this.cachePath), { recursive: true });
        const cache: DiskCache = {
          schemaVersion: CACHE_SCHEMA,
          cachedAt: Date.now(),
          corpus
        };
        const temporary = this.cachePath + ".tmp";
        await writeFile(temporary, JSON.stringify(cache), "utf8");
        await rename(temporary, this.cachePath);
        this.corpus = corpus;
        this.cachedAt = cache.cachedAt;
        this.lastError = null;
      })
      .catch((error: unknown) => {
        this.lastError = error instanceof Error ? error.message : String(error);
      })
      .finally(() => {
        this.loading = false;
        this.refreshPromise = null;
        this.publish();
      });
    return this.refreshPromise;
  }

  private async initialize(): Promise<void> {
    if (this.initialized) return;
    if (this.initializePromise) return this.initializePromise;
    this.initializePromise = (async () => {
      this.initialized = true;
      try {
        const raw = await readFile(this.cachePath, "utf8");
        const parsed: unknown = JSON.parse(raw);
        if (
          isRecord(parsed) &&
          parsed.schemaVersion === CACHE_SCHEMA &&
          typeof parsed.cachedAt === "number" &&
          isRecord(parsed.corpus)
        ) {
          const corpus = parseCachedCorpus(parsed.corpus);
          if (corpus) {
            this.corpus = corpus;
            this.cachedAt = parsed.cachedAt;
          }
        }
      } catch {
        // A missing or invalid cache is a cold start; the remote feed handles it.
      }
    })().finally(() => {
      this.initializePromise = null;
    });
    return this.initializePromise;
  }

  private async fetchLatest(): Promise<BuildCorpus> {
    const response = await fetch(CORPUS_URL, {
      headers: {
        "Accept": "application/json",
        "User-Agent": "GRIMOIRE-KZS/0.1.6"
      },
      signal: AbortSignal.timeout(25000)
    });
    if (!response.ok) throw new Error(`The Bazaar build feed returned HTTP ${response.status}.`);
    const corpus = parseCorpus(await response.json() as unknown);
    if (!corpus) throw new Error("The Bazaar build feed returned an unsupported or incomplete data format.");
    return corpus;
  }
}

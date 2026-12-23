export interface BazaarCardContribution {
  cardId: string;
  supportingBuilds: number;
  supportingTenWinRuns: number;
  supportingCompletedRuns: number;
  tenWinRateBps: number | null;
}

export interface BazaarCardRecommendation {
  cardId: string;
  /** Relative 0-100 ranking within this recommendation list, not a win probability. */
  score: number;
  supportingBuilds: number;
  supportingTenWinRuns: number;
  supportingCompletedRuns: number;
  tenWinRateBps: number | null;
  contributions: BazaarCardContribution[];
}

export interface BazaarRecommendationState {
  hero: string | null;
  boardCardIds: string[];
  stashCardIds: string[];
  shopCardIds: string[];
  /** Offers currently on the shop surface, ranked against the observed build. */
  shopPicks: BazaarCardRecommendation[];
  synergies: BazaarCardRecommendation[];
  topCards: BazaarCardRecommendation[];
  corpusGeneratedAt: string | null;
  windowStart: string | null;
  windowEnd: string | null;
  corpusBuildCount: number;
  stale: boolean;
  loading: boolean;
  error: string | null;
  source: "BazaarPlusPlus ten-win build corpus";
}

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


export function normalizeRecommendationHero(hero: string | null | undefined): string | null {
  if (!hero) return null;
  const key = hero.trim().replace(/[\s_-]/g, "").toLowerCase();
  return HERO_KEYS.get(key) ?? null;
}


const GUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeRecommendationIds(values: string[]): string[] {
  return [...new Set(values.filter((id) => typeof id === "string" && GUID_PATTERN.test(id)).map((id) => id.toLowerCase()))];
}

/** Renderer results can arrive late; never show advice for a superseded query. */
export function recommendationsMatchQuery(
  state: BazaarRecommendationState,
  hero: string | null,
  board: string[],
  stash: string[],
  shop: string[]
): boolean {
  const matchIds = (actual: string[], input: string[]) => {
    const expected = normalizeRecommendationIds(input.slice(0, 40));
    return actual.length === expected.length && actual.every((id, i) => id === expected[i]);
  };
  return state.hero === normalizeRecommendationHero(hero) &&
    matchIds(state.boardCardIds, board) && matchIds(state.stashCardIds, stash) &&
    matchIds(state.shopCardIds, shop);
}

export function recommendationsForQuery(
  state: BazaarRecommendationState,
  hero: string | null,
  board: string[],
  stash: string[],
  shop: string[]
): BazaarRecommendationState {
  return recommendationsMatchQuery(state, hero, board, stash, shop) ? state : {
    ...state,
    hero: normalizeRecommendationHero(hero),
    boardCardIds: normalizeRecommendationIds(board.slice(0, 40)),
    stashCardIds: normalizeRecommendationIds(stash.slice(0, 40)),
    shopCardIds: normalizeRecommendationIds(shop.slice(0, 40)),
    shopPicks: [], synergies: [], topCards: [],
    loading: true, error: null, corpusGeneratedAt: null
  };
}

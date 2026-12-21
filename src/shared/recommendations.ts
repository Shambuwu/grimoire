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

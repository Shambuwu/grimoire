import type { GameItem, GameStateSnapshot, Observed } from "./game-state";
import type { MatchHistoryState } from "./match-history";

export type InventoryEvidence = "available" | "unavailable" | "not-observed" | "log-partial";
export interface RecommendationContext {
  source: "live" | "player-log" | "none";
  hero: string | null;
  board: InventoryEvidence;
  stash: InventoryEvidence;
  shop: InventoryEvidence;
  boardIds: string[];
  stashIds: string[];
  shopIds: string[];
  contextual: boolean;
}

function inventory(field: Observed<GameItem[]>): { evidence: InventoryEvidence; ids: string[] } {
  if (field.availability !== "available") return { evidence: field.availability, ids: [] };
  if (!Array.isArray(field.value) || field.value.some(item => !item.definitionId?.trim())) {
    return { evidence: "unavailable", ids: [] };
  }
  return { evidence: "available", ids: [...new Set(field.value.map(item => item.definitionId!))] };
}

/** A verified live snapshot takes precedence, even when individual fields are unreadable.
 * Never splice a previous log run into it: the bridge has no shared run identifier.
 * A log board is historical evidence, not proof of completeness or an empty inventory.
 */
export function recommendationContext(live: GameStateSnapshot | null, history: MatchHistoryState, gameRunning: boolean): RecommendationContext {
  if (live) {
    const board = inventory(live.items.board);
    const stash = inventory(live.items.stash);
    const shop = inventory(live.items.shop);
    const hero = live.run.hero.availability === "available" ? live.run.hero.value : null;
    const contextual = !!hero && board.evidence === "available" && stash.evidence === "available";
    return {
      source: "live", hero, board: board.evidence, stash: stash.evidence, shop: shop.evidence,
      boardIds: contextual ? board.ids : [], stashIds: contextual ? stash.ids : [],
      shopIds: contextual && shop.evidence === "available" ? shop.ids : [], contextual
    };
  }
  const match = history.currentMatch;
  if (!gameRunning || !history.logAvailable || history.error || match?.status !== "in-progress") {
    return { source: "none", hero: null, board: "unavailable", stash: "unavailable", shop: "unavailable",
      boardIds: [], stashIds: [], shopIds: [], contextual: false };
  }
  const logIds = (zone: string) => [...new Set(match.lastObservedBoard.filter(item => item.zone === zone)
    .map(item => item.templateId).filter((id): id is string => !!id?.trim()))];
  const boardIds = logIds("hand");
  const stashIds = logIds("stash");
  return { source: "player-log", hero: match.hero, board: "log-partial", stash: "log-partial", shop: "unavailable",
    boardIds, stashIds, shopIds: [], contextual: !!match.hero && !!(boardIds.length || stashIds.length) };
}

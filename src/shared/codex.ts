export type BazaarCardTier = "Bronze" | "Silver" | "Gold" | "Diamond" | "Legendary" | string;

export interface BazaarCodexCard {
  id: string;
  name: string;
  type: "Item" | "Skill";
  size: string | null;
  startingTier: BazaarCardTier | null;
  heroes: string[];
  tags: string[];
  imageUrl: string | null;
  description: string[];
  attributes: Record<string, Record<string, number>>;
  enchantments: string[];
}

export interface BazaarCodexSnapshot {
  schemaVersion: 1;
  source: "BazaarPlusPlus Card Catalog";
  sourceUrl: string;
  catalogVersion: number;
  gameBuildId: string | null;
  fetchedAt: string;
  cards: BazaarCodexCard[];
}

export interface BazaarCodexState {
  data: BazaarCodexSnapshot | null;
  error: string | null;
  refreshing: boolean;
}

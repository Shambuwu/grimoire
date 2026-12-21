import { useMemo, useState } from "react";
import type { BazaarCodexCard, BazaarCodexState } from "../../../shared/codex";

type ViewMode = "tiers" | "gallery";
const RARITY_ORDER = ["Legendary", "Diamond", "Gold", "Silver", "Bronze", "Unknown"] as const;

function prettyKey(value: string) {
  return value.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]/g, " ");
}

function rarityClass(tier: string | null) {
  return (tier ?? "unknown").toLowerCase().replace(/[^a-z0-9-]/g, "");
}

function CardTile({ card, onClick, selected }: {
  card: BazaarCodexCard;
  onClick: () => void;
  selected: boolean;
}) {
  return (
    <button className={"catalog-card" + (selected ? " selected" : "")} onClick={onClick} title={card.name}>
      <div className="catalog-card-art">
        {card.imageUrl
          ? <img src={card.imageUrl} alt="" loading="lazy" decoding="async" />
          : <span className="catalog-card-placeholder">✧</span>}
        <span className={"catalog-rarity " + rarityClass(card.startingTier)}>{card.startingTier ?? "Unranked"}</span>
      </div>
      <div className="catalog-card-copy">
        <strong>{card.name}</strong>
        <small>{card.type === "Skill" ? "SKILL" : (card.heroes.length ? card.heroes.join(" · ") : "COMMON")}</small>
      </div>
    </button>
  );
}

function CardDetail({ card, onClose }: { card: BazaarCodexCard; onClose: () => void }) {
  const statTiers = ["Bronze", "Silver", "Gold", "Diamond", "Legendary"];
  const statNames = [...new Set(Object.values(card.attributes).flatMap((values) => Object.keys(values)))];

  return (
    <aside className="catalog-detail">
      <div className="catalog-detail-head">
        <span className="section-kicker">CARD RECORD</span>
        <button className="catalog-close" onClick={onClose} aria-label="Close card details">×</button>
      </div>
      <div className="catalog-detail-art">
        {card.imageUrl
          ? <img src={card.imageUrl} alt={card.name} />
          : <span>✧</span>}
      </div>
      <div className="catalog-detail-title">
        <h2>{card.name}</h2>
        <span className={"catalog-rarity " + rarityClass(card.startingTier)}>{card.startingTier ?? "Unranked"}</span>
      </div>
      <div className="catalog-detail-meta">
        <span>{card.type.toUpperCase()}</span>
        {card.size && <span>{card.size.toUpperCase()}</span>}
        <span>{card.heroes.length ? card.heroes.join(" · ") : "COMMON"}</span>
      </div>

      {card.description.length > 0 && (
        <section className="catalog-detail-section">
          <h3>Effect</h3>
          {card.description.map((line, index) => <p key={index}>{line}</p>)}
        </section>
      )}

      {statNames.length > 0 && (
        <section className="catalog-detail-section">
          <h3>Tier progression</h3>
          <div className="catalog-stats">
            <div className="catalog-stat-row catalog-stat-header">
              <span>ATTRIBUTE</span>
              {statTiers.map((tier) => <span key={tier}>{tier.slice(0, 3).toUpperCase()}</span>)}
            </div>
            {statNames.map((stat) => (
              <div className="catalog-stat-row" key={stat}>
                <span>{prettyKey(stat)}</span>
                {statTiers.map((tier) => {
                  const value = card.attributes[tier]?.[stat];
                  return <span key={tier}>{typeof value === "number" ? value : "·"}</span>;
                })}
              </div>
            ))}
          </div>
        </section>
      )}

      {card.tags.length > 0 && (
        <section className="catalog-detail-section">
          <h3>Tags</h3>
          <div className="catalog-tags">{card.tags.map((tag) => <span key={tag}>{tag}</span>)}</div>
        </section>
      )}

      {card.enchantments.length > 0 && (
        <section className="catalog-detail-section">
          <h3>Enchantments</h3>
          <div className="catalog-tags">{card.enchantments.map((enchantment) => <span key={enchantment}>{enchantment}</span>)}</div>
        </section>
      )}

      <div className="catalog-id">TEMPLATE ID · {card.id}</div>
    </aside>
  );
}

export default function CodexView({ state, onRefresh }: {
  state: BazaarCodexState;
  onRefresh: () => void;
}) {
  const [query, setQuery] = useState("");
  const [hero, setHero] = useState("All heroes");
  const [type, setType] = useState("All");
  const [tier, setTier] = useState("All rarities");
  const [mode, setMode] = useState<ViewMode>("tiers");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const cards = state.data?.cards ?? [];
  const heroes = useMemo(() => [
    "All heroes",
    ...new Set(cards.flatMap((card) => card.heroes.length ? card.heroes : ["Common"]).sort((a, b) => a.localeCompare(b)))
  ], [cards]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return cards.filter((card) => {
      const matchQuery = !needle || [
        card.name, card.id, card.type, card.startingTier ?? "",
        card.heroes.join(" "), card.tags.join(" "), card.description.join(" ")
      ].join(" ").toLowerCase().includes(needle);
      const matchHero = hero === "All heroes" ||
        (hero === "Common" ? card.heroes.length === 0 : card.heroes.includes(hero));
      const matchType = type === "All" || card.type === type;
      const matchTier = tier === "All rarities" || card.startingTier === tier;
      return matchQuery && matchHero && matchType && matchTier;
    });
  }, [cards, query, hero, type, tier]);

  const groups = useMemo(() => {
    const byTier = new Map<string, BazaarCodexCard[]>();
    for (const card of filtered) {
      const key = card.startingTier ?? "Unknown";
      const current = byTier.get(key) ?? [];
      current.push(card);
      byTier.set(key, current);
    }
    for (const list of byTier.values()) list.sort((a, b) => a.name.localeCompare(b.name));
    return byTier;
  }, [filtered]);

  const selected = cards.find((card) => card.id === selectedId) ?? null;
  const itemCount = cards.filter((card) => card.type === "Item").length;
  const skillCount = cards.filter((card) => card.type === "Skill").length;

  return (
    <section className="content-page catalog-page">
      <div className="page-heading">
        <div>
          <span className="section-kicker">THE MERCHANT'S INDEX</span>
          <h1>Codex <em>of all wares.</em></h1>
          <p>Every published item and skill, with current game text, card art, hero pools, tags, and upgrade values.</p>
        </div>
        <div className="catalog-count">
          <strong>{cards.length.toLocaleString()}</strong>
          <span>CARDS CATALOGUED</span>
          <small>{itemCount.toLocaleString()} ITEMS · {skillCount.toLocaleString()} SKILLS</small>
        </div>
      </div>

      <div className="catalog-toolbar">
        <label className="catalog-search">
          <span>⌕</span>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search cards, effects, tags, heroes…" />
        </label>
        <select value={hero} onChange={(event) => setHero(event.target.value)} aria-label="Filter by hero">
          {heroes.map((name) => <option key={name}>{name}</option>)}
        </select>
        <select value={type} onChange={(event) => setType(event.target.value)} aria-label="Filter by card type">
          <option>All</option><option>Item</option><option>Skill</option>
        </select>
        <select value={tier} onChange={(event) => setTier(event.target.value)} aria-label="Filter by rarity">
          <option>All rarities</option>
          {RARITY_ORDER.filter((value) => value !== "Unknown").map((value) => <option key={value}>{value}</option>)}
          <option>Unknown</option>
        </select>
        <button className="catalog-refresh" onClick={onRefresh} disabled={state.refreshing}>
          {state.refreshing ? "UPDATING…" : "REFRESH ↻"}
        </button>
      </div>

      <div className="catalog-subbar">
        <div className="catalog-view-tabs">
          <button className={mode === "tiers" ? "active" : ""} onClick={() => setMode("tiers")}>RARITY TIERS</button>
          <button className={mode === "gallery" ? "active" : ""} onClick={() => setMode("gallery")}>CARD GALLERY</button>
        </div>
        <span>{filtered.length.toLocaleString()} MATCHING ENTRIES</span>
      </div>

      {state.error && (
        <div className="catalog-message">
          <strong>{state.data ? "Catalogue refresh failed" : "Catalogue unavailable"}</strong>
          <span>{state.error}</span>
          {!state.data && <button onClick={onRefresh}>RETRY</button>}
        </div>
      )}
      {!state.data && state.refreshing && (
        <div className="catalog-loading"><span className="catalog-spinner" /> Gathering the merchant's catalogue…</div>
      )}
      {!state.data && !state.refreshing && !state.error && (
        <div className="catalog-loading">Open Codex to fetch the card catalogue.</div>
      )}

      {state.data && filtered.length === 0 && (
        <div className="catalog-empty">No cards match those filters.</div>
      )}

      {state.data && mode === "tiers" && filtered.length > 0 && (
        <div className="catalog-tier-list">
          {RARITY_ORDER.map((rarity) => {
            const members = groups.get(rarity) ?? [];
            if (!members.length) return null;
            return (
              <section className={"catalog-tier-row tier-" + rarity.toLowerCase()} key={rarity}>
                <div className="catalog-tier-heading">
                  <span>{rarity === "Unknown" ? "—" : rarity.slice(0, 1)}</span>
                  <strong>{rarity}</strong>
                  <small>{members.length}</small>
                </div>
                <div className="catalog-card-grid">
                  {members.map((card) => (
                    <CardTile key={card.id} card={card} selected={selectedId === card.id} onClick={() => setSelectedId(card.id)} />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {state.data && mode === "gallery" && filtered.length > 0 && (
        <div className="catalog-card-grid catalog-gallery-grid">
          {filtered.map((card) => (
            <CardTile key={card.id} card={card} selected={selectedId === card.id} onClick={() => setSelectedId(card.id)} />
          ))}
        </div>
      )}

      <div className="catalog-footer">
        {state.data && (
          <>
            <span>GAME DATA BUILD · {state.data.gameBuildId ?? "NOT PROVIDED"}</span>
            <span>CATALOG UPDATED · {new Date(state.data.fetchedAt).toLocaleString()}</span>
            <span>METADATA & ART · <a href={state.data.sourceUrl} target="_blank" rel="noreferrer">BAZAARPLUSPLUS CARD CATALOG</a></span>
          </>
        )}
        <span className="catalog-rating-note">POWER RANKING · UNRATED · NO VERIFIED CURRENT-PATCH CARD SCORE FEED</span>
      </div>

      {selected && <CardDetail card={selected} onClose={() => setSelectedId(null)} />}
    </section>
  );
}

import { useMemo, useRef, useState, type PointerEvent } from "react";
import type { RecommendationContext } from "../../../shared/recommendation-context";
import type { BazaarCodexSnapshot } from "../../../shared/codex";
import type {
  BazaarCardContribution,
  BazaarCardRecommendation,
  BazaarRecommendationState
} from "../../../shared/recommendations";

const HEIGHT_KEY = "grimoire.overlay-intelligence.height.v1";
const MIN_HEIGHT = 270;

function initialHeight(): number {
  if (typeof window === "undefined") return 500;
  try {
    const saved = Number(window.localStorage.getItem(HEIGHT_KEY));
    if (Number.isFinite(saved) && saved >= MIN_HEIGHT) {
      return Math.min(Math.round(window.innerHeight * 0.82), Math.round(saved));
    }
  } catch {
    // The panel remains resizable for this session when storage is disabled.
  }
  return Math.min(540, Math.max(360, Math.round(window.innerHeight * 0.62)));
}

function shortDate(value: string | null): string {
  if (!value) return "NO DATA WINDOW";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "UNKNOWN WINDOW"
    : date.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" }).toUpperCase();
}

function numberText(value: number): string {
  return value.toLocaleString();
}

function rateText(basisPoints: number | null): string {
  return basisPoints === null ? "—" : (basisPoints / 100).toFixed(1) + "%";
}

function cardName(cardId: string, catalog: BazaarCodexSnapshot | null): string {
  const card = catalog?.cards.find((entry) => entry.id.toLowerCase() === cardId.toLowerCase());
  return card?.name ?? "Uncatalogued item";
}

function cardImage(cardId: string, catalog: BazaarCodexSnapshot | null): string | null {
  return catalog?.cards.find((entry) => entry.id.toLowerCase() === cardId.toLowerCase())?.imageUrl ?? null;
}

function cardDescription(cardId: string, catalog: BazaarCodexSnapshot | null): string[] {
  return catalog?.cards.find((entry) => entry.id.toLowerCase() === cardId.toLowerCase())?.description ?? [];
}

function RecommendationRow({
  item,
  index,
  section,
  catalog,
  active,
  onHover,
  register
}: {
  item: BazaarCardRecommendation;
  index: number;
  section: "synergy" | "top" | "shop";
  catalog: BazaarCodexSnapshot | null;
  active: boolean;
  onHover: () => void;
  register: (node: HTMLButtonElement | null) => void;
}) {
  const image = cardImage(item.cardId, catalog);
  return (
    <button
      ref={register}
      type="button"
      className={"advisor-recommendation-row" + (active ? " active" : "")}
      onMouseEnter={onHover}
      onFocus={onHover}
      title={cardName(item.cardId, catalog)}
    >
      <span className="advisor-rank">{String(index + 1).padStart(2, "0")}</span>
      <span className="advisor-row-art">
        {image ? <img src={image} alt="" loading="lazy" decoding="async" /> : <i>✧</i>}
      </span>
      <span className="advisor-row-copy">
        <strong>{cardName(item.cardId, catalog)}</strong>
        <small>
          {section === "synergy"
            ? `WITH YOUR BUILD · ${rateText(item.tenWinRateBps)} TEN-WIN RATE`
            : section === "shop"
              ? `${item.contributions.length ? "BUILD MATCH" : "HERO SUPPORT"} · ${rateText(item.tenWinRateBps)} TEN-WIN RATE`
              : `${rateText(item.tenWinRateBps)} TEN-WIN RATE · ${numberText(item.supportingTenWinRuns)} RUNS`}
        </small>
      </span>
      <span className={"advisor-score " + (section === "synergy" || (section === "shop" && item.contributions.length > 0) ? "synergy" : "top")}>
        <b>{item.score}</b>
        <small>{section === "synergy" || section === "shop" ? "FIT" : "SUPPORT"}</small>
      </span>
    </button>
  );
}

function ContributionRow({
  contribution,
  catalog,
  active,
  onHover
}: {
  contribution: BazaarCardContribution;
  catalog: BazaarCodexSnapshot | null;
  active: boolean;
  onHover: () => void;
}) {
  return (
    <button
      type="button"
      className={"advisor-contribution-row" + (active ? " active" : "")}
      onMouseEnter={onHover}
      onFocus={onHover}
    >
      <span className="advisor-contribution-art">
        {cardImage(contribution.cardId, catalog)
          ? <img src={cardImage(contribution.cardId, catalog) ?? undefined} alt="" />
          : <i>✧</i>}
      </span>
      <span className="advisor-contribution-copy">
        <strong>{cardName(contribution.cardId, catalog)}</strong>
        <small>{numberText(contribution.supportingBuilds)} builds · {rateText(contribution.tenWinRateBps)} ten-win rate</small>
      </span>
      <b>{numberText(contribution.supportingTenWinRuns)}</b>
    </button>
  );
}

function DetailCard({
  item,
  section,
  catalog,
  activeContribution,
  onContributionHover
}: {
  item: BazaarCardRecommendation;
  section: "synergy" | "top" | "shop";
  catalog: BazaarCodexSnapshot | null;
  activeContribution: string | null;
  onContributionHover: (cardId: string) => void;
}) {
  const image = cardImage(item.cardId, catalog);
  const description = cardDescription(item.cardId, catalog);
  const card = catalog?.cards.find((entry) => entry.id.toLowerCase() === item.cardId.toLowerCase());
  const source = activeContribution
    ? item.contributions.find((entry) => entry.cardId === activeContribution) ?? null
    : null;
  const sourceCard = activeContribution
    ? catalog?.cards.find((entry) => entry.id.toLowerCase() === activeContribution.toLowerCase())
    : null;

  return (
    <section className="advisor-detail-card">
      <div className="advisor-detail-heading">
        <span className="section-kicker">{section === "synergy" ? "BUILD SYNERGY" : section === "shop" ? "CURRENT OFFER" : "TOP CARD"}</span>
        <span className={"advisor-detail-score " + (section === "synergy" || (section === "shop" && item.contributions.length > 0) ? "synergy" : "top")}>{item.score} <small>{section === "top" ? "SUPPORT" : "FIT"}</small></span>
      </div>
      <div className="advisor-detail-art">
        {image ? <img src={image} alt={cardName(item.cardId, catalog)} /> : <span>✧</span>}
      </div>
      <h3>{cardName(item.cardId, catalog)}</h3>
      <div className="advisor-detail-meta">
        {card?.startingTier ? <span>{card.startingTier.toUpperCase()}</span> : null}
        {card?.size ? <span>{card.size.toUpperCase()}</span> : null}
        {card?.heroes.length ? <span>{card.heroes.join(" · ").toUpperCase()}</span> : null}
      </div>
      {description.length > 0 ? (
        <p className="advisor-card-description">{description.slice(0, 3).join(" ")}</p>
      ) : (
        <p className="advisor-card-description muted">Card text is not available in the local catalogue.</p>
      )}
      <div className="advisor-evidence-grid">
        <div><small>TEN-WIN RATE</small><strong>{rateText(item.tenWinRateBps)}</strong></div>
        <div><small>10-WIN RUNS</small><strong>{numberText(item.supportingTenWinRuns)}</strong></div>
        <div><small>BUILD SAMPLES</small><strong>{numberText(item.supportingBuilds)}</strong></div>
      </div>
      {(section === "synergy" || (section === "shop" && item.contributions.length > 0)) ? (
        <div className="advisor-contributions">
          <div className="advisor-contributions-heading">
            <strong>FOUND WITH YOUR BUILD</strong>
            <small>Shared successful builds</small>
          </div>
          {item.contributions.length ? item.contributions.map((contribution) => (
            <ContributionRow
              key={contribution.cardId}
              contribution={contribution}
              catalog={catalog}
              active={activeContribution === contribution.cardId}
              onHover={() => onContributionHover(contribution.cardId)}
            />
          )) : <p className="advisor-card-description muted">No individual board-item overlap was returned for this recommendation.</p>}
          {source ? (
            <div className="advisor-source-preview">
              <span className="section-kicker">OWNED ITEM CONTRIBUTION</span>
              <div className="advisor-source-preview-main">
                <div className="advisor-source-preview-art">
                  {sourceCard?.imageUrl ? <img src={sourceCard.imageUrl} alt="" /> : <span>✧</span>}
                </div>
                <div>
                  <strong>{sourceCard?.name ?? "Uncatalogued item"}</strong>
                  <small>{numberText(source.supportingBuilds)} builds · {rateText(source.tenWinRateBps)} ten-win rate</small>
                </div>
              </div>
              {sourceCard?.description.length ? (
                <p>{sourceCard.description.slice(0, 2).join(" ")}</p>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : (
        <p className="advisor-detail-explainer">
          {section === "shop"
            ? "This offer appears in successful ten-win builds for this hero. The observed owned items did not provide a direct co-occurrence match, so this is hero-level support rather than a claimed synergy."
            : "This item is common in the latest successful ten-win build samples for this hero. The displayed ten-win rate belongs to those supporting build samples, not to the card itself and not to the act of picking it."}
        </p>
      )}
    </section>
  );
}

export default function OverlayRecommendations({
  state,
  context,
  catalog,
  onRefresh
}: {
  state: BazaarRecommendationState;
  context: RecommendationContext;
  catalog: BazaarCodexSnapshot | null;
  onRefresh: () => void;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [active, setActive] = useState<{ id: string; section: "synergy" | "top" | "shop" } | null>(null);
  const [activeContribution, setActiveContribution] = useState<string | null>(null);
  const [panelHeight, setPanelHeight] = useState(initialHeight);
  const [detailOffset, setDetailOffset] = useState(0);
  const panelRef = useRef<HTMLElement>(null);
  const resizeRef = useRef<{ y: number; height: number; pointerId: number } | null>(null);
  const rowRefs = useRef(new Map<string, HTMLButtonElement>());

  const synergies = useMemo(() => state.synergies.filter((item) =>
    !!item && typeof item.cardId === "string" && Number.isFinite(item.score)
  ), [state.synergies]);
  const topCards = useMemo(() => state.topCards.filter((item) =>
    !!item && typeof item.cardId === "string" && Number.isFinite(item.score)
  ), [state.topCards]);
  const shopPicks = useMemo(() => state.shopPicks.filter((item) =>
    !!item && typeof item.cardId === "string" && Number.isFinite(item.score)
  ), [state.shopPicks]);

  const activeSection = active?.section ?? null;
  const activeItem = active
    ? (active.section === "synergy"
      ? synergies
      : active.section === "shop" ? shopPicks : topCards
    ).find((item) => item.cardId === active.id) ?? null
    : null;


  function setHovered(id: string, section: "synergy" | "top" | "shop") {
    setActive({ id, section });
    setActiveContribution(null);
    const row = rowRefs.current.get(section + ":" + id);
    const panel = panelRef.current;
    if (!row || !panel) return;
    const rowRect = row.getBoundingClientRect();
    const panelRect = panel.getBoundingClientRect();
    setDetailOffset(Math.max(0, Math.min(
      rowRect.top - panelRect.top - 8,
      Math.max(0, panel.clientHeight - 250)
    )));
  }

  function startResize(event: PointerEvent<HTMLButtonElement>) {
    event.preventDefault();
    window.grimoire.setOverlayInteractive(true);
    resizeRef.current = { y: event.clientY, height: panelHeight, pointerId: event.pointerId };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveResize(event: PointerEvent<HTMLButtonElement>) {
    const start = resizeRef.current;
    if (!start || start.pointerId !== event.pointerId) return;
    const max = Math.max(MIN_HEIGHT, Math.round(window.innerHeight * 0.82));
    setPanelHeight(Math.max(MIN_HEIGHT, Math.min(max, Math.round(start.height + event.clientY - start.y))));
  }

  function finishResize(event: PointerEvent<HTMLButtonElement>) {
    const start = resizeRef.current;
    if (!start || start.pointerId !== event.pointerId) return;
    const max = Math.max(MIN_HEIGHT, Math.round(window.innerHeight * 0.82));
    const next = Math.max(MIN_HEIGHT, Math.min(max, Math.round(start.height + event.clientY - start.y)));
    setPanelHeight(next);
    resizeRef.current = null;
    try {
      window.localStorage.setItem(HEIGHT_KEY, String(next));
    } catch {
      // The visible resize still applies for this session.
    }
    const bounds = panelRef.current?.getBoundingClientRect();
    const pointerStillInside = !!bounds &&
      event.clientX >= bounds.left &&
      event.clientX <= bounds.right &&
      event.clientY >= bounds.top &&
      event.clientY <= bounds.bottom;
    window.grimoire.setOverlayInteractive(pointerStillInside);
  }

  if (!state.loading && !state.error && !state.hero && !shopPicks.length && !synergies.length && !topCards.length) {
    return (
      <aside className="overlay-advisor-panel waiting">
        <div className="overlay-advisor-header">
          <div><span className="section-kicker">RUN INTELLIGENCE</span><strong>Cards to look for</strong></div>
        </div>
        <div className="advisor-waiting">
          <span>◈</span>
          <strong>Waiting for hero detection</strong>
          <p>Start a run with GRIMOIRE open. Live data may supply the hero and inventory; Player.log can only provide last-observed evidence.</p>
        </div>
      </aside>
    );
  }

  return (
    <div
      className="overlay-advisor-stage"
      onMouseEnter={() => window.grimoire.setOverlayInteractive(true)}
      onMouseLeave={() => {
        if (resizeRef.current) return;
        setActive(null);
        setActiveContribution(null);
        window.grimoire.setOverlayInteractive(false);
      }}
    >
      {activeItem && activeSection ? (
        <div className="overlay-advisor-detail-wrap" style={{ marginTop: detailOffset }}>
          <DetailCard
            item={activeItem}
            section={activeSection}
            catalog={catalog}
            activeContribution={activeContribution}
            onContributionHover={setActiveContribution}
          />
        </div>
      ) : null}

      <aside
        ref={panelRef}
        className={"overlay-advisor-panel" + (collapsed ? " collapsed" : "")}
        style={{ height: collapsed ? undefined : panelHeight }}
      >
        <header className="overlay-advisor-header">
          <div className="overlay-advisor-heading">
            <span className="section-kicker">RUN INTELLIGENCE</span>
            <strong>Cards to look for</strong>
            <small>{state.hero ? state.hero.toUpperCase() : "WAITING FOR HERO"}</small>
          </div>
          <div className="overlay-advisor-header-actions">
            <span className="overlay-advisor-count">{state.loading ? "…" : shopPicks.length + synergies.length + topCards.length}</span>
            <button type="button" className="advisor-icon-button" onClick={onRefresh} title="Refresh build data" aria-label="Refresh build data">↻</button>
            <button
              type="button"
              className="advisor-icon-button"
              onClick={() => {
                setCollapsed((value) => !value);
                setActive(null);
                setActiveContribution(null);
              }}
              title={collapsed ? "Expand recommendations" : "Collapse recommendations"}
              aria-label={collapsed ? "Expand recommendations" : "Collapse recommendations"}
            >
              {collapsed ? "⌃" : "⌄"}
            </button>
          </div>
        </header>

        {!collapsed ? (
          <div className="overlay-advisor-body">
            {state.error ? (
              <div className="advisor-feed-warning">
                <strong>BUILD DATA UNAVAILABLE</strong>
                <span>{state.error}</span>
              </div>
            ) : null}
            {state.loading && !state.corpusGeneratedAt ? (
              <div className="advisor-empty">Loading Bazaar build data…</div>
            ) : null}
            {context.source === "player-log" ? (
              <div className="advisor-feed-warning"><strong>LAST OBSERVED · PLAYER.LOG</strong><span>Build evidence can be incomplete or out of date. Current shop offers are unavailable.</span></div>
            ) : context.source === "live" && !context.contextual ? (
              <div className="advisor-feed-warning"><strong>LIVE BUILD CONTEXT INCOMPLETE</strong><span>Board: {context.board}; stash: {context.stash}. Contextual advice is withheld, not treated as an empty build.</span></div>
            ) : null}
            {context.source === "live" && context.shop !== "available" ? (
              <div className="advisor-empty">Current offers {context.shop === "not-observed" ? "not observed" : "unavailable"}.</div>
            ) : null}
            {context.source === "live" && context.contextual && context.shop === "available" && !context.shopIds.length ? (
              <div className="advisor-empty">No current item offers observed.</div>
            ) : null}
            {state.shopCardIds.length > 0 ? (
              <section className="advisor-category">
                <div className="advisor-category-heading">
                  <strong>CURRENT OFFERS</strong>
                  <small>Ranked against this hero and the observed build</small>
                </div>
                {shopPicks.length ? (
                  <div className="advisor-recommendation-list">
                    {shopPicks.map((item, index) => (
                      <RecommendationRow
                        key={item.cardId}
                        item={item}
                        index={index}
                        section="shop"
                        catalog={catalog}
                        active={active?.id === item.cardId && active.section === "shop"}
                        register={(node) => {
                          const key = "shop:" + item.cardId;
                          if (node) rowRefs.current.set(key, node);
                          else rowRefs.current.delete(key);
                        }}
                        onHover={() => setHovered(item.cardId, "shop")}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="advisor-empty">
                    {state.hero
                      ? "No current offers have enough matching build evidence."
                      : "Waiting for hero data to rank current offers."}
                  </div>
                )}
              </section>
            ) : null}

            <section className="advisor-category">
              <div className="advisor-category-heading">
                <strong>{context.source === "player-log" ? "LAST OBSERVED SYNERGIES" : "SYNERGIES THIS RUN"}</strong>
                <small>{context.source === "player-log" ? "Cards that appear with last-observed items in successful builds" : "Cards that appear with your current build in successful builds"}</small>
              </div>
              {synergies.length ? (
                <div className="advisor-recommendation-list">
                  {synergies.map((item, index) => (
                    <RecommendationRow
                      key={item.cardId}
                      item={item}
                      index={index}
                      section="synergy"
                      catalog={catalog}
                      active={active?.id === item.cardId && active.section === "synergy"}
                      register={(node) => {
                        const key = "synergy:" + item.cardId;
                        if (node) rowRefs.current.set(key, node);
                        else rowRefs.current.delete(key);
                      }}
                      onHover={() => setHovered(item.cardId, "synergy")}
                    />
                  ))}
                </div>
              ) : (
                <div className="advisor-empty">
                  {!context.contextual
                    ? "Waiting for sufficient build evidence."
                    : state.hero
                    ? (state.boardCardIds.length || state.stashCardIds.length)
                      ? "No overlapping ten-win builds for the currently observed build."
                      : "Synergies appear when GRIMOIRE observes items in your build."
                    : "Waiting for your hero and board data."}
                </div>
              )}
            </section>

            <section className="advisor-category">
              <div className="advisor-category-heading">
                <strong>TOP CARDS</strong>
                <small>Most represented in ten-win builds for this hero</small>
              </div>
              {topCards.length ? (
                <div className="advisor-recommendation-list">
                  {topCards.map((item, index) => (
                    <RecommendationRow
                      key={item.cardId}
                      item={item}
                      index={index}
                      section="top"
                      catalog={catalog}
                      active={active?.id === item.cardId && active.section === "top"}
                      register={(node) => {
                        const key = "top:" + item.cardId;
                        if (node) rowRefs.current.set(key, node);
                        else rowRefs.current.delete(key);
                      }}
                      onHover={() => setHovered(item.cardId, "top")}
                    />
                  ))}
                </div>
              ) : (
                <div className="advisor-empty">
                  {state.hero ? "No top-card data is published for this hero in the current sample." : "Hero-specific top cards will appear after the hero is detected."}
                </div>
              )}
            </section>
            <div className="advisor-feed-footer">
              <span>{state.stale ? "CACHED DATA" : "LATEST CORPUS"}</span>
              <span>{shortDate(state.windowStart)} – {shortDate(state.windowEnd)}</span>
              <small>{state.corpusBuildCount ? numberText(state.corpusBuildCount) + " hero builds in the feed" : "No build rows available"}</small>
              <small>Synergies rank cards found with your observed build. Scores are relative evidence, not win probabilities.</small>
            </div>
          </div>
        ) : null}

        {!collapsed ? (
          <button
            type="button"
            className="advisor-resize-handle"
            onPointerDown={startResize}
            onPointerMove={moveResize}
            onPointerUp={finishResize}
            onPointerCancel={finishResize}
            title="Drag down to increase panel height"
            aria-label="Resize recommendation panel"
          >
            <i />
          </button>
        ) : null}
      </aside>
    </div>
  );
}

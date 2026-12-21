import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { BridgeStatus, GameItem, GameStateSnapshot, Observed } from "../../../shared/game-state";

type Section = "home" | "codex" | "journal" | "settings";
type JournalNote = { id: string; text: string; createdAt: string };
type Preferences = { ambientMotion: boolean; compactCards: boolean };
type ItemFilter = "all" | "board" | "stash" | "shop";

const DEFAULT_PREFERENCES: Preferences = { ambientMotion: true, compactCards: false };

function readNotes(): JournalNote[] {
  try {
    const value = window.localStorage.getItem("grimoire.journal.v1");
    return value ? (JSON.parse(value) as JournalNote[]) : [];
  } catch {
    return [];
  }
}

function readPreferences(): Preferences {
  try {
    const value = window.localStorage.getItem("grimoire.preferences.v1");
    return value ? { ...DEFAULT_PREFERENCES, ...(JSON.parse(value) as Partial<Preferences>) } : DEFAULT_PREFERENCES;
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

function display<T>(field: Observed<T> | undefined, fallback = "—"): string {
  return !field || field.availability !== "available" || field.value === null ? fallback : String(field.value);
}

function Metric({ label, value, glyph }: { label: string; value: string; glyph: string }) {
  return (
    <article className="metric-card">
      <span className="metric-glyph" aria-hidden="true">{glyph}</span>
      <div className="metric-copy">
        <span className="metric-label">{label}</span>
        <strong>{value}</strong>
      </div>
    </article>
  );
}

function ItemRow({ item, location }: { item: GameItem; location?: string }) {
  return (
    <div className="item-row">
      <div className="item-glyph" aria-hidden="true">✧</div>
      <div className="item-main">
        <strong>{item.name}</strong>
        <small>{item.tier ?? "Tier not observed"}{item.size ? " · " + item.size + " space" : ""}{item.enchantment ? " · " + item.enchantment : ""}</small>
      </div>
      {location && <span className="item-location">{location}</span>}
    </div>
  );
}

function EmptyState({ title, children }: { title: string; children: string }) {
  return (
    <div className="empty-state">
      <span className="empty-sigil" aria-hidden="true">✧</span>
      <strong>{title}</strong>
      <p>{children}</p>
    </div>
  );
}

export default function App() {
  const [snapshot, setSnapshot] = useState<GameStateSnapshot | null>(null);
  const [bridgeStatus, setBridgeStatus] = useState<BridgeStatus>({
    pluginConnected: false, pluginVersion: null, connectedAt: null, lastSnapshotAt: null
  });
  const [activeSection, setActiveSection] = useState<Section>("home");
  const [searchQuery, setSearchQuery] = useState("");
  const [itemFilter, setItemFilter] = useState<ItemFilter>("all");
  const [noteDraft, setNoteDraft] = useState("");
  const [journalNotes, setJournalNotes] = useState<JournalNote[]>(readNotes);
  const [preferences, setPreferences] = useState<Preferences>(readPreferences);
  const overlay = window.location.hash === "#/overlay";

  useEffect(() => {
    window.grimoire.getState().then(setSnapshot).catch(() => undefined);
    window.grimoire.getBridgeStatus().then(setBridgeStatus).catch(() => undefined);
    const stopState = window.grimoire.onState(setSnapshot);
    const stopBridgeStatus = window.grimoire.onBridgeStatus(setBridgeStatus);
    return () => {
      stopState();
      stopBridgeStatus();
    };
  }, []);

  useEffect(() => {
    window.localStorage.setItem("grimoire.journal.v1", JSON.stringify(journalNotes));
  }, [journalNotes]);

  useEffect(() => {
    window.localStorage.setItem("grimoire.preferences.v1", JSON.stringify(preferences));
  }, [preferences]);

  const observedItems = useMemo(() => {
    if (!snapshot) return [];
    return [
      ...(snapshot.items.board.value ?? []),
      ...(snapshot.items.stash.value ?? []),
      ...(snapshot.items.shop.value ?? [])
    ];
  }, [snapshot]);

  const filteredItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return observedItems.filter((item) => {
      const matchesLocation = itemFilter === "all" || item.location === itemFilter;
      const matchesQuery = !query || [
        item.name, item.tier ?? "", item.enchantment ?? "", item.definitionId ?? ""
      ].join(" ").toLowerCase().includes(query);
      return matchesLocation && matchesQuery;
    });
  }, [observedItems, itemFilter, searchQuery]);

  const isDemo = snapshot?.diagnostics.adapter === "demo-adapter";
  const isConnected = (bridgeStatus.pluginConnected || snapshot?.game.detected === true) && !isDemo;
  const connectionState = isDemo ? "demo" : isConnected ? "connected" : "waiting";
  const connectionLabel = isDemo ? "DEMO SIGNAL" : isConnected ? "THE BAZAAR · CONNECTED" : "WAITING FOR THE BAZAAR";
  const connectionDescription = isDemo
    ? "Preview data is active. Live game data will replace it when a verified adapter is available."
    : bridgeStatus.pluginConnected
      ? "The GRIMOIRE game plugin is connected. Run details will populate as verified snapshots arrive."
      : isConnected
        ? "A game snapshot confirms that The Bazaar is detected."
        : snapshot
          ? "A snapshot arrived, but it does not currently report The Bazaar as detected."
          : "Launch The Bazaar. GRIMOIRE will show connected when its game plugin reaches the local bridge.";

  function addJournalNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = noteDraft.trim();
    if (!text) return;
    setJournalNotes((current) => [
      { id: String(Date.now()), text, createdAt: new Date().toISOString() },
      ...current
    ]);
    setNoteDraft("");
  }

  if (overlay) {
    const overlayItems = snapshot?.items.board.value ?? [];
    return (
      <main className="overlay-shell">
        <div className="overlay-topline">
          <div className="overlay-brand"><span className="brand-crest">G</span><strong>GRIMOIRE</strong></div>
          <span className={"signal-pill " + connectionState}><i />{connectionLabel}</span>
        </div>
        <div className="overlay-metrics">
          <Metric label="DAY" value={display(snapshot?.run.day)} glyph="☼" />
          <Metric label="GOLD" value={display(snapshot?.run.gold)} glyph="◈" />
          <Metric label="HEALTH" value={display(snapshot?.run.health) + "/" + display(snapshot?.run.maxHealth)} glyph="♡" />
        </div>
        <div className="overlay-list">
          {overlayItems.length ? overlayItems.slice(0, 5).map((item) => (
            <ItemRow item={item} key={item.instanceId} />
          )) : <p className="overlay-empty">{snapshot ? "No board items observed." : "Waiting for the market signal…"}</p>}
        </div>
      </main>
    );
  }

  const boardItems = snapshot?.items.board.value ?? [];
  const shopItems = snapshot?.items.shop.value ?? [];
  const stashItems = snapshot?.items.stash.value ?? [];

  return (
    <main className={"app-shell" + (preferences.compactCards ? " compact" : "") + (preferences.ambientMotion ? "" : " still")}>
      <div className="ambient-dust dust-one" aria-hidden="true" />
      <div className="ambient-dust dust-two" aria-hidden="true" />
      <header className="topbar">
        <button className="brand-lockup" onClick={() => setActiveSection("home")} aria-label="GRIMOIRE home">
          <span className="brand-crest">G</span>
          <span className="brand-wordmark">GRIMOIRE</span>
          <span className="edition-tag">KZS EDITION</span>
        </button>
        <nav className="main-nav" aria-label="Main navigation">
          {([
            ["home", "Home"],
            ["codex", "Codex"],
            ["journal", "Journal"],
            ["settings", "Settings"]
          ] as [Section, string][]).map(([section, label]) => (
            <button
              key={section}
              className={activeSection === section ? "nav-button active" : "nav-button"}
              onClick={() => setActiveSection(section)}
            >
              {label}
            </button>
          ))}
        </nav>
        <div className={"top-status " + connectionState}>
          <span className="status-light" />
          <span>{connectionLabel}</span>
        </div>
      </header>

      <div className="page-wrap">
        {activeSection === "home" && (
          <>
            <section className="market-hero">
              <div className="hero-copy">
                <div className="eyebrow"><span className="eyebrow-mark">✦</span> THE MERCHANT'S COMPANION</div>
                <h1>Fortune favors<br /><em>the prepared.</em></h1>
                <p className="hero-description">Keep your board in view, catalogue what you discover, and leave no good bargain forgotten.</p>
                <div className={"hero-signal " + connectionState}>
                  <span className="signal-orb"><i /></span>
                  <span className="signal-copy"><strong>{connectionLabel}</strong><small>{connectionDescription}</small></span>
                </div>
              </div>
              <div className="market-art" aria-hidden="true">
                <div className="market-moon" />
                <div className="market-halo halo-one" />
                <div className="market-halo halo-two" />
                <div className="floating-coin coin-one">◈</div>
                <div className="floating-coin coin-two">✧</div>
                <div className="floating-coin coin-three">◈</div>
                <div className="floating-lantern lantern-one"><i /></div>
                <div className="floating-lantern lantern-two"><i /></div>
                <div className="market-roof roof-back" />
                <div className="market-tent">
                  <div className="tent-canopy" />
                  <div className="tent-valance" />
                  <div className="tent-pole pole-left" />
                  <div className="tent-pole pole-right" />
                  <div className="tent-counter" />
                  <div className="tent-glow" />
                </div>
                <div className="market-roof roof-front" />
                <div className="market-ground" />
                <div className="market-stars"><i /><i /><i /><i /><i /><i /><i /><i /></div>
              </div>
              <div className="hero-footnote"><span>✦</span> KNOWLEDGE IS THE SHARPEST BARGAIN.</div>
            </section>

            <div className="section-heading">
              <div><span className="section-kicker">THE LEDGER</span><h2>Your current run</h2></div>
              <span className="updated-at">{snapshot?.capturedAt ? "LAST SIGNAL · " + new Date(snapshot.capturedAt).toLocaleTimeString() : "NO GAME SNAPSHOT YET"}</span>
            </div>

            <section className="metrics-grid">
              <Metric label="HERO" value={display(snapshot?.run.hero, "Awaiting")} glyph="♙" />
              <Metric label="DAY" value={display(snapshot?.run.day)} glyph="☼" />
              <Metric label="GOLD" value={display(snapshot?.run.gold)} glyph="◈" />
              <Metric label="HEALTH" value={display(snapshot?.run.health) + "/" + display(snapshot?.run.maxHealth)} glyph="♡" />
              <Metric label="WINS" value={display(snapshot?.run.wins)} glyph="✦" />
            </section>

            <section className="dashboard-grid">
              <article className="ledger-panel board-panel">
                <div className="panel-heading">
                  <div><span className="panel-kicker">WHAT YOU CARRY</span><h3>Board inventory</h3></div>
                  <button className="text-action" onClick={() => { setItemFilter("board"); setActiveSection("codex"); }}>OPEN CODEX <span>↗</span></button>
                </div>
                {boardItems.length ? boardItems.slice(0, 5).map((item) => (
                  <ItemRow item={item} key={item.instanceId} />
                )) : <EmptyState title="A clean slate" >Board items will appear here when the game adapter observes them.</EmptyState>}
              </article>

              <article className="ledger-panel market-panel">
                <div className="panel-heading">
                  <div><span className="panel-kicker">ON THE COUNTER</span><h3>Market watch</h3></div>
                  <span className="count-chip">{shopItems.length} OBSERVED</span>
                </div>
                {shopItems.length ? shopItems.slice(0, 4).map((item) => (
                  <ItemRow item={item} key={item.instanceId} />
                )) : <EmptyState title="Stall lights are low" >Shop contents will be listed when they are available in a game snapshot.</EmptyState>}
                <div className="panel-bottom-note"><span className="tiny-spark">✦</span> Offers are shown only when observed.</div>
              </article>

              <article className="ledger-panel field-panel">
                <div className="panel-heading">
                  <div><span className="panel-kicker">SIGNAL & PROVENANCE</span><h3>Field report</h3></div>
                  <span className={"connection-stamp " + connectionState}>{isConnected ? "LIVE" : isDemo ? "DEMO" : "IDLE"}</span>
                </div>
                <div className="report-line"><span>Plugin bridge</span><strong>{bridgeStatus.pluginConnected ? "Connected" : "Waiting"}</strong></div>
                <div className="report-line"><span>Game detected</span><strong>{snapshot?.game.detected ? (isDemo ? "Demo signal" : "Yes") : "Not yet"}</strong></div>
                <div className="report-line"><span>Plugin version</span><strong>{bridgeStatus.pluginVersion ?? "—"}</strong></div>
                <div className="report-line"><span>Adapter</span><strong>{snapshot?.diagnostics.adapter ?? "Waiting"}</strong></div>
                <div className="report-line"><span>Snapshot sequence</span><strong>{snapshot?.sequence ?? "—"}</strong></div>
                <div className="report-line"><span>Stash entries</span><strong>{stashItems.length}</strong></div>
                {(snapshot?.diagnostics.warnings ?? ["The live game adapter is not yet shipping snapshots."]).slice(0, 2).map((warning) => (
                  <p className="field-warning" key={warning}>{warning}</p>
                ))}
              </article>
            </section>
          </>
        )}

        {activeSection === "codex" && (
          <section className="content-page">
            <div className="page-heading">
              <div><span className="section-kicker">THE MERCHANT'S INDEX</span><h1>Codex <em>of sightings.</em></h1><p>A searchable record of items seen in your snapshots. Unknown details stay unknown.</p></div>
              <div className="codex-count"><strong>{observedItems.length.toString().padStart(2, "0")}</strong><span>RECORDED ITEMS</span></div>
            </div>
            <div className="codex-toolbar">
              <label className="search-box"><span>⌕</span><input value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Search name, tier, enchantment…" /></label>
              <div className="filter-tabs" aria-label="Filter by location">
                {(["all", "board", "stash", "shop"] as ItemFilter[]).map((filter) => (
                  <button key={filter} className={itemFilter === filter ? "filter-tab selected" : "filter-tab"} onClick={() => setItemFilter(filter)}>{filter === "all" ? "All" : filter[0].toUpperCase() + filter.slice(1)}</button>
                ))}
              </div>
            </div>
            {filteredItems.length ? (
              <div className="codex-grid">
                {filteredItems.map((item) => (
                  <article className="codex-card" key={item.instanceId}>
                    <div className="codex-card-top"><span className="codex-glyph">✧</span><span className={"rarity-tag " + (item.tier ? item.tier.toLowerCase() : "unknown")}>{item.tier ?? "TIER UNKNOWN"}</span></div>
                    <h3>{item.name}</h3>
                    <p>{item.enchantment ?? "No enchantment observed"}</p>
                    <div className="codex-card-meta"><span>{item.location.toUpperCase()}</span><span>{item.size ? item.size + " SPACE" : "SIZE UNKNOWN"}</span></div>
                  </article>
                ))}
              </div>
            ) : <EmptyState title="No entries in this part of the codex" >Connect a game snapshot with observed items, or change the search and location filters.</EmptyState>}
          </section>
        )}

        {activeSection === "journal" && (
          <section className="content-page journal-page">
            <div className="page-heading">
              <div><span className="section-kicker">PRIVATE FIELD NOTES</span><h1>The <em>Journal.</em></h1><p>Keep track of builds, decisions, discoveries, and bargains worth remembering.</p></div>
              <div className="codex-count"><strong>{journalNotes.length.toString().padStart(2, "0")}</strong><span>YOUR NOTES</span></div>
            </div>
            <form className="journal-composer" onSubmit={addJournalNote}>
              <label htmlFor="journal-note">Write a field note</label>
              <textarea id="journal-note" value={noteDraft} onChange={(event) => setNoteDraft(event.target.value)} placeholder="A useful item combination, a close call, a plan for the next run…" rows={4} />
              <div className="composer-footer"><span>Notes are stored locally on this device.</span><button className="primary-button" type="submit" disabled={!noteDraft.trim()}>SAVE NOTE <span>✦</span></button></div>
            </form>
            <div className="journal-list">
              {journalNotes.length ? journalNotes.map((note) => (
                <article className="journal-entry" key={note.id}>
                  <div className="journal-date"><span>{new Date(note.createdAt).toLocaleDateString()}</span><small>{new Date(note.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</small></div>
                  <p>{note.text}</p>
                  <button className="delete-note" onClick={() => setJournalNotes((current) => current.filter((entry) => entry.id !== note.id))} aria-label="Delete note">×</button>
                </article>
              )) : <EmptyState title="The pages are waiting" >Your notes will appear here. Start with a build idea or something you learned in the market.</EmptyState>}
            </div>
          </section>
        )}

        {activeSection === "settings" && (
          <section className="content-page settings-page">
            <div className="page-heading">
              <div><span className="section-kicker">THE WORKSHOP</span><h1>Settings <em>& tools.</em></h1><p>Adjust your GRIMOIRE workspace and check the local game bridge.</p></div>
            </div>
            <div className="settings-layout">
              <section className="settings-card">
                <span className="panel-kicker">APPEARANCE</span><h3>Workspace preferences</h3>
                <div className="setting-row"><div><strong>Ambient animations</strong><p>Floating lanterns, drifting sparks, and subtle scene movement.</p></div><button className={"switch " + (preferences.ambientMotion ? "on" : "")} role="switch" aria-checked={preferences.ambientMotion} onClick={() => setPreferences((current) => ({ ...current, ambientMotion: !current.ambientMotion }))}><i /></button></div>
                <div className="setting-row"><div><strong>Compact cards</strong><p>Reduce vertical spacing in the run ledger and item lists.</p></div><button className={"switch " + (preferences.compactCards ? "on" : "")} role="switch" aria-checked={preferences.compactCards} onClick={() => setPreferences((current) => ({ ...current, compactCards: !current.compactCards }))}><i /></button></div>
              </section>
              <section className="settings-card">
                <span className="panel-kicker">GAME BRIDGE</span><h3>Connection details</h3>
                <div className="setting-detail"><span>Local endpoint</span><strong>127.0.0.1:47631</strong></div>
                <div className="setting-detail"><span>Current status</span><strong className={"status-text " + connectionState}>{connectionLabel}</strong></div>
                <div className="setting-detail"><span>Plugin connection</span><strong>{bridgeStatus.pluginConnected ? "Connected" : "Not connected"}</strong></div>
                <div className="setting-detail"><span>Plugin version</span><strong>{bridgeStatus.pluginVersion ?? "—"}</strong></div>
                <div className="setting-detail"><span>Last snapshot</span><strong>{bridgeStatus.lastSnapshotAt ? new Date(bridgeStatus.lastSnapshotAt).toLocaleTimeString() : "None received"}</strong></div>
                <div className="bridge-notice"><span>ⓘ</span><p>The plugin handshake confirms when the game-side plugin is running. The live snapshot adapter still needs its verified The Bazaar integration before run data can appear.</p></div>
              </section>
              <section className="settings-card shortcut-card">
                <span className="panel-kicker">QUICK ACCESS</span><h3>Overlay shortcut</h3>
                <p>Show or hide the floating GRIMOIRE overlay while you play.</p>
                <div className="shortcut-key"><kbd>CTRL</kbd><b>+</b><kbd>SHIFT</kbd><b>+</b><kbd>G</kbd></div>
              </section>
            </div>
          </section>
        )}

        <footer className="app-footer"><span>UNOFFICIAL COMMUNITY COMPANION</span><span>✦</span><span>KZS EDITION · KNOWLEDGE IS THE SHARPEST BARGAIN</span></footer>
      </div>
    </main>
  );
}

import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { BridgeStatus, GameItem, GameProcessStatus, GameStateSnapshot, Observed } from "../../../shared/game-state";
import type { BazaarCodexState } from "../../../shared/codex";
import CodexView from "./CodexView";

type Section = "home" | "codex" | "journal" | "settings";
type JournalNote = { id: string; text: string; createdAt: string };
type Preferences = { ambientMotion: boolean; compactCards: boolean };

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

function ServiceGem({
  variant,
  state,
  label,
  detail
}: {
  variant: "overlay" | "game" | "advisor" | "live";
  state: "ready" | "waiting" | "planned" | "linked";
  label: string;
  detail: string;
}) {
  return (
    <div
      className={`service-gem gem-${variant} state-${state}`}
      tabIndex={0}
      role="group"
      aria-label={`${label}: ${detail}`}
    >
      <span className="gem-light" aria-hidden="true">
        <svg viewBox="0 0 56 76" focusable="false">
          <path className="gem-body" d="M28 2 49 24 28 73 7 24Z" />
          <path className="gem-facet-left" d="M7 24 28 2 28 73Z" />
          <path className="gem-facet-right" d="M28 2 49 24 28 73Z" />
          <path className="gem-cut" d="M7 24H49M16 24 28 8 40 24" />
          <path className="gem-glint" d="m28 8 4 14-4 0Z" />
        </svg>
      </span>
      <span className="gem-tooltip">
        <strong>{label}</strong>
        <small>{detail}</small>
      </span>
    </div>
  );
}

export default function App() {
  const [snapshot, setSnapshot] = useState<GameStateSnapshot | null>(null);
  const [bridgeStatus, setBridgeStatus] = useState<BridgeStatus>({
    pluginConnected: false, pluginVersion: null, connectedAt: null, lastSnapshotAt: null
  });
  const [gameProcessStatus, setGameProcessStatus] = useState<GameProcessStatus>({
    supported: true, running: false, processName: null, checkedAt: null, error: null
  });
  const [activeSection, setActiveSection] = useState<Section>("home");
  const [codexState, setCodexState] = useState<BazaarCodexState>({ data: null, error: null, refreshing: false });
  const [noteDraft, setNoteDraft] = useState("");
  const [journalNotes, setJournalNotes] = useState<JournalNote[]>(readNotes);
  const [preferences, setPreferences] = useState<Preferences>(readPreferences);
  const overlay = window.location.hash === "#/overlay";

  useEffect(() => {
    window.grimoire.getState().then(setSnapshot).catch(() => undefined);
    window.grimoire.getBridgeStatus().then(setBridgeStatus).catch(() => undefined);
    window.grimoire.getGameProcessStatus().then(setGameProcessStatus).catch(() => undefined);
    const stopState = window.grimoire.onState(setSnapshot);
    const stopBridgeStatus = window.grimoire.onBridgeStatus(setBridgeStatus);
    const stopGameProcess = window.grimoire.onGameProcessStatus(setGameProcessStatus);
    return () => {
      stopState();
      stopBridgeStatus();
      stopGameProcess();
    };
  }, []);

  useEffect(() => window.grimoire.onCodexUpdate(setCodexState), []);

  useEffect(() => {
    if (activeSection === "codex") {
      window.grimoire.getCodex().then(setCodexState).catch((error: unknown) => {
        setCodexState((current) => ({ ...current, error: error instanceof Error ? error.message : String(error) }));
      });
    }
  }, [activeSection]);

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

  const isDemo = snapshot?.diagnostics.adapter === "demo-adapter";
  const isConnected = (bridgeStatus.pluginConnected || snapshot?.game.detected === true) && !isDemo;
  const connectionState = isDemo ? "demo" : isConnected ? "connected" : "waiting";
  const connectionLabel = isDemo ? "DEMO SIGNAL" : isConnected ? "PLUGIN CONNECTED" : "PLUGIN NOT CONNECTED";
  const connectionDescription = isDemo
    ? "Preview data is active. Live game data will replace it when a verified adapter is available."
    : bridgeStatus.pluginConnected
      ? "The GRIMOIRE game plugin is connected to the local bridge."
      : "The game plugin has not connected to the local bridge yet.";
  const gameIsRunning = gameProcessStatus.running;
  const liveDataAvailable = Boolean(snapshot && !isDemo && snapshot.game.detected && bridgeStatus.pluginConnected);
  const gameStatusTitle = gameProcessStatus.error
    ? "GAME STATUS UNAVAILABLE"
    : gameIsRunning
      ? "THE BAZAAR IS OPEN"
      : "WAITING FOR THE BAZAAR";
  const gameStatusDescription = gameProcessStatus.error
    ? "Windows process detection could not read the running process list."
    : gameIsRunning
      ? "The game process is running. GRIMOIRE is standing by for its live data."
      : "Launch The Bazaar. This page is watching for the game to start.";
  const gameGemDetail = gameProcessStatus.error
    ? "Could not read the Windows process list. Check the game process monitor in Settings."
    : gameIsRunning
      ? `${gameProcessStatus.processName ?? "TheBazaar.exe"} detected. The game is running.`
      : "Watching Windows for TheBazaar.exe. This gem turns green when the game starts.";
  const liveGemDetail = liveDataAvailable
    ? "Live game snapshots are arriving through the GRIMOIRE bridge."
    : bridgeStatus.pluginConnected
      ? "The plugin is connected, but no verified game snapshot has arrived yet."
      : "Waiting for the game plugin and a verified live snapshot. No game values are being guessed.";

  function refreshCodex() {
    window.grimoire.refreshCodex().then(setCodexState).catch((error: unknown) => {
      setCodexState((current) => ({ ...current, error: error instanceof Error ? error.message : String(error) }));
    });
  }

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
    <main className={"app-shell" + (preferences.compactCards ? " compact" : "") + (preferences.ambientMotion ? "" : " still") + (activeSection === "home" ? " home-mode" : "")}>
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
          <section className="home-observatory">
            <div className="bazaar-sky" aria-hidden="true">
              <div className="bazaar-moon" />
              <div className="bazaar-balloon balloon-left"><i /></div>
              <div className="bazaar-balloon balloon-right"><i /></div>
              <div className="sky-arch arch-left" />
              <div className="sky-arch arch-right" />
              <div className="market-tower tower-left"><i /></div>
              <div className="market-tower tower-right"><i /></div>
              <div className="market-stall stall-left"><i /><b /></div>
              <div className="market-stall stall-right"><i /><b /></div>
              <div className="bazaar-horizon" />
              <div className="bazaar-ground" />
              <div className="bazaar-spark spark-one" />
              <div className="bazaar-spark spark-two" />
              <div className="bazaar-spark spark-three" />
            </div>

            <div className="orbit-path orbit-path-wide" aria-hidden="true" />
            <div className="orbit-path orbit-path-tall" aria-hidden="true" />

            <ServiceGem
              variant="overlay"
              state="ready"
              label="OVERLAY"
              detail="READY · Press Ctrl+Shift+G to show or hide your in-game companion."
            />
            <ServiceGem
              variant="game"
              state={gameIsRunning ? "ready" : "waiting"}
              label="GAME"
              detail={gameGemDetail}
            />
            <ServiceGem
              variant="advisor"
              state="planned"
              label="ADVISOR"
              detail="COMING SOON · Build guidance and item suggestions are planned for a later update."
            />
            <ServiceGem
              variant="live"
              state={liveDataAvailable ? "ready" : bridgeStatus.pluginConnected ? "linked" : "waiting"}
              label="LIVE DATA"
              detail={liveGemDetail}
            />

            <div className="home-wordmark">
              <span className="home-edition">KZS EDITION</span>
              <div className="home-crest" aria-hidden="true"><span>✦</span></div>
              <h1>GRIMOIRE</h1>
              <div className="home-rule"><i /><span>◈</span><i /></div>
              <div className={"home-game-state " + (gameIsRunning ? "running" : "waiting")}>
                <span className="home-state-gem" />
                <strong>{gameStatusTitle}</strong>
              </div>
              <p>{gameStatusDescription}</p>
              <span className="home-tagline">KNOWLEDGE IS THE SHARPEST BARGAIN</span>
            </div>

            <div className="home-bottom-mark">A COMPANION FOR THE BAZAAR <span>✦</span> KZS EDITION</div>
          </section>
        )}

        {activeSection === "codex" && (
          <CodexView state={codexState} onRefresh={refreshCodex} />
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
                <div className="setting-detail"><span>Game process</span><strong>{gameProcessStatus.running ? (gameProcessStatus.processName ?? "The Bazaar") : gameProcessStatus.error ? "Detection unavailable" : "Not detected"}</strong></div>
                <div className="setting-detail"><span>Last process check</span><strong>{gameProcessStatus.checkedAt ? new Date(gameProcessStatus.checkedAt).toLocaleTimeString() : "Checking…"}</strong></div>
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

        {activeSection !== "home" && <footer className="app-footer"><span>UNOFFICIAL COMMUNITY COMPANION</span><span>✦</span><span>KZS EDITION · KNOWLEDGE IS THE SHARPEST BARGAIN</span></footer>}
      </div>
    </main>
  );
}

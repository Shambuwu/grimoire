import { useEffect, useState } from "react";
import type { BridgeStatus, GameItem, GameProcessStatus, GameStateSnapshot, Observed } from "../../../shared/game-state";
import type { BazaarCodexState } from "../../../shared/codex";
import type { MatchHistoryState } from "../../../shared/match-history";
import type { BazaarRecommendationState } from "../../../shared/recommendations";
import CodexView from "./CodexView";
import HistoryView from "./HistoryView";
import OverlayRecommendations from "./OverlayRecommendations";
import DiagnosticsPanel from "./DiagnosticsPanel";

type Section = "home" | "codex" | "history" | "settings";
type Preferences = { ambientMotion: boolean; compactCards: boolean };

const DEFAULT_PREFERENCES: Preferences = { ambientMotion: true, compactCards: false };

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
  const [matchHistoryState, setMatchHistoryState] = useState<MatchHistoryState>({
    matches: [], currentMatch: null, logAvailable: false, lastCheckedAt: null, error: null
  });
  const [recommendationState, setRecommendationState] = useState<BazaarRecommendationState>({
    hero: null, boardCardIds: [], stashCardIds: [], synergies: [], topCards: [],
    corpusGeneratedAt: null, windowStart: null, windowEnd: null,
    corpusBuildCount: 0, stale: false, loading: false, error: null,
    source: "BazaarPlusPlus ten-win build corpus"
  });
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
    if (!overlay) return;
    return window.grimoire.onRecommendationsUpdate(setRecommendationState);
  }, [overlay]);

  useEffect(() => {
    window.grimoire.getMatchHistory().then(setMatchHistoryState).catch((error: unknown) => {
      setMatchHistoryState((current) => ({
        ...current,
        error: error instanceof Error ? error.message : String(error)
      }));
    });
    return window.grimoire.onMatchHistoryUpdate(setMatchHistoryState);
  }, []);

  useEffect(() => {
    if (activeSection === "codex" || overlay) {
      window.grimoire.getCodex().then(setCodexState).catch((error: unknown) => {
        setCodexState((current) => ({ ...current, error: error instanceof Error ? error.message : String(error) }));
      });
    }
  }, [activeSection, overlay]);

  useEffect(() => {
    window.localStorage.setItem("grimoire.preferences.v1", JSON.stringify(preferences));
  }, [preferences]);

  const currentMatch = matchHistoryState.currentMatch;
  const observedRunBoard = currentMatch?.lastObservedBoard ?? [];
  const snapshotBoard = snapshot?.items.board.availability === "available"
    ? snapshot.items.board.value ?? []
    : [];
  const snapshotStash = snapshot?.items.stash.availability === "available"
    ? snapshot.items.stash.value ?? []
    : [];
  const observedBoardIds = observedRunBoard
    .filter((item) => item.zone === "hand" && item.templateId)
    .map((item) => item.templateId as string);
  const liveBoardIds = snapshotBoard
    .map((item) => item.definitionId)
    .filter((id): id is string => !!id);
  const observedStashIds = observedRunBoard
    .filter((item) => item.zone === "stash" && item.templateId)
    .map((item) => item.templateId as string);
  const liveStashIds = snapshotStash
    .map((item) => item.definitionId)
    .filter((id): id is string => !!id);
  const recommendationBoardIds = [...new Set([...liveBoardIds, ...observedBoardIds])];
  const recommendationStashIds = [...new Set([...liveStashIds, ...observedStashIds])];
  const recommendationHero = currentMatch?.hero ??
    (snapshot?.run.hero.availability === "available" ? snapshot.run.hero.value : null);
  const recommendationBoardKey = recommendationBoardIds.join("|");
  const recommendationStashKey = recommendationStashIds.join("|");

  useEffect(() => {
    if (!overlay) return;
    let cancelled = false;
    setRecommendationState((current) => ({ ...current, loading: true, error: null }));
    window.grimoire.getRecommendations(
      recommendationHero,
      recommendationBoardIds,
      recommendationStashIds
    ).then((result) => {
      if (!cancelled && result) setRecommendationState(result);
    }).catch((error: unknown) => {
      if (!cancelled) setRecommendationState((current) => ({
        ...current,
        loading: false,
        error: error instanceof Error ? error.message : String(error)
      }));
    });
    return () => { cancelled = true; };
  }, [overlay, recommendationHero, recommendationBoardKey, recommendationStashKey]);

  const isDemo = snapshot?.diagnostics.adapter === "demo-adapter";
  const isConnected = (bridgeStatus.pluginConnected || snapshot?.game.detected === true) && !isDemo;
  const connectionState = isDemo ? "demo" : isConnected ? "connected" : "waiting";
  const connectionLabel = isDemo ? "DEMO SIGNAL" : isConnected ? "PLUGIN CONNECTED" : "PLUGIN NOT CONNECTED";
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

  function refreshMatchHistory() {
    window.grimoire.refreshMatchHistory().then(setMatchHistoryState).catch((error: unknown) => {
      setMatchHistoryState((current) => ({ ...current, error: error instanceof Error ? error.message : String(error) }));
    });
  }

  function finishMatchHistory() {
    window.grimoire.finishCurrentMatch().then((result) => {
      if (result) setMatchHistoryState(result);
    }).catch((error: unknown) => {
      setMatchHistoryState((current) => ({
        ...current,
        error: error instanceof Error ? error.message : String(error)
      }));
    });
  }

  function refreshRecommendations() {
    setRecommendationState((current) => ({ ...current, loading: true }));
    window.grimoire.refreshRecommendations(
      recommendationHero,
      recommendationBoardIds,
      recommendationStashIds
    ).then((result) => {
      if (result) setRecommendationState(result);
    }).catch((error: unknown) => {
      setRecommendationState((current) => ({
        ...current,
        loading: false,
        error: error instanceof Error ? error.message : String(error)
      }));
    });
  }

  if (overlay) {
    const liveOverlayItems = snapshotBoard;
    const loggedOverlayItems = observedRunBoard
      .filter((item) => item.zone === "hand")
      .map((item) => {
        const card = item.templateId
          ? codexState.data?.cards.find((entry) => entry.id.toLowerCase() === item.templateId?.toLowerCase())
          : undefined;
        return {
          instanceId: item.instanceId,
          definitionId: item.templateId ?? undefined,
          name: card?.name ?? "Unknown item",
          size: item.size === "small" ? 1 : item.size === "medium" ? 2 : item.size === "large" ? 3 : undefined,
          location: "board" as const,
          slotIndex: item.socketNumber
        };
      });
    const overlayItems = liveOverlayItems.length ? liveOverlayItems : loggedOverlayItems;
    const overlayBoardTitle = recommendationHero ?? "Waiting for hero detection";
    return (
      <main className="overlay-shell overlay-shell-expanded">
        <section className="overlay-main">
          <div className="overlay-topline">
            <div className="overlay-brand"><span className="brand-crest">G</span><strong>GRIMOIRE</strong><small>RUN COMPANION</small></div>
            <span className={"signal-pill " + connectionState}><i />{connectionLabel}</span>
          </div>
          <div className="overlay-run-heading">
            <div>
              <span className="section-kicker">CURRENT RUN</span>
              <strong>{overlayBoardTitle}</strong>
              <small>{currentMatch ? (currentMatch.observedFrom === "mid-match" ? "ATTACHED MID-RUN" : "RECORDING THIS RUN") : "WAITING FOR THE BAZAAR RUN LOG"}</small>
            </div>
            <span className={currentMatch ? "overlay-recording-chip" : "overlay-waiting-chip"}>
              {currentMatch ? "● RECORDING" : "○ NO RUN"}
            </span>
          </div>
          <div className="overlay-metrics">
            <Metric label="DAY" value={display(snapshot?.run.day)} glyph="☼" />
            <Metric label="GOLD" value={display(snapshot?.run.gold)} glyph="◈" />
            <Metric label="HEALTH" value={display(snapshot?.run.health) + "/" + display(snapshot?.run.maxHealth)} glyph="♡" />
            <Metric label="WINS" value={display(snapshot?.run.wins)} glyph="✦" />
          </div>
          <section className="overlay-board-panel">
            <header>
              <div><span className="panel-kicker">YOUR BUILD</span><strong>Observed board</strong></div>
              <span>{overlayItems.length} ITEMS</span>
            </header>
            <div className="overlay-list">
              {overlayItems.length ? overlayItems.slice(0, 12).map((item) => (
                <ItemRow item={item} key={item.instanceId} />
              )) : (
                <div className="overlay-board-empty">
                  <span>◈</span>
                  <strong>{currentMatch ? "Waiting for board items" : "Waiting for the market signal"}</strong>
                  <p>{currentMatch
                    ? "The run is detected. Board recommendations will populate as item data becomes available in the game log."
                    : "Start a Bazaar run with GRIMOIRE open. The companion watches for your hero and board."}</p>
                </div>
              )}
            </div>
            {recommendationStashIds.length ? (
              <div className="overlay-stash-note">STASH ITEMS OBSERVED · {recommendationStashIds.length}</div>
            ) : null}
          </section>
          <div className="overlay-footer-note">
            <span>KNOWLEDGE IS THE SHARPEST BARGAIN</span>
            <span>BAZAAR COMPANION · KZS EDITION</span>
          </div>
        </section>

        <OverlayRecommendations
          state={recommendationState}
          catalog={codexState.data}
          onRefresh={refreshRecommendations}
        />
      </main>
    );
  }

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
            ["history", "Journal"],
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
              detail="AUTOMATIC · The companion opens when GRIMOIRE launches. Its actual global shortcut and a manual Show/Hide control are in Settings → Diagnostics."
            />
            <ServiceGem
              variant="game"
              state={gameIsRunning ? "ready" : "waiting"}
              label="GAME"
              detail={gameGemDetail}
            />
            <ServiceGem
              variant="advisor"
              state="ready"
              label="ADVISOR"
              detail="AVAILABLE · The in-game Run Intelligence panel separates hero-wide top cards from recommendations that overlap with your observed build."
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

        {activeSection === "history" && (
          <HistoryView
            state={matchHistoryState}
            catalog={codexState.data}
            onRefresh={refreshMatchHistory}
            onFinish={finishMatchHistory}
          />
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
                <p>The overlay opens automatically when GRIMOIRE starts. Use the actual registered shortcut shown in Diagnostics, or use its manual Show/Hide control.</p>
                <div className="setting-detail"><span>Overlay startup</span><strong>AUTOMATIC</strong></div>
                <div className="setting-detail"><span>Shortcut</span><strong>SEE DIAGNOSTICS</strong></div>
              </section>
              <DiagnosticsPanel />
            </div>
          </section>
        )}

        {activeSection !== "home" && <footer className="app-footer"><span>UNOFFICIAL COMMUNITY COMPANION</span><span>✦</span><span>KZS EDITION · KNOWLEDGE IS THE SHARPEST BARGAIN</span></footer>}
      </div>
    </main>
  );
}

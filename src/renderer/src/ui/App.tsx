import { useEffect, useState } from "react";
import type { GameStateSnapshot, Observed } from "../../../../shared/game-state";

function display<T>(field: Observed<T> | undefined, fallback = "—"): string {
  return !field || field.availability !== "available" || field.value === null ? fallback : String(field.value);
}
function Metric({ label, value }: { label: string; value: string }) {
  return <div className="metric"><span>{label}</span><strong>{value}</strong></div>;
}
export default function App() {
  const [snapshot, setSnapshot] = useState<GameStateSnapshot | null>(null);
  const overlay = window.location.hash === "#/overlay";
  useEffect(() => {
    window.grimoire.getState().then(setSnapshot).catch(() => undefined);
    return window.grimoire.onState(setSnapshot);
  }, []);
  if (overlay) return <main className="overlay-shell">
    <header className="overlay-head"><span>GRIMOIRE</span><small>{snapshot ? "SNAPSHOT RECEIVED" : "AWAITING SIGNAL"}</small></header>
    <div className="overlay-stats">
      <Metric label="DAY" value={display(snapshot?.run.day)} />
      <Metric label="GOLD" value={display(snapshot?.run.gold)} />
      <Metric label="HEALTH" value={display(snapshot?.run.health) + "/" + display(snapshot?.run.maxHealth)} />
    </div>
    {(snapshot?.items.board.value ?? []).slice(0, 5).map(item =>
      <div className="overlay-item" key={item.instanceId}>{item.name}<small>{item.tier ?? "ITEM"}</small></div>
    )}
  </main>;
  const board = snapshot?.items.board.value ?? [];
  return <main className="app-shell">
    <aside className="sidebar">
      <div className="brand-mark">G</div><div className="brand-name">GRIMOIRE</div>
      <div className="brand-sub">THE MERCHANT'S LEDGER</div>
      <nav><span className="selected">Overview</span><span>Compendium</span><span>Insights</span><span>Settings</span></nav>
      <div className="sidebar-foot">A KZS EDITION<br/>v0.1.0 · FOUNDATION</div>
    </aside>
    <section className="workspace">
      <header className="topbar"><div><div className="eyebrow">THE BAZAAR COMPANION</div><h1>Run overview</h1></div>
        <div className={"connection " + (snapshot ? "online" : "")}><i />{snapshot ? "Snapshot received" : "Waiting for game bridge"}</div>
      </header>
      <section className="welcome-panel">
        <div className="welcome-copy"><div className="eyebrow gold">THE LEDGER IS OPEN</div>
          <h2>Knowledge is the<br/><em>sharpest bargain.</em></h2>
          <p>Every purchase has a price. Every choice has a consequence. Keep the whole board in view.</p>
        </div>
        <div className="sigil"><div>✧</div><span>G</span></div>
        <div className="panel-caption">FIELD NOTES · {snapshot ? "SIGNAL ESTABLISHED" : "AWAITING FIRST SIGNAL"}</div>
      </section>
      <div className="section-heading"><span>YOUR CURRENT RUN</span><small>{snapshot?.capturedAt ? new Date(snapshot.capturedAt).toLocaleTimeString() : "NO TIMESTAMP"}</small></div>
      <div className="metrics-grid">
        <Metric label="HERO" value={display(snapshot?.run.hero, "Unknown")} />
        <Metric label="DAY" value={display(snapshot?.run.day)} />
        <Metric label="GOLD" value={display(snapshot?.run.gold)} />
        <Metric label="HEALTH" value={display(snapshot?.run.health) + "/" + display(snapshot?.run.maxHealth)} />
      </div>
      <div className="columns">
        <section className="ledger-card"><div className="card-heading"><h3>Board inventory</h3><span>{board.length} OBSERVED</span></div>
          {board.length ? board.map(item => <div className="item-row" key={item.instanceId}>
            <div className="item-glyph">◇</div><div><b>{item.name}</b><small>{item.tier ?? "Tier unknown"}{item.size ? " · " + item.size + " space" : ""}</small></div>
          </div>) : <div className="empty-state">No board items observed yet.</div>}
        </section>
        <section className="ledger-card"><div className="card-heading"><h3>Field intelligence</h3><span>DATA QUALITY</span></div>
          <div className="intel-line"><span>Game detected</span><b>{snapshot?.game.detected ? "Yes" : "Unknown"}</b></div>
          <div className="intel-line"><span>State adapter</span><b>{snapshot?.diagnostics.adapter ?? "Not connected"}</b></div>
          <div className="intel-line"><span>Snapshot sequence</span><b>{snapshot?.sequence ?? "—"}</b></div>
          {(snapshot?.diagnostics.warnings ?? ["Connect the game plugin to populate this ledger."]).map(warning => <p className="warning" key={warning}>{warning}</p>)}
        </section>
      </div>
      <footer>UNOFFICIAL COMMUNITY COMPANION · DATA SHOWN ONLY WHEN OBSERVED</footer>
    </section>
  </main>;
}

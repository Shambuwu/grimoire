import { useMemo, useState } from "react";
import type { BazaarCodexSnapshot } from "../../../shared/codex";
import type { MatchHistoryState, MatchRecord } from "../../../shared/match-history";

function dateTime(value: string | null): string {
  if (!value) return "Not observed";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Unknown date"
    : date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

function shortDate(value: string | null): string {
  if (!value) return "MID-MATCH ATTACH";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "UNKNOWN DATE"
    : date.toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" }).toUpperCase();
}

function duration(record: MatchRecord): string {
  if (!record.startedAt || !record.endedAt) return "PARTIAL OBSERVATION";
  const elapsed = new Date(record.endedAt).getTime() - new Date(record.startedAt).getTime();
  if (!Number.isFinite(elapsed) || elapsed < 0) return "—";
  const minutes = Math.floor(elapsed / 60000);
  if (minutes < 60) return minutes + " MIN";
  return Math.floor(minutes / 60) + "H " + String(minutes % 60).padStart(2, "0") + "M";
}

function heroLabel(hero: string | null): string {
  if (!hero) return "Hero not observed";
  return hero.replace(/_/g, " ").replace(/\s+/g, " ");
}

function BoardPreview({ record, catalog }: {
  record: MatchRecord;
  catalog: BazaarCodexSnapshot | null;
}) {
  if (!record.lastObservedBoard.length) {
    return <div className="history-board-empty">No board snapshot was captured for this run.</div>;
  }

  return (
    <div className="history-board-grid">
      {record.lastObservedBoard.map((item) => {
        const card = item.templateId
          ? catalog?.cards.find((entry) => entry.id.toLowerCase() === item.templateId?.toLowerCase())
          : undefined;
        return (
          <article className="history-board-item" key={item.instanceId}>
            <div className="history-board-art">
              {card?.imageUrl
                ? <img src={card.imageUrl} alt="" loading="lazy" decoding="async" />
                : <span>✧</span>}
            </div>
            <div className="history-board-copy">
              <strong>{card?.name ?? (item.templateId ? "Unknown item" : "Unresolved item")}</strong>
              <small>SOCKET {item.socketNumber + 1} · {item.size.toUpperCase()} · {item.zone.toUpperCase()}</small>
            </div>
          </article>
        );
      })}
    </div>
  );
}

function RunDetail({ record, catalog, onClose }: {
  record: MatchRecord;
  catalog: BazaarCodexSnapshot | null;
  onClose: () => void;
}) {
  const partial = record.observedFrom === "mid-match";
  return (
    <section className="history-detail">
      <div className="history-detail-head">
        <div>
          <span className="section-kicker">MATCH RECORD</span>
          <h2>{heroLabel(record.hero)}</h2>
          <p>{shortDate(record.startedAt)} · {duration(record)}</p>
        </div>
        <button className="catalog-close" onClick={onClose} aria-label="Close match details">×</button>
      </div>
      <div className="history-detail-metrics">
        <div><small>STATUS</small><strong>{record.status === "finished" ? "RUN ENDED" : "INTERRUPTED"}</strong></div>
        <div><small>OUTCOME</small><strong>NOT RECORDED</strong></div>
        <div><small>RANK</small><strong>{record.rank ?? "—"}</strong></div>
        <div><small>SEASON</small><strong>{record.seasonId ?? "—"}</strong></div>
        <div><small>ITEMS OBSERVED</small><strong>{record.lastObservedBoard.length}</strong></div>
      </div>
      {partial && <p className="history-caveat">GRIMOIRE joined after this match had already started. The start time and any earlier board changes are not in this record.</p>}
      <div className="history-section-title">
        <div><span className="panel-kicker">LATEST PLAYER BOARD SEEN IN THE LOG</span><h3>Board snapshot</h3></div>
        <span className="count-chip">{record.lastObservedBoard.length} ITEMS</span>
      </div>
      <BoardPreview record={record} catalog={catalog} />
      <p className="history-footnote">This is the last player-side board snapshot found in the local game log, not a guaranteed end-screen reconstruction. Win/loss outcome is left blank until GRIMOIRE can read it reliably.</p>
    </section>
  );
}

export default function HistoryView({
  state,
  catalog,
  onRefresh,
  onFinish
}: {
  state: MatchHistoryState;
  catalog: BazaarCodexSnapshot | null;
  onRefresh: () => void;
  onFinish: () => void;
}) {
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return state.matches.filter((record) => {
      if (!needle) return true;
      return [
        record.hero ?? "",
        record.rank === null ? "" : String(record.rank),
        record.seasonId === null ? "" : String(record.seasonId),
        record.status,
        record.id
      ].join(" ").toLowerCase().includes(needle);
    });
  }, [state.matches, query]);

  const selected = filtered.find((record) => record.id === selectedId) ??
    state.matches.find((record) => record.id === selectedId) ?? null;

  return (
    <section className="content-page match-history-page">
      <div className="page-heading">
        <div>
          <span className="section-kicker">THE MERCHANT'S LEDGER</span>
          <h1>Match <em>history.</em></h1>
          <p>Previous runs, the hero you played, and the latest board GRIMOIRE observed.</p>
        </div>
        <div className="codex-count">
          <strong>{state.matches.length.toString().padStart(2, "0")}</strong>
          <span>RECORDED RUNS</span>
        </div>
      </div>

      <div className={"history-source " + (state.logAvailable ? "available" : "waiting")}>
        <span className="history-source-light" />
        <div>
          <strong>{state.error ? "GAME LOG UNAVAILABLE" : state.logAvailable ? "LOCAL GAME LOG DETECTED" : "WAITING FOR THE BAZAAR LOG"}</strong>
          <small>{state.error ?? (state.logAvailable
            ? "GRIMOIRE is watching Player.log for new run events."
            : "The local Player.log will be watched automatically when The Bazaar creates it.")}</small>
        </div>
        <button className="catalog-refresh" onClick={onRefresh}>REFRESH ↻</button>
      </div>

      {state.currentMatch && (
        <article className="history-current">
          <div className="history-current-top">
            <div><span className="panel-kicker">LIVE LEDGER</span><h2>Current run</h2></div>
            <div className="history-current-actions">
              <span className="history-live-chip"><i /> RECORDING</span>
              <button
                type="button"
                className="history-finish-button"
                onClick={() => {
                  if (window.confirm("Mark this run as finished and add it to Match History? This only updates GRIMOIRE's local ledger.")) {
                    onFinish();
                  }
                }}
              >
                Finish & archive
              </button>
            </div>
          </div>
          <div className="history-current-meta">
            <strong>{heroLabel(state.currentMatch.hero)}</strong>
            <span>{state.currentMatch.startedAt ? "STARTED " + dateTime(state.currentMatch.startedAt) : "JOINED MID-MATCH"}</span>
            <span>{state.currentMatch.lastObservedBoard.length} items in latest observed board</span>
          </div>
        </article>
      )}

      <div className="history-toolbar">
        <label className="catalog-search">
          <span>⌕</span>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search hero, rank, season…" />
        </label>
        <span>{filtered.length} RUNS</span>
      </div>

      {filtered.length ? (
        <div className="history-ledger">
          <div className="history-ledger-head">
            <span>RUN</span><span>STATUS</span><span>BOARD</span><span>RANK</span><span>PLAYED</span>
          </div>
          {filtered.map((record) => (
            <button
              type="button"
              className={"history-ledger-row" + (selectedId === record.id ? " selected" : "")}
              key={record.id}
              onClick={() => setSelectedId((current) => current === record.id ? null : record.id)}
            >
              <span className="history-run-name">
                <strong>{heroLabel(record.hero)}</strong>
                <small>{shortDate(record.startedAt)} · {record.observedFrom === "mid-match" ? "PARTIAL" : "FULL OBSERVATION"}</small>
              </span>
              <span><i className={"history-state-dot " + record.status} />{record.status === "finished" ? "ENDED" : "INTERRUPTED"}</span>
              <span>{record.lastObservedBoard.length || "—"}</span>
              <span>{record.rank ?? "—"}</span>
              <span>{dateTime(record.endedAt ?? record.lastSeenAt)}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="history-empty">
          <span className="history-empty-sigil">◈</span>
          <strong>{state.error ? "The ledger could not be opened" : state.logAvailable ? "No completed runs recorded yet" : "The ledger is waiting for its first entry"}</strong>
          <p>
            {state.error
              ? "Check that GRIMOIRE can read the local game log, then refresh."
              : "GRIMOIRE records runs while it is open. Keep it running through a match and the record will appear here when the game writes its end-of-run event."}
          </p>
          <small>Earlier matches are not fabricated from old log lines that do not carry reliable per-match timestamps.</small>
        </div>
      )}

      {selected && <RunDetail record={selected} catalog={catalog} onClose={() => setSelectedId(null)} />}
    </section>
  );
}

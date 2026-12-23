import { useEffect, useState } from "react";
import type { GrimoireDiagnosticsReport, GrimoireLogLine } from "../../../shared/diagnostics";

import { bridgeGuidance } from "../../../shared/bridge-guidance";

function timeText(value: string | null): string {
  if (!value) return "Not observed";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "Unknown" : parsed.toLocaleString();
}

function logTime(value: number): string {
  return new Date(value).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
}

export default function DiagnosticsPanel() {
  const [report, setReport] = useState<GrimoireDiagnosticsReport | null>(null);
  const [logs, setLogs] = useState<GrimoireLogLine[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function refresh(): Promise<void> {
    setLoading(true);
    try {
      const [nextReport, nextLogs] = await Promise.all([
        window.grimoire.getDiagnostics(),
        window.grimoire.getLogs()
      ]);
      setReport(nextReport);
      setLogs(nextLogs);
      setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
    return window.grimoire.onLog((line) => {
      setLogs((current) => [...current, line].slice(-250));
      setReport((current) => current
        ? { ...current, recentLogs: [...current.recentLogs, line].slice(-250) }
        : current
      );
    });
  }, []);

  async function toggleOverlay(): Promise<void> {
    setBusy(true);
    try {
      const current = report?.overlay.visible;
      const overlay = current
        ? await window.grimoire.hideOverlay()
        : await window.grimoire.showOverlay();
      setReport((value) => value ? { ...value, overlay } : value);
      setMessage(overlay.visible ? "Overlay shown." : "Overlay hidden.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  async function copyReport(): Promise<void> {
    setBusy(true);
    try {
      const fresh = await window.grimoire.getDiagnostics();
      setReport(fresh);
      await navigator.clipboard.writeText(JSON.stringify(fresh, null, 2));
      setMessage("Diagnostic report copied. Paste it into your bug report.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Clipboard access was denied.");
    } finally {
      setBusy(false);
    }
  }

  async function downloadReport(): Promise<void> {
    setBusy(true);
    try {
      const fresh = await window.grimoire.getDiagnostics();
      setReport(fresh);
      const blob = new Blob([JSON.stringify(fresh, null, 2)], {
        type: "application/json;charset=utf-8"
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `grimoire-diagnostics-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setMessage("Diagnostic report saved.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  const overlay = report?.overlay;
  const gameProcess = report?.gameProcess;
  const bridge = report?.bridge;
  const adapter = report?.gameAdapter;
  const recorder = report?.matchRecorder;
  const guidance = report ? bridgeGuidance(report) : null;
  const latestLogs = logs.slice(-28).reverse();

  return (
    <section className="settings-card diagnostics-card">
      <div className="diagnostics-heading">
        <div>
          <span className="panel-kicker">SUPPORT TOOLS</span>
          <h3>Diagnostics & bug report</h3>
          <p>Copy or save a report containing GRIMOIRE's status and recent app logs. Raw game-log lines are never included.</p>
        </div>
        <span className={loading ? "diagnostics-state loading" : "diagnostics-state"}>
          {loading ? "CHECKING" : "LOCAL REPORT"}
        </span>
      </div>

      <div className="diagnostics-status-grid">
        <div>
          <small>OVERLAY</small>
          <strong className={overlay?.visible ? "ok" : "warn"}>
            {overlay?.created ? overlay.visible ? "VISIBLE" : "HIDDEN" : "NOT CREATED"}
          </strong>
        </div>
        <div>
          <small>SHORTCUT</small>
          <strong className={overlay?.shortcutRegistered ? "ok" : "warn"}>
            {overlay?.shortcut ?? "NOT REGISTERED"}
          </strong>
        </div>
        <div>
          <small>PLAYER.LOG</small>
          <strong className={recorder?.logAvailable ? "ok" : "warn"}>
            {recorder?.logAvailable ? "AVAILABLE" : "NOT FOUND"}
          </strong>
        </div>
        <div>
          <small>CURRENT RUN</small>
          <strong>{recorder?.currentMatchStatus?.toUpperCase() ?? "NONE"}</strong>
        </div>
        <div>
          <small>FOREGROUND APP</small>
          <strong className={gameProcess?.foreground ? "ok" : "warn"}>
            {!gameProcess?.supported ? "UNSUPPORTED" : gameProcess.foreground ? "THE BAZAAR" : gameProcess.running ? "OTHER APP" : "GAME CLOSED"}
          </strong>
        </div>
        <div>
          <small>GAME PLUGIN</small>
          <strong className={guidance?.ok ? "ok" : "warn"}>
            {guidance?.label ?? "CHECKING"}
          </strong>
        </div>
      </div>

      {guidance && report ? <div className="bridge-notice"><span>ⓘ</span><p>{guidance.detail} Report as of {timeText(report.app.generatedAt)}; refresh to check again.</p></div> : null}
      {adapter ? (
        <div className="diagnostics-adapter">
          <div className="diagnostics-adapter-heading">
            <strong>LIVE GAME ADAPTER</strong>
            <span>{adapter.adapter ?? "NO ADAPTER"} · {guidance?.label}</span>
          </div>
          <div className="diagnostics-adapter-meta">
            <span>Plugin: {bridge?.pluginVersion ?? "Unknown"}</span>
            <span>Last snapshot: {timeText(adapter.snapshotAt)}</span>
            {report?.bridgeHealth.lastRejection ? <span>Last rejection: {report.bridgeHealth.lastRejection.reason} · {timeText(report.bridgeHealth.lastRejection.at)}</span> : null}
            <span>Game detected: {adapter.gameDetected ? "YES" : "NO"}</span>
            <span>Phase: {adapter.phase ?? "Unknown"}</span>
            {adapter.ageMs != null ? <span>Age: {(adapter.ageMs / 1000).toFixed(1)}s</span> : null}
          </div>
          <div className="diagnostics-fields">
            {([
              ["HERO", adapter.fields.hero],
              ["DAY", adapter.fields.day],
              ["GOLD", adapter.fields.gold],
              ["HEALTH", adapter.fields.health],
              ["MAX HEALTH", adapter.fields.maxHealth],
              ["WINS", adapter.fields.wins],
              ["BOARD", adapter.fields.board],
              ["STASH", adapter.fields.stash],
              ["OFFERS", adapter.fields.shop]
            ] as const).map(([label, availability]) => (
              <span className={availability === "available" ? "available" : "unavailable"} key={label}>
                <b>{label}</b>{availability.toUpperCase()}
              </span>
            ))}
          </div>
          <div className="diagnostics-adapter-meta">
            <span>Items: board {adapter.itemCounts.board ?? "?"} · stash {adapter.itemCounts.stash ?? "?"} · offers {adapter.itemCounts.shop ?? "?"}</span>
          </div>
          {adapter.warnings.length ? (
            <ul className="diagnostics-adapter-warnings">
              {adapter.warnings.map((warning, index) => <li key={index}>{warning}</li>)}
            </ul>
          ) : null}
        </div>
      ) : null}

      <div className="diagnostics-actions">
        <button className="diagnostics-button primary" onClick={() => void toggleOverlay()} disabled={busy || !overlay?.created || (!overlay?.visible && !gameProcess?.foreground)}>
          {overlay?.visible ? "Hide overlay" : "Show overlay"}
        </button>
        <button className="diagnostics-button" onClick={() => void copyReport()} disabled={busy}>
          Copy diagnostic report
        </button>
        <button className="diagnostics-button" onClick={() => void downloadReport()} disabled={busy}>
          Save report JSON
        </button>
        <button className="diagnostics-button" onClick={() => void refresh()} disabled={busy || loading}>
          Refresh
        </button>
      </div>

      {message ? <p className="diagnostics-message" role="status">{message}</p> : null}
      {report ? (
        <>
          <div className="diagnostics-recorder">
            <div className="diagnostics-recorder-heading">
              <strong>RUN RECORDER</strong>
              <small>Player.log is parsed through an allowlist. Raw lines are not retained.</small>
            </div>
            <div className="diagnostics-counts">
              <span><b>{recorder?.startMarkersSeen ?? 0}</b> run starts</span>
              <span><b>{recorder?.endMarkersSeen ?? 0}</b> run ends</span>
              <span><b>{recorder?.heroMarkersSeen ?? 0}</b> hero events</span>
              <span><b>{recorder?.boardSnapshotsSeen ?? 0}</b> board snapshots</span>
              <span><b>{recorder?.linesSeen ?? 0}</b> lines observed</span>
            </div>
            <div className="diagnostics-recorder-detail">
              <span>Last end marker: {timeText(recorder?.lastEndMarkerAt ?? null)}</span>
              <span>Last checked: {timeText(recorder?.lastCheckedAt ?? null)}</span>
            </div>
            {recorder?.unterminatedEndMarkerPending ? (
              <p className="diagnostics-warning">A run-end marker is pending at the end of Player.log.</p>
            ) : null}
            {recorder?.error ? <p className="diagnostics-warning">{recorder.error}</p> : null}
          </div>

          <div className="diagnostics-log-header">
            <strong>RECENT GRIMOIRE LOGS</strong>
            <small>{logs.length} retained · newest first</small>
          </div>
          <div className="diagnostics-log-list">
            {latestLogs.length ? latestLogs.map((line, index) => (
              <div className={"diagnostics-log-line " + line.level} key={line.timestamp + ":" + index}>
                <time>{logTime(line.timestamp)}</time>
                <b>{line.level.toUpperCase()}</b>
                <span>{line.message}</span>
              </div>
            )) : <p className="diagnostics-no-logs">No application log entries have been captured yet.</p>}
          </div>
        </>
      ) : (
        <p className="diagnostics-no-logs">{message || "Diagnostics have not loaded yet."}</p>
      )}
    </section>
  );
}

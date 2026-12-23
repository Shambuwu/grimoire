import type { GrimoireDiagnosticsReport } from "./diagnostics";
import { LIVE_SNAPSHOT_MAX_AGE_MS } from "./game-state.ts";

export function bridgeGuidance(report: Pick<GrimoireDiagnosticsReport, "bridge" | "bridgeHealth" | "gameAdapter" | "gameProcess">): { label: string; detail: string; ok: boolean } {
  const { bridge, bridgeHealth: health, gameAdapter: adapter, gameProcess: game } = report;
  const issue = health.lastRejection?.reason;
  if (health.listener === "unavailable") return { label: "BRIDGE UNAVAILABLE", detail: "Restart GRIMOIRE. If this persists, check for another running instance and copy a diagnostic report.", ok: false };
  if (issue === "schema-mismatch" && !bridge.pluginConnected) return { label: "INCOMPATIBLE PLUGIN", detail: "The plugin reported an unsupported protocol. Install the matching bundled plugin using Game Integration, then restart The Bazaar.", ok: false };
  if (!bridge.pluginConnected) return { label: "NOT CONNECTED", detail: game.running ? "Check the bundled BepInEx plugin in Game Integration, then restart The Bazaar." : "Launch The Bazaar with the bundled game plugin installed.", ok: false };
  if (issue === "schema-mismatch") return { label: "INCOMPATIBLE PLUGIN", detail: "The connected plugin reported an unsupported protocol. Check the bundled plugin version and restart The Bazaar.", ok: false };
  const fresh = adapter.ageMs != null && adapter.ageMs >= 0 && adapter.ageMs < LIVE_SNAPSHOT_MAX_AGE_MS && adapter.snapshotAt === bridge.lastSnapshotAt;
  if (!fresh) {
    const detail = issue === "invalid-snapshot" || issue === "malformed-json" ? "The plugin sent unreadable data. Restart the game and copy a diagnostic report if it persists." : issue === "stale-snapshot" ? "Check your system clock and restart The Bazaar if data does not resume." : "Wait briefly for live data, then restart The Bazaar if snapshots do not resume.";
    return { label: adapter.snapshotAt ? "STALE SNAPSHOTS" : "NO SNAPSHOTS", detail, ok: false };
  }
  if (!adapter.gameDetected) return { label: "WAITING FOR GAME STATE", detail: "The bridge is connected, but the game runtime has not been detected.", ok: false };
  if (adapter.fields.hero === "not-observed") return { label: "NO RUN OBSERVED", detail: "Start a run; no hero or inventory is being inferred from missing data.", ok: false };
  if ([adapter.fields.hero, adapter.fields.board, adapter.fields.stash].some(field => field !== "available")) return { label: "PARTIAL LIVE DATA", detail: "Some run fields could not be read. Contextual advice is withheld; see the adapter warnings below.", ok: false };
  return { label: "FRESH SNAPSHOTS", detail: "Game data is arriving. Individual field availability is shown below.", ok: true };
}

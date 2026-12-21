import { useState } from "react";

export default function GameIntegrationPanel(): JSX.Element {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Not installed");

  async function install(): Promise<void> {
    setBusy(true);
    try {
      const result = await window.grimoire.installGamePlugin();
      setMessage(result.message);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="settings-card game-integration-card">
      <div>
        <span className="panel-kicker">LIVE GAME CONNECTION</span>
        <h3>The Bazaar game plugin</h3>
        <p>
          Install or update GRIMOIRE inside an existing BepInEx 5 installation.
          The plugin reads live run and item state from the game and sends it
          only to the local GRIMOIRE desktop bridge.
        </p>
        <p className="game-integration-requirements">
          Requires BepInEx 5.4.21 or newer. Close The Bazaar before installing,
          then restart the game.
        </p>
      </div>
      <div className="game-integration-actions">
        <button className="diagnostics-button primary" onClick={() => void install()} disabled={busy}>
          {busy ? "Selecting folder…" : "Install / update game plugin"}
        </button>
        <p className="diagnostics-message" role="status">{message}</p>
      </div>
    </section>
  );
}

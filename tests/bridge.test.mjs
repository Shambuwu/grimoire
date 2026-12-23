import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { WebSocket } from "ws";
import { LocalGameBridge } from "../src/main/bridge.ts";
import { isGameStateSnapshot, isLiveSnapshot, LIVE_SNAPSHOT_MAX_AGE_MS } from "../src/shared/game-state.ts";

const available = (value) => ({ value, availability: "available", source: "fixture" });
const unavailable = () => ({ value: null, availability: "unavailable", source: "fixture" });
const hello = { schemaVersion: 1, kind: "hello", client: "grimoire-plugin", pluginVersion: "0.2.0" };
function snapshot(sequence = 1, now = Date.now()) {
  return {
    schemaVersion: 1, kind: "snapshot", sequence, capturedAt: new Date(now).toISOString(),
    game: { detected: true, phase: available("Shopping") },
    run: { hero: available("Vanessa"), day: available(3), gold: available(0),
      health: available(20), maxHealth: available(25), wins: unavailable() },
    items: { board: available([{
      instanceId: "item1", definitionId: "card1", name: "Card 1",
      size: null, tier: null, slotIndex: null, enchantment: null, location: "board"
    }]), stash: available([]), shop: unavailable() },
    diagnostics: { adapter: "fixture", warnings: [] }
  };
}

async function send(socket, value) {
  socket.send(JSON.stringify(value));
  // The pong is received after the server processes the preceding message.
  const pong = once(socket, "pong");
  socket.ping();
  await pong;
}

async function withBridge(run) {
  const bridge = new LocalGameBridge();
  bridge.start(0);
  await once(bridge.server, "listening");
  const sockets = [];
  const connect = async () => {
    const socket = new WebSocket(`ws://127.0.0.1:${bridge.server.address().port}`);
    sockets.push(socket);
    await once(socket, "open");
    return socket;
  };
  try { await run(bridge, connect); }
  finally {
    for (const socket of sockets) {
      if (socket.readyState !== WebSocket.CLOSED) socket.terminate();
    }
    bridge.stop();
  }
}

test("snapshot contract preserves zero, empty inventory, unavailable and nullable plugin fields", () => {
  assert.equal(isGameStateSnapshot(snapshot()), true);
  const bad = snapshot();
  bad.run.gold = { value: null, availability: "available" };
  assert.equal(isGameStateSnapshot(bad), false);
  assert.equal(isGameStateSnapshot({ ...snapshot(), items: {} }), false);
  assert.equal(isGameStateSnapshot({ ...snapshot(), diagnostics: { adapter: "fixture", warnings: [1] } }), false);
  assert.equal(isGameStateSnapshot({ ...snapshot(), capturedAt: "invalid" }), false);
  assert.equal(isGameStateSnapshot({ ...snapshot(), sequence: 0.5 }), false);
});

test("bridge requires a hello, rejects malformed or stale messages and preserves last valid data", async () => {
  await withBridge(async (bridge, connect) => {
    const socket = await connect();
    const seen = [];
    bridge.subscribe((value) => seen.push(value.sequence));
    await send(socket, snapshot());
    assert.equal(bridge.getLatest(), null);
    await send(socket, hello);
    await send(socket, { ...snapshot(), items: {} });
    await send(socket, snapshot(10, Date.now() - LIVE_SNAPSHOT_MAX_AGE_MS - 100));
    assert.deepEqual(seen, []);
    const good = snapshot(1);
    await send(socket, good);
    await send(socket, snapshot(1));
    await send(socket, snapshot(0));
    await send(socket, snapshot(2, Date.now() + 30000));
    assert.deepEqual(seen, [1]);
    assert.deepEqual(bridge.getLatest(), good);
    await send(socket, snapshot(2));
    assert.deepEqual(seen, [1, 2]);
  });
});

test("reconnect clears old session data and allows a new sequence", async () => {
  await withBridge(async (bridge, connect) => {
    const first = await connect();
    await send(first, hello);
    const old = snapshot(99);
    await send(first, old);
    assert.equal(isLiveSnapshot(old, bridge.getStatus()), true);
    const second = await connect();
    await send(second, hello);
    assert.equal(bridge.getLatest(), null);
    assert.equal(bridge.getStatus().lastSnapshotAt, null);
    assert.equal(isLiveSnapshot(old, bridge.getStatus()), false);
    await send(second, snapshot(1));
    assert.equal(bridge.getLatest().sequence, 1);
    const closed = once(second, "close");
    const status = new Promise((resolve) => {
      bridge.subscribeStatus((value) => { if (!value.pluginConnected) resolve(value); });
    });
    second.close();
    await closed;
    await status;
    assert.equal(bridge.getLatest(), null);
    assert.equal(bridge.getStatus().pluginConnected, false);
  });
});

test("live status expires exactly at the freshness cutoff, including connected but silent plugins", () => {
  const now = Date.now();
  const packet = snapshot(1, now);
  const status = { pluginConnected: true, pluginVersion: "fixture", connectedAt: packet.capturedAt,
    lastSnapshotAt: packet.capturedAt };
  assert.equal(isLiveSnapshot(packet, status, now + LIVE_SNAPSHOT_MAX_AGE_MS - 1), true);
  assert.equal(isLiveSnapshot(packet, status, now + LIVE_SNAPSHOT_MAX_AGE_MS), false);
  assert.equal(isLiveSnapshot(packet, { ...status, lastSnapshotAt: null }, now), false);
  assert.equal(isLiveSnapshot(packet, { ...status, pluginConnected: false }, now), false);
  assert.equal(isLiveSnapshot(packet, status, now - 1), false);
});

test("late advisor results cannot render against a newer or disconnected run context", async () => {
  const { recommendationsMatchQuery, recommendationsForQuery } = await import("../src/shared/recommendations.ts");
  const board = ["00000000-0000-0000-0000-000000000001"];
  const shop = ["00000000-0000-0000-0000-000000000002"];
  const state = { hero: "Vanessa", boardCardIds: board, stashCardIds: [], shopCardIds: shop,
    shopPicks: [{ cardId: shop[0] }], synergies: [{ cardId: shop[0] }], topCards: [{ cardId: shop[0] }] };
  assert.equal(recommendationsMatchQuery(state, "vanessa", board, [], shop), true);
  assert.equal(recommendationsMatchQuery(state, "Vanessa", board, [], []), false);
  assert.equal(recommendationsMatchQuery(state, "Dooley", board, [], shop), false);
  assert.equal(recommendationsMatchQuery(state, "Vanessa", [], [], shop), false);
  assert.equal(recommendationsForQuery(state, "Vanessa", board, [], shop), state);
  const pending = recommendationsForQuery(state, "Vanessa", board, [], []);
  assert.deepEqual(pending.shopCardIds, []);
  assert.deepEqual(pending.shopPicks, []);
  assert.deepEqual(pending.synergies, []);
  assert.equal(pending.loading, true);
});

test("diagnostic health distinguishes incompatible hello, invalid data and recovery", async () => {
  await withBridge(async (bridge, connect) => {
    const socket = await connect();
    await send(socket, {...hello, schemaVersion: 999});
    assert.equal(bridge.getHealth().lastRejection?.reason, "schema-mismatch");
    assert.equal(bridge.getStatus().pluginConnected, false);
    await send(socket, hello);
    assert.equal(bridge.getHealth().lastRejection, null);
    await send(socket, {...snapshot(), items: {}});
    assert.equal(bridge.getHealth().lastRejection?.reason, "invalid-snapshot");
    await send(socket, snapshot(1, Date.now() - 10000));
    assert.equal(bridge.getHealth().lastRejection?.reason, "stale-snapshot");
    await send(socket, snapshot(1));
    assert.equal(bridge.getHealth().lastRejection, null);
    await send(socket, snapshot(1));
    assert.equal(bridge.getHealth().lastRejection?.reason, "out-of-order");
    const stranger = await connect();
    await send(stranger, {...hello, schemaVersion: 999});
    assert.equal(bridge.getHealth().lastRejection?.reason, "out-of-order");
    await send(socket, snapshot(2));
    assert.equal(bridge.getHealth().lastRejection, null);
  });
});

test("diagnostic guidance distinguishes missing plugin, schema mismatch, stale time and partial run data", async () => {
  const { bridgeGuidance } = await import("../src/shared/bridge-guidance.ts");
  const report = {
    bridge: { pluginConnected: false, lastSnapshotAt: null },
    bridgeHealth: { listener: "listening", lastRejection: null },
    gameProcess: { running: true },
    gameAdapter: { snapshotAt: null, ageMs: null, gameDetected: true,
      fields: { hero: "available", board: "available", stash: "available" } }
  };
  assert.equal(bridgeGuidance(report).label, "NOT CONNECTED");
  report.bridgeHealth.lastRejection = { reason: "schema-mismatch", at: new Date().toISOString() };
  assert.equal(bridgeGuidance(report).label, "INCOMPATIBLE PLUGIN");
  report.bridgeHealth.lastRejection = null;
  report.bridge.pluginConnected = true;
  assert.equal(bridgeGuidance(report).label, "NO SNAPSHOTS");
  report.bridge.lastSnapshotAt = report.gameAdapter.snapshotAt = new Date().toISOString();
  report.gameAdapter.ageMs = -1;
  assert.equal(bridgeGuidance(report).label, "STALE SNAPSHOTS");
  report.gameAdapter.ageMs = LIVE_SNAPSHOT_MAX_AGE_MS;
  assert.equal(bridgeGuidance(report).label, "STALE SNAPSHOTS");
  report.gameAdapter.ageMs = 100;
  report.gameAdapter.gameDetected = false;
  assert.equal(bridgeGuidance(report).label, "WAITING FOR GAME STATE");
  report.gameAdapter.gameDetected = true;
  report.gameAdapter.fields.stash = "unavailable";
  assert.equal(bridgeGuidance(report).label, "PARTIAL LIVE DATA");
  report.gameAdapter.fields.stash = "not-observed";
  assert.equal(bridgeGuidance(report).label, "PARTIAL LIVE DATA");
  report.gameAdapter.fields.stash = "available";
  report.gameAdapter.fields.hero = "not-observed";
  assert.equal(bridgeGuidance(report).label, "NO RUN OBSERVED");
  report.gameAdapter.fields.hero = "available";
  assert.equal(bridgeGuidance(report).ok, true);
  report.bridgeHealth.listener = "unavailable";
  assert.equal(bridgeGuidance(report).label, "BRIDGE UNAVAILABLE");
});

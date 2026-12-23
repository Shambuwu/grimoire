import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, writeFile, appendFile, rename, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MatchHistoryService } from "../src/main/match-history.ts";

const START = "[StartRunAppState] Run initialization finalized.";
const END = "Starting card reveal sequence";
const ID = "01234567-89ab-cdef-0123-456789abcdef";
const BUY = `Card Purchased: InstanceId: itm_test - TemplateId ${ID}`;
const BOARD = "[GameSimHandler] Cards Spawned: [itm_test [Player] [Hand] [Socket_1] [Small] [itm_enemy [Opponent] [Hand] [Socket_0] [Large]";
const HERO = "Changing EHero to Vanessa";

async function fixture(run) {
  const dir = await mkdtemp(join(tmpdir(), "grimoire-history-"));
  const path = join(dir, "Player.log");
  const old = process.env.GRIMOIRE_BAZAAR_LOG_PATH;
  process.env.GRIMOIRE_BAZAAR_LOG_PATH = path;
  const services = [];
  const newService = () => {
    const service = new MatchHistoryService(dir);
    services.push(service);
    return service;
  };
  try { await run({ dir, path, newService }); }
  finally {
    services.forEach((s) => s.stop());
    if (old === undefined) delete process.env.GRIMOIRE_BAZAAR_LOG_PATH;
    else process.env.GRIMOIRE_BAZAAR_LOG_PATH = old;
    await rm(dir, { recursive: true, force: true });
  }
}

test("tail-only attach, split markers, allowlisted board data and unterminated run end", async () => {
  await fixture(async ({ dir, path, newService }) => {
    await writeFile(path, START + "\n" + END + "\n");
    const s = newService();
    assert.equal((await s.refresh()).matches.length, 0);
    assert.equal((await s.getState()).currentMatch, null);

    await appendFile(path, HERO + "\n" + START.slice(0, 20));
    assert.equal((await s.refresh()).currentMatch, null);
    await appendFile(path, START.slice(20) + "\n" + BUY + "\n" + BOARD + "\n");
    let state = await s.refresh();
    assert.equal(state.currentMatch.hero, "Vanessa");
    assert.equal(state.currentMatch.observedFrom, "start");
    assert.deepEqual(state.currentMatch.lastObservedBoard.map((x) => [x.instanceId, x.templateId]), [["itm_test", ID]]);
    await appendFile(path, "UNRELATED_TOKEN=synthetic-secret-never-store\n" + END);
    state = await s.refresh();
    assert.equal(state.currentMatch, null);
    assert.equal(state.matches.length, 1);
    assert.equal(state.matches[0].status, "finished");
    assert.equal(state.matches[0].finishSource, "log-marker");
    const json = await readFile(join(dir, "matches", state.matches[0].id + ".json"), "utf8");
    assert.ok(!json.includes("synthetic-secret-never-store"));
    await appendFile(path, "\n" + END + "\n");
    assert.equal((await s.refresh()).matches.length, 1);
  });
});

test("new start interrupts unfinished run; partial attach is not backdated", async () => {
  await fixture(async ({ path, newService }) => {
    await writeFile(path, "");
    const s = newService();
    await s.refresh();
    await appendFile(path, BUY + "\n" + BOARD + "\n");
    let state = await s.refresh();
    assert.equal(state.currentMatch.observedFrom, "mid-match");
    assert.equal(state.currentMatch.startedAt, null);
    const previous = state.currentMatch.id;
    await appendFile(path, START + "\n");
    state = await s.refresh();
    assert.equal(state.matches[0].id, previous);
    assert.equal(state.matches[0].status, "interrupted");
    assert.notEqual(state.currentMatch.id, previous);
  });
});

test("same or larger replacement log is read from the beginning", async () => {
  await fixture(async ({ path, newService }) => {
    await writeFile(path, "x".repeat(90) + "\n");
    const s = newService();
    await s.refresh();
    await rename(path, path + ".old");
    await writeFile(path, HERO + "\n" + START + "\n" + "padding".repeat(30) + "\n");
    const state = await s.refresh();
    assert.equal(state.currentMatch?.observedFrom, "start");
    assert.equal(state.currentMatch?.hero, "Vanessa");
  });
});

test("truncated log is read anew and persisted in-progress run can be restored", async () => {
  await fixture(async ({ path, newService }) => {
    await writeFile(path, "x".repeat(500) + "\n");
    const s = newService();
    await s.refresh();
    await writeFile(path, HERO + "\n" + START + "\n");
    const first = await s.refresh();
    assert.equal(first.currentMatch?.hero, "Vanessa");
    const id = first.currentMatch.id;
    s.stop();
    const restarted = newService();
    assert.equal((await restarted.refresh()).currentMatch?.id, id);
    await appendFile(path, END + "\n");
    const finished = await restarted.refresh();
    assert.equal(finished.currentMatch, null);
    assert.equal(finished.matches[0].id, id);
    assert.equal(finished.matches[0].status, "finished");
  });
});

test("missing log during rotation recovers without joining stale partial bytes", async () => {
  await fixture(async ({ path, newService }) => {
    await writeFile(path, "");
    const s = newService();
    await s.refresh();
    await appendFile(path, START.slice(0, 20));
    assert.equal((await s.refresh()).currentMatch, null);
    await rename(path, path + ".old");
    assert.equal((await s.refresh()).logAvailable, false);
    await writeFile(path, HERO + "\n" + START + "\n" + "padding".repeat(10) + "\n");
    const state = await s.refresh();
    assert.equal(state.logAvailable, true);
    assert.equal(state.currentMatch?.observedFrom, "start");
    assert.equal(state.currentMatch?.hero, "Vanessa");
    assert.equal(s.getDiagnostics().startMarkersSeen, 1);
    assert.equal((await s.refresh()).currentMatch?.id, state.currentMatch.id);
  });
});

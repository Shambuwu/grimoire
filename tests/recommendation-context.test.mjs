import assert from "node:assert/strict";
import { test } from "node:test";
import { recommendationContext } from "../src/shared/recommendation-context.ts";
const available = value => ({ availability: "available", value });
const missing = availability => ({ availability, value: null });
const card = (definitionId, location) => ({ instanceId: `${location}-1`, name: "Fixture", definitionId, location });
const history = { matches: [], currentMatch: { status: "in-progress", hero: "Dooley", lastObservedBoard: [{ zone: "hand", templateId: "old" }] }, logAvailable: true, error: null };
const live = (board, stash, shop, hero = available("Vanessa")) => ({ run: {hero}, items: {board, stash, shop} });

test("confirmed empty remains available; unavailable inventory is not an empty build", () => {
  const empty = recommendationContext(live(available([]), available([]), available([])), history, true);
  assert.equal(empty.board, "available");
  assert.equal(empty.contextual, true);
  const unknown = recommendationContext(live(missing("unavailable"), available([card("stash", "stash")]), available([card("offer", "shop")])), history, true);
  assert.equal(unknown.board, "unavailable");
  assert.equal(unknown.contextual, false);
  assert.deepEqual(unknown.boardIds, []);
  assert.deepEqual(unknown.stashIds, []);
  assert.deepEqual(unknown.shopIds, []);
});
test("an unreadable definition ID invalidates a purportedly available inventory for advice", () => {
  const result = recommendationContext(live(available([card(undefined, "board")]), available([]), available([])), history, true);
  assert.equal(result.board, "unavailable");
  assert.equal(result.contextual, false);
});
test("fresh no-run data must not borrow a previous log hero or board", () => {
  const result = recommendationContext(live(missing("not-observed"), missing("not-observed"), missing("not-observed"), missing("not-observed")), history, true);
  assert.equal(result.hero, null);
  assert.equal(result.board, "not-observed");
  assert.deepEqual(result.boardIds, []);
});
test("Player.log can provide only last-observed partial context and never shop offers", () => {
  const result = recommendationContext(null, history, true);
  assert.equal(result.source, "player-log");
  assert.equal(result.board, "log-partial");
  assert.equal(result.stash, "log-partial");
  assert.equal(result.shop, "unavailable");
  assert.deepEqual(result.boardIds, ["old"]);
  assert.deepEqual(result.shopIds, []);
});
test("closed game, failed log or ended run cannot supply fallback advice", () => {
  for (const [h, running] of [[history, false], [{...history, logAvailable: false}, true], [{...history, error: "read failed"}, true], [{...history, currentMatch: {...history.currentMatch, status: "finished"}}, true]]) {
    const result = recommendationContext(null, h, running);
    assert.equal(result.source, "none");
    assert.equal(result.hero, null);
    assert.deepEqual(result.boardIds, []);
  }
});
test("shop unavailability does not invalidate a fully read live build; valid offers retain identity", () => {
  const board = available([card("board", "board")]);
  const stash = available([card("stash", "stash")]);
  const missingShop = recommendationContext(live(board, stash, missing("unavailable")), history, true);
  assert.equal(missingShop.contextual, true);
  assert.deepEqual(missingShop.boardIds, ["board"]);
  assert.deepEqual(missingShop.stashIds, ["stash"]);
  assert.deepEqual(missingShop.shopIds, []);
  const offers = recommendationContext(live(board, stash, available([card("offer", "shop")])), history, true);
  assert.equal(offers.shop, "available");
  assert.deepEqual(offers.shopIds, ["offer"]);
});

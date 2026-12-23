import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BazaarRecommendationService } from "../src/main/recommendations.ts";

const card = (i) => `00000000-0000-0000-0000-${String(i).padStart(12, "0")}`;
const build = (cardIds, tenWinRuns) => ({
  cardIds,
  stats: { completedRuns: 100, tenWinRuns, tenWinRateBps: tenWinRuns * 100, score: 100 }
});

async function withCorpus(builds, run) {
  const dir = await mkdtemp(join(tmpdir(), "grimoire-recommendations-"));
  try {
    await mkdir(join(dir, "recommendations"));
    await writeFile(join(dir, "recommendations", "builds.json"), JSON.stringify({
      schemaVersion: 1,
      cachedAt: Date.now(),
      corpus: {
        generatedAt: new Date().toISOString(),
        windowStart: "2026-01-01",
        windowEnd: "2026-01-02",
        heroes: { Vanessa: { builds } },
        buildCount: builds.length
      }
    }));
    await run(new BazaarRecommendationService(dir));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("a shop offer outside the global top eight still receives a rating", async () => {
  const ids = Array.from({ length: 10 }, (_, i) => card(i + 1));
  await withCorpus(ids.map((id, i) => build([id], 50 - i)), async (service) => {
    const result = await service.getRecommendations("Vanessa", [], [], [ids[9]]);
    assert.equal(result.topCards.length, 8);
    assert.ok(!result.topCards.some((entry) => entry.cardId === ids[9]));
    assert.deepEqual(result.shopPicks.map((entry) => entry.cardId), [ids[9]]);
    assert.equal(result.shopPicks[0].supportingTenWinRuns, 41);
    assert.equal(result.shopPicks[0].score, 100);
  });
});

test("a shop offer outside the top eight synergies retains its build evidence", async () => {
  const owned = card(1);
  const candidates = Array.from({ length: 10 }, (_, i) => card(i + 2));
  await withCorpus(candidates.map((id, i) => build([owned, id], 50 - i)), async (service) => {
    const result = await service.getRecommendations("Vanessa", [owned], [], [candidates[9], candidates[8], card(99), owned]);
    assert.equal(result.synergies.length, 8);
    assert.deepEqual(result.shopPicks.map((entry) => entry.cardId), [candidates[8], candidates[9]]);
    assert.deepEqual(result.shopPicks[0].contributions.map((entry) => entry.cardId), [owned]);
    assert.ok(result.shopPicks[0].score >= result.shopPicks[1].score);
  });
});

test("shop list remains capped at eight without changing the general recommendation list", async () => {
  const ids = Array.from({ length: 10 }, (_, i) => card(i + 1));
  await withCorpus(ids.map((id, i) => build([id], 50 - i)), async (service) => {
    const result = await service.getRecommendations("Vanessa", [], [], ids);
    assert.deepEqual(result.shopPicks.map((entry) => entry.cardId), ids.slice(0, 8));
    assert.deepEqual(result.topCards.map((entry) => entry.cardId), ids.slice(0, 8));
  });
});

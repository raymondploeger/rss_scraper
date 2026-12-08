import assert from "node:assert/strict";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import axios from "../backend/node_modules/axios/index.js";
import { runFeedSync } from "../backend/src/services/rssService.js";

const feed = { id: "feed-1", name: "Synthetic feed", rssUrl: "https://fixtures.invalid/feed", sourceType: "rss", topic: "General", isActive: true };
const item = { title: "Synthetic article", link: "https://fixtures.invalid/article", isoDate: "2024-01-01T00:00:00.000Z", contentSnippet: "Synthetic snippet" };
const realIo = { axiosAdapter: 0, httpRequest: 0, httpsRequest: 0, netConnect: 0, fetch: 0 };
const forbidden = (boundary) => () => { realIo[boundary] += 1; throw new Error(`real I/O attempted through ${boundary}`); };
const original = { axiosAdapter: axios.defaults.adapter, httpRequest: http.request, httpsRequest: https.request, netConnect: net.connect, fetch: globalThis.fetch };
axios.defaults.adapter = forbidden("axiosAdapter"); http.request = forbidden("httpRequest"); https.request = forbidden("httpsRequest"); net.connect = forbidden("netConnect"); globalThis.fetch = forbidden("fetch");
const assertNoRealIo = (label) => assert.deepEqual(realIo, { axiosAdapter: 0, httpRequest: 0, httpsRequest: 0, netConnect: 0, fetch: 0 }, `${label} must use injected I/O only`);

function fakeIo({ items = [], ingest, fetchError, sourceVersions = [feed, feed, feed], matchWishlistSignals } = {}) {
  const calls = { updates: [], broadcasts: [], logs: [], ingested: 0, fetches: 0, dbFallbackAttempts: 0 };
  let sourceReads = 0;
  const current = () => ({ ...(sourceVersions[Math.min(sourceReads++, sourceVersions.length - 1)] || feed) });
  const noDatabaseFallback = (name) => async () => { calls.dbFallbackAttempts += 1; throw new Error(`unexpected database boundary: ${name}`); };
  return {
    calls,
    dependencies: {
      getFeedById: async () => current(),
      updateFeed: async (_id, update) => { calls.updates.push(update); return { ...feed, ...update }; },
      fetchAndParseRss: async () => { calls.fetches += 1; if (fetchError) throw fetchError; return { items }; },
      extractWebsiteItems: noDatabaseFallback("website extraction"),
      deleteArticlesByFeedId: noDatabaseFallback("delete articles"),
      ingestNormalizedArticle: async (...args) => { calls.ingested += 1; return ingest ? ingest(...args) : { accepted: true, normalized: args[1], result: { created: false, article: args[1] } }; },
      matchAndStoreArticleWishlistSignals: matchWishlistSignals || (async () => []),
      createPollLog: async (entry) => { calls.logs.push(entry); },
      broadcast: (...event) => { calls.broadcasts.push(event); },
      queueThumbnailEnrichment: () => {},
      now: () => new Date("2024-03-01T00:00:00.000Z"),
    },
  };
}
const assertScenarioBoundaries = (scenario, label) => { assert.equal(scenario.calls.dbFallbackAttempts, 0, `${label} must not reach a default database boundary`); assertNoRealIo(label); };

try {
  let scenario = fakeIo({ items: [] });
  let result = await runFeedSync(feed, scenario.dependencies);
  assert.deepEqual(result, { feedId: "feed-1", newArticles: 0 }); assert.equal(scenario.calls.updates.at(-1).lastStatus, "success"); assert.equal(scenario.calls.logs.length, 0); assertScenarioBoundaries(scenario, "empty success");

  scenario = fakeIo({ items: [item], ingest: async (_feed, normalized) => ({ accepted: false, normalized, reason: "policy-rejected" }) });
  result = await runFeedSync(feed, scenario.dependencies);
  assert.equal(result.newArticles, 0); assert.equal(scenario.calls.updates.at(-1).lastStatus, "success"); assert.equal(scenario.calls.logs.length, 0); assertScenarioBoundaries(scenario, "legitimate policy rejection");

  scenario = fakeIo({ items: [item, { ...item, link: "https://fixtures.invalid/known-two" }] });
  result = await runFeedSync(feed, scenario.dependencies);
  assert.equal(result.newArticles, 0); assert.equal(scenario.calls.ingested, 2); assert.equal(scenario.calls.updates.at(-1).lastStatus, "success"); assert.equal(scenario.calls.updates.at(-1).lastInsertedCount, 0); assert.equal(scenario.calls.logs.length, 0); assertScenarioBoundaries(scenario, "already-known articles remain successful zero inserts");

  scenario = fakeIo({ fetchError: new Error("upstream unavailable") });
  result = await runFeedSync(feed, scenario.dependencies);
  assert.equal(result.newArticles, 0); assert.equal(result.error, "upstream unavailable"); assert.equal(scenario.calls.updates.at(-1).lastStatus, "error"); assertScenarioBoundaries(scenario, "upstream failure");

  const changedDuringFetch = { ...feed, rssUrl: "https://fixtures.invalid/changed-during-fetch" };
  scenario = fakeIo({ items: [item], sourceVersions: [feed, changedDuringFetch, changedDuringFetch] });
  result = await runFeedSync(feed, scenario.dependencies);
  assert.deepEqual(result, { feedId: "feed-1", newArticles: 0, skipped: "source-config-changed" }); assert.equal(scenario.calls.ingested, 0); assertScenarioBoundaries(scenario, "source changed during fetch");

  const changedBeforeApply = { ...feed, rssUrl: "https://fixtures.invalid/changed-before-apply" };
  scenario = fakeIo({ items: [item], sourceVersions: [feed, feed, changedBeforeApply] });
  result = await runFeedSync(feed, scenario.dependencies);
  assert.deepEqual(result, { feedId: "feed-1", newArticles: 0, skipped: "source-config-changed" }); assert.equal(scenario.calls.ingested, 0); assertScenarioBoundaries(scenario, "source changed before apply");

  const notafiliaFeed = { ...feed, name: "Notafilia", rssUrl: "https://news.notafilia.pl/feed/" };
  scenario = fakeIo({ items: [], sourceVersions: [notafiliaFeed] });
  result = await runFeedSync(notafiliaFeed, scenario.dependencies);
  assert.equal(result.error, "Notafilia returned 0 RSS items. The old FeedBurner URL is obsolete; use https://news.notafilia.pl/feed/."); assert.equal(scenario.calls.updates.at(-1).lastStatus, "error"); assertScenarioBoundaries(scenario, "Notafilia zero RSS items");

  scenario = fakeIo({ items: [item, { ...item, link: "https://fixtures.invalid/throws" }], ingest: async (_feed, normalized) => { if (normalized.link.endsWith("throws")) throw new Error("synthetic item failure with article content that must not enter summary"); return { accepted: true, normalized, result: { created: true, article: normalized } }; } });
  result = await runFeedSync(feed, scenario.dependencies);
  assert.equal(result.newArticles, 1); assert.equal(result.error, "Item processing failed for 1 item"); assert.equal(scenario.calls.updates.at(-1).lastStatus, "error"); assert.equal(scenario.calls.logs.at(-1).newArticles, 1); assertScenarioBoundaries(scenario, "partial item failure");

  scenario = fakeIo({ items: [item, { ...item, link: "https://fixtures.invalid/throws-two" }], ingest: async () => { throw new Error("synthetic item failure"); } });
  result = await runFeedSync(feed, scenario.dependencies);
  assert.equal(result.newArticles, 0); assert.equal(result.error, "Item processing failed for 2 items"); assert.equal(scenario.calls.updates.at(-1).lastStatus, "error"); assertScenarioBoundaries(scenario, "all items fail");

  scenario = fakeIo({ items: [item], ingest: async (_feed, normalized) => ({ accepted: true, normalized, result: { created: true, article: normalized } }), matchWishlistSignals: async () => { throw new Error("optional wishlist failure after persistence"); } });
  result = await runFeedSync(feed, scenario.dependencies);
  assert.equal(result.newArticles, 1, "a persisted created article must be counted even when optional downstream matching fails"); assert.equal(result.error, "Item processing failed for 1 item"); assert.equal(scenario.calls.updates.at(-1).lastInsertedCount, 1); assert.equal(scenario.calls.logs.at(-1).newArticles, 1); assertScenarioBoundaries(scenario, "persisted article downstream failure");
  process.stdout.write("feed sync outcomes: PASS\n");
} finally {
  axios.defaults.adapter = original.axiosAdapter; http.request = original.httpRequest; https.request = original.httpsRequest; net.connect = original.netConnect; globalThis.fetch = original.fetch;
}

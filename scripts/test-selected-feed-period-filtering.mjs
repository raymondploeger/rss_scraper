import assert from "node:assert/strict";
import fs from "node:fs";
import {
  applyUnprofiledSelectedFeedPeriod,
  getUnprofiledSelectedFeedPeriod,
  getUnprofiledSelectedFeedPeriodCacheKeyPart,
  isArticleInUnprofiledSelectedFeedPeriod,
  runSelectedFeedFullPoolRequest,
  handleSelectedFeedFullPoolRequestFailure,
  shouldStartSelectedFeedFullPoolRequest,
  shouldApplySelectedFeedPeriodResponse,
} from "../frontend/public/selected-feed-period.js";
import { getSearchRetrievalStrategy } from "../frontend/public/search-retrieval-pagination.js";

const now = new Date("2026-11-30T12:00:00.000Z");
const last30 = getUnprofiledSelectedFeedPeriod({ periodScope: "30", now });
const last7 = getUnprofiledSelectedFeedPeriod({ periodScope: "7", now });

assert.deepEqual(last30, { from: "2026-10-31" });
assert.deepEqual(last7, { from: "2026-11-23" });
assert.equal(
  isArticleInUnprofiledSelectedFeedPeriod({ pubDate: "2026-09-29T12:00:00.000Z" }, { periodScope: "30", now }),
  false,
  "Canadian Bank Note News records from September must not appear in a Nov 30 last-30-days selected-source view."
);
assert.equal(
  isArticleInUnprofiledSelectedFeedPeriod({ pubDate: "2026-11-25T12:00:00.000Z" }, { periodScope: "30", now }),
  true,
  "An in-range selected-source record must remain visible."
);
assert.equal(
  isArticleInUnprofiledSelectedFeedPeriod({ pubDate: "2026-10-31T12:00:00.000Z" }, { periodScope: "30", now }),
  true,
  "The inclusive period boundary must be retained."
);
assert.equal(
  isArticleInUnprofiledSelectedFeedPeriod({ pubDate: "2026-11-20T12:00:00.000Z" }, { periodScope: "7", now }),
  false,
  "Seven days must not reuse the broader 30-day candidate range."
);

const thirtyRequest = applyUnprofiledSelectedFeedPeriod(new URLSearchParams({ feedId: "cbn" }), { periodScope: "30", now });
const sevenRequest = applyUnprofiledSelectedFeedPeriod(new URLSearchParams({ feedId: "cbn" }), { periodScope: "7", now });
assert.equal(thirtyRequest.get("from"), "2026-10-31");
assert.equal(sevenRequest.get("from"), "2026-11-23");
assert.notEqual(
  getUnprofiledSelectedFeedPeriodCacheKeyPart({ periodScope: "30", now }),
  getUnprofiledSelectedFeedPeriodCacheKeyPart({ periodScope: "7", now }),
  "A period switch must produce a distinct full-pool cache identity and request."
);
assert.equal(shouldApplySelectedFeedPeriodResponse({ requestId: 2, activeRequestId: 2 }), true);
assert.equal(
  shouldApplySelectedFeedPeriodResponse({ requestId: 1, activeRequestId: 2 }),
  false,
  "A response from the previous period request must not replace the current selected-feed results."
);

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((nextResolve, nextReject) => {
    resolve = nextResolve;
    reject = nextReject;
  });
  return { promise, resolve, reject };
}

// Exercise the same async request ownership callbacks used by renderArticles.
const thirtyDayRequest = deferred();
const sevenDayRequest = deferred();
let activeRequestId = 1;
let resultsCount = "Loading articles...";
const applyFailure = (error) => {
  resultsCount = error?.message || "Failed to load selected feed articles.";
};
const staleThirtyDay = runSelectedFeedFullPoolRequest({
  loadingKeys: new Set(),
  queryKey: "cbn|from:2026-10-31",
  requestId: 1,
  load: () => thirtyDayRequest.promise,
});
activeRequestId = 2;
const currentSevenDay = runSelectedFeedFullPoolRequest({
  loadingKeys: new Set(),
  queryKey: "cbn|from:2026-11-23",
  load: () => sevenDayRequest.promise,
});
sevenDayRequest.resolve({ totalCount: 2 });
await currentSevenDay;
resultsCount = "2 articles";
const staleError = new Error("30-day request failed");
thirtyDayRequest.reject(staleError);
await assert.rejects(staleThirtyDay, (error) => {
  assert.equal(error.selectedFeedFullPoolRequestId, 1, "The rejection retains the request that owns it.");
  return true;
});
assert.equal(
  handleSelectedFeedFullPoolRequestFailure({
    requestId: staleError.selectedFeedFullPoolRequestId,
    activeRequestId,
    error: new Error("30-day request failed"),
    onCurrentRequestError: applyFailure,
  }),
  false
);
assert.equal(resultsCount, "2 articles", "A stale rejection must not overwrite newer selected-feed results.");
const currentFailure = deferred();
const currentFailureRun = runSelectedFeedFullPoolRequest({
  loadingKeys: new Set(),
  queryKey: "cbn|from:2026-11-23",
  requestId: 2,
  load: () => currentFailure.promise,
});
const currentError = new Error("7-day request failed");
currentFailure.reject(currentError);
await assert.rejects(currentFailureRun, /7-day request failed/);
assert.equal(
  handleSelectedFeedFullPoolRequestFailure({
    requestId: currentError.selectedFeedFullPoolRequestId,
    activeRequestId,
    error: currentError,
    onCurrentRequestError: applyFailure,
  }),
  true
);
assert.equal(resultsCount, "7-day request failed", "The current request failure must remain visible.");

const firstThirtyDay = deferred();
const firstLoadingKeys = new Set();
const firstThirtyDayRun = runSelectedFeedFullPoolRequest({
  loadingKeys: firstLoadingKeys,
  queryKey: "cbn|from:2026-10-31",
  load: () => firstThirtyDay.promise,
});
const sevenLoadingKeys = new Set();
const sevenDayRun = runSelectedFeedFullPoolRequest({
  loadingKeys: sevenLoadingKeys,
  queryKey: "cbn|from:2026-11-23",
  load: async () => ({ totalCount: 1 }),
});
await sevenDayRun;
const currentThirtyLoadingKeys = new Set();
const currentThirtyDay = deferred();
const currentThirtyDayRun = runSelectedFeedFullPoolRequest({
  loadingKeys: currentThirtyLoadingKeys,
  queryKey: "cbn|from:2026-10-31",
  load: () => currentThirtyDay.promise,
});
assert.equal(currentThirtyLoadingKeys.has("cbn|from:2026-10-31"), true);
firstThirtyDay.resolve({ totalCount: 1 });
await firstThirtyDayRun;
assert.equal(
  currentThirtyLoadingKeys.has("cbn|from:2026-10-31"),
  true,
  "Settling the first 30-day request must not clear the newer 30-day loading registration."
);
assert.equal(
  shouldStartSelectedFeedFullPoolRequest({
    loadingKeys: currentThirtyLoadingKeys,
    queryKey: "cbn|from:2026-10-31",
  }),
  false,
  "The next render must not start a redundant request while the current 30-day request is still loading."
);
currentThirtyDay.resolve({ totalCount: 1 });
await currentThirtyDayRun;
assert.equal(currentThirtyLoadingKeys.has("cbn|from:2026-10-31"), false, "The current request must clean up its own loading registration.");
assert.equal(
  shouldStartSelectedFeedFullPoolRequest({
    loadingKeys: currentThirtyLoadingKeys,
    queryKey: "cbn|from:2026-10-31",
  }),
  true,
  "Once its own request settles, the 30-day range may load again."
);

const explicitDate = applyUnprofiledSelectedFeedPeriod(new URLSearchParams({ feedId: "cbn", date: "2026-09-29" }), {
  periodScope: "30",
  explicitDate: "2026-09-29",
  now,
});
assert.equal(explicitDate.has("from"), false, "An explicit date must take precedence over generic period scope.");
assert.equal(getUnprofiledSelectedFeedPeriod({ hasProfile: true, periodScope: "30", now }), null, "Profile history behavior must stay separate.");
assert.equal(getUnprofiledSelectedFeedPeriod({ explicitDate: "2026-09-29", periodScope: "30", now }), null);

assert.equal(
  getSearchRetrievalStrategy({ explicitSearch: "banknotes", selectedFeed: true }).mode,
  "progressive",
  "Selected-feed explicit search retrieval remains progressive."
);

const appSource = fs.readFileSync(new URL("../frontend/public/app.js", import.meta.url), "utf8");
assert.match(appSource, /cancelPendingSelectedFeedFullPoolRequest\(\);[\s\S]*?state\.filters\.periodScope = normalizedScope/, "Period changes must invalidate a pending selected-feed full-pool response before rendering the new range.");
assert.match(appSource, /function getSelectedFeedFullPoolKey[\s\S]*?getUnprofiledSelectedFeedPeriodCacheKeyPart/, "Selected-feed full-pool cache identity must include the active period range.");
assert.match(appSource, /function getSelectedFeedFullPoolQueryParams[\s\S]*?applyUnprofiledSelectedFeedPeriod/, "Selected-feed full-pool requests must carry the active period range.");
assert.match(appSource, /isArticleInUnprofiledSelectedFeedPeriod\(article/, "The final selected-feed display filter must enforce the period even after retrieval.");

process.stdout.write("selected-feed period filtering: passed\n");

import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {
  exitArchiveForSourceSelection,
  shouldShowArticlePeriodControl,
} from "../frontend/public/archive-source-transition.js";
import { shouldApplyArchiveResponse } from "../frontend/public/archive-mode.js";
import { isArticleInUnprofiledSelectedFeedPeriod } from "../frontend/public/selected-feed-period.js";

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((nextResolve, nextReject) => {
    resolve = nextResolve;
    reject = nextReject;
  });
  return { promise, resolve, reject };
}

function startArchiveRequest(runtime, filters, request) {
  const requestId = ++runtime.requestId;
  runtime.activeRequestId = requestId;
  return request.promise.then(
    (response) => ({
      applied: shouldApplyArchiveResponse({
        requestId,
        activeRequestId: runtime.activeRequestId,
        requested: filters.archiveMode,
        hasProfile: false,
        favoritesOnly: filters.favoritesOnly,
        requestScope: 30,
        requestCursor: null,
        requestSearch: "",
        scope: filters.archiveScope,
        cursor: filters.archiveCursor,
        search: filters.search,
      }),
      response,
    }),
    (error) => ({
      applied: requestId === runtime.activeRequestId,
      error,
    })
  );
}

async function switchFromArchiveWhileDeferred(request) {
  const filters = {
    archiveMode: true,
    archiveScope: 30,
    archiveCursor: "next-page",
    search: "",
    favoritesOnly: false,
    feedId: "",
  };
  const runtime = { requestId: 7, activeRequestId: 7, cancelled: 0 };
  const archiveResult = startArchiveRequest(runtime, filters, request);

  const exitedArchive = exitArchiveForSourceSelection(filters, {
    cancelPendingArchiveRequest() {
      runtime.cancelled += 1;
      runtime.activeRequestId = ++runtime.requestId;
    },
  });
  filters.feedId = "canadian-bank-note-news";

  assert.equal(exitedArchive, true, "selecting a source exits archive mode");
  assert.equal(filters.archiveMode, false, "the source result cannot retain archive mode");
  assert.equal(filters.archiveCursor, null, "the archive cursor cannot leak into source pagination");
  assert.equal(runtime.cancelled, 1, "the pending archive request is invalidated");
  assert.equal(shouldShowArticlePeriodControl({ archiveMode: filters.archiveMode, hasProfile: false, favoritesOnly: false }), true, "the recent source result restores its ordinary article period control");
  return archiveResult;
}

const lateSuccess = deferred();
const lateSuccessResult = switchFromArchiveWhileDeferred(lateSuccess);
lateSuccess.resolve({ total: 5415, items: [{ source: "Banknotes" }] });
assert.equal((await lateSuccessResult).applied, false, "a late archive success cannot overwrite the selected source result");

const lateFailure = deferred();
const lateFailureResult = switchFromArchiveWhileDeferred(lateFailure);
lateFailure.reject(new Error("archive unavailable"));
assert.equal((await lateFailureResult).applied, false, "a late archive failure cannot replace the selected source result with an error");

const frozenNow = new Date("2026-11-30T12:00:00Z");
const oldSeptemberCanadianBankNoteNews = [{
  feedId: "canadian-bank-note-news",
  pubDate: "2026-09-29T12:00:00Z",
}];
assert.equal(
  oldSeptemberCanadianBankNoteNews.filter((article) =>
    article.feedId === "canadian-bank-note-news" &&
    isArticleInUnprofiledSelectedFeedPeriod(article, { periodScope: "7", now: frozenNow })
  ).length,
  0,
  "the frozen Nov 30 fixture correctly renders zero CBN results for a 7-day source period"
);
assert.equal(
  [{ feedId: "canadian-bank-note-news", pubDate: "2026-11-28T12:00:00Z" }]
    .filter((article) =>
      article.feedId === "canadian-bank-note-news" &&
      isArticleInUnprofiledSelectedFeedPeriod(article, { periodScope: "7", now: frozenNow })
    ).length,
  1,
  "a current selected-source article remains visible in the same period"
);
assert.equal(shouldShowArticlePeriodControl({ archiveMode: true, hasProfile: false, favoritesOnly: false }), false, "archive hides the ordinary Article period control while its Archive period remains available");
assert.equal(shouldShowArticlePeriodControl({ archiveMode: true, hasProfile: true, favoritesOnly: false }), true, "profile priority keeps profile controls authoritative");

console.log("Archive source transition behavior checks passed.");

// Keep this wiring test coupled to the production callbacks: dashboard toggles
// are source selections too, so they must invalidate an in-flight archive view.
const appSource = fs.readFileSync(new URL("../frontend/public/app.js", import.meta.url), "utf8");

function extractAppFunction(name) {
  const start = appSource.search(new RegExp(`^(?:async )?function ${name}\\(`, "m"));
  assert.ok(start >= 0, `expected app.js function ${name}`);
  const end = appSource.indexOf("\n}", start);
  assert.ok(end >= 0, `expected end of app.js function ${name}`);
  return appSource.slice(start, end + 2);
}

function extractAppCallback(element, event) {
  const match = new RegExp(`^([ ]*)elements\\.${element}\\.addEventListener\\("${event}",`, "m").exec(appSource);
  assert.ok(match, `expected ${element} ${event} callback`);
  const end = appSource.indexOf(`\n${match[1]}});`, match.index);
  assert.ok(end >= 0, `expected end of ${element} ${event} callback`);
  return appSource.slice(match.index, end + match[1].length + 5);
}

function appNode() {
  const no = () => {};
  return {
    hidden: false,
    value: "",
    textContent: "",
    dataset: {},
    options: ["7", "30", "recent", "extended"].map((value) => ({ value })),
    classList: { add: no, remove: no },
    replaceChildren(...items) { this.items = items; },
    addEventListener(event, callback) { this[event] = callback; },
    querySelector() { return this.button ??= { disabled: false }; },
  };
}

function setupActualDashboardToggleHarness() {
  const elementNames = [
    "feedFilter", "dmvFeedFilter", "canadaDmvFilter", "articlesGrid", "paginationControls", "resultsCount",
    "intelligenceFeedEyebrow", "intelligenceFeedTitle", "intelligenceFeedSummary", "intelligenceFeedContext",
    "profileHistoryControl", "profileHistoryLabel", "profileHistorySelect", "articleReadFilter", "profileHistoryToggle",
    "archiveControl", "archiveScopeSelect", "archiveModeToggle", "dmvToggleButton", "canadaToggleButton",
  ];
  const elements = Object.fromEntries(elementNames.map((name) => [name, appNode()]));
  const state = {
    filters: { archiveMode: true, archiveScope: 30, archiveCursor: null, search: "", favoritesOnly: false, feedId: "", sourceGroup: "all", periodScope: "7" },
    feeds: [],
    pagination: { page: 1 },
    personalDashboard: { interests: [] },
  };
  const runtime = { archiveRequestId: 0, archiveActiveRequestId: 0, renderedFavoriteArticleLookup: new Map() };
  const no = () => {};
  const context = {
    URLSearchParams, AbortController, console, state, runtime, elements,
    ...awaitableArchiveDependencies,
    hasPersonalDashboardSelections: () => state.personalDashboard.interests.length > 0,
    MAX_ARTICLES_IN_MEMORY: 300, PROFILE_DEFAULT_LOOKBACK_DAYS: 30,
    PERSONAL_DASHBOARD_INTEREST_MAP: new Map(),
    DEBUG_FEED_FILTER: false, DEBUG_PERSONAL_DASHBOARD: false,
    document: { createDocumentFragment: () => ({}) },
    renderSkeletons: () => { elements.articlesGrid.items = ["SKELETON"]; },
    normalizeArchiveCard: (article) => article,
    isArchiveArticleLocallyVisible: () => true,
    renderArticleCard: (article) => article,
    setArticleResultCount: (count) => { elements.resultsCount.textContent = String(count); },
    ensurePaginationControlsElement: () => elements.paginationControls,
    renderBackendArticleQueryFailure: (message) => { elements.articlesGrid.items = ["ERROR", message]; },
    renderFavoritesOnlyArticles: () => { elements.articlesGrid.items = ["SAVED"]; },
    createFilterPerformanceRun: () => { throw new Error("NORMAL_PIPELINE_REACHED"); },
    clearExactArticleFilter: no, renderFeedList: no, renderDmvOfficialLink: no, renderDmvModeIndicator: no,
    appendIntelligenceContextChip: no, getIntelligenceFeedModeLabel: () => "",
    scheduleRenderArticles: (reason) => { context.scheduled = reason; },
  };
  context.resolveFeedByIdentity = (feedId) => state.feeds.find((feed) => feed.id === feedId) || null;
  vm.createContext(context);
  for (const name of ["cancelPendingArchiveRequest", "exitArchiveForSelectedSource", "renderArchiveMode", "updateIntelligenceFeedHeader", "renderArticles"]) {
    vm.runInContext(extractAppFunction(name), context);
  }
  for (const element of ["dmvToggleButton", "canadaToggleButton"]) {
    vm.runInContext(extractAppCallback(element, "click"), context);
  }
  return context;
}

const awaitableArchiveDependencies = {
  getArchiveModeState: (await import("../frontend/public/archive-mode.js")).getArchiveModeState,
  shouldApplyArchiveResponse: (await import("../frontend/public/archive-mode.js")).shouldApplyArchiveResponse,
  getNextArchivePageState: (await import("../frontend/public/archive-mode.js")).getNextArchivePageState,
  exitArchiveForSourceSelection,
  shouldShowArticlePeriodControl,
  normalizePersonalDashboardInterests: (interests) => interests,
  hasPersonalDashboardSelections: () => false,
  getPersonalDashboardProfileDisplay: () => ({ label: "Profile" }),
  getPersonalDashboardHistoryScope: () => "recent",
  normalizeArticleHistoryScopeForUi: (scope) => scope,
  getProfileHistoryLookbackDays: () => 30,
  getAvailableArticleHistoryScopes: () => ["7", "30", "recent", "extended"],
  resolveFeedByIdentity: () => null,
  getFeedIdsForSourceGroup: () => [],
};

// The archive heading must remain authoritative while a selected source or
// source group narrows the archive. These assertions execute the actual
// production function in a small DOM/state harness.
{
  const context = setupActualDashboardToggleHarness();
  context.state.feeds = [{ id: "canadian-bank-note-news", name: "Canadian Bank Note News" }];
  context.state.filters.feedId = "canadian-bank-note-news";
  context.state.filters.archiveScope = 90;
  context.updateIntelligenceFeedHeader(15);
  assert.equal(context.elements.intelligenceFeedEyebrow.textContent, "Archive", "a selected CBN source keeps the archive eyebrow");
  assert.equal(context.elements.intelligenceFeedTitle.textContent, "90-day archive · Canadian Bank Note News", "a selected CBN source keeps its 90-day archive heading");
  assert.equal(context.elements.intelligenceFeedSummary.textContent, "15 articles in the complete 90-day archive from Canadian Bank Note News.", "a selected CBN source describes the full 90-day archive");

  context.state.filters.archiveScope = 180;
  context.state.filters.search = "polymer";
  context.updateIntelligenceFeedHeader(15);
  assert.equal(context.elements.intelligenceFeedTitle.textContent, "180-day archive · Canadian Bank Note News", "a selected CBN source keeps its 180-day archive heading");
  assert.equal(context.elements.intelligenceFeedSummary.textContent, "15 articles in the complete 180-day archive from Canadian Bank Note News matching “polymer”.", "a selected CBN source retains archive search context");

  context.state.filters.feedId = "";
  context.state.filters.sourceGroup = "Canadian currency";
  context.updateIntelligenceFeedHeader(15);
  assert.equal(context.elements.intelligenceFeedTitle.textContent, "180-day archive · Canadian currency", "a selected source group keeps its archive heading");
  assert.equal(context.elements.intelligenceFeedSummary.textContent, "15 articles in the complete 180-day archive from Canadian currency matching “polymer”.", "a selected source group retains archive search context");

  context.state.filters.archiveMode = false;
  context.state.filters.archiveScope = 30;
  context.state.filters.sourceGroup = "all";
  context.state.filters.feedId = "canadian-bank-note-news";
  context.state.filters.search = "";
  context.updateIntelligenceFeedHeader(15);
  assert.equal(context.elements.intelligenceFeedEyebrow.textContent, "Tracked Source Feed", "Return restores the ordinary source eyebrow");
  assert.equal(context.elements.intelligenceFeedTitle.textContent, "Canadian Bank Note News", "Return restores the ordinary source heading");
  assert.equal(context.elements.intelligenceFeedSummary.textContent, "15 articles in a fast, filtered overview of the selected 30 days from selected sources — not the full archive", "Return restores the ordinary recent source description");
}

async function verifyActualDashboardToggle(toggleName, outcome) {
  const context = setupActualDashboardToggleHarness();
  const request = deferred();
  context.apiRequest = () => request.promise;
  context.renderArticles();
  const activeRequestId = context.runtime.archiveActiveRequestId;
  const signal = context.runtime.archiveAbortController.signal;
  let staleNextPage;
  if (outcome === "pagination") {
    request.resolve({ total: 54, items: [{ id: "ARCHIVE_PAGE" }], nextCursor: "next" });
    await new Promise(setImmediate);
    staleNextPage = context.elements.paginationControls.button.onclick;
    assert.equal(typeof staleNextPage, "function", `${toggleName} exposes archive pagination before the dashboard change`);
  }

  context.elements[toggleName].click();
  assert.equal(context.state.filters.archiveMode, false, `${toggleName} exits archive mode`);
  assert.equal(context.state.filters.archiveCursor, null, `${toggleName} clears archive pagination`);
  assert.notEqual(context.runtime.archiveActiveRequestId, activeRequestId, `${toggleName} invalidates the pending archive request`);
  assert.equal(signal.aborted || outcome === "pagination", true, `${toggleName} aborts the pending archive request`);
  context.elements.articlesGrid.items = ["SELECTED_DASHBOARD"];
  context.elements.resultsCount.textContent = "1";

  if (outcome === "success") request.resolve({ total: 999, items: [{ id: "STALE" }], nextCursor: "next" });
  if (outcome === "failure") request.reject(new Error("STALE_ARCHIVE_FAILURE"));
  if (staleNextPage) staleNextPage();
  await new Promise(setImmediate);

  assert.deepEqual(context.elements.articlesGrid.items, ["SELECTED_DASHBOARD"], `${toggleName} ignores late archive ${outcome}`);
  assert.equal(context.elements.resultsCount.textContent, "1", `${toggleName} preserves dashboard count after ${outcome}`);
  assert.equal(context.state.filters.archiveCursor, null, `${toggleName} rejects stale archive pagination after ${outcome}`);
  context.updateIntelligenceFeedHeader(1);
  assert.equal(context.elements.profileHistoryLabel.hidden, false, `${toggleName} restores the ordinary article period label`);
  assert.equal(context.elements.profileHistorySelect.hidden, false, `${toggleName} restores the ordinary article period selector`);
  assert.equal(context.elements.profileHistorySelect.value, "7", `${toggleName} preserves the selected article period`);
}

for (const toggleName of ["dmvToggleButton", "canadaToggleButton"]) {
  for (const outcome of ["success", "failure", "pagination"]) {
    await verifyActualDashboardToggle(toggleName, outcome);
  }
}

// Exercise the production renderer with deferred I/O: only the request which
// still owns the full archive state may surface its failure.
{
  const context = setupActualDashboardToggleHarness();
  const request = deferred();
  context.apiRequest = () => request.promise;
  context.renderArticles();
  context.state.filters.search = "new search";
  context.elements.articlesGrid.items = ["NEW_SEARCH_LOADING"];
  request.reject(new Error("STALE_SEARCH_FAILURE"));
  await new Promise(setImmediate);
  assert.deepEqual(context.elements.articlesGrid.items, ["NEW_SEARCH_LOADING"], "a deferred archive failure after search changes cannot render an error");
}

{
  const context = setupActualDashboardToggleHarness();
  const request = deferred();
  context.apiRequest = () => request.promise;
  context.renderArticles();
  context.state.filters.archiveMode = false;
  context.elements.articlesGrid.items = ["RECENT_LOADING"];
  request.reject(new Error("RETURN_TO_RECENT_FAILURE"));
  await new Promise(setImmediate);
  assert.deepEqual(context.elements.articlesGrid.items, ["RECENT_LOADING"], "a deferred archive failure after Return to recent cannot render an error");
}

{
  const context = setupActualDashboardToggleHarness();
  context.apiRequest = async () => { throw new Error("CURRENT_ARCHIVE_FAILURE"); };
  context.renderArticles();
  await new Promise(setImmediate);
  assert.deepEqual(context.elements.articlesGrid.items, ["ERROR", "CURRENT_ARCHIVE_FAILURE"], "the current archive request failure remains visible");
}

{
  const context = setupActualDashboardToggleHarness();
  let requests = 0;
  context.state.filters.feedId = "missing-source";
  context.apiRequest = async () => { requests += 1; return { items: [] }; };
  context.renderArticles();
  assert.equal(requests, 0, "a missing selected archive source fails before any archive request can become all-source");
  assert.deepEqual(context.elements.articlesGrid.items, ["ERROR", "The selected source is no longer available. Choose a source or return to all sources."], "a missing selected archive source shows an actionable current error");
}

// A selected source can disappear between an all-source archive request and
// the next render. The invalid-source error must take ownership immediately:
// old successes, failures, and an already-rendered Next button cannot reclaim
// the grid or archive cursor, whether the source changes before or after the
// replacement render.
for (const timing of ["before", "after"]) {
  for (const outcome of ["success", "failure", "next"]) {
    const context = setupActualDashboardToggleHarness();
    const request = deferred();
    context.apiRequest = () => request.promise;
    context.renderArticles();
    let staleNext;
    if (outcome === "next") {
      request.resolve({ total: 99, items: [{ id: "OLD_ALL_SOURCE" }], nextCursor: "old-all-source-next" });
      await new Promise(setImmediate);
      staleNext = context.elements.paginationControls.button.onclick;
    }
    context.state.filters.feedId = "missing-source";
    if (timing === "before") context.renderArticles();
    if (outcome === "success") request.resolve({ total: 99, items: [{ id: "OLD_ALL_SOURCE" }], nextCursor: "old-all-source-next" });
    if (outcome === "failure") request.reject(new Error("OLD_ALL_SOURCE_FAILURE"));
    if (timing === "after") context.renderArticles();
    const expectedError = ["ERROR", "The selected source is no longer available. Choose a source or return to all sources."];
    assert.deepEqual(context.elements.articlesGrid.items, expectedError, `missing source keeps its actionable error when replacement render is ${timing}`);
    staleNext?.();
    await new Promise(setImmediate);
    assert.deepEqual(context.elements.articlesGrid.items, expectedError, `missing source rejects old all-source ${outcome} when replacement render is ${timing}`);
    assert.equal(context.state.filters.archiveCursor, null, `missing source rejects stale Next when replacement render is ${timing}`);
    assert.equal(context.scheduled, undefined, `missing source does not schedule a stale archive Next when replacement render is ${timing}`);
  }
}

{
  const context = setupActualDashboardToggleHarness();
  context.state.personalDashboard.interests = ["test"];
  context.updateIntelligenceFeedHeader(0);
  assert.equal(context.state.filters.archiveMode, false, "profile takes priority over archive in actual header wiring");
  assert.throws(() => context.renderArticles(), /NORMAL_PIPELINE_REACHED/, "profile takes the normal rendering path");
  context.state.filters.favoritesOnly = true;
  context.state.filters.archiveMode = true;
  context.renderArticles();
  assert.deepEqual(context.elements.articlesGrid.items, ["SAVED"], "saved articles take priority over archive in actual rendering wiring");
}

console.log("Actual dashboard archive wiring checks passed.");

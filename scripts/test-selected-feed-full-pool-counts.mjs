import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";

const appSource = await readFile(new URL("../frontend/public/app.js", import.meta.url), "utf8");

function extractFunction(name) {
  const start = appSource.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `Missing ${name} in frontend/public/app.js`);
  const parametersStart = appSource.indexOf("(", start);
  let parameterDepth = 0;
  let openBrace = -1;
  for (let index = parametersStart; index < appSource.length; index += 1) {
    if (appSource[index] === "(") parameterDepth += 1;
    if (appSource[index] === ")") parameterDepth -= 1;
    if (parameterDepth === 0) {
      openBrace = appSource.indexOf("{", index);
      break;
    }
  }
  assert.notEqual(openBrace, -1, `Missing body for ${name}`);
  let depth = 0;
  for (let index = openBrace; index < appSource.length; index += 1) {
    if (appSource[index] === "{") depth += 1;
    if (appSource[index] === "}" && --depth === 0) return appSource.slice(start, index + 1);
  }
  throw new Error(`Could not extract ${name}`);
}

function createContext({ rows, page = 1, pageSize = 30, remoteTotal = 980, remoteProfileCache = false, filters = {} } = {}) {
  const state = {
    pagination: { page, pageSize },
    remoteQuery: { totalCount: remoteTotal, profileCache: remoteProfileCache, progressive: false },
    filters,
  };
  const runtime = {
    selectedFeedFullPoolCache: new Map([["selected-feed", {
      complete: true,
      totalCount: rows.length,
      articles: rows,
      backendRequests: [],
    }]]),
  };
  const elements = {
    resultsCount: { textContent: "" },
    paginationControls: null,
    articlesGrid: { parentElement: null },
  };
  const context = vm.createContext({
    Array,
    Boolean,
    Math,
    Number,
    Object,
    String,
    URLSearchParams,
    state,
    runtime,
    elements,
    ARTICLE_RENDER_PAGE_SIZE: 30,
    DEBUG_PERSONAL_DASHBOARD: false,
    hasPersonalDashboardSelections: () => false,
    getSelectedFeedFullPoolKey: () => "selected-feed",
    getSelectedFeedFullPoolQueryParams: () => new URLSearchParams(),
    recordSelectedFeedFullPoolDiagnostics: () => {},
    addFilterPipelineNote: () => {},
    updateCandidateStrategyExecution: () => {},
    setFilterPipelineBranch: () => {},
    updateCandidatePoolContext: () => {},
    sortArticlesForCurrentDashboardMode: (items) => items,
    sortArticlesByPublicationDate: (items) => items,
    prepareDateFirstGroupedArticles: (items) => items,
    articleMatchesFilters: (article) => article.visible !== false,
    withFilterPerformanceStage: (_stage, callback) => callback(),
    recordPaginationPipelineResult: () => {},
    recordProductionDecisionLedgerStage: () => {},
    markProductionLoadTiming: () => {},
    recordFilterPipelineResult: () => {},
    recordProductionDecisionLedgerMembership: () => {},
    addFilterPipelineNote: () => {},
    getFilterDecisionTraceArticleId: (article) => article.id,
    recordFilterDecisionStage: () => {},
    finalizeFilterDecisionTrace: () => {},
    updateIntelligenceFeedHeader: (total) => { elements.headerCount = total; },
  });
  for (const name of [
    "ensurePaginationState",
    "getPaginatedItems",
    "preparePipelinePagination",
    "applyLegacyFilterPipeline",
    "executeFilteringPipeline",
    "recordPaginationDecisionTraces",
    "executePaginationPipeline",
    "executeSelectedFeedProvider",
    "setArticleResultCount",
  ]) {
    try {
      vm.runInContext(extractFunction(name), context);
    } catch (error) {
      throw new Error(`${name}: ${error.message}`);
    }
  }
  return { context, state, elements };
}

function runSelectedFeedPipeline(options) {
  const harness = createContext(options);
  const produced = harness.context.executeSelectedFeedProvider(null, {}, null, {
    activeFeedId: "selected-feed",
    mode: "full_pool",
  });
  const filtered = harness.context.executeFilteringPipeline({
    candidateBuilderResult: produced,
    diagnostics: null,
    activeFeedId: "selected-feed",
    useBackendQuery: true,
  });
  const pagination = harness.context.executePaginationPipeline({
    filterPipelineResult: filtered,
    diagnostics: null,
    useBackendQuery: true,
  });
  harness.context.setArticleResultCount(pagination.totalCount);
  return { ...harness, produced, filtered, pagination };
}

const selectedTwoRows = runSelectedFeedPipeline({
  rows: [{ id: "stampboxx-a" }, { id: "stampboxx-b" }],
  page: 33,
});
assert.equal(selectedTwoRows.produced.branch, "selected-feed-full-pool");
assert.equal(selectedTwoRows.pagination.totalCount, 2, "complete selected-feed rows must outrank an unrelated stale remote total");
assert.equal(selectedTwoRows.pagination.totalPages, 1);
assert.equal(selectedTwoRows.pagination.currentPage, 1, "the real getPaginatedItems path must clamp a stale page");
assert.deepEqual(selectedTwoRows.pagination.items.map((row) => row.id), ["stampboxx-a", "stampboxx-b"]);
assert.equal(selectedTwoRows.elements.resultsCount.textContent, "2 results");
assert.equal(selectedTwoRows.elements.headerCount, 2, "the rendered header count must use the authoritative local total");

const selectedAfterProfile = runSelectedFeedPipeline({
  rows: [{ id: "source-a" }, { id: "source-b" }],
  page: 33,
  remoteProfileCache: true,
});
assert.equal(selectedAfterProfile.pagination.totalCount, 2, "an old profile-cache flag cannot override a completed source pool");
assert.equal(selectedAfterProfile.pagination.totalPages, 1);
assert.equal(selectedAfterProfile.elements.headerCount, 2);

const emptySelectedPool = runSelectedFeedPipeline({ rows: [], page: 33 });
assert.equal(emptySelectedPool.pagination.totalCount, 0);
assert.equal(emptySelectedPool.pagination.totalPages, 1);
assert.equal(emptySelectedPool.pagination.currentPage, 1);
assert.equal(emptySelectedPool.elements.resultsCount.textContent, "0 results");
assert.equal(emptySelectedPool.elements.headerCount, 0);

const largerSelectedPool = runSelectedFeedPipeline({
  rows: Array.from({ length: 31 }, (_, index) => ({ id: `row-${index}` })),
  page: 2,
});
assert.equal(largerSelectedPool.pagination.totalCount, 31);
assert.equal(largerSelectedPool.pagination.totalPages, 2);
assert.equal(largerSelectedPool.pagination.items.length, 1);

const filteredSelectedPool = runSelectedFeedPipeline({
  rows: [{ id: "period-in" }, { id: "period-out", visible: false }, { id: "group-in" }],
  page: 1,
  filters: { date: "last30", sourceGroup: "stampboxx" },
});
assert.equal(filteredSelectedPool.pagination.totalCount, 2, "period/group filtering must count the complete filtered local pool");

const ordinaryBackend = createContext({ rows: [{ id: "backend-row" }], page: 1 });
const ordinaryPagination = ordinaryBackend.context.executePaginationPipeline({
  filterPipelineResult: { articles: [{ id: "backend-row" }], pending: false, branch: "backend-query" },
  diagnostics: null,
  useBackendQuery: true,
});
assert.equal(ordinaryPagination.totalCount, 980, "ordinary backend pagination retains its remote total");

const profileCache = createContext({ rows: [{ id: "profile-row" }], remoteTotal: 7 });
profileCache.state.remoteQuery.profileCache = true;
const profilePagination = profileCache.context.executePaginationPipeline({
  filterPipelineResult: { articles: [{ id: "profile-row" }], pending: false, branch: "backend-query" },
  diagnostics: null,
  useBackendQuery: true,
});
assert.equal(profilePagination.totalCount, 7, "profile-cache pagination retains its remote total");

const progressive = createContext({ rows: [{ id: "progressive-row" }], remoteTotal: 980 });
progressive.state.remoteQuery.progressive = true;
const progressivePagination = progressive.context.executePaginationPipeline({
  filterPipelineResult: { articles: [{ id: "progressive-row" }], pending: false, branch: "backend-query" },
  diagnostics: null,
  useBackendQuery: true,
});
assert.equal(progressivePagination.totalCount, 1, "progressive pagination retains loaded-count semantics");

process.stdout.write(`${JSON.stringify({ status: "passed" })}\n`);

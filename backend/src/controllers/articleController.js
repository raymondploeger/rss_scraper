import { createHash } from "node:crypto";
import {
  countArticles,
  createArticleNoiseFeedback,
  deleteExpiredArticleNoiseFeedback,
  deleteArticleNoiseFeedback,
  findArticleById,
  listArticleNoiseFeedback,
  buildBoundedCanonicalCandidateSnapshot,
  listCanonicalDedupedArticles,
  listArticles as listArticleRecords,
  listArchivePage,
  countArchiveArticles,
  listDistinctArticleTopics
} from "../database/articleRepository.js";
import { env } from "../config/env.js";
import { listFeeds } from "../database/feedRepository.js";
import { endOfDay, startOfDay } from "../utils/date.js";
import { toArticleDto, toFeedDto } from "../services/presenterService.js";
import { isRuntimeReady } from "../services/runtimeState.js";
import {
  CandidateSnapshotError,
  createCompleteCandidateSnapshotStore,
  serveCompleteCandidateSnapshotRequest,
} from "../services/completeCandidateSnapshotService.js";
import { profileCacheService } from "../services/profileCacheService.js";
import { ArchiveRequestError, createArchiveService } from "../services/archiveService.js";
import { getPublisherArticleAssociations } from "../../../frontend/public/publisher-source-association.js";

const completeCandidateSnapshotStore = createCompleteCandidateSnapshotStore({
  ttlMs: env.completeCandidateSnapshotTtlMs,
  maxSnapshots: env.completeCandidateSnapshotMaxSnapshots,
  maxItems: env.completeCandidateSnapshotMaxItems,
});
const archiveService = createArchiveService({
  repository: { listArchivePage, countArchiveArticles },
  async resolveFeedScope(scope) {
    if (!scope.hasScope) return [];
    const requested = new Set(scope.feedIds);
    const feeds = await listFeeds();
    const known = new Set(feeds.map((feed) => String(feed.id || "")));
    if (scope.feedIds.some((feedId) => !known.has(feedId))) {
      throw new ArchiveRequestError("Archive source scope contains an unknown feed.");
    }
    const feedIds = Array.from(requested).sort();
    return {
      feedIds,
      publisherArticleAssociations: getPublisherArticleAssociations(feeds, feedIds),
    };
  },
});

let articleQueryRequestCounter = 0;

export function normalizeProfileCacheId(profileId) {
  return profileId === "central-bank" ? "central_bank" : profileId;
}

export async function getProfileCache(request, response) {
  const requestedProfileId = normalizeProfileCacheId(request.params?.profileId);
  response.json(await profileCacheService.read(requestedProfileId, request.query?.scope, {
    cursor: request.query?.cursor,
    limit: request.query?.limit,
  }));
}

export async function listArchive(request, response) {
  try {
    response.json(await archiveService.read(request.query));
  } catch (error) {
    if (error instanceof ArchiveRequestError) {
      response.status(error.status).json({ error: error.message });
      return;
    }
    throw error;
  }
}

const SIGNAL_QUERY_KEYWORDS = {
  "new-releases": ["issued", "released", "launched", "introduced", "unveiled"],
  regulations: ["regulation", "law", "requirement", "compliance", "policy", "directive"],
  "design-changes": ["redesign", "new design", "updated design", "new series", "portrait"],
  "security-features": ["security feature", "hologram", "watermark", "microprint", "uv ink", "intaglio"],
  technology: ["biometric", "verification", "digital id", "nfc", "mrz", "identity verification"],
  fraud: ["fraud", "fraudulent", "forged passport", "fake passport", "identity theft"],
  counterfeit: ["counterfeit", "fake notes", "forged notes", "counterfeit banknotes"],
  withdrawal: ["withdrawal", "withdrawn from circulation", "legal tender", "demonetisation", "demonetization"],
  redesign: ["redesign", "new family", "new artwork", "updated portrait"],
  polymer: ["polymer", "substrate", "plastic banknote", "polymer migration"],
  commemorative: ["commemorative", "anniversary note", "centennial"],
  rollout: ["rollout", "launched", "implemented", "deployment", "go-live"],
  delay: ["delay", "backlog", "queue", "technical outage", "technical problem"],
  "travel-disruption": ["travel disruption", "border delays", "airport delays", "entry disruption"],
  "criminal-misuse": ["terror", "terrorist", "criminal misuse", "fake passport", "forged passport"],
  biometric: ["biometric", "biometrics", "biometric checks", "fingerprint", "facial recognition"],
  "identity-theft": ["identity theft", "stolen identity"],
  "border-control": ["border control", "customs", "immigration control", "border checks"],
};

function normalizeFeedQueryValue(value) {
  const raw = String(value || "").trim();
  if (!raw) {
    return "";
  }

  try {
    const normalizedUrl = /^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`;
    const parsed = new URL(normalizedUrl);
    const pathname = parsed.pathname === "/" ? "/" : parsed.pathname.replace(/\/+$/, "");
    return `${parsed.protocol.toLowerCase()}//${parsed.hostname.toLowerCase()}${pathname}${parsed.search}`;
  } catch {
    return raw.toLowerCase();
  }
}

function getFeedQueryDomain(value) {
  const raw = String(value || "").trim();
  if (!raw) {
    return "";
  }

  try {
    const normalizedUrl = /^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`;
    return new URL(normalizedUrl).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

export class ArticleRequestError extends Error {
  constructor(message) {
    super(message);
    this.name = "ArticleRequestError";
    this.status = 400;
  }
}

function resolveFeedIdFromQuery(feedQuery, feeds) {
  const rawValue = String(feedQuery || "").trim();
  if (!rawValue) {
    return "";
  }

  const exactUrl = normalizeFeedQueryValue(rawValue);
  const domain = getFeedQueryDomain(rawValue);
  const normalizedName = rawValue.toLowerCase();

  const matchedFeed = feeds.find((feed) => {
    const feedId = String(feed.id || "").trim();
    const feedUrl = normalizeFeedQueryValue(feed.rssUrl || "");
    const feedDomain = getFeedQueryDomain(feed.rssUrl || "");
    const feedName = String(feed.name || "").trim().toLowerCase();
    return (
      feedId === rawValue
      || feedUrl === exactUrl
      || (domain && feedDomain === domain)
      || feedName === normalizedName
    );
  });

  return matchedFeed ? String(matchedFeed.id || "").trim() : "";
}

export function resolveArticleFeedScope(query = {}, feeds = []) {
  const hasFeedId = Object.prototype.hasOwnProperty.call(query, "feedId");
  const hasFeedIds = Object.prototype.hasOwnProperty.call(query, "feedIds");
  const hasLegacyFeed = Object.prototype.hasOwnProperty.call(query, "feed");
  const requestedFeedId = String(query.feedId ?? "").trim();
  const requestedFeedIds = Array.from(new Set(parseArticleQueryList(query.feedIds)));
  const knownFeedIds = new Set(feeds.map((feed) => String(feed.id || "").trim()).filter(Boolean));

  if (hasFeedId && !requestedFeedId) {
    throw new ArticleRequestError("Article source scope requires a non-empty feed id.");
  }
  if (hasFeedIds && !requestedFeedIds.length) {
    throw new ArticleRequestError("Article source scope requires at least one feed id.");
  }
  if (hasLegacyFeed && !String(query.feed ?? "").trim()) {
    throw new ArticleRequestError("Article source scope requires a valid feed.");
  }
  if (requestedFeedId && !knownFeedIds.has(requestedFeedId)) {
    throw new ArticleRequestError("Article source scope contains an unknown feed.");
  }
  if (requestedFeedIds.some((feedId) => !knownFeedIds.has(feedId))) {
    throw new ArticleRequestError("Article source scope contains an unknown feed.");
  }

  const legacyFeedId = hasLegacyFeed ? resolveFeedIdFromQuery(query.feed, feeds) : "";
  if (hasLegacyFeed && !legacyFeedId) {
    throw new ArticleRequestError("Article source scope contains an unknown feed.");
  }
  const feedId = requestedFeedId || legacyFeedId;
  const selectedFeedIds = feedId ? [feedId] : requestedFeedIds;
  return {
    feedId,
    feedIds: feedId ? [] : requestedFeedIds,
    publisherArticleAssociations: selectedFeedIds.length
      ? getPublisherArticleAssociations(feeds, selectedFeedIds)
      : [],
  };
}

function getArticleQueryMemorySnapshot() {
  const usage = process.memoryUsage();
  return {
    rssMb: Math.round((Number(usage.rss || 0) / 1024 / 1024) * 10) / 10,
    heapUsedMb: Math.round((Number(usage.heapUsed || 0) / 1024 / 1024) * 10) / 10,
    heapTotalMb: Math.round((Number(usage.heapTotal || 0) / 1024 / 1024) * 10) / 10,
    externalMb: Math.round((Number(usage.external || 0) / 1024 / 1024) * 10) / 10,
  };
}

function serializeArticleQuery(value) {
  if (value === undefined || value === null || value === "") {
    return "";
  }

  if (Array.isArray(value)) {
    return value.map((entry) => String(entry)).join(",");
  }

  return String(value);
}

function parseArticleQueryList(value) {
  return serializeArticleQuery(value)
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function getCompleteCandidateSnapshotScopeKey(filters, includeDuplicates) {
  const scope = {
    topic: String(filters.topic || ""),
    feedId: String(filters.feedId || ""),
    feedIds: Array.isArray(filters.feedIds) ? filters.feedIds.map(String).sort() : [],
    from: filters.from ? new Date(filters.from).toISOString() : "",
    to: filters.to ? new Date(filters.to).toISOString() : "",
    search: String(filters.search || ""),
    tag: String(filters.tag || ""),
    signalKeywords: Array.isArray(filters.signalKeywords) ? filters.signalKeywords.map(String).sort() : [],
    wishlistOnly: Boolean(filters.wishlistOnly),
    includeDuplicates: Boolean(includeDuplicates),
  };
  return createHash("sha256").update(JSON.stringify(scope)).digest("base64url");
}

function buildArticleQueryDiagnostics(request, details = {}) {
  const query = request?.query || {};
  return {
    requestId: details.requestId || 0,
    page: Number(details.pageNumber || 1),
    pageSize: Number(details.pageSize || 0),
    offset: Number(details.offset || 0),
    includePagination: String(query.includePagination || "").trim().toLowerCase() === "true",
    feedId: serializeArticleQuery(query.feedId),
    feedIds: serializeArticleQuery(query.feedIds),
    feed: serializeArticleQuery(query.feed),
    resolvedFeedId: serializeArticleQuery(details.resolvedFeedId),
    topic: serializeArticleQuery(query.topic),
    tag: serializeArticleQuery(query.tag),
    signal: serializeArticleQuery(query.signal),
    search: serializeArticleQuery(query.search),
    date: serializeArticleQuery(query.date),
    from: serializeArticleQuery(query.from),
    to: serializeArticleQuery(query.to),
    includeDuplicates: Boolean(details.includeDuplicates),
    canonicalDedupe: Boolean(details.shouldCanonicalDedupe),
    completeCandidates: Boolean(details.requireCompleteCandidates),
    candidateLimit: Number(details.candidateLimit || 0),
    itemCount: Number(details.itemCount || 0),
    totalCount: Number(details.totalCount || 0),
    durationMs: Number(details.durationMs || 0),
    memoryBefore: details.memoryBefore || null,
    memoryAfter: details.memoryAfter || null,
    error: details.error ? String(details.error) : "",
  };
}

function logArticleQuery(stage, payload) {
  console.log(`[article-query] stage=${stage} ${JSON.stringify(payload)}`);
}

export async function listArticles(request, response) {
  const requestId = ++articleQueryRequestCounter;
  const startedAt = Date.now();
  const memoryBefore = getArticleQueryMemorySnapshot();
  try {
    if (!isRuntimeReady()) {
      logArticleQuery("runtime-not-ready", buildArticleQueryDiagnostics(request, {
        requestId,
        durationMs: Date.now() - startedAt,
        memoryBefore,
        memoryAfter: getArticleQueryMemorySnapshot(),
      }));
      response.json([]);
      return;
    }

    const {
      topic,
      feedId: requestedFeedId,
      feedIds,
      feed,
      from,
      to,
      date,
      page = 1,
      limit = env.maxArticlePageSize,
      search,
      tag,
      signal,
      showDuplicates,
      completeCandidates,
      candidateSnapshotId: requestedCandidateSnapshotId,
      wishlistOnly,
    } = request.query;
    const pageNumber = Math.max(1, Number(page) || 1);
    const pageSize = Math.min(env.maxArticlePageSize, Math.max(1, Number(limit) || env.maxArticlePageSize));
    const signalKeywords = SIGNAL_QUERY_KEYWORDS[String(signal || "").trim()] || [];
    const dateFrom = date ? startOfDay(date) : null;
    const dateTo = date ? endOfDay(date) : null;

    const includeDuplicates = String(showDuplicates || "").trim().toLowerCase() === "true";
    const requireCompleteCandidates = String(completeCandidates || "").trim().toLowerCase() === "true";
    const includePagination = String(request.query.includePagination || "").trim().toLowerCase() === "true";
    if (requireCompleteCandidates && !includePagination) {
      throw new CandidateSnapshotError(
        "CANDIDATE_SNAPSHOT_PAGINATION_REQUIRED",
        "Complete candidate retrieval requires includePagination=true."
      );
    }
    const feeds = await listFeeds();
    const feedScope = resolveArticleFeedScope(request.query, feeds);
    const resolvedFeedId = feedScope.feedId;
    const requestedFeedIds = feedScope.feedIds;
    const filters = {
      topic,
      feedId: resolvedFeedId || null,
      feedIds: resolvedFeedId ? [] : requestedFeedIds,
      from: dateFrom || (from ? startOfDay(from) : null),
      to: dateTo || (to ? endOfDay(to) : null),
      search,
      tag,
      signalKeywords,
      wishlistOnly: String(wishlistOnly || "").trim().toLowerCase() === "true",
      excludeDuplicates: !includeDuplicates,
      ...(feedScope.publisherArticleAssociations.length ? {
        publisherArticleAssociations: feedScope.publisherArticleAssociations,
      } : {}),
    };

    const shouldCanonicalDedupe = !includeDuplicates && (requireCompleteCandidates || Boolean(resolvedFeedId || requestedFeedIds.length));
    const offset = (pageNumber - 1) * pageSize;
    const candidateLimit = shouldCanonicalDedupe && !requireCompleteCandidates
      ? Math.max(pageSize + offset, Math.min(env.canonicalDedupeCandidateLimit, 5000))
      : 0;
    let candidateSnapshotId = "";
    let items;
    let total;

    if (requireCompleteCandidates) {
      const snapshotScopeKey = getCompleteCandidateSnapshotScopeKey(filters, includeDuplicates);
      const snapshotPage = await serveCompleteCandidateSnapshotRequest({
        store: completeCandidateSnapshotStore,
        scopeKey: snapshotScopeKey,
        candidateSnapshotId: requestedCandidateSnapshotId,
        page: pageNumber,
        limit: pageSize,
        buildItems: async () => buildBoundedCanonicalCandidateSnapshot(filters, {
          batchSize: env.completeCandidateSnapshotBatchSize,
          maxCandidates: env.completeCandidateSnapshotMaxCandidates,
          dedupe: !includeDuplicates,
        }),
      });
      items = snapshotPage.items;
      total = snapshotPage.pagination.total;
      candidateSnapshotId = snapshotPage.candidateSnapshotId;
    } else if (shouldCanonicalDedupe) {
      ({ items, total } = await listCanonicalDedupedArticles(filters, {
        limit: pageSize,
        offset,
        candidateLimit,
      }));
    } else {
      items = await listArticleRecords(filters, {
        limit: pageSize,
        offset,
      });
      total = await countArticles(filters);
    }
    const durationMs = Date.now() - startedAt;
    const memoryAfter = getArticleQueryMemorySnapshot();
    const diagnostics = buildArticleQueryDiagnostics(request, {
      requestId,
      pageNumber,
      pageSize,
      offset,
      resolvedFeedId,
      includeDuplicates,
      shouldCanonicalDedupe,
      requireCompleteCandidates,
      candidateLimit,
      itemCount: Array.isArray(items) ? items.length : 0,
      totalCount: total,
      durationMs,
      memoryBefore,
      memoryAfter,
    });

    if (
      durationMs >= env.articleQuerySlowMs ||
      memoryAfter.rssMb - memoryBefore.rssMb >= 100 ||
      diagnostics.totalCount >= 1000
    ) {
      logArticleQuery("completed", diagnostics);
    }

    const feedsById = new Map(feeds.map((feed) => [String(feed.id), feed]));
    const toDto = (article) => toArticleDto(article, feedsById.get(String(article.feedId)) || {});
    if (request.query.includePagination === "true") {
      const articleDtos = items.map(toDto);
      response.json({
        items: articleDtos,
        articles: articleDtos,
        ...(candidateSnapshotId ? { candidateSnapshotId } : {}),
        totalCount: total,
        page: pageNumber,
        limit: pageSize,
        pagination: {
          page: pageNumber,
          limit: pageSize,
          total,
          totalPages: Math.max(1, Math.ceil(total / pageSize))
        }
      });
      return;
    }

    response.json(items.map(toDto));
  } catch (error) {
    logArticleQuery("failed", buildArticleQueryDiagnostics(request, {
      requestId,
      durationMs: Date.now() - startedAt,
      memoryBefore,
      memoryAfter: getArticleQueryMemorySnapshot(),
      error: error?.message || error,
    }));
    console.error("Articles error:", error?.stack || error);
    if (error instanceof CandidateSnapshotError || error?.code === "CANDIDATE_SNAPSHOT_SOURCE_LIMIT") {
      const status = error.code === "CANDIDATE_SNAPSHOT_UNAVAILABLE" || error.code === "CANDIDATE_SNAPSHOT_SCOPE_MISMATCH"
        ? 409
        : error.code === "CANDIDATE_SNAPSHOT_CAPACITY" || error.code === "CANDIDATE_SNAPSHOT_TOKEN_GENERATION_FAILED"
          ? 503
          : error.code === "CANDIDATE_SNAPSHOT_PAGINATION_REQUIRED" || error.code === "CANDIDATE_SNAPSHOT_SCOPE_INVALID"
            ? 400
            : 413;
      response.status(status).json({ error: error.message, code: error.code });
      return;
    }
    if (error instanceof ArticleRequestError) {
      response.status(error.status).json({ error: error.message });
      return;
    }
    response.status(500).json({ error: error?.message || "Failed to load articles" });
  }
}

export async function getArticleFilters(request, response) {
  try {
    if (!isRuntimeReady()) {
      response.json({ topics: [], feeds: [] });
      return;
    }

    const [topics, feeds] = await Promise.all([
      listDistinctArticleTopics(),
      listFeeds()
    ]);

    response.json({ topics: topics.sort(), feeds: feeds.map(toFeedDto) });
  } catch (error) {
    console.error("Article filters error:", error?.stack || error);
    response.status(500).json({ error: error?.message || "Failed to load article filters" });
  }
}

const NOISE_FEEDBACK_REASONS = new Set([
  "wrong_topic",
  "wrong_word_meaning",
  "noisy_source",
  "promotion_or_navigation",
  "stale_or_duplicate",
]);

export async function createNoiseFeedback(request, response) {
  const articleId = String(request.params.articleId || "").trim();
  const clientId = String(request.body?.clientId || "").trim();
  const reason = String(request.body?.reason || "").trim();
  const profileContext = String(request.body?.profileContext || "").trim().slice(0, 160);
  const interestIds = Array.isArray(request.body?.interestIds)
    ? request.body.interestIds.map((value) => String(value || "").trim()).filter(Boolean).slice(0, 60)
    : [];

  if (!articleId || !clientId || clientId.length > 160 || !NOISE_FEEDBACK_REASONS.has(reason)) {
    response.status(400).json({ error: "Invalid noise feedback." });
    return;
  }

  await deleteExpiredArticleNoiseFeedback();
  const article = await findArticleById(articleId);
  if (!article) {
    response.status(404).json({ error: "Article not found." });
    return;
  }

  await createArticleNoiseFeedback({ article, clientId, reason, profileContext, interestIds });
  response.status(201).json({ ok: true, articleId, reason });
}

export async function deleteNoiseFeedback(request, response) {
  const articleId = String(request.params.articleId || "").trim();
  const clientId = String(request.query?.clientId || "").trim();
  if (!articleId || !clientId || clientId.length > 160) {
    response.status(400).json({ error: "Invalid noise feedback removal." });
    return;
  }
  await deleteArticleNoiseFeedback({ articleId, clientId });
  response.json({ ok: true, articleId });
}

export async function listNoiseFeedback(request, response) {
  const clientId = String(request.query?.clientId || "").trim();
  if (!clientId || clientId.length > 160) {
    response.status(400).json({ error: "Invalid noise feedback request." });
    return;
  }
  await deleteExpiredArticleNoiseFeedback();
  const feedback = await listArticleNoiseFeedback(clientId);
  response.json(feedback);
}

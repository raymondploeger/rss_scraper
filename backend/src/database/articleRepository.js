import { getDatabase } from "../config/db.js";
import { env } from "../config/env.js";
import { mapArticleRecord, toIsoString } from "./helpers.js";
import { RETIRED_GENERIC_AGGREGATE_RSS_URLS } from "../../../frontend/public/feed-retirement-policy.js";

const wishlistMatchesInclude = {
  wishlistMatches: {
    include: {
      wishlistItem: {
        select: { id: true, title: true, priority: true, category: true },
      },
    },
  },
};

export function buildArticleWhere(filters = {}) {
  const where = {};
  const andConditions = [];
  let scopedFeedIds = [];

  if (filters.topic) {
    where.topic = filters.topic;
  }

  if (filters.archiveFeedScope && Array.isArray(filters.feedIds) && !filters.feedIds.length) {
    where.id = { in: [] };
  } else if (Array.isArray(filters.feedIds) && filters.feedIds.length) {
    scopedFeedIds = Array.from(new Set(filters.feedIds.map((feedId) => String(feedId || "").trim()).filter(Boolean)));
    where.feedId = { in: scopedFeedIds };
  } else if (filters.feedId) {
    scopedFeedIds = [String(filters.feedId).trim()].filter(Boolean);
    where.feedId = filters.feedId;
  }

  const publisherAssociations = Array.isArray(filters.publisherArticleAssociations)
    ? filters.publisherArticleAssociations.filter((association) =>
      String(association?.canonicalPrefix || "").trim() && String(association?.linkPrefix || "").trim()
    )
    : [];
  if (scopedFeedIds.length && publisherAssociations.length) {
    delete where.feedId;
    where.OR = [
      { feedId: { in: scopedFeedIds } },
      ...publisherAssociations.flatMap(({ canonicalPrefix, linkPrefix }) => [
        {
          AND: [
            { canonicalLink: { startsWith: canonicalPrefix } },
            { NOT: { canonicalLink: canonicalPrefix } },
            { NOT: { OR: [{ canonicalLink: { contains: "\\%" } }, { canonicalLink: { contains: "/../" } }] } },
          ],
        },
        {
          AND: [
            { OR: [{ canonicalLink: "" }, { canonicalLink: null }] },
            { link: { startsWith: linkPrefix } },
            { NOT: { link: linkPrefix } },
            { NOT: { OR: [{ link: { contains: "\\%" } }, { link: { contains: "/../" } }] } },
          ],
        },
      ]),
    ];
  }

  if (filters.from || filters.to || filters.since) {
    where.pubDate = {};
    if (filters.from) {
      where.pubDate.gte = new Date(toIsoString(filters.from, filters.from));
    }
    if (filters.to) {
      where.pubDate.lte = new Date(toIsoString(filters.to, filters.to));
    }
    if (filters.since) {
      where.pubDate.gte = new Date(toIsoString(filters.since, filters.since));
    }
  }

  if (filters.excludeDuplicates) {
    where.isDuplicate = false;
  }

  if (filters.excludeArchiveLinkOnlyPlaceholders) {
    andConditions.push({
      NOT: {
        AND: [
          { title: { endsWith: "DMV official site", mode: "insensitive" } },
          { feed: { rssUrl: { startsWith: "https://rssdmv-production.up.railway.app/feeds/" } } },
        ],
      },
    });
  }

  if (filters.excludeRetiredGenericAggregateFeeds) {
    andConditions.push({
      NOT: {
        feed: {
          rssUrl: { in: RETIRED_GENERIC_AGGREGATE_RSS_URLS },
        },
      },
    });
  }

  if (filters.onlyDuplicates) {
    where.isDuplicate = true;
  }

  if (filters.fetchStatuses?.length) {
    where.fetchStatus = {
      in: filters.fetchStatuses,
    };
  }

  if (filters.wishlistOnly) {
    where.wishlistMatches = {
      some: {
        confidence: "strong",
        wishlistItem: {
          isActive: true,
          workflowStatus: { not: "Completed" },
        },
      },
    };
  }

  const searchTokens = String(filters.search || "").trim().split(/\s+/).filter(Boolean);
  for (const token of searchTokens) {
    andConditions.push({
      OR: [
        { title: { contains: token, mode: "insensitive" } },
        { source: { contains: token, mode: "insensitive" } },
        { topic: { contains: token, mode: "insensitive" } },
        { feedName: { contains: token, mode: "insensitive" } },
        { link: { contains: token, mode: "insensitive" } },
        { canonicalLink: { contains: token, mode: "insensitive" } },
        { contentSnippet: { contains: token, mode: "insensitive" } },
      ],
    });
  }

  const archiveSearchTokens = String(filters.archiveSearch || "").trim().split(/\s+/).filter(Boolean);
  for (const token of archiveSearchTokens) {
    andConditions.push({
      OR: [
        { title: { contains: token, mode: "insensitive" } },
        { source: { contains: token, mode: "insensitive" } },
        { feedName: { contains: token, mode: "insensitive" } },
      ],
    });
  }

  if (filters.tag) {
    where.keywords = {
      has: String(filters.tag).trim(),
    };
  }

  if (filters.signalKeywords?.length) {
    andConditions.push({
      OR: filters.signalKeywords.map((keyword) => ({
        OR: [
          { title: { contains: keyword, mode: "insensitive" } },
          { source: { contains: keyword, mode: "insensitive" } },
          { feedName: { contains: keyword, mode: "insensitive" } },
          { summary: { contains: keyword, mode: "insensitive" } },
          { summaryShort: { contains: keyword, mode: "insensitive" } },
          { contentSnippet: { contains: keyword, mode: "insensitive" } },
          { normalizedTitle: { contains: keyword, mode: "insensitive" } },
        ],
      })),
    });
  }

  if (andConditions.length) {
    where.AND = andConditions;
  }

  return where;
}

export async function findArticleById(id) {
  const prisma = getDatabase();
  const article = await prisma.article.findUnique({ where: { id }, include: wishlistMatchesInclude });
  return mapArticleRecord(article);
}

export async function findArticleByCanonicalLink(canonicalLink, options = {}) {
  const normalizedCanonicalLink = String(canonicalLink || "").trim();
  if (!normalizedCanonicalLink) {
    return null;
  }

  const prisma = options.prisma || getDatabase();
  const article = await prisma.article.findFirst({
    where: { canonicalLink: normalizedCanonicalLink },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    include: wishlistMatchesInclude,
  });
  return mapArticleRecord(article);
}

export async function createArticleNoiseFeedback({ article, clientId, reason, profileContext, interestIds }) {
  const prisma = getDatabase();
  return prisma.articleNoiseFeedback.upsert({
    where: { articleId_clientId: { articleId: article.id, clientId } },
    update: { reason, profileContext, interestIds },
    create: {
      articleId: article.id,
      clientId,
      reason,
      profileContext,
      interestIds,
      articleTitle: article.title,
      articleUrl: article.canonicalLink || article.link,
      articleSource: article.source,
      articleFeedName: article.feedName,
    },
  });
}

export async function deleteArticleNoiseFeedback({ articleId, clientId }) {
  const prisma = getDatabase();
  return prisma.articleNoiseFeedback.deleteMany({ where: { articleId, clientId } });
}

export async function listArticleNoiseFeedback(clientId) {
  const prisma = getDatabase();
  return prisma.articleNoiseFeedback.findMany({
    where: { clientId },
    orderBy: { createdAt: "desc" },
    select: {
      articleId: true,
      reason: true,
      profileContext: true,
      interestIds: true,
      articleTitle: true,
      articleUrl: true,
      articleSource: true,
      articleFeedName: true,
      createdAt: true,
    },
  });
}

export async function deleteExpiredArticleNoiseFeedback() {
  const prisma = getDatabase();
  const cutoff = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
  return prisma.articleNoiseFeedback.deleteMany({ where: { createdAt: { lt: cutoff } } });
}

export async function getArticleRetentionCounts({ defaultBefore, extendedBefore, extendedFeedIds = [], extendedProfileIds = [] }) {
  const prisma = getDatabase();
  const extendedArticleScope = {
    OR: [
      ...(extendedFeedIds.length ? [{ feedId: { in: extendedFeedIds } }] : []),
      ...(extendedProfileIds.length ? [{ profileSignals: { hasSome: extendedProfileIds } }] : []),
    ],
  };
  const standardWhere = {
    pubDate: { lt: defaultBefore },
    ...(extendedArticleScope.OR.length ? { NOT: extendedArticleScope } : {}),
  };
  const extendedWhere = {
    pubDate: { lt: extendedBefore },
    ...(extendedArticleScope.OR.length ? extendedArticleScope : {}),
  };
  const [standard, extended] = await Promise.all([
    prisma.article.count({ where: standardWhere }),
    prisma.article.count({ where: extendedWhere }),
  ]);
  return { standard, extended, total: standard + extended };
}

export async function deleteExpiredArticlesByRetention({ defaultBefore, extendedBefore, extendedFeedIds = [], extendedProfileIds = [] }) {
  const prisma = getDatabase();
  const extendedArticleScope = {
    OR: [
      ...(extendedFeedIds.length ? [{ feedId: { in: extendedFeedIds } }] : []),
      ...(extendedProfileIds.length ? [{ profileSignals: { hasSome: extendedProfileIds } }] : []),
    ],
  };
  const standardWhere = {
    pubDate: { lt: defaultBefore },
    ...(extendedArticleScope.OR.length ? { NOT: extendedArticleScope } : {}),
  };
  const extendedWhere = {
    pubDate: { lt: extendedBefore },
    ...(extendedArticleScope.OR.length ? extendedArticleScope : {}),
  };
  const [standard, extended] = await prisma.$transaction([
    prisma.article.deleteMany({ where: standardWhere }),
    prisma.article.deleteMany({ where: extendedWhere }),
  ]);
  return { standard: Number(standard.count || 0), extended: Number(extended.count || 0), total: Number(standard.count || 0) + Number(extended.count || 0) };
}

export async function createArticle(article) {
  const prisma = getDatabase();
  const created = await prisma.article.create({
    data: {
      id: article.id || article._id,
      canonicalLink: article.canonicalLink || "",
      feedId: article.feedId,
      feedName: article.feedName,
      topic: article.topic,
      title: article.title,
      normalizedTitle: article.normalizedTitle || "",
      link: article.link,
      source: article.source,
      pubDate: new Date(toIsoString(article.pubDate, new Date().toISOString())),
      thumbnail: article.thumbnail || null,
      summary: article.summary || "",
      summaryShort: article.summaryShort || "",
      keywords: Array.isArray(article.keywords) ? article.keywords : [],
      domains: Array.isArray(article.domains) ? article.domains : [],
      profileSignals: Array.isArray(article.profileSignals) ? article.profileSignals : [],
      classifications: Array.isArray(article.classifications) ? article.classifications : [],
      contentSnippet: article.contentSnippet || "",
      author: article.author || "",
      clusterId: article.clusterId || null,
      duplicateGroupId: article.duplicateGroupId || null,
      isDuplicate: article.isDuplicate === true,
      duplicateOf: article.duplicateOf || null,
      language: article.language || "unknown",
      fetchStatus: article.fetchStatus || "pending",
      hash: article.articleHash,
    },
    include: wishlistMatchesInclude,
  });

  return mapArticleRecord(created);
}

export async function updateArticle(id, updates) {
  const prisma = getDatabase();
  const current = await prisma.article.findUnique({ where: { id } });
  if (!current) {
    return null;
  }

  const updated = await prisma.article.update({
    where: { id },
    data: {
      ...(Object.prototype.hasOwnProperty.call(updates, "canonicalLink") ? { canonicalLink: updates.canonicalLink || "" } : {}),
      ...(Object.prototype.hasOwnProperty.call(updates, "feedId") ? { feedId: updates.feedId } : {}),
      ...(Object.prototype.hasOwnProperty.call(updates, "feedName") ? { feedName: updates.feedName } : {}),
      ...(Object.prototype.hasOwnProperty.call(updates, "topic") ? { topic: updates.topic } : {}),
      ...(Object.prototype.hasOwnProperty.call(updates, "title") ? { title: updates.title } : {}),
      ...(Object.prototype.hasOwnProperty.call(updates, "normalizedTitle")
        ? { normalizedTitle: updates.normalizedTitle || "" }
        : {}),
      ...(Object.prototype.hasOwnProperty.call(updates, "link") ? { link: updates.link } : {}),
      ...(Object.prototype.hasOwnProperty.call(updates, "source") ? { source: updates.source } : {}),
      ...(Object.prototype.hasOwnProperty.call(updates, "pubDate")
        ? { pubDate: new Date(toIsoString(updates.pubDate, current.pubDate)) }
        : {}),
      ...(Object.prototype.hasOwnProperty.call(updates, "thumbnail") ? { thumbnail: updates.thumbnail || null } : {}),
      ...(Object.prototype.hasOwnProperty.call(updates, "summary") ? { summary: updates.summary || "" } : {}),
      ...(Object.prototype.hasOwnProperty.call(updates, "summaryShort")
        ? { summaryShort: updates.summaryShort || "" }
        : {}),
      ...(Object.prototype.hasOwnProperty.call(updates, "keywords")
        ? { keywords: Array.isArray(updates.keywords) ? updates.keywords : [] }
        : {}),
      ...(Object.prototype.hasOwnProperty.call(updates, "domains")
        ? { domains: Array.isArray(updates.domains) ? updates.domains : [] }
        : {}),
      ...(Object.prototype.hasOwnProperty.call(updates, "profileSignals")
        ? { profileSignals: Array.isArray(updates.profileSignals) ? updates.profileSignals : [] }
        : {}),
      ...(Object.prototype.hasOwnProperty.call(updates, "classifications")
        ? { classifications: Array.isArray(updates.classifications) ? updates.classifications : [] }
        : {}),
      ...(Object.prototype.hasOwnProperty.call(updates, "contentSnippet")
        ? { contentSnippet: updates.contentSnippet || "" }
        : {}),
      ...(Object.prototype.hasOwnProperty.call(updates, "author") ? { author: updates.author || "" } : {}),
      ...(Object.prototype.hasOwnProperty.call(updates, "clusterId") ? { clusterId: updates.clusterId || null } : {}),
      ...(Object.prototype.hasOwnProperty.call(updates, "duplicateGroupId")
        ? { duplicateGroupId: updates.duplicateGroupId || null }
        : {}),
      ...(Object.prototype.hasOwnProperty.call(updates, "isDuplicate") ? { isDuplicate: updates.isDuplicate === true } : {}),
      ...(Object.prototype.hasOwnProperty.call(updates, "duplicateOf") ? { duplicateOf: updates.duplicateOf || null } : {}),
      ...(Object.prototype.hasOwnProperty.call(updates, "language") ? { language: updates.language || "unknown" } : {}),
      ...(Object.prototype.hasOwnProperty.call(updates, "fetchStatus")
        ? { fetchStatus: updates.fetchStatus || "pending" }
        : {}),
      ...(Object.prototype.hasOwnProperty.call(updates, "articleHash") ? { hash: updates.articleHash } : {}),
    },
    include: wishlistMatchesInclude,
  });

  return mapArticleRecord(updated);
}

export async function listArticles(filters = {}, options = {}) {
  const prisma = getDatabase();
  const items = await prisma.article.findMany({
    where: buildArticleWhere(filters),
    orderBy: [{ pubDate: "desc" }, { createdAt: "desc" }],
    take: Math.min(env.maxArticlePageSize, Math.max(1, Number(options.limit || env.maxArticlePageSize))),
    skip: Math.max(0, Number(options.offset || 0)),
    include: wishlistMatchesInclude,
  });

  return items.map(mapArticleRecord);
}

export class CandidateSnapshotSourceLimitError extends Error {
  constructor(maxCandidates) {
    super(`Candidate snapshot exceeds the configured source limit of ${maxCandidates} articles.`);
    this.name = "CandidateSnapshotSourceLimitError";
    this.code = "CANDIDATE_SNAPSHOT_SOURCE_LIMIT";
  }
}

export async function buildBoundedCanonicalCandidateSnapshot(filters = {}, options = {}) {
  const prisma = options.prisma || getDatabase();
  const batchSize = Math.min(500, Math.max(1, Number(options.batchSize) || 200));
  const maxCandidates = Math.min(10_000, Math.max(1, Number(options.maxCandidates) || 5_000));
  const candidates = [];
  let offset = 0;

  while (true) {
    const take = Math.min(batchSize, maxCandidates - candidates.length + 1);
    const batch = await prisma.article.findMany({
      where: buildArticleWhere(filters),
      orderBy: [{ pubDate: "desc" }, { createdAt: "desc" }],
      take,
      skip: offset,
      include: wishlistMatchesInclude,
    });
    if (!batch.length) break;

    candidates.push(...batch);
    if (candidates.length > maxCandidates) {
      throw new CandidateSnapshotSourceLimitError(maxCandidates);
    }
    offset += batch.length;
    if (batch.length < batchSize) break;
  }

  const dedupe = options.dedupe !== false;
  const seen = new Set();
  return candidates.reduce((deduped, article) => {
    const key = getCanonicalArticleDedupeKey(article);
    if (!key || (dedupe && seen.has(key))) return deduped;
    seen.add(key);
    deduped.push(mapArticleRecord(article));
    return deduped;
  }, []);
}

function getCanonicalArticleDedupeKey(article) {
  return [article?.canonicalLink, article?.link, article?.id]
    .map((value) => String(value || "").trim().toLowerCase())
    .find(Boolean) || "";
}

export async function listCanonicalDedupedArticles(filters = {}, options = {}) {
  const prisma = options.prisma || getDatabase();
  const pageSize = Math.min(env.maxArticlePageSize, Math.max(1, Number(options.limit || env.maxArticlePageSize)));
  const offset = Math.max(0, Number(options.offset || 0));
  const complete = options.complete === true;
  const requestedCandidateLimit = Number(options.candidateLimit);
  const candidateLimit = complete
    ? null
    : Math.min(
      10000,
      Math.max(pageSize + offset, Number.isFinite(requestedCandidateLimit) ? requestedCandidateLimit : env.maxArticlePageSize)
    );
  const candidates = await prisma.article.findMany({
    where: buildArticleWhere(filters),
    orderBy: [{ pubDate: "desc" }, { createdAt: "desc" }],
    ...(candidateLimit ? { take: candidateLimit } : {}),
    include: wishlistMatchesInclude,
  });
  const seen = new Set();
  const deduped = [];

  candidates.forEach((article) => {
    const key = getCanonicalArticleDedupeKey(article);
    if (!key || seen.has(key)) {
      return;
    }
    seen.add(key);
    deduped.push(article);
  });

  return {
    items: deduped.slice(offset, offset + pageSize).map(mapArticleRecord),
    total: deduped.length,
    candidateLimit: candidateLimit || candidates.length,
    truncated: candidateLimit ? candidates.length >= candidateLimit : false,
  };
}

export async function countArticles(filters = {}) {
  const prisma = getDatabase();
  return prisma.article.count({
    where: buildArticleWhere(filters),
  });
}

export async function listArchivePage({ filters = {}, cursor = null, limit = 30 } = {}) {
  const prisma = getDatabase();
  const where = buildArticleWhere(filters);
  if (cursor) {
    where.AND = [
      ...(Array.isArray(where.AND) ? where.AND : []),
      {
        OR: [
          { pubDate: { lt: new Date(cursor.pubDate) } },
          { pubDate: new Date(cursor.pubDate), id: { lt: String(cursor.id) } },
        ],
      },
    ];
  }
  return prisma.article.findMany({
    where,
    orderBy: [{ pubDate: "desc" }, { id: "desc" }],
    take: Math.min(50, Math.max(1, Number(limit) || 30)),
    select: { id: true, title: true, source: true, feedName: true, feedId: true, topic: true, thumbnail: true, link: true, canonicalLink: true, pubDate: true },
  });
}

export async function countArchiveArticles(filters = {}) {
  return countArticles(filters);
}

export async function listDistinctArticleTopics() {
  const prisma = getDatabase();
  const rows = await prisma.article.findMany({
    where: {
      topic: {
        not: "",
      },
    },
    distinct: ["topic"],
    select: {
      topic: true,
    },
    orderBy: {
      topic: "asc",
    },
  });

  return rows.map((row) => row.topic);
}

export async function deleteArticlesByFeedId(feedId) {
  const prisma = getDatabase();
  const result = await prisma.article.deleteMany({
    where: { feedId },
  });
  return Number(result.count || 0);
}

export async function listArticlesForTrends({ since, limit = 400 }) {
  const prisma = getDatabase();
  const rows = await prisma.article.findMany({
    where: {
      pubDate: {
        gte: new Date(toIsoString(since, since)),
      },
    },
    orderBy: {
      pubDate: "desc",
    },
    take: Math.max(1, Number(limit || 400)),
  });

  return rows.map(mapArticleRecord);
}

export async function listPendingArticles(limit = 20) {
  const prisma = getDatabase();
  const rows = await prisma.article.findMany({
    where: {
      OR: [
        { thumbnail: null },
        { thumbnail: "" },
        { summaryShort: "" },
        { fetchStatus: "pending" },
        { fetchStatus: "partial" },
      ],
    },
    orderBy: {
      createdAt: "desc",
    },
    take: Math.max(1, Number(limit || 20)),
  });

  return rows.map(mapArticleRecord);
}

import assert from "node:assert/strict";
import fs from "node:fs";
import {
  articleBelongsToPublisherFeed,
  getPublisherArticleAssociations,
  isStampboxxPublisherArticle,
  isStampboxxPublisherFeed,
} from "../frontend/public/publisher-source-association.js";
import { buildArticleWhere } from "../backend/src/database/articleRepository.js";
import { createArchiveService } from "../backend/src/services/archiveService.js";
import { createFeedSyncSourceGuard } from "../backend/src/services/rssService.js";
import vm from "node:vm";

const stampboxx = Object.freeze({
  id: "777c0f88-d260-44bc-b939-c3adb19c50be",
  name: "Stampboxx",
  rssUrl: "https://stampboxx.com/blogs/articles.atom",
  sourceType: "rss",
  sourceGroup: "Vendors",
});
const alerts = Object.freeze({ id: "f2384cf0-1431-4c68-bb9c-072a9b18b70a", name: "banknotes Google Alert", rssUrl: "https://www.google.com/alerts/feeds/example", sourceType: "rss", sourceGroup: "Google Alerts" });
const nearIdentity = { ...stampboxx, id: "near", rssUrl: "https://stampboxx.com/blogs/articles.atom?copy=1" };
for (const variant of [
  { ...stampboxx, name: " Stampboxx" },
  { ...stampboxx, name: "stampboxx" },
  { ...stampboxx, rssUrl: " https://stampboxx.com/blogs/articles.atom" },
  { ...stampboxx, rssUrl: "https://stampboxx.com/blogs/articles.atom?copy=1" },
]) assert.equal(isStampboxxPublisherFeed(variant), false, "literal source identity rejects whitespace, case, and query variants");
const reportedForeignOwner = Object.freeze({
  id: "b7d9ae5473b538d3c6221f17df604ae3405bcc757f03a8612fa126a2676c14b4",
  feedId: alerts.id,
  canonicalLink: "https://stampboxx.com/blogs/articles/madagascar-commemorative-10-000-and-20-000-ariary-banknotes",
  link: "https://news.google.example/redirect",
  title: "Madagascar Commemorative 10,000 and 20,000 Ariary Banknotes",
  pubDate: "2026-12-03T18:19:29.000Z",
});

assert.equal(isStampboxxPublisherFeed(stampboxx), true, "only the exact stored Stampboxx Atom feed enables publisher association");
assert.equal(isStampboxxPublisherFeed(nearIdentity), false, "a near-identity feed cannot enable publisher association");
assert.equal(reportedForeignOwner.feedId === stampboxx.id, false, "RED: primary-feed-only selection misses the reported foreign-owner article");
assert.equal(articleBelongsToPublisherFeed(reportedForeignOwner, stampboxx), true, "a reported foreign-owner publisher article belongs in Stampboxx selection");
assert.equal(reportedForeignOwner.feedId, alerts.id, "publisher association never rewrites primary feed ownership");
assert.equal(isStampboxxPublisherArticle({ link: "https://stampboxx.com/blogs/articles/valid-without-canonical" }), true, "a valid raw publisher link is allowed when canonical is absent");
assert.equal(isStampboxxPublisherArticle({ canonicalLink: "https://external.example/story", link: "https://stampboxx.com/blogs/articles/local-link" }), false, "an external canonical link overrides a local raw link");
for (const link of [
  "https://stampboxx.com/blogs/articles",
  "https://stampboxx.com/",
  "https://stampboxx.com/products/note",
  "https://stampboxx.com/collections/notes",
  "https://stampboxx.com/policies/privacy",
  "https://stampboxx.com.evil.example/blogs/articles/spoof",
  "https://stampboxx.com@evil.example/blogs/articles/spoof",
  "https://banknotenews.example/blogs/articles/spoof",
  "https://stampboxx.com/blogs/articles/%2e%2e/products/note",
  "https://stampboxx.com/blogs/articles/%2Fencoded",
]) {
  assert.equal(isStampboxxPublisherArticle({ canonicalLink: link }), false, `publisher association rejects ${link}`);
}

const associations = getPublisherArticleAssociations([stampboxx, alerts, nearIdentity], [stampboxx.id]);
assert.equal(associations.length, 1, "only the selected exact publisher feed adds an association");
assert.deepEqual(getPublisherArticleAssociations([stampboxx], [nearIdentity.id]), [], "an unselected or near-identity feed cannot broaden a source query");
const where = buildArticleWhere({ feedId: stampboxx.id, publisherArticleAssociations: associations });
assert.deepEqual(where.OR?.[0], { feedId: { in: [stampboxx.id] } }, "the repository retains normal primary-feed membership in the same predicate");
assert.ok(where.OR?.[1]?.AND, "repository association is constrained to the publisher article path");
assert.ok(where.OR?.[2]?.AND, "repository uses raw link only when canonical is absent");
assert.deepEqual(
  where.OR?.[1]?.AND?.[2]?.NOT?.OR?.[0],
  { canonicalLink: { contains: "\\%" } },
  "RED: canonical publisher guard escapes SQL LIKE percent as a literal"
);
assert.deepEqual(
  where.OR?.[2]?.AND?.[3]?.NOT?.OR?.[0],
  { link: { contains: "\\%" } },
  "RED: raw-link publisher guard escapes SQL LIKE percent as a literal"
);
assert.deepEqual(buildArticleWhere({ archiveFeedScope: true, feedIds: [] }).id, { in: [] }, "an empty scope stays empty and cannot gain publisher articles");
const searchedWhere = buildArticleWhere({ feedId: stampboxx.id, publisherArticleAssociations: associations, archiveSearch: "Madagascar" });
assert.equal(searchedWhere.OR?.length, 3, "publisher membership remains a bounded source predicate when archive search is present");
assert.deepEqual(searchedWhere.AND?.[0]?.OR?.[0], { title: { contains: "Madagascar", mode: "insensitive" } }, "archive search stays an additional filter rather than widening publisher association");

const publisherWhere = buildArticleWhere({ feedId: stampboxx.id, publisherArticleAssociations: associations });

const primary = { id: "primary", feedId: stampboxx.id, canonicalLink: "https://stampboxx.com/blogs/articles/september", link: "https://stampboxx.com/blogs/articles/september", title: "September", pubDate: "2026-09-26T10:00:00.000Z" };
const foreignBhutan = { id: "8e076addd75a37e0ca8517283ae5f923a5352b0787150116b12b1737bed1acce", feedId: alerts.id, canonicalLink: "https://stampboxx.com/blogs/articles/bhutan-unveils-new-ngultrum-banknotes", title: "Bhutan Unveils New Ngultrum Banknotes", pubDate: "2026-11-27T10:46:16.000Z" };
const foreignParaguay = { id: "5a94040509d2a3f4970d8f6b19256479fdeaedc370626165abf516b2f1611d04", feedId: alerts.id, canonicalLink: "https://stampboxx.com/blogs/articles/paraguay-introduces-a-new-family-of-guarani-banknotes-2026", title: "Paraguay Unveils a New Family of Guaraní Banknotes", pubDate: "2026-10-05T14:53:37.000Z" };
const foreignCuba = { id: "60e11f4cf5a00879369dcb519142dbba20b5bd5237cd9464759d3819e6247e84", feedId: alerts.id, canonicalLink: "https://stampboxx.com/blogs/articles/cuba-new-high-denomination-banknotes", title: "Cuba New high-denomination banknotes", pubDate: "2026-03-31T20:41:26.000Z" };
const primaryOlder = { ...primary, id: "primary-older", canonicalLink: "https://stampboxx.com/blogs/articles/older", link: "https://stampboxx.com/blogs/articles/older", title: "Older", pubDate: "2026-09-20T10:00:00.000Z" };
const primaryArchive = { ...primary, id: "primary-archive", canonicalLink: "https://stampboxx.com/blogs/articles/archive", link: "https://stampboxx.com/blogs/articles/archive", title: "Archive", pubDate: "2026-09-10T10:00:00.000Z" };
const unrelated = { id: "unrelated", feedId: alerts.id, canonicalLink: "https://banknotenews.example/article", title: "Unrelated", pubDate: "2026-12-03T10:00:00.000Z" };
const records = [reportedForeignOwner, foreignBhutan, foreignParaguay, foreignCuba, primary, primaryOlder, primaryArchive, unrelated];
assert.equal(
  records.filter((record) => record.feedId === stampboxx.id && new Date(record.pubDate) >= new Date("2026-11-04T12:00:00.000Z")).length,
  0,
  "RED: the old direct-feed Last 30 query returns zero Stampboxx rows"
);

function matchesWhere(record, where) {
  return Object.entries(where).every(([key, value]) => {
    if (key === "AND") return value.every((condition) => matchesWhere(record, condition));
    if (key === "OR") return value.some((condition) => matchesWhere(record, condition));
    if (key === "NOT") return !matchesWhere(record, value);
    const actual = record[key] === undefined && (key === "canonicalLink" || key === "link") ? null : record[key];
    if (value && typeof value === "object") {
      if (value.in) return value.in.includes(actual);
      if (value.startsWith) return String(actual || "").startsWith(value.startsWith);
      if (value.contains) {
        const literal = String(value.contains).replaceAll("\\%", "%").replaceAll("\\_", "_");
        return String(actual || "").toLowerCase().includes(literal.toLowerCase());
      }
    }
    return actual === value;
  });
}
function matchesScope(record, filters) {
  const { excludeDuplicates, excludeArchiveLinkOnlyPlaceholders, excludeRetiredGenericAggregateFeeds, since, ...sourceFilters } = filters;
  const where = buildArticleWhere(sourceFilters);
  delete where.pubDate;
  return matchesWhere(record, where);
}
for (const [label, article, expectedPublisher] of [
  ["absent canonical fallback", { feedId: alerts.id, link: "https://stampboxx.com/blogs/articles/fallback" }, true],
  ["empty canonical fallback", { feedId: alerts.id, canonicalLink: "", link: "https://stampboxx.com/blogs/articles/empty-fallback" }, true],
  ["external canonical", { feedId: alerts.id, canonicalLink: "https://external.example/story", link: "https://stampboxx.com/blogs/articles/local" }, false],
  ["spoof host", { feedId: alerts.id, canonicalLink: "https://stampboxx.com.evil.example/blogs/articles/story" }, false],
  ["credentials spoof", { feedId: alerts.id, canonicalLink: "https://stampboxx.com@evil.example/blogs/articles/story" }, false],
  ["article listing trailing slash", { feedId: alerts.id, canonicalLink: "https://stampboxx.com/blogs/articles/" }, false],
  ["bare listing prefix", { feedId: alerts.id, canonicalLink: "https://stampboxx.com/blogs/articles" }, false],
  ["path traversal", { feedId: alerts.id, canonicalLink: "https://stampboxx.com/blogs/articles/../products/note" }, false],
  ["encoded path", { feedId: alerts.id, canonicalLink: "https://stampboxx.com/blogs/articles/%2Fencoded" }, false],
  ["different primary feed", { feedId: "other-feed", canonicalLink: "https://stampboxx.com/blogs/articles/foreign" }, true],
]) {
  assert.equal(articleBelongsToPublisherFeed(article, stampboxx), expectedPublisher, `${label} has the expected helper membership`);
  assert.equal(
    matchesWhere(article, publisherWhere),
    article.feedId === stampboxx.id || expectedPublisher,
    `${label} has real buildArticleWhere parity with publisher association and normal primary ownership`
  );
}
let listFilters;
let countFilters;
const archive = createArchiveService({
  now: () => new Date("2026-12-04T12:00:00.000Z"),
  resolveFeedScope: async () => ({ feedIds: [stampboxx.id], publisherArticleAssociations: associations }),
  repository: {
    listArchivePage: async ({ filters, cursor, limit }) => {
      listFilters = filters;
      return records.filter((record) => new Date(record.pubDate) >= filters.since && matchesScope(record, filters))
        .filter((record) => !cursor || record.pubDate < cursor.pubDate || (record.pubDate === cursor.pubDate && record.id < cursor.id))
        .sort((a, b) => b.pubDate.localeCompare(a.pubDate) || b.id.localeCompare(a.id)).slice(0, limit);
    },
    countArchiveArticles: async (filters) => {
      countFilters = filters;
      return records.filter((record) => new Date(record.pubDate) >= filters.since && matchesScope(record, filters)).length;
    },
  },
});
const last30 = await archive.read({ scope: "30", feedId: stampboxx.id, limit: "10" });
assert.equal(last30.total, 2, "Last 30 days includes the two current Stampboxx publisher articles without unrelated alerts");
assert.deepEqual(last30.items.map(({ id }) => id), [reportedForeignOwner.id, foreignBhutan.id], "archive list uses the virtual association without changing card ids or ownership");
assert.deepEqual(listFilters.publisherArticleAssociations, countFilters.publisherArticleAssociations, "archive list and count share identical publisher membership");
const searchedArchive = await archive.read({ scope: "30", feedId: stampboxx.id, q: "Madagascar", limit: "10" });
assert.equal(searchedArchive.total, 1, "archive search remains scoped to the virtual publisher membership");
assert.equal(searchedArchive.items[0].id, reportedForeignOwner.id, "archive search preserves the original foreign-owner article id");
const last7 = records.filter((record) => new Date(record.pubDate) >= new Date("2026-11-27T12:00:00.000Z") && (record.feedId === stampboxx.id || articleBelongsToPublisherFeed(record, stampboxx)));
assert.equal(last7.length, 1, "Last 7 days keeps its period semantics");
const archive90 = await archive.read({ scope: "90", sourceGroup: "Vendors", feedIds: stampboxx.id, limit: "2" });
assert.equal(archive90.total, 6, "Archive 90 days includes its three primary rows plus three foreign-owner publisher rows exactly once");
assert.ok(archive90.nextCursor, "the scoped archive retains cursor pagination");
const archive90Page2 = await archive.read({ scope: "90", sourceGroup: "Vendors", feedIds: stampboxx.id, limit: "2", cursor: archive90.nextCursor });
assert.equal(archive90Page2.items.length, 2, "cursor pagination remains scoped to the same publisher membership");

const appSource = fs.readFileSync(new URL("../frontend/public/app.js", import.meta.url), "utf8");

function extractAppFunction(name) {
  const start = appSource.search(new RegExp(`^function ${name}\\(`, "m"));
  assert.ok(start >= 0, `expected ${name} in app.js`);
  let depth = 0;
  for (let index = appSource.indexOf("{", start); index < appSource.length; index += 1) {
    if (appSource[index] === "{") depth += 1;
    if (appSource[index] === "}" && --depth === 0) return appSource.slice(start, index + 1);
  }
  throw new Error(`could not extract ${name}`);
}

const dashboardContext = {
  state: { feeds: [stampboxx, alerts], filters: { sourceGroup: "Vendors" } },
  articleBelongsToPublisherFeed,
  getUniqueFeedIdentity: (feed) => feed?.id || "",
  getSelectedFeedResolution: () => ({ selectedFeed: stampboxx, selectedFeedId: stampboxx.id, selectedSourceId: "", selectedExactUrl: "" }),
  getArticleFeedIdentityInfo: (article) => ({ feedId: article.feedId, sourceId: "", exactFeedUrl: "" }),
  debugFeedFilterLog: () => {},
  resolveFeedByIdentity: (id) => [stampboxx, alerts].find((feed) => feed.id === id),
  normalizeSourceGroup: (value) => String(value || "").trim(),
  getFeedGroupName: (feed) => feed?.sourceGroup || "",
};
vm.createContext(dashboardContext);
for (const name of ["articleBelongsToSelectedFeed", "articleMatchesSelectedSourceGroup"]) {
  vm.runInContext(extractAppFunction(name), dashboardContext);
}
assert.equal(dashboardContext.articleBelongsToSelectedFeed(reportedForeignOwner, stampboxx).matched, true, "actual selected-feed callback includes the foreign-owner publisher article");
assert.equal(dashboardContext.articleMatchesSelectedSourceGroup(reportedForeignOwner, "Vendors"), true, "actual source-group callback includes the foreign-owner publisher article");
assert.equal(dashboardContext.articleMatchesSelectedSourceGroup(unrelated, "Vendors"), false, "actual source-group callback rejects unrelated alerts");

function deferred() {
  let resolve;
  const promise = new Promise((nextResolve) => { resolve = nextResolve; });
  return { promise, resolve };
}
{
  let stored = { id: "sync-source", rssUrl: "https://old.example/", sourceType: "website", isActive: true };
  const pending = deferred();
  const guard = createFeedSyncSourceGuard({ getFeedById: async () => stored });
  const guarded = guard.fetchCurrentItems({ ...stored }, async (current) => {
    assert.equal(current.rssUrl, "https://old.example/", "unchanged queued source fetches its authoritative config");
    return pending.promise;
  });
  stored = { ...stored, rssUrl: "https://new.example/", sourceType: "rss" };
  pending.resolve([{ title: "obsolete website item" }]);
  assert.deepEqual(await guarded, { skipped: true, reason: "source-config-changed" }, "deferred extraction changing settings skips replacement and ingestion");
}
{
  const stored = { id: "sync-source", rssUrl: "https://fresh.example/feed.xml", sourceType: "rss", isActive: true };
  const guard = createFeedSyncSourceGuard({ getFeedById: async () => stored });
  const result = await guard.fetchCurrentItems({ id: stored.id, rssUrl: "https://stale.example/", sourceType: "website" }, async (current) => {
    assert.equal(current.rssUrl, stored.rssUrl, "queued stale snapshot switches to current config before fetch");
    return [{ title: "fresh item" }];
  });
  assert.equal(result.feed, stored, "unchanged current config reaches normal ingestion path");
  assert.deepEqual(result.items, [{ title: "fresh item" }], "unchanged current config preserves fetched items");
  assert.equal(await guard.isCurrentSourceConfig(stored), true, "unchanged current config is allowed through the apply boundary");
}

console.log("Stampboxx source linkage checks passed.");

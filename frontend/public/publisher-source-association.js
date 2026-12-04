const STAMPBOXX_RSS_URL = "https://stampboxx.com/blogs/articles.atom";
const STAMPBOXX_ARTICLE_PREFIX = "https://stampboxx.com/blogs/articles/";

function normalizeArticleValue(value) {
  return String(value || "").trim();
}

export function isStampboxxPublisherFeed(feed) {
  // This is intentionally an exact stored-feed identity, rather than a domain
  // match. It keeps a similarly named or configured feed from widening scope.
  return feed?.name === "Stampboxx" &&
    feed?.rssUrl === STAMPBOXX_RSS_URL &&
    feed?.sourceType === "rss" &&
    feed?.sourceGroup === "Vendors";
}

export function isStampboxxPublisherArticle(article) {
  // A canonical URL is authoritative: do not fall back to an aggregator link
  // when a publisher article has an external canonical URL.
  const canonicalLink = normalizeArticleValue(article?.canonicalLink);
  const candidate = canonicalLink || normalizeArticleValue(article?.link);
  if (!candidate || !candidate.startsWith(STAMPBOXX_ARTICLE_PREFIX)) return false;

  try {
    const url = new URL(candidate);
    return url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      url.hostname === "stampboxx.com" &&
      !url.port &&
      url.pathname.startsWith("/blogs/articles/") &&
      url.pathname.slice("/blogs/articles/".length).length > 0 &&
      !url.pathname.includes("%");
  } catch {
    return false;
  }
}

export function articleBelongsToPublisherFeed(article, feed) {
  return isStampboxxPublisherFeed(feed) && isStampboxxPublisherArticle(article);
}

export function getPublisherArticleAssociations(feeds, selectedFeedIds) {
  const selectedIds = new Set((Array.isArray(selectedFeedIds) ? selectedFeedIds : [])
    .map((id) => String(id || "").trim())
    .filter(Boolean));
  if (!selectedIds.size) return [];

  return (Array.isArray(feeds) ? feeds : [])
    .filter((feed) => selectedIds.has(String(feed?.id || "").trim()) && isStampboxxPublisherFeed(feed))
    .map(() => ({
      canonicalPrefix: STAMPBOXX_ARTICLE_PREFIX,
      linkPrefix: STAMPBOXX_ARTICLE_PREFIX,
    }));
}

import { canonicalizeUrl, sanitizeFeedText } from "../../utils/text.js";
import { fetchAndParseRss } from "./rssFeedExtractor.js";

export async function extractGovUkNewsItems(feed, $, pageUrl, {
  resolveRelativeWebsiteLink,
  resolveItemLink,
  matchesWebsiteSourceCandidatePolicy,
}) {
  const atomHref = $('link[rel="alternate"][type="application/atom+xml"]').first().attr("href") || "";
  const atomUrl = resolveRelativeWebsiteLink(atomHref, pageUrl);
  if (!atomUrl) {
    return [];
  }

  const parsedFeed = await fetchAndParseRss(atomUrl);
  const rawItems = Array.isArray(parsedFeed.items) ? parsedFeed.items : [];
  const seenLinks = new Set();

  return rawItems
    .map((item) => {
      const link = resolveItemLink(item);
      const canonicalLink = canonicalizeUrl(link);
      if (!link || !canonicalLink || seenLinks.has(canonicalLink)) {
        return null;
      }
      if (!matchesWebsiteSourceCandidatePolicy(feed, link)) {
        return null;
      }

      seenLinks.add(canonicalLink);
      return {
        title: sanitizeFeedText(item.title, ""),
        link,
        isoDate: item.isoDate || item.pubDate || "",
        contentSnippet: sanitizeFeedText(item.contentSnippet || item.summary || item.content || "", ""),
        author: sanitizeFeedText(item.creator || item.author || "", ""),
        source: "gov.uk",
      };
    })
    .filter((item) => item && item.title);
}

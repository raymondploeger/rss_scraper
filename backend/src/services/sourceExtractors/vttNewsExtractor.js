import { articleMatchesSourceRelevanceRule } from "../sourceRelevanceService.js";
import { canonicalizeUrl, sanitizeFeedText } from "../../utils/text.js";

export async function extractVttNewsItems(feed, $, pageUrl, {
  resolveRelativeWebsiteLink,
  matchesWebsiteSourceCandidatePolicy,
  parseWebsiteDate,
  parseWebsiteDateFromText,
  fetchWebsitePublishedDateForLink,
  shouldBypassDedicatedVendorSourceRelevance,
  getSourceName,
  logTrackedVendorWebsiteFeedState,
}) {
  const discoveredCandidates = [];
  const seenLinks = new Set();

  $(".view--news-and-ideas .views-row, .views-infinite-scroll-content-wrapper .views-row")
    .toArray()
    .forEach((block) => {
      const node = $(block);
      const href = node.find("a.card__url[href*='/en/news-and-ideas/']").first().attr("href") || "";
      const link = resolveRelativeWebsiteLink(href, pageUrl);
      if (!matchesWebsiteSourceCandidatePolicy(feed, link)) {
        return;
      }
      const canonicalLink = canonicalizeUrl(link);
      if (!canonicalLink || seenLinks.has(canonicalLink)) {
        return;
      }

      const rawText = sanitizeFeedText(node.text(), "");
      const text = sanitizeFeedText(node.find(".node__title, .card__title--content").first().text(), "");
      if (!text) {
        return;
      }

      seenLinks.add(canonicalLink);
      discoveredCandidates.push({
        title: text,
        link,
        excerpt: sanitizeFeedText(node.find(".card__body, .card__content").text(), ""),
        date:
          parseWebsiteDate(node.find(".published-at time").first().attr("datetime") || "") ||
          parseWebsiteDateFromText(node.find(".published-at time").first().text()) ||
          parseWebsiteDateFromText(rawText),
      });
    });

  const validatedItems = [];
  for (const candidate of discoveredCandidates) {
    const resolvedDate = candidate.date || (await fetchWebsitePublishedDateForLink(candidate.link));
    if (!shouldBypassDedicatedVendorSourceRelevance(feed) && !articleMatchesSourceRelevanceRule(feed, {
      title: candidate.title,
      link: candidate.link,
      contentSnippet: candidate.excerpt || "",
    })) {
      continue;
    }

    validatedItems.push({
      title: candidate.title,
      link: candidate.link,
      isoDate: resolvedDate ? resolvedDate.toISOString() : "",
      contentSnippet: candidate.excerpt || "",
      author: "",
      source: getSourceName(candidate.link),
    });
  }

  logTrackedVendorWebsiteFeedState(feed, "extract-vtt-complete", {
    discoveredCount: discoveredCandidates.length,
    validatedCount: validatedItems.length,
    pageUrl,
  });

  return validatedItems;
}

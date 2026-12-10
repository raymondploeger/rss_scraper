import { articleMatchesSourceRelevanceRule } from "../sourceRelevanceService.js";
import { canonicalizeUrl, sanitizeFeedText } from "../../utils/text.js";

function buildLandqartNewsCandidate($, anchor, pageUrl, {
  resolveRelativeWebsiteLink,
  findNearbyWebsiteHeadingText,
  isGenericWebsiteActionLabel,
  findNearbyWebsiteDate,
  parseWebsiteDate,
  parseWebsiteDateFromText,
}) {
  const node = $(anchor);
  const href = node.attr("href") || "";
  const link = resolveRelativeWebsiteLink(href, pageUrl);
  if (!link) {
    return null;
  }

  const title =
    findNearbyWebsiteHeadingText($, node) ||
    (isGenericWebsiteActionLabel(node.text()) ? "" : sanitizeFeedText(node.text(), ""));
  const excerpt =
    sanitizeFeedText(node.prevAll("p").first().text(), "") ||
    sanitizeFeedText(node.closest("li, article, div").find("p").first().text(), "");
  const date =
    findNearbyWebsiteDate($, node) ||
    parseWebsiteDate(node.closest("li, article, div").find("time").first().attr("datetime") || "") ||
    parseWebsiteDateFromText(node.prevAll().text()) ||
    parseWebsiteDateFromText(node.closest("li, article, div").text());

  return {
    title,
    link,
    excerpt,
    date,
  };
}

export async function extractLandqartNewsItems(feed, $, pageUrl, {
  resolveRelativeWebsiteLink,
  matchesWebsiteSourceCandidatePolicy,
  findNearbyWebsiteHeadingText,
  isGenericWebsiteActionLabel,
  findNearbyWebsiteDate,
  parseWebsiteDate,
  parseWebsiteDateFromText,
  shouldBypassDedicatedVendorSourceRelevance,
  getSourceName,
  logTrackedVendorWebsiteFeedState,
}) {
  const discoveredCandidates = [];
  const seenLinks = new Set();

  $("main a[href*='/en/stories/news/'], a[href*='/en/stories/news/']")
    .toArray()
    .forEach((anchor) => {
      const href = $(anchor).attr("href") || "";
      const link = resolveRelativeWebsiteLink(href, pageUrl);
      if (!matchesWebsiteSourceCandidatePolicy(feed, link)) {
        return;
      }

      const canonicalLink = canonicalizeUrl(link);
      if (!canonicalLink || seenLinks.has(canonicalLink)) {
        return;
      }

      const candidate = buildLandqartNewsCandidate($, anchor, pageUrl, {
        resolveRelativeWebsiteLink,
        findNearbyWebsiteHeadingText,
        isGenericWebsiteActionLabel,
        findNearbyWebsiteDate,
        parseWebsiteDate,
        parseWebsiteDateFromText,
      });
      if (!candidate?.title || !candidate.link) {
        return;
      }

      seenLinks.add(canonicalLink);
      discoveredCandidates.push(candidate);
    });

  const validatedItems = [];
  for (const candidate of discoveredCandidates) {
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
      isoDate: candidate.date ? candidate.date.toISOString() : "",
      contentSnippet: candidate.excerpt || "",
      author: "",
      source: getSourceName(candidate.link),
    });
  }

  logTrackedVendorWebsiteFeedState(feed, "extract-landqart-complete", {
    discoveredCount: discoveredCandidates.length,
    validatedCount: validatedItems.length,
    pageUrl,
  });

  return validatedItems;
}

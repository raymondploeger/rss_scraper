import { canonicalizeUrl, sanitizeFeedText } from "../../utils/text.js";

export async function extractKinegramInsightsItems(feed, $, pageUrl, {
  resolveRelativeWebsiteLink,
  matchesWebsiteSourceCandidatePolicy,
  findNearbyWebsiteHeadingText,
  findNearbyWebsiteDate,
  validateWebsiteArticleCandidate,
  fetchWebsitePublishedDateForLink,
  getSourceName,
  logTrackedVendorWebsiteFeedState,
}) {
  const discoveredCandidates = [];
  const seenLinks = new Set();

  $("a[href*='/events-insights/details/']")
    .toArray()
    .forEach((anchor) => {
      const node = $(anchor);
      const href = node.attr("href") || "";
      const link = resolveRelativeWebsiteLink(href, pageUrl);
      if (!matchesWebsiteSourceCandidatePolicy(feed, link)) {
        return;
      }
      const canonicalLink = canonicalizeUrl(link);
      if (!canonicalLink || seenLinks.has(canonicalLink)) {
        return;
      }

      const title =
        sanitizeFeedText(node.text(), "") ||
        sanitizeFeedText(node.attr("title"), "") ||
        findNearbyWebsiteHeadingText($, node);
      if (!title) {
        return;
      }

      seenLinks.add(canonicalLink);
      discoveredCandidates.push({
        title,
        link,
        excerpt: sanitizeFeedText(node.closest("article, li, div").text(), "").replace(title, "").trim(),
        date: findNearbyWebsiteDate($, node),
      });
    });

  const validatedItems = [];
  for (const candidate of discoveredCandidates) {
    const validated = await validateWebsiteArticleCandidate(candidate.link, candidate.title).catch(() => null);
    if (!validated?.accepted) {
      continue;
    }

    const resolvedLink = validated.canonicalLink || candidate.link;
    if (!String(resolvedLink || "").includes("/events-insights/details/")) {
      continue;
    }

    const resolvedDate =
      (validated.isoDate ? new Date(validated.isoDate) : null) ||
      (await fetchWebsitePublishedDateForLink(resolvedLink)) ||
      candidate.date;

    validatedItems.push({
      title: validated.title || candidate.title,
      link: resolvedLink,
      isoDate: resolvedDate ? resolvedDate.toISOString() : "",
      image: validated.image || "",
      contentSnippet: validated.contentSnippet || candidate.excerpt || "",
      author: "",
      source: getSourceName(resolvedLink),
    });
  }

  logTrackedVendorWebsiteFeedState(feed, "extract-kinegram-complete", {
    discoveredCount: discoveredCandidates.length,
    validatedCount: validatedItems.length,
    pageUrl,
  });

  return validatedItems;
}

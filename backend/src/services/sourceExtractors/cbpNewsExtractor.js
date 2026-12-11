import { canonicalizeUrl, sanitizeFeedText } from "../../utils/text.js";

export async function extractCbpNewsItems(feed, $, pageUrl, {
  resolveRelativeWebsiteLink,
  matchesWebsiteSourceCandidatePolicy,
  findNearbyWebsiteHeadingText,
  findNearbyWebsiteDate,
  validateWebsiteArticleCandidate,
  getSourceName,
}) {
  const discoveredCandidates = [];
  const seenLinks = new Set();

  $("a[href*='/newsroom/']")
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
      if (!title || title.toLowerCase() === "media releases") {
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

    validatedItems.push({
      title: validated.title || candidate.title,
      link: candidate.link,
      isoDate: validated.isoDate || (candidate.date ? candidate.date.toISOString() : ""),
      image: validated.image || "",
      contentSnippet: validated.contentSnippet || candidate.excerpt || "",
      author: "",
      source: getSourceName(candidate.link),
    });
  }

  return validatedItems;
}

import * as cheerio from "cheerio";
import { articleMatchesSourceRelevanceRule } from "../sourceRelevanceService.js";
import { canonicalizeUrl, sanitizeFeedText } from "../../utils/text.js";

export async function extractPolyvantisPressItems(feed, $, pageUrl, {
  resolveRelativeWebsiteLink,
  matchesWebsiteSourceCandidatePolicy,
  parseWebsiteDateFromText,
  fetchWebsiteHtml,
  extractWebsiteArticleBody,
  extractWebsitePublishedDate,
  fetchWebsitePublishedDateForLink,
  shouldBypassDedicatedVendorSourceRelevance,
  getSourceName,
  logTrackedVendorWebsiteFeedState,
}) {
  const discoveredCandidates = [];
  const seenLinks = new Set();

  $(".mod_newsarchive a[href*='/en/press/'], main a[href*='/en/press/']")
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

      const container = node.closest("article, li, div");
      const rawText = sanitizeFeedText(
        container.text() || node.text(),
        ""
      );
      const dateMatch = rawText.match(/\b\d{1,2}\.\s+[A-Za-z]+\s+\d{4}\b/);
      const title =
        sanitizeFeedText(node.attr("title"), "") ||
        sanitizeFeedText(node.find("h1, h2, h3, h4").first().text(), "") ||
        sanitizeFeedText(container.find("h1, h2, h3, h4").first().text(), "") ||
        sanitizeFeedText(node.text(), "");
      if (!title || title.toLowerCase() === "more") {
        return;
      }

      seenLinks.add(canonicalLink);
      discoveredCandidates.push({
        title,
        link,
        excerpt:
          sanitizeFeedText(container.find("p").first().text(), "") ||
          sanitizeFeedText(rawText.replace(title, "").replace(/\s*More\s*$/i, ""), "") ||
          title,
        date:
          parseWebsiteDateFromText(container.find(".plexiglas-teaser__date").first().text()) ||
          parseWebsiteDateFromText(dateMatch?.[0] || ""),
      });
    });

  const validatedItems = [];
  for (const candidate of discoveredCandidates) {
    const resolvedCandidate = await (async () => {
      try {
        const response = await fetchWebsiteHtml(candidate.link);
        const fetchedUrl = response.request?.res?.responseUrl || candidate.link;
        const html = String(response.data || "");
        if (!html) {
          return candidate;
        }

        const articlePage = cheerio.load(html);
        const canonicalHref =
          articlePage("link[rel='canonical']").first().attr("href") ||
          articlePage('link[rel="canonical"]').first().attr("href") ||
          fetchedUrl;
        const resolvedLink = resolveRelativeWebsiteLink(canonicalHref, fetchedUrl) || fetchedUrl;
        if (
          !matchesWebsiteSourceCandidatePolicy(feed, resolvedLink) ||
          String(resolvedLink).toLowerCase().includes("-copy")
        ) {
          return null;
        }

        const resolvedTitle =
          sanitizeFeedText(articlePage("h1").first().text(), "") ||
          sanitizeFeedText(articlePage('meta[property="og:title"]').attr("content"), "") ||
          sanitizeFeedText(articlePage("title").first().text(), "") ||
          candidate.title;
        const resolvedExcerpt =
          extractWebsiteArticleBody(articlePage) ||
          sanitizeFeedText(articlePage('meta[property="og:description"]').attr("content"), "") ||
          candidate.excerpt ||
          resolvedTitle;
        const resolvedDate =
          extractWebsitePublishedDate(articlePage, resolvedLink) ||
          candidate.date ||
          null;

        return {
          ...candidate,
          title: resolvedTitle || candidate.title,
          link: resolvedLink,
          excerpt: resolvedExcerpt || candidate.excerpt || "",
          date: resolvedDate,
        };
      } catch {
        return null;
      }
    })();

    if (!resolvedCandidate?.title || !resolvedCandidate.link) {
      continue;
    }

    const resolvedDate = resolvedCandidate.date || (await fetchWebsitePublishedDateForLink(resolvedCandidate.link));
    if (!shouldBypassDedicatedVendorSourceRelevance(feed) && !articleMatchesSourceRelevanceRule(feed, {
      title: resolvedCandidate.title,
      link: resolvedCandidate.link,
      contentSnippet: resolvedCandidate.excerpt || "",
    })) {
      continue;
    }

    validatedItems.push({
      title: resolvedCandidate.title,
      link: resolvedCandidate.link,
      isoDate: resolvedDate ? resolvedDate.toISOString() : "",
      contentSnippet: resolvedCandidate.excerpt || "",
      author: "",
      source: getSourceName(resolvedCandidate.link),
    });
  }

  logTrackedVendorWebsiteFeedState(feed, "extract-polyvantis-complete", {
    discoveredCount: discoveredCandidates.length,
    validatedCount: validatedItems.length,
    pageUrl,
  });

  return validatedItems;
}

import * as cheerio from "cheerio";
import { articleMatchesSourceRelevanceRule } from "../sourceRelevanceService.js";
import { canonicalizeUrl, sanitizeFeedText } from "../../utils/text.js";

const LINXENS_NEWS_AJAX_URL = "https://www.linxens.com/en/ajax/news-events";

export async function extractLinxensNewsItems(feed, $, pageUrl, {
  fetchWebsiteHtml,
  resolveRelativeWebsiteLink,
  matchesWebsiteSourceCandidatePolicy,
  resolveFeedImageCandidate,
  parseWebsiteDateFromText,
  fetchWebsitePublishedDateForLink,
  shouldBypassDedicatedVendorSourceRelevance,
  getSourceName,
  logTrackedVendorWebsiteFeedState,
}) {
  const discoveredCandidates = [];
  const seenLinks = new Set();
  let currentPage = 1;
  let totalPages = 1;

  while (currentPage <= totalPages) {
    const pageUrlWithPagination = `${LINXENS_NEWS_AJAX_URL}?page=${currentPage}`;
    const response = await fetchWebsiteHtml(pageUrlWithPagination);
    const ajaxHtml = String(response.data || "");
    const ajax$ = cheerio.load(ajaxHtml);

    const discoveredPageCandidates = [];
    ajax$("article.my-3, article.item")
      .toArray()
      .forEach((block) => {
        const node = ajax$(block);
        const href = node.find("a[href*='/en/news-events/']").first().attr("href") || "";
        const link = resolveRelativeWebsiteLink(href, LINXENS_NEWS_AJAX_URL);
        if (!matchesWebsiteSourceCandidatePolicy(feed, link)) {
          return;
        }
        const canonicalLink = canonicalizeUrl(link);
        if (!canonicalLink || seenLinks.has(canonicalLink)) {
          return;
        }

        const text =
          sanitizeFeedText(node.find("h3").first().text(), "") ||
          sanitizeFeedText(node.find("a[href*='/en/news-events/']").first().text(), "");
        if (!text) {
          return;
        }

        const image = resolveFeedImageCandidate(link, node.find("img").first().attr("src") || "");
        seenLinks.add(canonicalLink);
        discoveredPageCandidates.push({
          title: text,
          link,
          excerpt: sanitizeFeedText(node.find("p").first().text(), ""),
          date: parseWebsiteDateFromText(node.find(".small.upper.green").first().text()),
          image,
        });
      });

    const paginationPages = ajax$("a[data-page]")
      .toArray()
      .map((element) => Number.parseInt(String(ajax$(element).attr("data-page") || ""), 10))
      .filter((value) => Number.isFinite(value) && value > 0);
    totalPages = Math.max(totalPages, paginationPages.length ? Math.max(...paginationPages) : currentPage);
    discoveredCandidates.push(...discoveredPageCandidates);

    if (!discoveredPageCandidates.length && currentPage > 1) {
      break;
    }

    currentPage += 1;
  }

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
      image: candidate.image || "",
      author: "",
      source: getSourceName(candidate.link),
    });
  }

  logTrackedVendorWebsiteFeedState(feed, "extract-linxens-complete", {
    discoveredCount: discoveredCandidates.length,
    validatedCount: validatedItems.length,
    pageUrl,
  });

  return validatedItems;
}

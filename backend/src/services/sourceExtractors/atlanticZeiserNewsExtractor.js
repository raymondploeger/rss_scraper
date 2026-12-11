import * as cheerio from "cheerio";
import { articleMatchesSourceRelevanceRule } from "../sourceRelevanceService.js";
import { canonicalizeUrl, sanitizeFeedText } from "../../utils/text.js";

export const ATLANTIC_ZEISER_NEWS_URL = "https://www.atlanticzeiser.com/en/news";
const ATLANTIC_ZEISER_MAX_ARCHIVE_PAGES = 3;
const ATLANTIC_ZEISER_MAX_CANDIDATES = 24;

export async function extractAtlanticZeiserNewsItems(feed, $, pageUrl, {
  resolveRelativeWebsiteLink,
  matchesWebsiteSourceCandidatePolicy,
  pickImageFromSrcset,
  parseWebsiteDate,
  parseWebsiteDateFromText,
  resolveFeedImageCandidate,
  fetchWebsiteHtml,
  shouldBypassDedicatedVendorSourceRelevance,
  validateWebsiteArticleCandidate,
  isLikelyGenericMetadataImage,
  getSourceName,
  logTrackedVendorWebsiteFeedState,
}) {
  const discoveredCandidates = [];
  const seenLinks = new Set();

  const collectCandidatesFromPage = (page$, currentPageUrl) => {
    let pageCandidateCount = 0;

    page$(".view-content .views-row, .views-row")
      .toArray()
      .forEach((block) => {
        const node = page$(block);
        const anchor = node.find("a.news-block[href*='/en/news/']").first();
        const href = anchor.attr("href") || "";
        const link = resolveRelativeWebsiteLink(href, currentPageUrl);
        if (!matchesWebsiteSourceCandidatePolicy(feed, link)) {
          return;
        }

        const canonicalLink = canonicalizeUrl(link);
        if (!canonicalLink || seenLinks.has(canonicalLink)) {
          return;
        }

        const title =
          sanitizeFeedText(node.find(".field--name-title").first().text(), "") ||
          sanitizeFeedText(anchor.find("h1, h2, h3, h4").first().text(), "") ||
          sanitizeFeedText(anchor.text(), "");
        if (!title) {
          return;
        }

        const imageNode = node.find(".bg-cover img, img").first();
        const image =
          pickImageFromSrcset(imageNode.attr("srcset") || imageNode.attr("data-srcset") || "") ||
          imageNode.attr("src") ||
          imageNode.attr("data-src") ||
          "";

        seenLinks.add(canonicalLink);
        pageCandidateCount += 1;
        discoveredCandidates.push({
          title,
          link,
          excerpt: sanitizeFeedText(anchor.text(), "").replace(title, "").replace(/show more/i, "").trim(),
          date:
            parseWebsiteDate(anchor.find("time").first().attr("datetime") || "") ||
            parseWebsiteDateFromText(anchor.find("time").first().text()) ||
            parseWebsiteDateFromText(node.find("time").first().text()),
          image: resolveFeedImageCandidate(link, image),
        });
      });

    return pageCandidateCount;
  };

  const pagesScanned = [{ page: 0, url: pageUrl, candidates: collectCandidatesFromPage($, pageUrl) }];
  for (let page = 1; page < ATLANTIC_ZEISER_MAX_ARCHIVE_PAGES; page += 1) {
    if (discoveredCandidates.length >= ATLANTIC_ZEISER_MAX_CANDIDATES) {
      break;
    }

    const archiveUrl = `${ATLANTIC_ZEISER_NEWS_URL}?page=${page}`;
    const pageResponse = await fetchWebsiteHtml(archiveUrl).catch((error) => {
      console.warn(`[ATLANTIC_ZEISER] failed to inspect ${archiveUrl}:`, error?.message || error);
      return null;
    });
    if (!pageResponse) {
      break;
    }

    const archivePageUrl = pageResponse.request?.res?.responseUrl || archiveUrl;
    const page$ = cheerio.load(String(pageResponse.data || ""));
    const pageCandidates = collectCandidatesFromPage(page$, archivePageUrl);
    pagesScanned.push({ page, url: archivePageUrl, candidates: pageCandidates });
    if (!pageCandidates) {
      break;
    }
  }

  const validatedItems = [];
  for (const candidate of discoveredCandidates.slice(0, ATLANTIC_ZEISER_MAX_CANDIDATES)) {
    if (!shouldBypassDedicatedVendorSourceRelevance(feed) && !articleMatchesSourceRelevanceRule(feed, {
      title: candidate.title,
      link: candidate.link,
      contentSnippet: candidate.excerpt || "",
    })) {
      continue;
    }

    const validated = await validateWebsiteArticleCandidate(candidate.link, candidate.title).catch((error) => {
      console.warn(`Website article validation failed for ${candidate.link}:`, error?.message || error);
      return null;
    });
    if (!validated?.accepted) {
      continue;
    }

    const validatedImage = isLikelyGenericMetadataImage(validated.image) ? "" : validated.image;
    const contentSnippet =
      String(validated.contentSnippet || "").length >= String(candidate.excerpt || "").length
        ? validated.contentSnippet
        : candidate.excerpt;

    validatedItems.push({
      title: validated.title || candidate.title,
      link: candidate.link,
      isoDate: validated.isoDate || (candidate.date ? candidate.date.toISOString() : ""),
      image: candidate.image || validatedImage || "",
      contentSnippet: contentSnippet || "",
      author: "",
      source: getSourceName(candidate.link),
    });
  }

  logTrackedVendorWebsiteFeedState(feed, "extract-atlantic-zeiser-complete", {
    discoveredCount: discoveredCandidates.length,
    validatedCount: validatedItems.length,
    pagesScanned: pagesScanned.length,
    pageUrl,
  });

  return validatedItems;
}

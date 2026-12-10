import * as cheerio from "cheerio";
import { articleMatchesSourceRelevanceRule } from "../sourceRelevanceService.js";
import { canonicalizeUrl, sanitizeFeedText } from "../../utils/text.js";

export const KOENIG_BAUER_PRESS_RELEASES_URL = "https://www.koenig-bauer.com/en/newsroom/press-releases";
const KOENIG_BAUER_MAX_ARCHIVE_PAGES = 4;
const KOENIG_BAUER_MAX_CANDIDATES = 28;

export async function extractKoenigBauerPressReleaseItems(feed, $, pageUrl, {
  resolveRelativeWebsiteLink,
  matchesWebsiteSourceCandidatePolicy,
  pickImageFromSrcset,
  parseWebsiteDate,
  parseWebsiteDateFromText,
  resolveFeedImageCandidate,
  fetchWebsiteHtml,
  shouldBypassDedicatedVendorSourceRelevance,
  validateWebsiteArticleCandidate,
  getSourceName,
  logTrackedVendorWebsiteFeedState,
}) {
  const discoveredCandidates = [];
  const seenLinks = new Set();

  const collectCandidatesFromPage = (page$, currentPageUrl) => {
    let pageCandidateCount = 0;

    page$(".news-list-view .news-item, .full-listing .news-item, .news-item")
      .toArray()
      .forEach((block) => {
        const node = page$(block);
        let anchor = node.find("a.stretched-link[href*='/en/newsroom/press-releases/article/']").first();
        if (!anchor.length) {
          anchor = node.find("h1 a[href], h2 a[href], h3 a[href], h4 a[href]").first();
        }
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
          sanitizeFeedText(anchor.attr("title"), "") ||
          sanitizeFeedText(anchor.text(), "") ||
          sanitizeFeedText(node.find("[itemprop='headline'], h1, h2, h3, h4").first().text(), "");
        if (!title) {
          return;
        }

        const imageNode = node.find("img").first();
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
          excerpt: sanitizeFeedText(
            node.find(".spotlight__text p, .text p, [itemprop='description'] p, p").first().text(),
            ""
          ),
          date:
            parseWebsiteDate(node.find("time").first().attr("datetime") || "") ||
            parseWebsiteDateFromText(node.find("time").first().text()),
          image: resolveFeedImageCandidate(link, image),
        });
      });

    return pageCandidateCount;
  };

  const pagesScanned = [{ page: 1, url: pageUrl, candidates: collectCandidatesFromPage($, pageUrl) }];
  for (let page = 2; page <= KOENIG_BAUER_MAX_ARCHIVE_PAGES; page += 1) {
    if (discoveredCandidates.length >= KOENIG_BAUER_MAX_CANDIDATES) {
      break;
    }

    const archiveUrl = `${KOENIG_BAUER_PRESS_RELEASES_URL}/page-${page}`;
    const pageResponse = await fetchWebsiteHtml(archiveUrl).catch((error) => {
      console.warn(`[KOENIG_BAUER] failed to inspect ${archiveUrl}:`, error?.message || error);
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
  for (const candidate of discoveredCandidates.slice(0, KOENIG_BAUER_MAX_CANDIDATES)) {
    const item = {
      title: candidate.title,
      link: candidate.link,
      contentSnippet: candidate.excerpt || "",
    };
    if (!shouldBypassDedicatedVendorSourceRelevance(feed) && !articleMatchesSourceRelevanceRule(feed, item)) {
      continue;
    }

    const validated = await validateWebsiteArticleCandidate(candidate.link, candidate.title).catch((error) => {
      console.warn(`Website article validation failed for ${candidate.link}:`, error?.message || error);
      return null;
    });
    if (!validated?.accepted) {
      continue;
    }

    const contentSnippet =
      String(validated.contentSnippet || "").length >= String(candidate.excerpt || "").length
        ? validated.contentSnippet
        : candidate.excerpt;

    validatedItems.push({
      title: validated.title || candidate.title,
      link: candidate.link,
      isoDate: validated.isoDate || (candidate.date ? candidate.date.toISOString() : ""),
      image: validated.image || candidate.image || "",
      contentSnippet: contentSnippet || "",
      author: "",
      source: getSourceName(candidate.link),
    });
  }

  logTrackedVendorWebsiteFeedState(feed, "extract-koenig-bauer-complete", {
    discoveredCount: discoveredCandidates.length,
    validatedCount: validatedItems.length,
    pagesScanned: pagesScanned.length,
    pageUrl,
  });

  return validatedItems;
}

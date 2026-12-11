import { URL } from "url";
import { canonicalizeUrl, sanitizeFeedText } from "../../utils/text.js";

function buildIqStructuresNewsroomCandidate($, block, pageUrl, { parseWebsiteDate, parseWebsiteDateFromText }) {
  const node = $(block);
  const href =
    node.find("a.blog__item-link").first().attr("href") ||
    node.find("a.blog__item-box").first().attr("href") ||
    node.find("a[href*='/en/article/']").first().attr("href") ||
    node.find("a[href]").first().attr("href") ||
    "";
  const link = href ? new URL(href, pageUrl).toString() : "";
  if (!link) {
    return null;
  }

  const title =
    sanitizeFeedText(node.find(".title-5, h1, h2, h3, h4").first().text(), "") ||
    sanitizeFeedText(node.find("a.blog__item-link").first().text(), "") ||
    sanitizeFeedText(node.find("a[href]").first().text(), "");
  const excerpt =
    sanitizeFeedText(node.find(".blog__item-perex, .perex, .excerpt, p").first().text(), "") ||
    sanitizeFeedText(node.text(), "");
  const date =
    parseWebsiteDate(node.find("time").first().attr("datetime") || "") ||
    parseWebsiteDateFromText(node.find(".blog__info-text, .date, .published").first().text()) ||
    parseWebsiteDateFromText(node.text());

  return {
    title,
    link,
    excerpt,
    date,
  };
}

export async function extractIqStructuresNewsroomItems(feed, $, pageUrl, {
  parseWebsiteDate,
  parseWebsiteDateFromText,
  validateWebsiteArticleCandidate,
  getSourceName,
  getHostname,
}) {
  const discoveredCandidates = [];
  const seenLinks = new Set();
  const items = [];
  let validatedCount = 0;
  let skippedCount = 0;

  console.log(
    `[IQ_STRUCTURES_NEWSROOM] source id=${feed.id} name=${feed.name} requestedUrl=${feed.rssUrl} fetchedUrl=${pageUrl}`
  );

  $(".blog__item, .blog__border")
    .toArray()
    .forEach((block) => {
      const candidate = buildIqStructuresNewsroomCandidate($, block, pageUrl, { parseWebsiteDate, parseWebsiteDateFromText });
      if (!candidate?.link || !candidate.title) {
        return;
      }

      const canonicalLink = canonicalizeUrl(candidate.link);
      if (!canonicalLink || seenLinks.has(canonicalLink)) {
        return;
      }

      seenLinks.add(canonicalLink);
      discoveredCandidates.push(candidate);
    });

  console.log(`[IQ_STRUCTURES_NEWSROOM] articles_discovered count=${discoveredCandidates.length}`);

  for (const candidate of discoveredCandidates) {
    const lowerLink = String(candidate.link || "").toLowerCase();
    const hostname = getHostname(candidate.link);

    if (
      !hostname.includes("iqstructures.com") &&
      !hostname.includes("iqstructures") &&
      !hostname.includes("iq-structures")
    ) {
      skippedCount += 1;
      console.log(`[IQ_STRUCTURES_NEWSROOM] skipped link=${candidate.link} reason=unexpected-hostname`);
      continue;
    }

    if (
      !lowerLink.includes("/en/article/") ||
      lowerLink.includes("/en/tag/") ||
      lowerLink.includes("/en/media") ||
      lowerLink.endsWith(".pdf") ||
      lowerLink.includes("?page=") ||
      lowerLink.includes("#")
    ) {
      skippedCount += 1;
      console.log(`[IQ_STRUCTURES_NEWSROOM] skipped link=${candidate.link} reason=non-article-url`);
      continue;
    }

    const validated = await validateWebsiteArticleCandidate(candidate.link, candidate.title).catch((error) => {
      console.warn(`Website article validation failed for ${candidate.link}:`, error?.message || error);
      return null;
    });

    if (!validated?.accepted) {
      skippedCount += 1;
      if (validated?.reason) {
        console.log(`[IQ_STRUCTURES_NEWSROOM] rejected link=${candidate.link} reason=${validated.reason}`);
      }
      continue;
    }

    validatedCount += 1;
    items.push({
      title: validated.title || candidate.title,
      link: candidate.link,
      isoDate: validated.isoDate || (candidate.date ? candidate.date.toISOString() : ""),
      contentSnippet: validated.contentSnippet || candidate.excerpt || "",
      author: "",
      source: getSourceName(candidate.link),
    });
  }

  console.log(`[IQ_STRUCTURES_NEWSROOM] articles_validated count=${validatedCount}`);
  console.log(`[IQ_STRUCTURES_NEWSROOM] articles_skipped count=${skippedCount}`);

  return items;
}

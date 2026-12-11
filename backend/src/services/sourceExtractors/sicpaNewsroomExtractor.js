import { URL } from "url";
import { canonicalizeUrl, sanitizeFeedText } from "../../utils/text.js";

function buildSicpaNewsroomCandidate($, block, pageUrl, { parseWebsiteDate, parseWebsiteDateFromText }) {
  const node = $(block);
  const href =
    node.find("a.full-link").first().attr("href") ||
    node.find("a[href]").first().attr("href") ||
    "";
  const link = href ? new URL(href, pageUrl).toString() : "";
  if (!link) {
    return null;
  }

  const title =
    sanitizeFeedText(node.find(".list-title").first().text(), "") ||
    sanitizeFeedText(node.find("h1, h2, h3, h4").first().text(), "") ||
    sanitizeFeedText(node.find("a[href]").first().text(), "");
  const excerpt =
    sanitizeFeedText(node.find(".list-description").first().text(), "") ||
    sanitizeFeedText(node.text(), "");
  const date =
    parseWebsiteDate(node.find("time").first().attr("datetime") || "") ||
    parseWebsiteDateFromText(node.find("time").first().text()) ||
    parseWebsiteDateFromText(node.text());

  return {
    title,
    link,
    excerpt,
    date,
  };
}

export async function extractSicpaNewsroomItems(feed, $, pageUrl, {
  parseWebsiteDate,
  parseWebsiteDateFromText,
  validateWebsiteArticleCandidate,
  getSourceName,
}) {
  const discoveredCandidates = [];
  const seenLinks = new Set();
  const items = [];
  let validatedCount = 0;
  let skippedCount = 0;

  $(".views-row, .media--type-document.media--view-mode-document-card")
    .toArray()
    .forEach((block) => {
      const candidate = buildSicpaNewsroomCandidate($, block, pageUrl, { parseWebsiteDate, parseWebsiteDateFromText });
      if (!candidate?.link) {
        return;
      }

      const canonicalLink = canonicalizeUrl(candidate.link);
      if (!canonicalLink || seenLinks.has(canonicalLink)) {
        return;
      }

      seenLinks.add(canonicalLink);
      discoveredCandidates.push(candidate);
    });

  console.log(`[SICPA_NEWSROOM] articles_discovered count=${discoveredCandidates.length}`);

  for (const candidate of discoveredCandidates) {
    const lowerLink = String(candidate.link || "").toLowerCase();

    if (
      !lowerLink.includes("/news/") ||
      lowerLink.includes("/events/") ||
      lowerLink.endsWith(".pdf") ||
      lowerLink.includes("?page=") ||
      lowerLink.includes("#")
    ) {
      skippedCount += 1;
      continue;
    }

    const validated = await validateWebsiteArticleCandidate(candidate.link, candidate.title).catch((error) => {
      console.warn(`Website article validation failed for ${candidate.link}:`, error?.message || error);
      return null;
    });

    if (!validated?.accepted) {
      skippedCount += 1;
      if (validated?.reason) {
        console.log(`Rejected website candidate ${candidate.link}: ${validated.reason}`);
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

  console.log(`[SICPA_NEWSROOM] articles_validated count=${validatedCount}`);
  console.log(`[SICPA_NEWSROOM] articles_skipped count=${skippedCount}`);

  return items;
}

import { URL } from "url";
import { canonicalizeUrl, sanitizeFeedText } from "../../utils/text.js";

function isEuLisaNewsEventArticleUrl(link) {
  try {
    const parsed = new URL(String(link || ""));
    const hostname = parsed.hostname.replace(/^www\./, "").toLowerCase();
    const pathname = parsed.pathname.toLowerCase().replace(/\/+$/, "");
    if (hostname !== "eulisa.europa.eu") {
      return false;
    }
    return (
      pathname.startsWith("/news-and-events/newsroom/") ||
      pathname.startsWith("/newsroom/") ||
      pathname.startsWith("/news-and-events/events/") ||
      pathname.startsWith("/news-and-events/news/")
    );
  } catch {
    return false;
  }
}

function buildEuLisaNewsCandidate($, block, pageUrl, {
  resolveRelativeWebsiteLink,
  isBlockedWebsiteNavTitle,
  parseWebsiteDate,
  parseWebsiteDateFromText,
}) {
  const node = $(block);
  const anchor = node.is("a[href]") ? node : node.find("a[href]").first();
  const href = anchor.attr("href") || "";
  const link = resolveRelativeWebsiteLink(href, pageUrl);
  if (!link || !isEuLisaNewsEventArticleUrl(link)) {
    return null;
  }

  const title =
    sanitizeFeedText(anchor.text(), "") ||
    sanitizeFeedText(node.find("h1, h2, h3, h4").first().text(), "");
  if (!title || isBlockedWebsiteNavTitle(title)) {
    return null;
  }

  return {
    title,
    link,
    excerpt: sanitizeFeedText(node.closest("article, li, div").text(), "").replace(title, "").trim(),
    date:
      parseWebsiteDate(node.find("time").first().attr("datetime") || "") ||
      parseWebsiteDateFromText(node.text()) ||
      null,
  };
}

export async function extractEuLisaNewsItems(feed, $, pageUrl, {
  resolveRelativeWebsiteLink,
  isBlockedWebsiteNavTitle,
  parseWebsiteDate,
  parseWebsiteDateFromText,
  validateWebsiteArticleCandidate,
  getSourceName,
}) {
  const candidates = [];
  const seenLinks = new Set();

  $("main a[href], [role='main'] a[href], article a[href], .view-content a[href], a[href]")
    .toArray()
    .forEach((anchor) => {
      const candidate = buildEuLisaNewsCandidate($, anchor, pageUrl, {
        resolveRelativeWebsiteLink,
        isBlockedWebsiteNavTitle,
        parseWebsiteDate,
        parseWebsiteDateFromText,
      });
      const canonicalLink = canonicalizeUrl(candidate?.link || "");
      if (!candidate || !canonicalLink || seenLinks.has(canonicalLink)) {
        return;
      }
      seenLinks.add(canonicalLink);
      candidates.push(candidate);
    });

  const validatedItems = [];
  for (const candidate of candidates.slice(0, 30)) {
    const validated = await validateWebsiteArticleCandidate(candidate.link, candidate.title).catch((error) => {
      console.warn(`Website article validation failed for ${candidate.link}:`, error?.message || error);
      return null;
    });
    if (!validated?.accepted) {
      if (validated?.reason) {
        console.log(`Rejected eu-LISA candidate ${candidate.link}: ${validated.reason}`);
      }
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

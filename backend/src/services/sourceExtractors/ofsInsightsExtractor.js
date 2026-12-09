import { articleMatchesSourceRelevanceRule } from "../sourceRelevanceService.js";
import { canonicalizeUrl, sanitizeFeedText } from "../../utils/text.js";

export const OFS_SECURITY_PRINTING_INSIGHTS_URL = "https://ofs.ch/en/insights";
export const OFS_SECURITY_PRINTING_MAX_CANDIDATES = 24;

export function decodeOfsEmbeddedJsonString(value) {
  const raw = String(value || "").trim();
  if (!raw) {
    return "";
  }

  try {
    return JSON.parse(`"${raw}"`);
  } catch {
    return raw.replace(/\\\//g, "/").replace(/\\u([0-9a-f]{4})/gi, (_, hex) =>
      String.fromCharCode(Number.parseInt(hex, 16))
    );
  }
}

export async function extractOfsSecurityPrintingInsightItems(feed, html, { validateCandidate }) {
  // OFS renders the listing data inside an escaped JSON payload. The generic
  // anchor extractor only sees global navigation cards rather than Insights.
  const payload = String(html || "").replace(/&quot;/g, '"');
  const itemPattern = /"title":"([^"]+)","url":"([^"]+)","image":\{"url":"([^"]+)"/g;
  const items = [];
  const seenLinks = new Set();

  for (const match of payload.matchAll(itemPattern)) {
    const listedTitle = sanitizeFeedText(decodeOfsEmbeddedJsonString(match[1]), "");
    const link = decodeOfsEmbeddedJsonString(match[2]);
    const listedImage = decodeOfsEmbeddedJsonString(match[3]);
    const canonicalLink = canonicalizeUrl(link);

    if (
      !listedTitle ||
      !canonicalLink ||
      seenLinks.has(canonicalLink) ||
      !/^https:\/\/ofs\.ch\/en\/[a-z0-9_/-]+$/i.test(canonicalLink) ||
      canonicalLink.replace(/\/$/, "") === OFS_SECURITY_PRINTING_INSIGHTS_URL
    ) {
      continue;
    }

    const validated = await validateCandidate(canonicalLink, listedTitle).catch((error) => {
      console.warn(`OFS Insight validation failed for ${canonicalLink}:`, error?.message || error);
      return null;
    });
    if (!validated?.accepted) {
      continue;
    }
    if (!articleMatchesSourceRelevanceRule(feed, {
      title: validated.title || listedTitle,
      link: canonicalLink,
      contentSnippet: validated.contentSnippet || "",
    })) {
      console.log(`Rejected OFS Insight ${canonicalLink}: source-relevance-filter`);
      continue;
    }

    seenLinks.add(canonicalLink);
    items.push({
      title: validated.title || listedTitle,
      link: canonicalLink,
      isoDate: validated.isoDate || "",
      image: validated.image || listedImage,
      contentSnippet: validated.contentSnippet || "",
      author: "",
      source: "ofs.ch",
    });

    if (items.length >= OFS_SECURITY_PRINTING_MAX_CANDIDATES) {
      break;
    }
  }

  return items;
}

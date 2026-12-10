import axios from "axios";
import { env } from "../../config/env.js";
import { articleMatchesSourceRelevanceRule } from "../sourceRelevanceService.js";
import { canonicalizeUrl, sanitizeFeedText } from "../../utils/text.js";

export const PPG_TESLIN_NEWSROOM_URL = "https://news.ppg.com/home/default.aspx";
const PPG_TESLIN_PRESS_RELEASE_API_URL =
  "https://news.ppg.com/feed/PressRelease.svc/GetPressReleaseList";
const PPG_TESLIN_NEWSROOM_MAX_CANDIDATES = 100;

function toAbsolutePpgNewsroomUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) {
    return "";
  }

  try {
    return new URL(raw, PPG_TESLIN_NEWSROOM_URL).toString();
  } catch {
    return "";
  }
}

function getPpgNewsroomImage(item) {
  const media = Array.isArray(item?.MediaCollection) ? item.MediaCollection : [];
  const mediaFiles = Array.isArray(item?.MediaFiles) ? item.MediaFiles : [];
  return (
    toAbsolutePpgNewsroomUrl(media.find((entry) => entry?.SourceUrl)?.SourceUrl) ||
    toAbsolutePpgNewsroomUrl(mediaFiles.find((entry) => entry?.ThumbnailPath)?.ThumbnailPath) ||
    toAbsolutePpgNewsroomUrl(mediaFiles.find((entry) => entry?.Path)?.Path)
  );
}

export async function extractPpgTeslinNewsroomItems(feed) {
  // PPG's public Q4 endpoint is the structured data source behind its
  // Cloudflare-protected newsroom. It gives us dated press-release metadata
  // without scraping a browser-rendered page.
  const response = await axios.get(PPG_TESLIN_PRESS_RELEASE_API_URL, {
    timeout: env.requestTimeoutMs,
    maxContentLength: env.sourceResponseMaxBytes,
    maxBodyLength: env.sourceResponseMaxBytes,
    headers: {
      "User-Agent": "RSS Monitor Dashboard/2.0",
      Accept: "application/json",
    },
    params: {
      LanguageId: 1,
      pageSize: PPG_TESLIN_NEWSROOM_MAX_CANDIDATES,
      pageNumber: 0,
      tagList: "",
      includeTags: true,
      year: -1,
      excludeSelection: 1,
      // Includes the release body so the relevance rule can make a cautious
      // decision when a headline alone does not mention TESLIN or credentials.
      bodyType: 2,
      pressReleaseDateFilter: 3,
      categoryId: "1cb807d2-208f-4bc3-9133-6a9ad45ac3b0",
    },
    validateStatus: (status) => status >= 200 && status < 400,
  });

  const releases = Array.isArray(response.data?.GetPressReleaseListResult)
    ? response.data.GetPressReleaseListResult
    : [];
  const items = [];
  const seenLinks = new Set();

  for (const release of releases) {
    const title = sanitizeFeedText(release?.Headline || "", "");
    const link = canonicalizeUrl(toAbsolutePpgNewsroomUrl(release?.LinkToDetailPage));
    const contentSnippet = sanitizeFeedText(release?.Body || release?.ShortBody || "", "");
    if (!title || !link || seenLinks.has(link)) {
      continue;
    }

    if (!articleMatchesSourceRelevanceRule(feed, { title, link, contentSnippet })) {
      continue;
    }

    seenLinks.add(link);
    items.push({
      title,
      link,
      isoDate: release?.PressReleaseDate || "",
      image: getPpgNewsroomImage(release),
      contentSnippet,
      author: "",
      source: "PPG",
    });
  }

  return items;
}

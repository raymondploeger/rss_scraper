import { normalizeText, sanitizeFeedText } from "../../utils/text.js";

export function extractAtomLinkHref(linkValue) {
  if (!linkValue) {
    return "";
  }

  if (typeof linkValue === "string") {
    return linkValue;
  }

  if (Array.isArray(linkValue)) {
    for (const entry of linkValue) {
      const href = extractAtomLinkHref(entry);
      if (href) {
        return href;
      }
    }

    return "";
  }

  if (typeof linkValue === "object") {
    if (typeof linkValue.href === "string" && linkValue.href.trim()) {
      return linkValue.href;
    }

    if (typeof linkValue.url === "string" && linkValue.url.trim()) {
      return linkValue.url;
    }

    if (linkValue.$ && typeof linkValue.$.href === "string" && linkValue.$.href.trim()) {
      return linkValue.$.href;
    }
  }

  return "";
}

export function extractItemSourceMetadata(item) {
  const entries = Array.isArray(item?.source) ? item.source : item?.source ? [item.source] : [];

  for (const entry of entries) {
    if (typeof entry === "string") {
      const name = sanitizeFeedText(entry, "");
      if (name) {
        return { name, url: "" };
      }
      continue;
    }

    if (!entry || typeof entry !== "object") {
      continue;
    }

    const name = sanitizeFeedText(
      entry._ || entry.text || entry.name || entry.title || "",
      ""
    );
    const url = normalizeText(
      entry.url || entry.href || entry.$?.url || entry.$?.href || entry["@_url"] || entry["@_href"],
      ""
    );

    if (name || url) {
      return { name, url };
    }
  }

  return { name: "", url: "" };
}

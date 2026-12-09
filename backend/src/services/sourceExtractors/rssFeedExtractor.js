import Parser from "rss-parser";
import axios from "axios";
import { env } from "../../config/env.js";

const parser = new Parser({
  timeout: env.requestTimeoutMs,
  headers: {
    "User-Agent": "RSS Monitor Dashboard/2.0"
  },
  customFields: {
    item: [
      ["source", "source", { keepArray: true }],
      ["media:content", "media:content", { keepArray: true }],
      ["media:thumbnail", "media:thumbnail", { keepArray: true }],
      ["content:encoded", "content:encoded"],
      ["dc:subject", "dc:subject", { keepArray: true }],
      ["wp:term", "wp:term", { keepArray: true }],
      ["itunes:image", "itunes:image"],
      ["image", "image"],
      ["image:url", "image:url"],
      ["thumbnail", "thumbnail"]
    ]
  }
});

export async function fetchAndParseRss(url, headers = {}, dependencies = {}) {
  const httpClient = dependencies.httpClient || axios;
  const response = await httpClient.get(url, {
    timeout: env.requestTimeoutMs,
    responseType: "text",
    maxRedirects: 5,
    maxContentLength: env.sourceResponseMaxBytes,
    maxBodyLength: env.sourceResponseMaxBytes,
    headers: {
      "User-Agent": "RSS Monitor Dashboard/2.0",
      Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, text/plain;q=0.8, */*;q=0.5",
      ...headers,
    },
    validateStatus: (status) => status >= 200 && status < 400,
  });

  return parser.parseString(String(response.data || ""));
}

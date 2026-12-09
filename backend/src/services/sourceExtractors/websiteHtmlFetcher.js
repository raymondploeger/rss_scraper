import axios from "axios";
import { env } from "../../config/env.js";

export async function fetchWebsiteHtml(url, attempt = 0, dependencies = {}) {
  try {
    const httpClient = dependencies.httpClient || axios;
    return await httpClient.get(url, {
      timeout: env.requestTimeoutMs,
      responseType: "text",
      maxRedirects: 5,
      maxContentLength: env.sourceResponseMaxBytes,
      maxBodyLength: env.sourceResponseMaxBytes,
      headers: {
        "User-Agent": "RSS Monitor Dashboard/2.0",
        Accept: "text/html,application/xhtml+xml"
      },
      validateStatus: (status) => status >= 200 && status < 400
    });
  } catch (error) {
    if (attempt < env.scrapeRetryAttempts) {
      return fetchWebsiteHtml(url, attempt + 1, dependencies);
    }

    throw error;
  }
}

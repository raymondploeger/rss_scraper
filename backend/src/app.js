import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createNoiseFeedback, deleteNoiseFeedback, getProfileCache, listArchive, listArticles, listNoiseFeedback } from "./controllers/articleController.js";
import {
  batchImportGoogleAlertsFeeds,
  createFeed,
  deleteFeed,
  listFeeds,
  refreshAll,
  refreshFeed,
  updateFeed,
} from "./controllers/feedController.js";
import { asyncHandler } from "./utils/asyncHandler.js";
import { createImageProxy, ImageProxyError } from "./services/imageProxyService.js";
import { importDmvFeeds } from "./controllers/dmvImportController.js";
import { listFeeds as listFeedRecords } from "./database/feedRepository.js";
import { loadDmvCatalog, toDmvCatalogDto } from "./services/dmvCatalogService.js";
import { cleanupLegacyCanadaFeeds } from "./services/legacyCanadaFeedCleanupService.js";
import { inspectTrackedVendorWebsiteFeed } from "./services/rssService.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendPath = path.resolve(__dirname, "../../frontend/public");
const indexPath = path.join(frontendPath, "index.html");

export function createApp(options = {}) {
  const app = express();
  const imageProxy = options.imageProxy || createImageProxy();

  app.use((request, _response, next) => {
    const loggedUrl = /^\/api\/image\/?$/i.test(request.path) ? "/api/image?url=[redacted]" : request.url;
    console.log(request.method, loggedUrl);
    next();
  });

  app.use(express.json());

  app.get("/api/health", (_request, response) => {
    response.status(200).json({ ok: true, status: "healthy" });
  });

  app.get("/api/feeds", asyncHandler(listFeeds));
  app.get("/api/dmv-catalog", (_request, response) => {
    response.json(loadDmvCatalog().map(toDmvCatalogDto));
  });
  app.post("/api/feeds", asyncHandler(createFeed));
  app.post("/api/feeds/batch-google-alerts", asyncHandler(batchImportGoogleAlertsFeeds));
  app.post("/api/admin/import-dmv", importDmvFeeds);
  app.post("/api/admin/cleanup-canada-feeds", asyncHandler(async (_request, response) => {
    response.json({
      success: true,
      ...(await cleanupLegacyCanadaFeeds()),
    });
  }));
  app.post("/api/feeds/refresh", asyncHandler(refreshAll));
  app.put("/api/feeds/:feedId", asyncHandler(updateFeed));
  app.delete("/api/feeds/:feedId", asyncHandler(deleteFeed));
  app.post("/api/feeds/:feedId/refresh", asyncHandler(refreshFeed));
  app.get("/api/debug/vendor-feeds", asyncHandler(async (_request, response) => {
    const targetNames = new Set([
      "Landqart News",
      "Linxens News & Events",
      "POLYVANTIS Press",
      "VTT News and Stories",
    ]);
    const feeds = await listFeedRecords({ activeOnly: false, order: "ASC" });
    const vendorFeeds = feeds.filter((feed) => targetNames.has(String(feed?.name || "")));
    const results = [];

    for (const feed of vendorFeeds) {
      results.push(await inspectTrackedVendorWebsiteFeed(feed));
    }

    response.json({
      generatedAt: new Date().toISOString(),
      count: results.length,
      results,
    });
  }));
  app.get("/api/articles", asyncHandler(listArticles));
  app.get("/api/archive", asyncHandler(listArchive));
  app.get("/api/article-caches/:profileId", asyncHandler(getProfileCache));
  app.post("/api/articles/:articleId/noise-feedback", asyncHandler(createNoiseFeedback));
  app.delete("/api/articles/:articleId/noise-feedback", asyncHandler(deleteNoiseFeedback));
  app.get("/api/noise-feedback", asyncHandler(listNoiseFeedback));
  app.get("/api/image", asyncHandler(async (request, response) => {
    const controller = new AbortController();
    const abort = () => controller.abort();
    const abortOnClose = () => { if (!response.writableEnded) abort(); };
    request.once("aborted", abort);
    response.once("close", abortOnClose);
    try {
      const image = await imageProxy.fetch(request.query.url, { signal: controller.signal });
      response.setHeader("Content-Type", image.contentType);
      response.setHeader("Cache-Control", "public, max-age=86400");
      response.setHeader("Content-Length", String(image.body.length));
      response.setHeader("X-Content-Type-Options", "nosniff");
      response.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
      response.status(200).send(image.body);
    } catch (error) {
      const status = error instanceof ImageProxyError ? error.status : 502;
      const message = error instanceof ImageProxyError ? error.message : "Image unavailable.";
      console.warn(`Image proxy rejected request: ${error?.code || "upstream_failed"}`);
      if (!response.headersSent) {
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.status(status).json({ error: message });
      }
    } finally {
      request.removeListener("aborted", abort);
      response.removeListener("close", abortOnClose);
    }
  }));

  app.use(express.static(frontendPath));

  app.get("/", (_request, response) => {
    if (!fs.existsSync(indexPath)) {
      response.status(500).type("text/plain").send("Missing frontend/public/index.html");
      return;
    }

    response.sendFile(indexPath, (error) => {
      if (error) {
        console.error("Root sendFile error:", error?.stack || error);
        if (!response.headersSent) {
          response.status(500).type("text/plain").send("Failed to serve dashboard");
        }
      }
    });
  });

  app.use((_request, response) => {
    response.status(404).json({ error: "Not found" });
  });

  app.use((error, _request, response, _next) => {
    console.error("ERROR:", error?.stack || error);
    response.status(500).json({
      error: "Internal Server Error",
      message: error?.message || "Unknown error"
    });
  });

  return app;
}

import assert from "node:assert/strict";
import fs from "node:fs";
import { retireStrategicFeeds } from "../backend/src/services/strategicFeedBootstrapService.js";

const definition = { name: "Synthetic retired source", rssUrl: "https://example.test/retired", purgeArticles: true };
const bootstrapSource = fs.readFileSync(new URL("../backend/src/services/strategicFeedBootstrapService.js", import.meta.url), "utf8");
const phaseOneSource = bootstrapSource.slice(bootstrapSource.indexOf("for (const definition of PHASE_ONE_STRATEGIC_FEEDS)"));
assert.match(phaseOneSource, /existingByUrl \|\| await findFeedByName\(definition\.name\)/, "phase-one creation/update identity policy remains unchanged");

async function withoutServiceLogs(callback) {
  const log = console.log;
  const error = console.error;
  console.log = () => {};
  console.error = () => {};
  try {
    return await callback();
  } finally {
    console.log = log;
    console.error = error;
  }
}

const calls = { byUrl: [], byName: [], updates: [], purges: [] };
const result = await withoutServiceLogs(() => retireStrategicFeeds({
  definitions: [definition],
  findFeedByRssUrl: async (rssUrl) => {
    calls.byUrl.push(rssUrl);
    return null;
  },
  findFeedByName: async (name) => {
    calls.byName.push(name);
    return { id: "homonym", name, rssUrl: "https://example.test/other", isActive: true };
  },
  updateFeedRecord: async (...args) => calls.updates.push(args),
  deleteArticlesByFeedId: async (id) => calls.purges.push(id),
}));
assert.deepEqual(result, { retired: 0, failed: 0 }, "a missing exact URL never retires a same-name homonym");
assert.deepEqual(calls.byName, [], "retirement never performs a name-only fallback");
assert.deepEqual(calls.updates, []);
assert.deepEqual(calls.purges, []);

const exactDefinition = { name: "Synthetic exact source", rssUrl: "https://example.test/exact", purgeArticles: true };
const exactCalls = { updates: [], purges: [] };
const exactResult = await withoutServiceLogs(() => retireStrategicFeeds({
  definitions: [
    { ...exactDefinition, purgeArticles: false },
    exactDefinition,
    { name: "Synthetic inactive", rssUrl: "https://example.test/inactive" },
    { name: "Synthetic wrong name", rssUrl: "https://example.test/wrong-name" },
    { name: "Synthetic wrong URL", rssUrl: "https://example.test/wrong-url" },
    { name: "Missing URL" },
    { name: "Synthetic lookup error", rssUrl: "https://example.test/error" },
    { name: "Synthetic after error", rssUrl: "https://example.test/after-error" },
  ],
  findFeedByRssUrl: async (rssUrl) => {
    if (rssUrl.endsWith("/error")) throw new Error("synthetic lookup failure");
    if (rssUrl.endsWith("/inactive")) return { id: "inactive", name: "Synthetic inactive", rssUrl, isActive: false };
    if (rssUrl.endsWith("/wrong-name")) return { id: "wrong-name", name: "Other source", rssUrl, isActive: true };
    if (rssUrl.endsWith("/wrong-url")) return { id: "wrong-url", name: "Synthetic wrong URL", rssUrl: "https://example.test/not-configured", isActive: true };
    if (rssUrl.endsWith("/after-error")) return { id: "after-error", name: "Synthetic after error", rssUrl, isActive: true };
    return { id: `exact-${rssUrl.endsWith("/exact") ? "active" : "unknown"}`, name: "Synthetic exact source", rssUrl, isActive: true };
  },
  updateFeedRecord: async (...args) => exactCalls.updates.push(args),
  deleteArticlesByFeedId: async (id) => exactCalls.purges.push(id),
}));
assert.deepEqual(exactResult, { retired: 3, failed: 2 }, "exact active definitions retire; invalid and throwing definitions are isolated failures");
assert.deepEqual(exactCalls.updates.map(([id]) => id), ["exact-active", "exact-active", "after-error"]);
assert.deepEqual(exactCalls.purges, ["exact-active"], "only the exact definition with existing purgeArticles purges");

const repeatedResult = await withoutServiceLogs(() => retireStrategicFeeds({
  definitions: [exactDefinition],
  findFeedByRssUrl: async () => ({ id: "exact-active", ...exactDefinition, isActive: false }),
  updateFeedRecord: async () => assert.fail("inactive exact target must be idempotent"),
  deleteArticlesByFeedId: async () => assert.fail("inactive exact target must not purge"),
}));
assert.deepEqual(repeatedResult, { retired: 0, failed: 0 }, "inactive exact targets are idempotent");

process.stdout.write(`${JSON.stringify({ status: "passed" })}\n`);

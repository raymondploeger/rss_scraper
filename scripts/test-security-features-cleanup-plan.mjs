import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  SECURITY_FEATURES_CLEANUP_EXPECTED_COUNT,
  SECURITY_FEATURES_CLEANUP_FEED,
  buildSecurityFeaturesCleanupValidationReport,
  fetchSecurityFeaturesCleanupValidationSnapshot,
  parseSecurityFeaturesCleanupValidationArgs,
  validateSecurityFeaturesCleanupManifest,
} from "../backend/src/services/securityFeaturesCleanupPlanValidationService.js";
import { main as validateCli } from "../backend/scripts/validate-security-features-cleanup-plan.js";
import { syntheticManifestFrom, syntheticRecord } from "./test-fixtures/security-features-cleanup-synthetic.mjs";

const root = resolve(import.meta.dirname, "..");
const manifest = JSON.parse(await readFile(resolve(root, "cleanup-plans/security-features-historical-noise-v1.json"), "utf8"));
const syntheticManifest = syntheticManifestFrom(manifest);
const syntheticRows = syntheticManifest.entries.map((entry) => syntheticRecord(entry));

// Historical review occurred earlier, but the original full scratch preimage
// is unavailable. The real manifest below is still verified against the
// executor's independent digest/IDs elsewhere; no synthetic row is presented
// as a recovered reviewed article.
assert.equal(manifest.sourceSnapshot.sha256, "880fe29f194801482a38f7ce4a2636df9ebe20891a716ed5dcbe536321be5989");
assert.equal(manifest.sourceSnapshot.reviewedCsvSha256, "d8e0a52bb52ddd080b0e3c147eb1cc6ae354b11ef9a1c976d937096483d91165");
assert.deepEqual(Object.fromEntries(Object.entries(manifest.entries.reduce((counts, item) => ({ ...counts, [item.reason]: (counts[item.reason] || 0) + 1 }), {})).sort()), {
  "positive_noise_evidence:explicit_crypto_affiliate_code_promotion": 1,
  "positive_noise_evidence:explicit_crypto_gambling_promotion": 25,
  "positive_noise_evidence:explicit_real_estate_sale_listing": 36,
});
assert.doesNotThrow(() => validateSecurityFeaturesCleanupManifest(manifest));
assert.equal(manifest.entries.length, SECURITY_FEATURES_CLEANUP_EXPECTED_COUNT);
assert.equal(new Set(manifest.entries.map(({ id }) => id)).size, 62);
assert.equal(manifest.protectedBoundaryExclusions.length, 8);
for (const id of manifest.protectedBoundaryExclusions) {
  assert.equal(manifest.entries.some((entry) => entry.id === id), false, `protected boundary excluded: ${id}`);
}

const tampered = structuredClone(manifest); tampered.entries[0].title = "tampered";
assert.throws(() => validateSecurityFeaturesCleanupManifest(tampered), /digest mismatch/i);
const duplicate = structuredClone(manifest); duplicate.entries[1].id = duplicate.entries[0].id;
assert.throws(() => validateSecurityFeaturesCleanupManifest(duplicate), /duplicate/i);
const malformed = structuredClone(manifest); malformed.entries[0].id = "not-an-id";
assert.throws(() => validateSecurityFeaturesCleanupManifest(malformed), /malformed cleanup manifest ID/i);
const wrongFeed = structuredClone(manifest); wrongFeed.scope.feed.rssUrl = "https://example.test/same-name";
assert.throws(() => validateSecurityFeaturesCleanupManifest(wrongFeed), /foreign feed/i);
assert.throws(() => parseSecurityFeaturesCleanupValidationArgs(["--apply"]), /unknown argument/i);

const good = syntheticRows[0];
let report = buildSecurityFeaturesCleanupValidationReport(syntheticManifest, syntheticRows);
assert.equal(report.outcome, "validated_for_independent_review_only");
assert.equal(report.counts.validated, 62);
report = buildSecurityFeaturesCleanupValidationReport(syntheticManifest, syntheticRows.slice(1));
assert.equal(report.outcome, "blocked"); assert.equal(report.counts.missing, 1);
report = buildSecurityFeaturesCleanupValidationReport(syntheticManifest, [{ ...good, title: `${good.title} changed` }, ...syntheticRows.slice(1)]);
assert.equal(report.counts.changed_content, 1);
report = buildSecurityFeaturesCleanupValidationReport(syntheticManifest, [{ ...good, wishlistMatches: [{ id: "protected" }] }, ...syntheticRows.slice(1)]);
assert.equal(report.counts.protected_relation, 1);
report = buildSecurityFeaturesCleanupValidationReport(syntheticManifest, [{ ...good, feed: { name: SECURITY_FEATURES_CLEANUP_FEED.name, rssUrl: "https://example.test/wrong-url" } }, ...syntheticRows.slice(1)]);
assert.equal(report.counts.foreign_feed, 1, "same name with wrong URL is blocked");

const calls = [];
const readonlyPrisma = { article: { async findMany(query) { calls.push(query); return []; } } };
await fetchSecurityFeaturesCleanupValidationSnapshot(readonlyPrisma, manifest);
assert.equal(calls.length, 1);
assert.deepEqual(calls[0].where.feed, { is: SECURITY_FEATURES_CLEANUP_FEED }, "query uses exact feed name and URL guard");
assert.deepEqual(calls[0].where.id.in, manifest.entries.map(({ id }) => id), "query fetches only manifest IDs");
assert.equal(Object.hasOwn(readonlyPrisma.article, "deleteMany"), false, "validation client has no mutation capability");

let connected = false;
await assert.rejects(() => validateCli(["--delete"], { connectDatabase: async () => { connected = true; } }), /unknown argument/i);
assert.equal(connected, false, "unknown argument fails before DB connection");
console.log("security-features cleanup-plan validation tests passed");

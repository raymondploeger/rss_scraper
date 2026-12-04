import {
  SECURITY_FEATURES_CLEANUP_FEED,
  securityFeaturesContentFingerprint,
  securityFeaturesManifestDigest,
} from "../../backend/src/services/securityFeaturesCleanupPlanValidationService.js";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// The 2026-12-01 full historical JSON/CSV preimage was scratch data and is no
// longer available. These deliberately invented rows exercise validator and
// transaction mechanics; they are not evidence about the reviewed articles.
export function syntheticRecord(entry, overrides = {}) {
  return {
    id: entry.id,
    title: `Synthetic cleanup test article ${entry.id.slice(0, 12)}`,
    summary: "Synthetic summary for independent unit testing only.",
    contentSnippet: "Synthetic content; not historical review evidence.",
    link: `https://example.test/synthetic/${entry.id}`,
    canonicalLink: `https://example.test/synthetic/${entry.id}`,
    source: "Synthetic test fixture",
    feed: { ...SECURITY_FEATURES_CLEANUP_FEED },
    wishlistMatches: [],
    noiseFeedback: [],
    ...overrides,
  };
}

export function syntheticManifestFrom(realManifest) {
  const manifest = structuredClone(realManifest);
  manifest.entries = realManifest.entries.map((entry) => {
    const row = syntheticRecord(entry);
    return {
      ...entry,
      title: row.title,
      reason: "synthetic_unit_test_reason:not_historical_evidence",
      contentFingerprint: securityFeaturesContentFingerprint(row),
    };
  });
  manifest.entriesDigest = securityFeaturesManifestDigest(manifest);
  return manifest;
}

// Used only by the executor harness's injected fingerprint seam. The harness
// otherwise evaluates the exact production executor module source.
export function syntheticPinnedRecord(entry, overrides = {}) {
  return syntheticRecord(entry, { __testContentFingerprint: entry.contentFingerprint, ...overrides });
}

export async function loadExecutorWithSyntheticFingerprint() {
  const fixtureDir = await mkdtemp(join(tmpdir(), "security-features-executor-test-"));
  const validationUrl = pathToFileURL(new URL("../../backend/src/services/securityFeaturesCleanupPlanValidationService.js", import.meta.url).pathname).href;
  const profileCacheUrl = pathToFileURL(new URL("../../backend/src/services/profileCacheService.js", import.meta.url).pathname).href;
  const shimPath = join(fixtureDir, "validation-shim.mjs");
  const executorPath = join(fixtureDir, "executor-under-test.mjs");
  await writeFile(shimPath, [
    `import { securityFeaturesContentFingerprint as realFingerprint } from ${JSON.stringify(validationUrl)};`,
    `export * from ${JSON.stringify(validationUrl)};`,
    "export function securityFeaturesContentFingerprint(record) {",
    "  return typeof record?.__testContentFingerprint === 'string' ? record.__testContentFingerprint : realFingerprint(record);",
    "}",
  ].join("\n"));
  const productionSource = await readFile(new URL("../../backend/src/services/securityFeaturesCleanupExecutorService.js", import.meta.url), "utf8");
  const harnessSource = productionSource
    .replace("./securityFeaturesCleanupPlanValidationService.js", pathToFileURL(shimPath).href)
    .replace("./profileCacheService.js", profileCacheUrl);
  await writeFile(executorPath, harnessSource);
  return import(`${pathToFileURL(executorPath).href}?test=${Date.now()}`);
}

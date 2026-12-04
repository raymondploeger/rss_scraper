import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  SECURITY_FEATURES_CLEANUP_EXPECTED_COUNT,
  SECURITY_FEATURES_CLEANUP_FEED,
} from "../backend/src/services/securityFeaturesCleanupPlanValidationService.js";
import {
  SECURITY_FEATURES_CLEANUP_PLAN_DIGEST,
  SECURITY_FEATURES_CLEANUP_PLAN_IDS,
  parseSecurityFeaturesCleanupExecutorArgs,
  validateSecurityFeaturesCleanupExecutorManifest,
} from "../backend/src/services/securityFeaturesCleanupExecutorService.js";
import { main as executorCli } from "../backend/scripts/cleanup-security-features-exact62.js";
import { BUILT_IN_PROFILE_CACHE_IDS, createProfileCacheService } from "../backend/src/services/profileCacheService.js";
import { verifySecurityFeaturesCleanupProfileCaches } from "../backend/src/services/securityFeaturesCleanupCacheVerificationService.js";
import { loadExecutorWithSyntheticFingerprint, syntheticPinnedRecord } from "./test-fixtures/security-features-cleanup-synthetic.mjs";

const root = resolve(import.meta.dirname, "..");
const manifest = JSON.parse(await readFile(resolve(root, "cleanup-plans/security-features-historical-noise-v1.json"), "utf8"));
// The original scratch JSON/CSV cannot be recovered. This harness evaluates
// the exact executor source with only its fingerprint dependency injected for
// synthetic rows. Real manifest pin validation above remains unmocked.
const executorUnderTest = await loadExecutorWithSyntheticFingerprint();

assert.equal(SECURITY_FEATURES_CLEANUP_PLAN_IDS.length, 62);
assert.equal(SECURITY_FEATURES_CLEANUP_PLAN_DIGEST, "66d5aeb396dc7afa874ecd101b98fd85011e7acf781f98ef13387bddf5b32b52");
assert.doesNotThrow(() => validateSecurityFeaturesCleanupExecutorManifest(manifest));
for (const id of manifest.protectedBoundaryExclusions) assert.equal(SECURITY_FEATURES_CLEANUP_PLAN_IDS.includes(id), false, "protected review examples can never enter this executor");
const tampered = structuredClone(manifest); tampered.entries.pop();
assert.throws(() => validateSecurityFeaturesCleanupExecutorManifest(tampered), /immutable ID set|exactly 62/i);

assert.deepEqual(parseSecurityFeaturesCleanupExecutorArgs([]), { apply: false });
assert.deepEqual(parseSecurityFeaturesCleanupExecutorArgs(["--apply", "--confirm-plan", SECURITY_FEATURES_CLEANUP_PLAN_DIGEST]), { apply: true });
for (const args of [["--apply"], ["--confirm-plan", SECURITY_FEATURES_CLEANUP_PLAN_DIGEST], ["--apply", "--apply", "--confirm-plan", SECURITY_FEATURES_CLEANUP_PLAN_DIGEST], ["--bogus"], ["--apply", "--confirm-plan", "wrong"]]) {
  assert.throws(() => parseSecurityFeaturesCleanupExecutorArgs(args), /confirm|duplicate|unknown/i, `fails closed: ${args.join(" ")}`);
}
let connected = false;
await assert.rejects(() => executorCli(["--apply", "--apply", "--confirm-plan", SECURITY_FEATURES_CLEANUP_PLAN_DIGEST], { connectDatabase: async () => { connected = true; } }), /duplicate/i);
assert.equal(connected, false, "duplicate CLI arguments fail before database connection");

function rows({ changed = false, protectedId, foreignId, omitId } = {}) {
  return manifest.entries.filter((entry) => entry.id !== omitId).map((entry) => {
    const record = syntheticPinnedRecord(entry);
    return {
      ...record,
      feed: entry.id === foreignId ? { ...SECURITY_FEATURES_CLEANUP_FEED, rssUrl: "https://example.test/other" } : { ...SECURITY_FEATURES_CLEANUP_FEED },
      wishlistMatches: entry.id === protectedId ? [{ id: "protected" }] : [],
      noiseFeedback: [],
      ...(changed && entry === manifest.entries[0] ? { title: `${record.title} changed`, __testContentFingerprint: undefined } : {}),
    };
  });
}

function createFakePrisma(initialRows = rows(), { deleteCount, failRebuild = false, lockCount } = {}) {
  const profileCaches = new Map(BUILT_IN_PROFILE_CACHE_IDS.map((id) => [id, {
    id, refreshGeneration: 10, activeBuildId: `old-${id}`, activeBuild: { id: `old-${id}`, generatedAt: new Date("2026-01-01T00:00:00.000Z") },
    generatedAt: new Date("2026-01-01T00:00:00.000Z"), lastError: "", leaseOwner: null, leaseExpiresAt: null,
  }]));
  const state = { rows: initialRows.map((row) => ({ ...row })), profileCaches, fenced: 0, rebuilds: 0, connects: 0, transactions: 0, locks: 0, deleted: [], writes: 0, mutationOrder: [] };
  const targetRows = () => state.rows.filter((row) => SECURITY_FEATURES_CLEANUP_PLAN_IDS.includes(row.id)
    && row.feed?.name === SECURITY_FEATURES_CLEANUP_FEED.name && row.feed?.rssUrl === SECURITY_FEATURES_CLEANUP_FEED.rssUrl);
  const prisma = {
    article: { async findMany(query) { state.lastSnapshot = query; return targetRows(); } },
    async $transaction(callback, options) {
      state.transactions += 1; state.transactionOptions = options;
      const pending = [];
      const tx = {
        async $queryRaw() { state.locks += 1; return targetRows().slice(0, lockCount ?? targetRows().length).map(({ id }) => ({ id })); },
        article: {
          async findMany(query) { state.lastRecheck = query; return targetRows(); },
          async deleteMany(query) { state.lastDelete = query; state.mutationOrder.push("delete"); const count = deleteCount ?? query.where.id.in.length; pending.push(...query.where.id.in.slice(0, count)); return { count }; },
        },
        centralBankCacheState: {
          async upsert(query) {
            state.fenced += 1; state.lastFence = query; state.writes += 1; state.mutationOrder.push("fence");
            const existing = profileCaches.get(query.where.id);
            const next = existing
              ? { ...existing, refreshGeneration: existing.refreshGeneration + 1, lastError: query.update.lastError, leaseOwner: null, leaseExpiresAt: null }
              : { id: query.where.id, refreshGeneration: query.create.refreshGeneration, activeBuildId: null, activeBuild: null, generatedAt: null, lastError: query.create.lastError, leaseOwner: null, leaseExpiresAt: null };
            profileCaches.set(next.id, next);
            return { id: next.id, refreshGeneration: next.refreshGeneration, activeBuildId: next.activeBuildId };
          },
        },
      };
      const result = await callback(tx); // no pending delete is committed if callback throws
      state.deleted.push(...pending); state.rows = state.rows.filter((row) => !pending.includes(row.id)); return result;
    },
  };
  return {
    prisma, state,
    rebuild: async () => {
      state.rebuilds += 1;
      if (failRebuild) throw new Error("rebuild down");
      for (const cache of profileCaches.values()) {
        cache.refreshGeneration += 1; cache.activeBuildId = `new-${cache.id}-${cache.refreshGeneration}`;
        cache.activeBuild = { id: cache.activeBuildId, generatedAt: new Date(Date.now() + 1) };
        cache.generatedAt = cache.activeBuild.generatedAt; cache.lastError = ""; cache.leaseOwner = null; cache.leaseExpiresAt = null;
      }
    },
  };
}

function verifiedCaches(fake, mutate = (cache) => cache) {
  return async ({ fences }) => ({ profiles: fences.map((fence) => {
    const cache = mutate(structuredClone(fake.state.profileCaches.get(fence.profileId)));
    return { profileId: cache.id, fenceGeneration: fence.generation, generation: cache.refreshGeneration, previousActiveBuildId: fence.activeBuildId, activeBuildId: cache.activeBuildId, activeBuildGeneratedAt: cache.activeBuild?.generatedAt, leaseOwner: cache.leaseOwner, leaseExpiresAt: cache.leaseExpiresAt, lastError: cache.lastError };
  }) });
}

function actualProfileCacheRebuilder(fake) {
  return createProfileCacheService({
    repository: {
      async acquireLease({ profileId, ownerId }) {
        const cache = fake.state.profileCaches.get(profileId);
        cache.refreshGeneration += 1; cache.leaseOwner = ownerId; cache.leaseExpiresAt = new Date("2026-12-01T13:00:00.000Z"); cache.lastError = "";
        return { profileId, ownerId, generation: cache.refreshGeneration };
      },
      async replaceAtomically({ profileId, generatedAt, lease }) {
        const cache = fake.state.profileCaches.get(profileId);
        assert.equal(cache.refreshGeneration, lease.generation, "fake repository only publishes the current leased generation");
        cache.activeBuildId = `published-${profileId}-${lease.generation}`;
        cache.activeBuild = { id: cache.activeBuildId, generatedAt }; cache.generatedAt = generatedAt; cache.lastError = "";
      },
      async releaseLease({ profileId, ownerId, generation }) {
        const cache = fake.state.profileCaches.get(profileId);
        if (cache.leaseOwner === ownerId && cache.refreshGeneration === generation) { cache.leaseOwner = null; cache.leaseExpiresAt = null; }
      },
      async recordFailure() { throw new Error("unexpected fake cache failure"); },
    },
    listArticles: async () => [], listFeeds: async () => [], now: () => new Date(Date.now() + 1),
  });
}

const dry = createFakePrisma();
const dryReport = await executorUnderTest.buildSecurityFeaturesCleanupDryRun(dry.prisma, manifest);
assert.equal(dryReport.outcome, "ready_for_apply_with_exact_confirmation");
assert.equal(dryReport.counts.validated, SECURITY_FEATURES_CLEANUP_EXPECTED_COUNT);
assert.equal(dry.state.transactions, 0); assert.equal(dry.state.writes, 0); assert.equal(dry.state.rebuilds, 0);
assert.deepEqual(dry.state.lastSnapshot.where.feed, { is: SECURITY_FEATURES_CLEANUP_FEED }, "dry run uses the exact feed predicate");

let verificationSelect;
const persistedVerification = await verifySecurityFeaturesCleanupProfileCaches({
  centralBankCacheState: {
    async findMany(query) {
      verificationSelect = query;
      return [{ id: BUILT_IN_PROFILE_CACHE_IDS[0], refreshGeneration: 12, activeBuildId: "new-build", activeBuild: { id: "new-build", generatedAt: new Date("2026-12-01T12:00:00.000Z") }, leaseOwner: null, leaseExpiresAt: null, lastError: "" }];
    },
  },
}, { profileIds: BUILT_IN_PROFILE_CACHE_IDS });
assert.deepEqual(verificationSelect.where.id.in, BUILT_IN_PROFILE_CACHE_IDS, "CLI verifier SELECTs the explicit required profile set");
assert.equal(persistedVerification.profiles[0].activeBuildId, "new-build");
assert.equal(persistedVerification.profiles[0].generation, 12);

const noRebuildHandler = createFakePrisma();
await assert.rejects(() => executorUnderTest.applySecurityFeaturesCleanup(noRebuildHandler.prisma, manifest), /rebuild handler|verification handler/i);
assert.equal(noRebuildHandler.state.transactions, 0); assert.equal(noRebuildHandler.state.writes, 0, "apply refuses before any write without a cache rebuild handler");

for (const options of [{ omitId: manifest.entries[0].id }, { changed: true }, { protectedId: manifest.entries[0].id }, { foreignId: manifest.entries[0].id }]) {
  const fake = createFakePrisma(rows(options));
  await assert.rejects(() => executorUnderTest.applySecurityFeaturesCleanup(fake.prisma, manifest, { rebuildProfileCaches: fake.rebuild, verifyProfileCaches: verifiedCaches(fake) }), /missing|changed_content|protected_relation|foreign_feed/i);
  assert.equal(fake.state.writes, 0, "validation failure writes nothing"); assert.equal(fake.state.deleted.length, 0);
}

const mismatch = createFakePrisma(rows(), { deleteCount: 61 });
await assert.rejects(() => executorUnderTest.applySecurityFeaturesCleanup(mismatch.prisma, manifest, { rebuildProfileCaches: mismatch.rebuild, verifyProfileCaches: verifiedCaches(mismatch) }), /Delete count mismatch/);
assert.equal(mismatch.state.deleted.length, 0, "count mismatch rolls back the complete transaction");
assert.equal(mismatch.state.rebuilds, 0);

const lockConflict = createFakePrisma(rows(), { lockCount: 61 });
await assert.rejects(() => executorUnderTest.applySecurityFeaturesCleanup(lockConflict.prisma, manifest, { rebuildProfileCaches: lockConflict.rebuild, verifyProfileCaches: verifiedCaches(lockConflict) }), /lock count mismatch/);
assert.equal(lockConflict.state.writes, 0, "a concurrent/missing lock guard prevents cache fencing and deletion");

const unrelated = { id: "not-a-plan-id", title: "protected other feed", feed: { name: "Other", rssUrl: "https://example.test/other" }, wishlistMatches: [{ id: "keep" }], noiseFeedback: [] };
const success = createFakePrisma([...rows(), unrelated]);
const result = await executorUnderTest.applySecurityFeaturesCleanup(success.prisma, manifest, { rebuildProfileCaches: success.rebuild, verifyProfileCaches: verifiedCaches(success) });
assert.equal(result.committedDeletionCount, 62); assert.equal(success.state.deleted.length, 62); assert.equal(success.state.rebuilds, 1);
assert.equal(success.state.locks, 1, "article/feed rows are locked before recheck and delete");
assert.deepEqual(success.state.transactionOptions, { isolationLevel: "Serializable", maxWait: 5_000, timeout: 15_000 });
assert.equal(success.state.fenced, BUILT_IN_PROFILE_CACHE_IDS.length, "every required persistent profile cache is fenced explicitly");
assert.equal(success.state.lastFence.update.lastError, "Invalidated by security-features exact62 cleanup");
assert.deepEqual(success.state.lastFence.update.refreshGeneration, { increment: 1 });
assert.deepEqual(success.state.lastDelete.where.feed, { is: SECURITY_FEATURES_CLEANUP_FEED });
assert.deepEqual(success.state.lastDelete.where.wishlistMatches, { none: {} });
assert.deepEqual(success.state.lastDelete.where.noiseFeedback, { none: {} });
assert.deepEqual(new Set(success.state.deleted), new Set(SECURITY_FEATURES_CLEANUP_PLAN_IDS));
assert.equal(success.state.rows.some((row) => row.id === unrelated.id), true, "the exact62 executor leaves unrelated/protected rows untouched");
assert.equal(success.state.mutationOrder.at(-1), "delete", "all cache states are made stale before the destructive write");
assert.equal(result.cacheEvidence.profiles.length, BUILT_IN_PROFILE_CACHE_IDS.length, "success reports per-profile cache proof");
assert.equal(result.cacheEvidence.profiles.every((profile) => profile.generation > profile.fenceGeneration && profile.activeBuildId !== profile.previousActiveBuildId), true);

const actualCacheSuccess = createFakePrisma();
const actualCacheService = actualProfileCacheRebuilder(actualCacheSuccess);
const actualCacheResult = await executorUnderTest.applySecurityFeaturesCleanup(actualCacheSuccess.prisma, manifest, {
  rebuildProfileCaches: () => actualCacheService.rebuildAll(), verifyProfileCaches: verifiedCaches(actualCacheSuccess),
});
assert.equal(actualCacheResult.rebuildVerified, true, "actual profileCacheService publications satisfy the post-fence proof");
assert.equal(actualCacheResult.cacheEvidence.profiles.length, BUILT_IN_PROFILE_CACHE_IDS.length);

const cacheFailure = createFakePrisma(rows(), { failRebuild: true });
await assert.rejects(() => executorUnderTest.applySecurityFeaturesCleanup(cacheFailure.prisma, manifest, { rebuildProfileCaches: cacheFailure.rebuild, verifyProfileCaches: verifiedCaches(cacheFailure) }), (error) => error.code === "SECURITY_FEATURES_CLEANUP_REBUILD_FAILED" && error.report.committedDeletionCount === 62);
assert.equal(cacheFailure.state.deleted.length, 62); assert.equal(cacheFailure.state.rebuilds, 1, "committed deletion is reported separately from rebuild failure");

const missingVerifier = createFakePrisma();
await assert.rejects(() => executorUnderTest.applySecurityFeaturesCleanup(missingVerifier.prisma, manifest, { rebuildProfileCaches: missingVerifier.rebuild }), /verification handler/i);
assert.equal(missingVerifier.state.writes, 0, "apply refuses before mutation without SELECT-backed verification");

for (const [label, mutate] of [
  ["partial proof", (cache) => cache.id === BUILT_IN_PROFILE_CACHE_IDS[0] ? null : cache],
  ["old build", (cache) => ({ ...cache, activeBuildId: `old-${cache.id}`, activeBuild: { id: `old-${cache.id}`, generatedAt: new Date("2026-01-01T00:00:00.000Z") } })],
  ["pre-fence build metadata", (cache) => ({ ...cache, activeBuild: { ...cache.activeBuild, generatedAt: new Date("2026-01-01T00:00:00.000Z") } })],
  ["current lease", (cache) => ({ ...cache, leaseOwner: "busy", leaseExpiresAt: new Date("2026-12-01T13:00:00.000Z") })],
  ["recorded error", (cache) => ({ ...cache, lastError: "rebuild failed" })],
]) {
  const fake = createFakePrisma();
  const verifier = label === "partial proof"
    ? async ({ fences }) => ({ profiles: fences.map((fence) => mutate(structuredClone(fake.state.profileCaches.get(fence.profileId)))).filter(Boolean).map((cache) => ({ profileId: cache.id, generation: cache.refreshGeneration, activeBuildId: cache.activeBuildId, activeBuildGeneratedAt: cache.activeBuild.generatedAt, leaseOwner: cache.leaseOwner, leaseExpiresAt: cache.leaseExpiresAt, lastError: cache.lastError })) })
    : verifiedCaches(fake, mutate);
  await assert.rejects(() => executorUnderTest.applySecurityFeaturesCleanup(fake.prisma, manifest, { rebuildProfileCaches: fake.rebuild, verifyProfileCaches: verifier }), (error) => error.code === "SECURITY_FEATURES_CLEANUP_REBUILD_FAILED" && error.report.outcome === "committed_cache_unverified", label);
  assert.equal(fake.state.deleted.length, 62, `${label} reports committed deletion without pretending cache success`);
}

const allLeasesBusy = createFakePrisma();
const actualProfileCacheService = createProfileCacheService({
  repository: { acquireLease: async () => null },
});
await assert.rejects(() => executorUnderTest.applySecurityFeaturesCleanup(allLeasesBusy.prisma, manifest, {
  rebuildProfileCaches: () => actualProfileCacheService.rebuildAll(),
  verifyProfileCaches: verifiedCaches(allLeasesBusy, (cache) => ({ ...cache, activeBuildId: `old-${cache.id}`, activeBuild: { id: `old-${cache.id}`, generatedAt: new Date("2026-01-01T00:00:00.000Z") }, refreshGeneration: cache.refreshGeneration - 1 })),
}), (error) => error.code === "SECURITY_FEATURES_CLEANUP_REBUILD_FAILED" && error.report.outcome === "committed_cache_unverified");
assert.equal(allLeasesBusy.state.deleted.length, 62, "all seven skipped cache rebuilds never become a rebuild success");

console.log(JSON.stringify({ status: "passed", suite: "security-features-cleanup-executor" }));

import {
  SECURITY_FEATURES_CLEANUP_EXPECTED_COUNT,
  SECURITY_FEATURES_CLEANUP_FEED,
  securityFeaturesContentFingerprint,
  validateSecurityFeaturesCleanupManifest,
} from "./securityFeaturesCleanupPlanValidationService.js";
import { BUILT_IN_PROFILE_CACHE_IDS } from "./profileCacheService.js";

// This is deletion authority, deliberately independent from the mutable plan's
// self-reported digest. Changing the JSON alone can never widen this executor.
export const SECURITY_FEATURES_CLEANUP_PLAN_DIGEST = "66d5aeb396dc7afa874ecd101b98fd85011e7acf781f98ef13387bddf5b32b52";
export const SECURITY_FEATURES_CLEANUP_PLAN_IDS = Object.freeze([
  "0049620cdfa1a21344be4a097b1c37d8aac3e30b1e8d53c1a97618a4403d536c", "006f537eb31bf1a411bbf7043ee467429b3494404d40a0daa4ab48c1b6a42834", "039af8601952cc940ca1fe5e3cbeb407238fad13e388923b39bcf1d75d493257", "07db297402bb5f6239b24faef6248d8c626fb5ea78be9601f4e2b46ba99636c8", "07e87b4decf365d0cab3cf4f9bd0d95e782f306aa1e0c4daf8f6d2aa0b229202", "083989ac6c35f79c83efda4f78fdf36bad0ab9d981369a62991c732557b5d846", "11cb3f6a3e308ead8857e25d6783df091c932f8cd92efb74032899b5dab84df8", "11cba0438bbd93824b957690fbe57b25f932d67ff08510e656d9f0d9fbabf5ad", "141e3626fdfa7dc788fedf38519ebd1f8f796fc5ee39721d9d652674f54334e0", "14b5f59b97345c0ccd6116efcbbb3b2df599399f810d2e72be4735894c594e0f", "19a2c642304cd24fcab13d99d9fe68d8a8d5b59f6c86fe4b17582c1ef3832447", "2b8222465053ef4430ee2196c83a584aa6de1f5f1b0bb4fe79ef5fe66f9bc920", "301a4642341997ac83cc12420c85a3b32490e0da33dd9b3a788512c696b61de6", "35aab98031a31da0e0ce2b33a56d3b49a800950a8a78b0e41cb468fbbf59a2fc", "35bfb641231a3c49efb5045b0b21f105201aa3fdb51f43004f461ef77cc27eab", "3c1effa20927f693d4fa41adf9354f51baedcbf97bcae30f3b2bfc7d261f8ed3", "3d1ee595cd0206d90bdf6559aca69a1eebbf8cfcad61999374afe4046b87efbf", "409fd33d6094dfe98918957691e193bba852f347519da57b9f02d668279a9282", "43014b0bd801b7569eeb496dc032b9ab71d9aa31492256a98ce662e6c7147d42", "473dee35c3602cbebec6e8bec2f6d59cd7e74e2cbbfeeb1be86dd97abac7b713", "4d1ce7c6894c7e8144f16ea3726599eb689fec3f0a58c90303108ac07cf58c5d", "4e412fb3799353ed8c48c2b04679b0a87fa7ee3843b63fbfddc1fb6c649bd14e", "4f19218cfaaafa23bf64bbf77ff7d73c629f8a60e52745cfb44c03aa965fd9c0", "58836ff5300a2228eb0584f848751459edaf8f121702ea99c6a64bdf0ab1b40c", "5e0cda7fc9f5e00bd28b96224d684f2960288d005d48d0eb856ce2616934e83f", "5fb06e1c6364eaa78bd966a4a7d03ecc2e5d7e3d6dc8727d0131e6eb6731048d", "651cc665a638d81b25750f4693bbec4a52ce06079c4aab89fe03e6cf3c920633", "68c9f0f0daa0b9826b7e91ff8dfc4a2e411965805f28450c71e99d8953876598", "6aae19e38f681350243fdac7c450396dd18bd8d593ddd2a1c286c5aced3bc79e", "75249513c8e6aec20d223f5ace4712cd4597b483b26d066816954e40774a281c", "7597a428795702564290998a41089c29db124d9afd858adc91a9ef767ad84a37", "75f78ee0ca1870e3dfdb2f7e2a4251960fb900dc16807dc21edc53a062b74c6d", "7bb17fd408ed2472c5dcfb9333089e3edda4aca7aa8245429cd26e01a3477e48", "7c6c1965c3ae15efd01374236f7b0f715997a0d504442516b349933208aeb11f", "7d55d8f7cdfb4612e3d4c71c59bf48c78d7972082a7a731dabe5968874f075da", "8001c3d9d937f804ef30ac47b43deb8dbcdddcbd23003150708d8f2f67eab96f", "808873a51c11a1b6203d5c89d49f083627d170a2dde4f4cb190be0c315698c45", "8172c251dd9fc3e6c94cb9ecbfae46ef73cba6b7ff299acda2a419c6ded9c066", "83bf13813b8e3c86dbec385bb20a2eb75c68dac37a92de8214d5080d01b5549b", "9ab4212f196504003ca3200902fcc87d69ed4d2abe2a627e050286b9c2ba7c73", "a30843d53d23e6ac4b26d063eb597974d300f681cf45719c9b62294fb034f7d1", "a3407e2a8d82f5419abad6966dd3e75b0ce627cc71e7d33fb13a27859c58fa0b", "a7a1a3f07e61e9a740781784cd8e63f255a38d1b8d0320f4dd6872e17a3a7ab7", "ac3bb14e401a80fa0ba114494c87c3e4f88c3579b2020946bf7d78bb7f01f41a", "b08ca3c7d1765b615f8237c39e2834fe76c97074d5448b26239670c227a815ee", "b1c86e12125b6cd47b4204a20c286547fc898bd3eae6d030d11bae0ba4a8ce53", "b1ec84eeab7000a8e623f0cfc56136d5cc43c1662b9d36366d2466a8c78f8fad", "bc60f7a682886963d712dc33927b8333dccf4a64bdebd1ce7e7ad6e79f4875c9", "bf1ea8032b2d5f3376871019ab4bbb444f6197b7a80c14bdd05374dd190e6010", "c2800f9cdaadea087b5d82ecf25e51d95ad0d12b4e0c6ab5a894fe24522b599b", "c702d7bd5e4429e27b78a2180573958690191953409ba78ade6fa9f903647610", "ca6fa8719e5a4fd503371c015e4083bf2018c50e36eebd72e4a7081f5dc63551", "ca8a447191edd8380ce913506da5d7170a84ad37cbb1e4720cb49416c1cdb0ca", "d7af2fb8a2dbc0f63094f500cce853c96937c7bebcdb1a37f086a97f43009fd7", "d7f51db357c7af16704dc479e518d2ed51b6e14dc7bb1a6cfceb8090fa76c2e8", "d88e3c58294fce0e63fb9f2bbc6c737021fa27c4eae5794848f62869c8cb86ba", "dc2debe8bff0e76c3da807b8db1dc0c357cccd8f806c1b1d421edaf51cfaf273", "e335d39e2bcc236e42cf7e52e15bdb7c7a16f8a60bd61b873f43cd09e7756776", "e348d6205a7e9d843183bdccf63e87395b8e3e44b7c6d90e7eac2f001f6e1289", "e3afdfd7adb932b924f83f5cb35ec21c67555a898b1c049c13398b7cda3a8bd0", "f22e3bc5849edfea3dad61bfcba5aeb446976fec055149968f6b413dc9ecf1f7", "fb7dbbeb9e9b754f8bc0e39942bcb74448169c798431cd48f827f1aeb378ab28",
]);

const ARTICLE_SELECT = Object.freeze({
  id: true, title: true, summary: true, contentSnippet: true, link: true, canonicalLink: true, source: true,
  feed: { select: { name: true, rssUrl: true } },
  wishlistMatches: { select: { id: true }, take: 1 }, noiseFeedback: { select: { id: true }, take: 1 },
});
const exactWhere = () => ({ id: { in: SECURITY_FEATURES_CLEANUP_PLAN_IDS }, feed: { is: { ...SECURITY_FEATURES_CLEANUP_FEED } } });

export function validateSecurityFeaturesCleanupExecutorManifest(manifest) {
  const checked = validateSecurityFeaturesCleanupManifest(manifest);
  if (checked.entriesDigest !== SECURITY_FEATURES_CLEANUP_PLAN_DIGEST) throw new Error("Cleanup manifest does not match the executor-pinned digest");
  const ids = checked.entries.map(({ id }) => id);
  if (ids.length !== SECURITY_FEATURES_CLEANUP_EXPECTED_COUNT || ids.some((id, index) => id !== SECURITY_FEATURES_CLEANUP_PLAN_IDS[index])) throw new Error("Cleanup manifest does not match the executor immutable ID set");
  return checked;
}

export function parseSecurityFeaturesCleanupExecutorArgs(argv = []) {
  let apply = false; let confirmation;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--apply") { if (apply) throw new Error("Duplicate --apply"); apply = true; continue; }
    if (arg === "--confirm-plan") {
      if (confirmation !== undefined) throw new Error("Duplicate --confirm-plan");
      confirmation = argv[++index]; if (typeof confirmation !== "string" || confirmation.startsWith("--")) throw new Error("--confirm-plan requires the exact pinned digest");
      continue;
    }
    throw new Error(`Unknown argument: ${arg}`);
  }
  if (apply !== (confirmation !== undefined)) throw new Error("--apply requires --confirm-plan with the exact pinned digest");
  if (confirmation !== undefined && confirmation !== SECURITY_FEATURES_CLEANUP_PLAN_DIGEST) throw new Error("Plan confirmation does not match the pinned digest");
  return { apply };
}

function assess(rows, manifest) {
  const expected = new Map(manifest.entries.map((entry) => [entry.id, entry])); const found = new Map(); const problems = [];
  for (const row of rows) { if (found.has(row.id)) problems.push("duplicate_result"); found.set(row.id, row); }
  for (const [id, entry] of expected) {
    const row = found.get(id);
    if (!row) { problems.push("missing"); continue; }
    if (row.feed?.name !== SECURITY_FEATURES_CLEANUP_FEED.name || row.feed?.rssUrl !== SECURITY_FEATURES_CLEANUP_FEED.rssUrl) { problems.push("foreign_feed"); continue; }
    if (securityFeaturesContentFingerprint(row) !== entry.contentFingerprint) { problems.push("changed_content"); continue; }
    if (row.wishlistMatches?.length || row.noiseFeedback?.length) { problems.push("protected_relation"); continue; }
  }
  for (const id of found.keys()) if (!expected.has(id)) problems.push("unexpected_result");
  return { validated: SECURITY_FEATURES_CLEANUP_EXPECTED_COUNT - problems.length, problems };
}

function assertSafe(rows, manifest) {
  const result = assess(rows, manifest);
  if (result.problems.length || result.validated !== SECURITY_FEATURES_CLEANUP_EXPECTED_COUNT) throw new Error(`Exact62 cleanup blocked: ${[...new Set(result.problems)].join(", ") || "count mismatch"}`);
  return result;
}

async function snapshot(client) { return client.article.findMany({ where: exactWhere(), orderBy: { id: "asc" }, select: ARTICLE_SELECT }); }

export async function buildSecurityFeaturesCleanupDryRun(prisma, manifest) {
  const checked = validateSecurityFeaturesCleanupExecutorManifest(manifest); const result = assertSafe(await snapshot(prisma), checked);
  return { mode: "dry-run", mutation: "none", outcome: "ready_for_apply_with_exact_confirmation", plan: { entriesDigest: SECURITY_FEATURES_CLEANUP_PLAN_DIGEST, expectedCount: 62 }, feed: SECURITY_FEATURES_CLEANUP_FEED, counts: { validated: result.validated } };
}

export class SecurityFeaturesCleanupPostCommitError extends Error {
  constructor(cause, committedDeletionCount, outcome = "committed_rebuild_failed", cacheEvidence = null) {
    super(`Deletion committed but profile-cache ${outcome === "committed_cache_unverified" ? "verification was incomplete" : "rebuild failed"}: ${cause?.message || cause}`);
    this.code = "SECURITY_FEATURES_CLEANUP_REBUILD_FAILED"; this.cause = cause;
    this.report = { mode: "apply", outcome, committedDeletionCount, rebuildVerified: false, ...(cacheEvidence ? { cacheEvidence } : {}) };
  }
}

async function fenceProfileCaches(tx) {
  const fencedAt = new Date().toISOString();
  const fences = [];
  for (const profileId of BUILT_IN_PROFILE_CACHE_IDS) {
    const state = await tx.centralBankCacheState.upsert({
      where: { id: profileId },
      create: { id: profileId, lastError: "Invalidated by security-features exact62 cleanup", refreshGeneration: 1, leaseOwner: null, leaseExpiresAt: null },
      update: { lastError: "Invalidated by security-features exact62 cleanup", refreshGeneration: { increment: 1 }, leaseOwner: null, leaseExpiresAt: null },
      select: { id: true, refreshGeneration: true, activeBuildId: true },
    });
    fences.push({ profileId: state.id, generation: state.refreshGeneration, activeBuildId: state.activeBuildId || null, fencedAt });
  }
  return fences;
}

function verifiedCacheEvidence(fences, verification) {
  if (!Array.isArray(verification?.profiles)) throw new Error("Profile-cache verification returned no profile evidence");
  const evidenceById = new Map();
  for (const profile of verification.profiles) {
    if (!profile || evidenceById.has(profile.profileId)) throw new Error("Profile-cache verification contains duplicate or malformed profile evidence");
    evidenceById.set(profile.profileId, profile);
  }
  if (evidenceById.size !== BUILT_IN_PROFILE_CACHE_IDS.length) throw new Error(`Profile-cache verification returned ${evidenceById.size} profiles; expected ${BUILT_IN_PROFILE_CACHE_IDS.length}`);
  return fences.map((fence) => {
    const profile = evidenceById.get(fence.profileId);
    if (!profile) throw new Error(`Profile-cache verification is missing ${fence.profileId}`);
    const generation = Number(profile.generation);
    const generatedAt = new Date(profile.activeBuildGeneratedAt);
    if (!Number.isInteger(generation) || generation <= fence.generation) throw new Error(`${fence.profileId} cache generation did not advance beyond cleanup fence`);
    if (!profile.activeBuildId || profile.activeBuildId === fence.activeBuildId) throw new Error(`${fence.profileId} did not publish a new active cache build`);
    if (Number.isNaN(generatedAt.getTime())) throw new Error(`${fence.profileId} active cache build has no valid generatedAt metadata`);
    if (generatedAt.getTime() < new Date(fence.fencedAt).getTime()) throw new Error(`${fence.profileId} active cache build predates the cleanup fence`);
    if (profile.leaseOwner || profile.leaseExpiresAt) throw new Error(`${fence.profileId} cache remains leased`);
    if (String(profile.lastError || "")) throw new Error(`${fence.profileId} cache reports an error`);
    return { profileId: fence.profileId, fencedAt: fence.fencedAt, fenceGeneration: fence.generation, generation, previousActiveBuildId: fence.activeBuildId, activeBuildId: profile.activeBuildId, activeBuildGeneratedAt: generatedAt.toISOString(), ready: true };
  });
}

export async function applySecurityFeaturesCleanup(prisma, manifest, { rebuildProfileCaches, verifyProfileCaches } = {}) {
  const checked = validateSecurityFeaturesCleanupExecutorManifest(manifest);
  if (typeof rebuildProfileCaches !== "function") throw new Error("Refusing cleanup without an authoritative profile-cache rebuild handler");
  if (typeof verifyProfileCaches !== "function") throw new Error("Refusing cleanup without an authoritative profile-cache verification handler");
  assertSafe(await snapshot(prisma), checked); // no transaction or writes if the preflight is unsafe
  const committed = await prisma.$transaction(async (tx) => {
    // PostgreSQL row locks protect content and FK relation checks; Serializable
    // makes concurrent changes abort rather than silently invalidating this proof.
    const locked = await tx.$queryRaw`SELECT a."id" FROM "articles" a JOIN "feeds" f ON f."id" = a."feedId" WHERE a."id" = ANY(${SECURITY_FEATURES_CLEANUP_PLAN_IDS}) AND f."name" = ${SECURITY_FEATURES_CLEANUP_FEED.name} AND f."rssUrl" = ${SECURITY_FEATURES_CLEANUP_FEED.rssUrl} FOR UPDATE OF a, f`;
    if (!Array.isArray(locked) || locked.length !== SECURITY_FEATURES_CLEANUP_EXPECTED_COUNT) throw new Error("Exact62 cleanup blocked: lock count mismatch");
    assertSafe(await snapshot(tx), checked);
    const fences = await fenceProfileCaches(tx);
    const deleted = await tx.article.deleteMany({ where: { ...exactWhere(), wishlistMatches: { none: {} }, noiseFeedback: { none: {} } } });
    if (deleted.count !== SECURITY_FEATURES_CLEANUP_EXPECTED_COUNT) throw new Error(`Delete count mismatch: expected 62, deleted ${deleted.count}`);
    return { committedDeletionCount: deleted.count, fences };
  }, { isolationLevel: "Serializable", maxWait: 5_000, timeout: 15_000 });
  try { await rebuildProfileCaches(); } catch (error) { throw new SecurityFeaturesCleanupPostCommitError(error, committed.committedDeletionCount); }
  try {
    const cacheEvidence = verifiedCacheEvidence(committed.fences, await verifyProfileCaches({ profileIds: BUILT_IN_PROFILE_CACHE_IDS, fences: committed.fences }));
    return { mode: "apply", outcome: "committed_and_rebuilt", committedDeletionCount: committed.committedDeletionCount, rebuildVerified: true, cacheEvidence: { profiles: cacheEvidence } };
  } catch (error) {
    throw new SecurityFeaturesCleanupPostCommitError(error, committed.committedDeletionCount, "committed_cache_unverified");
  }
}

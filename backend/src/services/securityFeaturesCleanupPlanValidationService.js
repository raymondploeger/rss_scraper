import { createHash } from "node:crypto";

export const SECURITY_FEATURES_CLEANUP_PLAN_VERSION = "security-features-historical-noise-v1";
export const SECURITY_FEATURES_CLEANUP_FEED = Object.freeze({
  name: "Security Features",
  rssUrl: "https://www.google.com/alerts/feeds/08517052598424393837/1632750707624179991",
});
export const SECURITY_FEATURES_CLEANUP_EXPECTED_COUNT = 62;
export const SECURITY_FEATURES_CONTENT_FIELDS = Object.freeze([
  "title", "summary", "contentSnippet", "link", "canonicalLink", "source",
]);

function sha256(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function requiredText(value, field) {
  if (typeof value !== "string") throw new Error(`Malformed cleanup manifest: ${field} must be a string`);
  return value;
}

// The fingerprint bytes are exactly JSON.stringify of this ordered array. Null
// article values are normalized to "" so the frozen report and DB read use one
// stable representation without relying on object-key ordering.
export function securityFeaturesContentFingerprintInput(record) {
  return JSON.stringify(SECURITY_FEATURES_CONTENT_FIELDS.map((field) => [field, String(record?.[field] ?? "")]));
}

export function securityFeaturesContentFingerprint(record) {
  return sha256(securityFeaturesContentFingerprintInput(record));
}

export function securityFeaturesManifestDigestInput(manifest) {
  return JSON.stringify({
    version: manifest.version,
    scope: {
      feed: { name: manifest.scope?.feed?.name, rssUrl: manifest.scope?.feed?.rssUrl },
      purpose: manifest.scope?.purpose,
    },
    entries: manifest.entries.map(({ id, title, reason, contentFingerprint }) => ({ id, title, reason, contentFingerprint })),
  });
}

export function securityFeaturesManifestDigest(manifest) {
  return sha256(securityFeaturesManifestDigestInput(manifest));
}

export function validateSecurityFeaturesCleanupManifest(manifest) {
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) throw new Error("Malformed cleanup manifest");
  if (manifest.version !== SECURITY_FEATURES_CLEANUP_PLAN_VERSION) throw new Error("Unsupported cleanup manifest version");
  if (manifest.scope?.feed?.name !== SECURITY_FEATURES_CLEANUP_FEED.name
    || manifest.scope?.feed?.rssUrl !== SECURITY_FEATURES_CLEANUP_FEED.rssUrl) throw new Error("Foreign feed in cleanup manifest");
  if (!Array.isArray(manifest.entries) || manifest.entries.length !== SECURITY_FEATURES_CLEANUP_EXPECTED_COUNT) {
    throw new Error(`Cleanup manifest must contain exactly ${SECURITY_FEATURES_CLEANUP_EXPECTED_COUNT} entries`);
  }
  const ids = new Set();
  let priorId = "";
  for (const entry of manifest.entries) {
    if (!entry || typeof entry !== "object") throw new Error("Malformed cleanup manifest entry");
    const id = requiredText(entry.id, "entry.id");
    if (!/^[a-f0-9]{64}$/.test(id)) throw new Error(`Malformed cleanup manifest ID: ${id}`);
    if (ids.has(id)) throw new Error(`Duplicate cleanup manifest ID: ${id}`);
    if (priorId && priorId.localeCompare(id) >= 0) throw new Error("Cleanup manifest entries must be sorted by ID");
    ids.add(id); priorId = id;
    requiredText(entry.title, "entry.title");
    requiredText(entry.reason, "entry.reason");
    if (!/^[a-f0-9]{64}$/.test(requiredText(entry.contentFingerprint, "entry.contentFingerprint"))) {
      throw new Error(`Malformed cleanup manifest fingerprint: ${id}`);
    }
  }
  if (typeof manifest.entriesDigest !== "string" || manifest.entriesDigest !== securityFeaturesManifestDigest(manifest)) {
    throw new Error("Cleanup manifest digest mismatch");
  }
  return manifest;
}

export function parseSecurityFeaturesCleanupValidationArgs(argv = []) {
  if (argv.length !== 0) throw new Error(`Unknown argument: ${argv[0] || ""}. This validator is read-only and accepts no options.`);
  return {};
}

export function securityFeaturesCleanupValidationWhere(manifest) {
  const checked = validateSecurityFeaturesCleanupManifest(manifest);
  return {
    id: { in: checked.entries.map(({ id }) => id) },
    feed: { is: { ...SECURITY_FEATURES_CLEANUP_FEED } },
  };
}

export async function fetchSecurityFeaturesCleanupValidationSnapshot(prisma, manifest) {
  return prisma.article.findMany({
    where: securityFeaturesCleanupValidationWhere(manifest),
    orderBy: { id: "asc" },
    select: {
      id: true, title: true, summary: true, contentSnippet: true, link: true, canonicalLink: true, source: true,
      feed: { select: { name: true, rssUrl: true } },
      wishlistMatches: { select: { id: true }, take: 1 },
      noiseFeedback: { select: { id: true }, take: 1 },
    },
  });
}

export function buildSecurityFeaturesCleanupValidationReport(manifest, snapshot) {
  const checked = validateSecurityFeaturesCleanupManifest(manifest);
  const expected = new Map(checked.entries.map((entry) => [entry.id, entry]));
  const found = new Map();
  const statuses = [];
  for (const article of snapshot || []) {
    const id = String(article?.id || "");
    if (found.has(id)) statuses.push({ id, status: "duplicate_result" });
    found.set(id, article);
  }
  for (const entry of checked.entries) {
    const article = found.get(entry.id);
    if (!article) { statuses.push({ id: entry.id, status: "missing" }); continue; }
    if (article.feed?.name !== SECURITY_FEATURES_CLEANUP_FEED.name || article.feed?.rssUrl !== SECURITY_FEATURES_CLEANUP_FEED.rssUrl) {
      statuses.push({ id: entry.id, status: "foreign_feed" }); continue;
    }
    if (securityFeaturesContentFingerprint(article) !== entry.contentFingerprint) {
      statuses.push({ id: entry.id, status: "changed_content" }); continue;
    }
    if ((article.wishlistMatches?.length || 0) > 0 || (article.noiseFeedback?.length || 0) > 0) {
      statuses.push({ id: entry.id, status: "protected_relation" }); continue;
    }
    statuses.push({ id: entry.id, status: "validated" });
  }
  for (const id of found.keys()) if (!expected.has(id)) statuses.push({ id, status: "unexpected_result" });
  const counts = Object.fromEntries(["validated", "missing", "changed_content", "protected_relation", "foreign_feed", "duplicate_result", "unexpected_result"].map((status) => [status, statuses.filter((item) => item.status === status).length]));
  const blocked = Object.entries(counts).some(([status, count]) => status !== "validated" && count > 0) || counts.validated !== SECURITY_FEATURES_CLEANUP_EXPECTED_COUNT;
  return {
    mode: "read-only-validation",
    mutation: "none",
    executorImplemented: false,
    outcome: blocked ? "blocked" : "validated_for_independent_review_only",
    plan: { version: checked.version, entriesDigest: checked.entriesDigest, expectedCount: SECURITY_FEATURES_CLEANUP_EXPECTED_COUNT },
    feed: { ...SECURITY_FEATURES_CLEANUP_FEED },
    counts,
    statuses,
  };
}

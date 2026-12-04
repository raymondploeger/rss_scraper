import { assessDiscoveryFeedQuality } from "./discoveryFeedQualityService.js";

export const SECURITY_FEATURES_REVIEW_FEED = Object.freeze({
  name: "Security Features",
  rssUrl: "https://www.google.com/alerts/feeds/08517052598424393837/1632750707624179991",
});

export const SECURITY_FEATURES_REVIEW_CATEGORIES = Object.freeze([
  "accepted_by_ingest",
  "preserve_relevant_or_uncertain",
  "protected_relation",
  "candidate_high_confidence_noise",
]);

const SCOPE_EVIDENCE = Object.freeze([
  ["physical_print_or_document", /\b(?:banknote|banknotes|currency note|security print(?:ing)?|watermark(?:s)?|microprint(?:ing)?|embedded fibers?|ballot paper|ballot guard)\b/i],
  // Historical review is deliberately conservative around local identity,
  // biometric, authentication, and financial-compliance evidence. It must
  // override a superficially matching listing or promotion candidate.
  ["biometric_or_authentication", /\b(?:biometric(?:s)?|fingerprint(?:ing)?|facial recognition|face recognition|fido|authentication)\b/i],
  ["identity_or_compliance", /\b(?:identity|e-?kyc|kyc|aml|kyt|identity proofing)\b/i],
  ["product_authentication", /\b(?:product identity|product authentication|anti-counterfeit|anti counterfeit|brand protection)\b/i],
  ["passport_material", /\b(?:passport|datapage|data page|passport booklet)\b/i],
]);

function textOf(article) {
  return [article?.title, article?.summary, article?.contentSnippet].filter(Boolean).join("\n");
}

function hasProtectedRelation(article) {
  return (article?.wishlistMatches?.length || 0) > 0 || (article?.noiseFeedback?.length || 0) > 0;
}

function scopeEvidence(text) {
  return SCOPE_EVIDENCE.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
}

function highConfidenceNoiseRule(article, text) {
  const title = String(article?.title || "");
  // These predicates intentionally use article text only. Feed/source metadata
  // is reported for review but never supplies positive semantic evidence.
  if (/\b(?:house|home|unit|duplex|property)\b.*\bfor sale\b|\bfor sale\b.*\b(?:house|home|unit|duplex|property)\b/i.test(title)
    && /\b(?:\d+\s+\S+\s+(?:street|road|avenue|drive|place|grove|way)|\d+\s*-?\s*(?:bed(?:room)?s?|bath(?:room)?s?))\b/i.test(`${title}\n${text}`)) {
    return "explicit_real_estate_sale_listing";
  }
  // Gambling noise must be an explicit title-level promotion. Reporting and
  // warnings about scams are retained, and incidental casino wording in a
  // comparison body is never enough.
  if (/\b(?:casinos?|gambling)\b/i.test(title)
    && /\b(?:crypto|bitcoin)\b/i.test(title)
    && /\b(?:best|top|bonus(?:es)?|affiliate)\b/i.test(title)
    && !/\b(?:warning|warnings|scam|scams)\b/i.test(title)) {
    return "explicit_crypto_gambling_promotion";
  }
  // Affiliate-code promotions are separately explicit, but a payment-gateway
  // comparison remains ambiguous and is retained for manual review.
  if (/\baffiliate code\b/i.test(title)
    && /\b(?:crypto|bitcoin)\b/i.test(`${title}\n${text}`)
    && !/\bpayment gateways?\b/i.test(title)) {
    return "explicit_crypto_affiliate_code_promotion";
  }
  return undefined;
}

export function securityFeaturesHistoricalReviewWhere() {
  return {
    feed: { is: { ...SECURITY_FEATURES_REVIEW_FEED } },
  };
}

export function assessSecurityFeaturesHistoricalRecord(article) {
  const text = textOf(article);
  if (hasProtectedRelation(article)) {
    return {
      category: "protected_relation",
      reason: "protected_user_relation",
      evidence: { protectedRelations: { wishlistMatches: article.wishlistMatches?.length || 0, noiseFeedback: article.noiseFeedback?.length || 0 } },
    };
  }
  // This is intentionally the same pure policy used at ingest. Stored
  // classifications (including uncommitted local classifier experiments) do
  // not authorize a historical review decision.
  const discoveryQuality = assessDiscoveryFeedQuality(SECURITY_FEATURES_REVIEW_FEED, {
    title: article?.title || "",
    summary: article?.summary || "",
    contentSnippet: article?.contentSnippet || "",
  });
  if (discoveryQuality.accepted) {
    return {
      category: "accepted_by_ingest",
      reason: `accepted_by_discovery_quality:${discoveryQuality.reason}`,
      evidence: { discoveryQuality },
    };
  }
  const scope = scopeEvidence(text);
  if (scope.length) {
    return {
      category: "preserve_relevant_or_uncertain",
      reason: `preserve_scope_evidence:${scope.join(",")}`,
      evidence: { discoveryQuality, scope },
    };
  }
  const noiseRule = highConfidenceNoiseRule(article, text);
  if (noiseRule) {
    return {
      category: "candidate_high_confidence_noise",
      reason: `positive_noise_evidence:${noiseRule}`,
      evidence: { discoveryQuality, positiveNoiseRule: noiseRule },
    };
  }
  return {
    category: "preserve_relevant_or_uncertain",
    reason: "preserve_insufficient_or_ambiguous_text",
    evidence: { discoveryQuality },
  };
}

function reportRecord(article) {
  const decision = assessSecurityFeaturesHistoricalRecord(article);
  return {
    id: String(article.id),
    category: decision.category,
    reason: decision.reason,
    evidence: decision.evidence,
    title: String(article.title || ""),
    summary: String(article.summary || ""),
    contentSnippet: String(article.contentSnippet || ""),
    link: String(article.link || ""),
    source: String(article.source || ""),
    pubDate: article.pubDate instanceof Date ? article.pubDate.toISOString() : String(article.pubDate || ""),
    classifications: Array.isArray(article.classifications) ? [...article.classifications] : [],
    hasWishlistMatch: (article.wishlistMatches?.length || 0) > 0,
    hasNoiseFeedback: (article.noiseFeedback?.length || 0) > 0,
    metadata: {
      feed: {
        name: String(article.feed?.name || SECURITY_FEATURES_REVIEW_FEED.name),
        rssUrl: String(article.feed?.rssUrl || SECURITY_FEATURES_REVIEW_FEED.rssUrl),
      },
      topic: String(article.topic || ""),
      normalizedTitle: String(article.normalizedTitle || ""),
      canonicalLink: String(article.canonicalLink || ""),
      thumbnail: String(article.thumbnail || ""),
      author: String(article.author || ""),
      keywords: Array.isArray(article.keywords) ? [...article.keywords] : [],
      domains: Array.isArray(article.domains) ? [...article.domains] : [],
      profileSignals: Array.isArray(article.profileSignals) ? [...article.profileSignals] : [],
      summaryShort: String(article.summaryShort || ""),
      isDuplicate: Boolean(article.isDuplicate),
      duplicateOf: String(article.duplicateOf || ""),
      duplicateGroupId: String(article.duplicateGroupId || ""),
      clusterId: String(article.clusterId || ""),
      language: String(article.language || ""),
      fetchStatus: String(article.fetchStatus || ""),
      createdAt: article.createdAt instanceof Date ? article.createdAt.toISOString() : String(article.createdAt || ""),
      updatedAt: article.updatedAt instanceof Date ? article.updatedAt.toISOString() : String(article.updatedAt || ""),
    },
  };
}

export function buildSecurityFeaturesHistoricalReview(snapshot = []) {
  const unique = new Map();
  for (const article of snapshot) {
    const id = String(article?.id || "");
    if (!id || unique.has(id)) continue;
    unique.set(id, article);
  }
  const records = [...unique.values()].map(reportRecord).sort((left, right) => left.id.localeCompare(right.id));
  const counts = Object.fromEntries(SECURITY_FEATURES_REVIEW_CATEGORIES.map((category) => [category, 0]));
  const byRule = {};
  for (const record of records) {
    counts[record.category] += 1;
    byRule[record.reason] = (byRule[record.reason] || 0) + 1;
  }
  const categoryTotal = Object.values(counts).reduce((sum, count) => sum + count, 0);
  if (categoryTotal !== records.length) throw new Error("Review category partition does not equal snapshot total");
  return {
    review: "security-features-historical-read-only",
    mutation: "none",
    deletionApproval: "none",
    feed: { ...SECURITY_FEATURES_REVIEW_FEED },
    snapshot: { total: records.length, uniqueTotal: records.length, categoryTotal },
    counts,
    byRule,
    // This is a complete, auditable subset. It is only a review queue and
    // this service has no mutation path.
    noiseCandidateAudit: {
      purpose: "manual_false_positive_audit_only",
      mutationApproval: "none",
      total: records.filter((record) => record.category === "candidate_high_confidence_noise").length,
      records: records.filter((record) => record.category === "candidate_high_confidence_noise"),
    },
    records,
  };
}

export function parseSecurityFeaturesHistoricalReviewArgs(argv = []) {
  let outputDir;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--output-dir") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) throw new Error("--output-dir requires a directory path");
      if (outputDir) throw new Error("--output-dir may only be provided once");
      outputDir = value;
      index += 1;
      continue;
    }
    if (argument === "--apply" || argument === "--execute" || argument === "--delete") {
      throw new Error("This historical review tool is read-only and has no mutation/apply option");
    }
    throw new Error(`Unknown argument: ${argument}. This historical review tool is read-only.`);
  }
  return { outputDir };
}

export async function takeSecurityFeaturesHistoricalSnapshot(prisma) {
  return prisma.article.findMany({
    where: securityFeaturesHistoricalReviewWhere(),
    orderBy: { id: "asc" },
    select: {
      // Exclude feedId and relation IDs: the report needs content metadata,
      // never client identifiers or secrets.
      id: true, title: true, normalizedTitle: true, link: true, canonicalLink: true,
      pubDate: true, source: true, topic: true, thumbnail: true, summary: true,
      summaryShort: true, contentSnippet: true, author: true, keywords: true,
      domains: true, profileSignals: true, classifications: true, isDuplicate: true,
      duplicateOf: true, duplicateGroupId: true, clusterId: true, language: true,
      fetchStatus: true, createdAt: true, updatedAt: true,
      feed: { select: { name: true, rssUrl: true } },
      wishlistMatches: { select: { id: true } },
      noiseFeedback: { select: { id: true } },
    },
  });
}

import assert from "node:assert/strict";
import {
  SECURITY_FEATURES_REVIEW_FEED,
  assessSecurityFeaturesHistoricalRecord,
  buildSecurityFeaturesHistoricalReview,
  parseSecurityFeaturesHistoricalReviewArgs,
  securityFeaturesHistoricalReviewWhere,
  takeSecurityFeaturesHistoricalSnapshot,
} from "../backend/src/services/securityFeaturesHistoricalReviewService.js";

const protectedRelation = { wishlistMatches: [{ id: "wish-1" }], noiseFeedback: [] };
const base = (overrides = {}) => ({
  id: "record-1",
  title: "Unspecified record",
  summary: "",
  contentSnippet: "",
  link: "https://example.test/article",
  source: "Example source",
  pubDate: new Date("2026-01-01T00:00:00.000Z"),
  feedName: SECURITY_FEATURES_REVIEW_FEED.name,
  feed: { id: "feed-1", ...SECURITY_FEATURES_REVIEW_FEED },
  wishlistMatches: [],
  noiseFeedback: [],
  ...overrides,
});

// These are regression fixtures for real historical false-negative examples.
// Their preserved snippets must win over every narrow noise family.
const preserveFixtures = [
  base({
    id: "00554c787159197bf49a740ab062263e6a121b6610217347a2f9d3013dcd719a",
    title: "OneSpan's FIDO Authentication Technology to Support Japan's TSUBASA Alliance Banking ...",
    contentSnippet: "... security features, such as platform biometrics. Through this initiative, participating banks can adopt FIDO-based authentication using shared ...",
    classifications: ["biometrics", "identity_verification", "security_features"],
  }),
  base({
    id: "21faa5c64ffb4289367b21d725c1cdd9fdd73184a3fb76b7746f3f90d19e8eff",
    title: "Mohave County, Arizona, will use ballot paper with security features in 2026 midterms",
    contentSnippet: "The rural, bright-red county wanted to adopt a type of ballot paper with watermarks, embedded fibers, microprinting, and other security features for future elections.",
  }),
  base({
    id: "01aeb2212ce4636b174f39b71fbaa1dc7e5987fcef0bd61a795ec507a7d164ae",
    title: "Printcraft and DUST Identity Partner to Bring Impossible-to-Copy Product Identity to Apparel ...",
    contentSnippet: "Unlike traditional security features, such as QR codes, holograms, or serialized printing, this identity is not visible or replicated—it is ...",
  }),
  base({
    id: "8ff499d13c80218ea345f999a8164d96cc40f9ccdf7e37f45b4e81d55cb2067d",
    title: "Trusted Materials for a Secure Future: Covestro Presents New Possibilities for Passport ...",
    contentSnippet: "... security features. Passport data pages have undergone significant innovation in recent years. Covestro's Makrofol® ID PC films enable robust data ...",
    classifications: ["passports", "security_features"],
  }),
];

for (const fixture of preserveFixtures) {
  const decision = assessSecurityFeaturesHistoricalRecord(fixture);
  assert.equal(decision.category, "preserve_relevant_or_uncertain", fixture.title);
  assert.match(decision.reason, /^preserve_scope_evidence:/, fixture.title);
}

assert.deepEqual(parseSecurityFeaturesHistoricalReviewArgs([]), { outputDir: undefined });
assert.throws(() => parseSecurityFeaturesHistoricalReviewArgs(["--apply"]), /read-only/i);
assert.throws(() => parseSecurityFeaturesHistoricalReviewArgs(["--output-dir"]), /requires a directory/i);
assert.deepEqual(securityFeaturesHistoricalReviewWhere(), {
  feed: { is: { name: SECURITY_FEATURES_REVIEW_FEED.name, rssUrl: SECURITY_FEATURES_REVIEW_FEED.rssUrl } },
});

const explicitListing = base({
  id: "noise-listing",
  title: "For sale: 3-bedroom home in Mohave Valley",
  contentSnippet: "Real estate listing: 3-bedroom home for sale. Contact the listing agent for a viewing.",
  source: "Example Realty",
});
const cryptoAffiliate = base({
  id: "noise-crypto",
  title: "Best crypto casino bonus codes 2026",
  contentSnippet: "Affiliate promotion: use our referral link to claim a crypto casino bonus and sign up.",
  source: "Crypto Promotions",
});
const incidentalCryptoGamblingMention = base({
  id: "incidental-crypto-gambling",
  title: "Best Bitcoin payment gateways for merchants",
  contentSnippet: "This comparison mentions affiliate platforms and gaming companies among the merchants it serves.",
});
const explicitCryptoCasino = base({
  id: "explicit-crypto-casino",
  title: "Best Bitcoin Casinos 2026",
  contentSnippet: "Compare crypto casino bonuses and payment options.",
});
// Literal titles from the supplied historical snapshot. Reporting, warnings,
// and industry analysis must not become a gambling-promotion candidate merely
// because crypto and casino terms occur together in the title.
const cryptoCasinoScamWarningSnapshotRecord = base({
  id: "2e51f3322fc546d0597bc562297cf1fcb9bbbc978f88cedb55a7ea55637406d6",
  title: "Crypto Casino Scam: 10 Warning Signs - Bitcoin Foundation",
});
const cryptoCasinoIndustryAnalysisSnapshotRecord = base({
  id: "c088aca88533f0c4605637e08f33dce3c305875f05bfae8a9fec96b20eae26d1",
  title: "DSTGAMING: Why crypto casinos are moving beyond Bitcoin payments - iGaming Expert",
});
const cryptoCasinoScamWarningWithPromoCue = base({
  id: "crypto-casino-scam-warning-with-promo-cue",
  title: "Best crypto casino scam warning signs",
});
const explicitCryptoAffiliateCode = base({
  id: "explicit-crypto-affiliate-code",
  title: "Bitvavo Affiliate Code: Get Bitcoin bonus",
  contentSnippet: "Use this code to receive a crypto welcome offer.",
});
const paymentGatewayAffiliateCode = base({
  id: "payment-gateway-affiliate-code",
  title: "Bitcoin Payment Gateway Affiliate Code comparison",
  contentSnippet: "Compare crypto payment gateways for merchants.",
});
// Literal title/snippet metadata from the specified historical JSON snapshot.
// These real records must be preserved before any narrow noise candidate rule.
const exactPaymentGatewaySnapshotRecord = base({
  id: "4abc3a72e4265caf02580b687ca9f208e023996a38cc724094c0d1a0f4e00339",
  title: "Best Bitcoin Payment Gateways in 2026 - The European Business Review",
  summary: "Security features include role-based access, payout governance controls, multi-signature approvals, and built-in AML/KYC/KYT monitoring on this ...",
  contentSnippet: "Bitcoin and digital-asset infrastructure expanded in 2026, where the gateway market reached $2.39 billion, retail volume is projected at $600 billion, and stablecoin volume is set to exceed $33 trillion. Blockchain rails settle transfers in minutes rather than the 2–5 days typical of SWIFT, while encryption and final settlement protect data and remove chargeback risk. A bitcoin payment gateway lets merchants accept these transactions securely by routing data, locking rates, monitoring confirmations, and settling funds. The best option for businesses in 2026 is NOWPayments. It operates as a full crypto business ecosystem and crypto payment solution covering payments, payouts, conversions, wallets, and treasury workflows, clearing 99% of deposits in under one minute and mass payouts in 1–3 minutes. The platform supports 30+ stablecoins and 300+ digital assets, charges 1% for single-currency deposits and 1.5% for multi-currency deposits with partner rates as low as 0.3%, and fits high-volume merchants, marketplaces, affiliate platforms, gaming companies, and cross-border teams. Here is a list of the bitcoin payment gateways for businesses in 2026: Our comparison evaluates the features that matter most to businesses accepting Bitcoin in 2026. We focused on supported payment methods, transaction fees, and business-focused capabilities that help merchants choose the right crypto payment solution and scale without piling on banking intermediaries.",
});
const exactBiometricListingSnapshotRecord = base({
  id: "67592946f1451e6155f00bb57015bfb467cc7061beb2becb0879d6f8748b4d7b",
  title: "19 DESTINO LOOP, Southern River, WA 6110 - House for Sale - realestate.com.au",
  summary: "Smart home security features. Fingerprint and facial recognition smart-lock entry system. Was this helpful? 4 BED 3 BATH BRAND NEW LUXURY HOUSE. 19 ...",
  contentSnippet: "Smart home security features. Fingerprint and facial recognition smart-lock entry system. Was this helpful? 4 BED 3 BATH BRAND NEW LUXURY HOUSE. 19 ...",
});
const ambiguousNeighbour = base({
  id: "uncertain-listing",
  title: "Security feature announced for a new development",
  contentSnippet: "Learn more about the proposal.",
});
const pureDiscoveryAccepted = base({
  id: "policy-accepted",
  title: "National authority launches biometric passport with holograms",
  contentSnippet: "The new passport rollout adds biometric authentication and anti-counterfeit holograms.",
  classifications: [],
});
const classifierOnlyMarker = base({
  id: "classifier-only",
  title: "Generic phone security features announced",
  classifications: ["uncommitted-classifier-marker"],
});

assert.equal(assessSecurityFeaturesHistoricalRecord(explicitListing).category, "candidate_high_confidence_noise");
assert.equal(assessSecurityFeaturesHistoricalRecord(cryptoAffiliate).category, "candidate_high_confidence_noise");
assert.equal(assessSecurityFeaturesHistoricalRecord(incidentalCryptoGamblingMention).category, "preserve_relevant_or_uncertain", "body-only casino/affiliate mentions are not positive gambling noise");
assert.equal(assessSecurityFeaturesHistoricalRecord(explicitCryptoCasino).category, "candidate_high_confidence_noise");
assert.equal(assessSecurityFeaturesHistoricalRecord(cryptoCasinoScamWarningSnapshotRecord).category, "preserve_relevant_or_uncertain", "crypto casino scam warnings are reporting, not promotions");
assert.equal(assessSecurityFeaturesHistoricalRecord(cryptoCasinoIndustryAnalysisSnapshotRecord).category, "preserve_relevant_or_uncertain", "crypto casino industry analysis is not a promotion");
assert.equal(assessSecurityFeaturesHistoricalRecord(cryptoCasinoScamWarningWithPromoCue).category, "preserve_relevant_or_uncertain", "warning/scam reporting overrides a promotional-looking title cue");
assert.equal(assessSecurityFeaturesHistoricalRecord(explicitCryptoAffiliateCode).category, "candidate_high_confidence_noise");
assert.equal(assessSecurityFeaturesHistoricalRecord(paymentGatewayAffiliateCode).category, "preserve_relevant_or_uncertain", "payment-gateway comparisons are excluded from affiliate-code noise");
assert.equal(assessSecurityFeaturesHistoricalRecord(exactPaymentGatewaySnapshotRecord).category, "preserve_relevant_or_uncertain", "actual payment-gateway record retains AML/KYC/KYT evidence");
assert.equal(assessSecurityFeaturesHistoricalRecord(exactBiometricListingSnapshotRecord).category, "preserve_relevant_or_uncertain", "actual listing retains fingerprint/facial-recognition evidence");
assert.equal(assessSecurityFeaturesHistoricalRecord(ambiguousNeighbour).category, "preserve_relevant_or_uncertain");
assert.equal(assessSecurityFeaturesHistoricalRecord(pureDiscoveryAccepted).category, "accepted_by_ingest", "accepted_by_ingest is based on the pure discovery quality policy");
assert.equal(assessSecurityFeaturesHistoricalRecord(classifierOnlyMarker).category, "preserve_relevant_or_uncertain", "stored classifier markers do not authorize acceptance");
assert.equal(assessSecurityFeaturesHistoricalRecord({ ...explicitListing, ...protectedRelation }).category, "protected_relation");

const review = buildSecurityFeaturesHistoricalReview([
  explicitListing,
  cryptoAffiliate,
  ambiguousNeighbour,
  preserveFixtures[0],
  { ...explicitListing }, // duplicate row must not affect counts
  pureDiscoveryAccepted,
]);
assert.equal(review.snapshot.total, 5);
assert.equal(review.counts.accepted_by_ingest, 1);
assert.equal(review.counts.candidate_high_confidence_noise, 2);
assert.equal(review.counts.preserve_relevant_or_uncertain, 2);
assert.equal(review.counts.protected_relation, 0);
assert.equal(Object.values(review.counts).reduce((sum, count) => sum + count, 0), review.snapshot.total);
assert.equal(new Set(review.records.map((record) => record.id)).size, review.records.length);
assert.equal(review.mutation, "none");
assert.equal(review.noiseCandidateAudit.total, 2);
assert.equal(review.noiseCandidateAudit.mutationApproval, "none");
assert.deepEqual(review.noiseCandidateAudit.records.map((record) => record.id), ["noise-crypto", "noise-listing"]);

const prismaCalls = [];
const readonlyPrisma = {
  article: {
    async findMany(query) {
      prismaCalls.push(query);
      return [base({ id: "snapshot-record" })];
    },
  },
};
const readonlySnapshot = await takeSecurityFeaturesHistoricalSnapshot(readonlyPrisma);
assert.equal(readonlySnapshot.length, 1);
assert.equal(prismaCalls.length, 1, "snapshot makes one read query");
assert.deepEqual(prismaCalls[0].where, securityFeaturesHistoricalReviewWhere(), "snapshot has the exact feed guard");
assert.equal(prismaCalls[0].select.feed.select.rssUrl, true);
assert.equal(Object.hasOwn(prismaCalls[0].select, "feedId"), false, "client feed IDs are never selected");
assert.equal(Object.hasOwn(readonlyPrisma, "$transaction"), false, "snapshot client has no mutation capability");

console.log("security-features historical review tests passed");

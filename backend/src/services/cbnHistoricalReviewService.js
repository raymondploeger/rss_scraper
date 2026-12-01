import { createHash } from "node:crypto";

export const CBN_HISTORICAL_REVIEW_FEED = Object.freeze({
  name: "Canadian Bank Note News",
  rssUrl: "https://www.cbnco.com/news/",
});

export const CBN_HISTORICAL_FINGERPRINT_FIELDS = Object.freeze([
  "id", "title", "summary", "contentSnippet", "link", "canonicalLink", "source", "pubDate", "feed.name", "feed.rssUrl",
]);

const EXPECTED_RECORD_IDS = new Set([
  "166411885847d6f99882705494d04b6fa2a6de85aeb3c931b646bd2f1b7bdc54", "3c9aa28eec97bc129bb5f80c24877fa4ef0c8d2556d700ef44042853bd0ddeee", "7412ead1d053ccbf351c84bab281be650fd967acb0a9605c97a08174c67e2891", "7fdf88f30a6c915f83164050caf2e7730917857b8613fdb40f583341755e210b", "833ce00d828d2e1fd3339846a4fb27cc860c207526d57c0cecfee50acab9530a", "91df17e2a64aa1906a89aba2f001e675b1da697e88c596d824122f78121df51e", "ba20daddc85fe2958a0be147439c221404c35b5cf20d420c84dfbbe5def911d1", "bdca2a51c4d9f7fab7003863bbe2f723ea4cb3f2714658db6405d6d17a24d9b8", "c5c1a475424694a959cd6aff3b07b1534a222321a37cfcaf3d6c0d76b5428734", "cb1ccb1c07a6e24aa16e04b3767c2e319028e70ba30ba5350ec22875ecf6e2f1", "d0f7f2abf04f0d1ed71f64f7845446b0f46f5ce69879597315669f2ffe8438b2", "d65ee99f26fc64fe51248f52f69f977892396a1e9725635769177c372e68a2ef", "d926926727f604a14e132b5b8e544590720039ac84ff3c1d13c52e3c4dd80ba4", "de31d6315841fd030be7a74bcd778156620d0e4a3174ccffb3543ec4c2a17cce", "fc553afb2a50afd318555b2d57fac82b4f4114ecf0208ded53b1a2f99cfe0ad2",
]);

const EXACT_NOISE_ALLOWLIST = Object.freeze([
  Object.freeze({ id: "833ce00d828d2e1fd3339846a4fb27cc860c207526d57c0cecfee50acab9530a", title: "Recent News – CBN", link: "https://www.cbnco.com/news/", reason: "manual_reviewed_navigation_recent_news" }),
  Object.freeze({ id: "d0f7f2abf04f0d1ed71f64f7845446b0f46f5ce69879597315669f2ffe8438b2", title: "Meet The Team – CBN", link: "https://www.cbnco.com/meet-the-team/", reason: "manual_reviewed_team_navigation" }),
  Object.freeze({ id: "d926926727f604a14e132b5b8e544590720039ac84ff3c1d13c52e3c4dd80ba4", title: "CBN – We solve problems that our customers care about", link: "https://www.cbnco.com/#media-center", reason: "manual_reviewed_home_media_center_navigation" }),
]);
const ALLOWLIST_BY_ID = new Map(EXACT_NOISE_ALLOWLIST.map((entry) => [entry.id, entry]));
const REVIEW_VERSION = "cbn-historical-review-v1";
const PROPOSAL_VERSION = "cbn-historical-cleanup-proposal-v1";

function sha256(value) { return createHash("sha256").update(value, "utf8").digest("hex"); }
function exactlyFeed(feed) { return feed?.name === CBN_HISTORICAL_REVIEW_FEED.name && feed?.rssUrl === CBN_HISTORICAL_REVIEW_FEED.rssUrl; }
function requiredText(record, path) {
  const value = path.startsWith("feed.") ? record.feed?.[path.slice(5)] : record[path];
  if (value === undefined) throw new Error(`Missing snapshot evidence: ${path}`);
  if (value !== null && typeof value !== "string") throw new Error(`Invalid snapshot evidence: ${path}`);
  return value === null ? "" : value;
}
function stableRecordValues(record) { return CBN_HISTORICAL_FINGERPRINT_FIELDS.map((field) => [field, requiredText(record, field)]); }
function fingerprint(record) { return sha256(JSON.stringify(stableRecordValues(record))); }
function relationCounts(record) {
  const counts = record?._count;
  if (!counts || !Number.isSafeInteger(counts.wishlistMatches) || counts.wishlistMatches < 0 || !Number.isSafeInteger(counts.noiseFeedback) || counts.noiseFeedback < 0) throw new Error("Missing or invalid relation count evidence");
  return { wishlistMatches: counts.wishlistMatches, noiseFeedback: counts.noiseFeedback };
}
function sorted(entries) { return [...entries].sort((left, right) => left.id.localeCompare(right.id)); }

export function validateCbnHistoricalSnapshot(snapshot) {
  if (!snapshot || snapshot.version !== 1 || !exactlyFeed(snapshot.feed) || !Array.isArray(snapshot.records)) throw new Error("Invalid frozen snapshot feed evidence");
  if (!Number.isSafeInteger(snapshot.total) || snapshot.total !== snapshot.records.length) throw new Error("Snapshot declared total does not match record evidence");
  const ids = new Set();
  for (const record of snapshot.records) {
    if (!record || typeof record.id !== "string" || !/^[a-f0-9]{64}$/.test(record.id) || ids.has(record.id)) throw new Error("Duplicate or malformed snapshot ID");
    if (!EXPECTED_RECORD_IDS.has(record.id)) throw new Error("Unexpected snapshot record ID outside exact allowlist evidence");
    if (!exactlyFeed(record.feed)) throw new Error("Foreign feed record in snapshot");
    stableRecordValues(record);
    relationCounts(record);
    ids.add(record.id);
  }
  if (ids.size !== EXPECTED_RECORD_IDS.size || [...EXPECTED_RECORD_IDS].some((id) => !ids.has(id))) throw new Error("Missing frozen snapshot evidence or mismatched declared total");
  return true;
}

function proposalEntry(record, allow) {
  const relations = relationCounts(record);
  if (relations.wishlistMatches > 0 || relations.noiseFeedback > 0) throw new Error("Protected relation prevents proposal");
  if (record.title !== allow.title || record.link !== allow.link) throw new Error("Exact allowlist title/link evidence does not match snapshot");
  if (requiredText(record, "summary") === "" || requiredText(record, "contentSnippet") === "") throw new Error("Missing text fingerprint evidence prevents proposal");
  return { id: record.id, title: record.title, link: record.link, reason: allow.reason, contentFingerprint: fingerprint(record), relations };
}
function proposalDigest(entries) {
  return sha256(JSON.stringify({ version: PROPOSAL_VERSION, feed: CBN_HISTORICAL_REVIEW_FEED, entries: sorted(entries) }));
}

export function buildCbnHistoricalProposal(snapshot) {
  validateCbnHistoricalSnapshot(snapshot);
  const records = new Map(snapshot.records.map((record) => [record.id, record]));
  const entries = sorted(EXACT_NOISE_ALLOWLIST.map((allow) => proposalEntry(records.get(allow.id), allow)));
  return { version: PROPOSAL_VERSION, mode: "preparation-only", mutation: "none", deletionApproval: "none", feed: { ...CBN_HISTORICAL_REVIEW_FEED }, entries, digest: proposalDigest(entries) };
}

export function validateCbnHistoricalProposal(snapshot, proposal) {
  validateCbnHistoricalSnapshot(snapshot);
  if (!proposal || proposal.version !== PROPOSAL_VERSION || proposal.mode !== "preparation-only" || proposal.mutation !== "none" || proposal.deletionApproval !== "none" || !exactlyFeed(proposal.feed) || !Array.isArray(proposal.entries)) throw new Error("Invalid proposal metadata");
  if (proposal.entries.length !== EXACT_NOISE_ALLOWLIST.length) throw new Error("Proposal membership does not match independent exact allowlist");
  const records = new Map(snapshot.records.map((record) => [record.id, record]));
  const seen = new Set();
  for (const entry of proposal.entries) {
    if (!entry || typeof entry.id !== "string" || seen.has(entry.id)) throw new Error("Duplicate proposal entry");
    const allow = ALLOWLIST_BY_ID.get(entry.id);
    if (!allow) throw new Error("Proposal membership widens independent exact allowlist");
    const expected = proposalEntry(records.get(entry.id), allow);
    if (JSON.stringify(entry) !== JSON.stringify(expected)) throw new Error("Proposal entry differs from frozen snapshot fingerprint, relation, or literal evidence");
    seen.add(entry.id);
  }
  if (seen.size !== EXACT_NOISE_ALLOWLIST.length || EXACT_NOISE_ALLOWLIST.some(({ id }) => !seen.has(id))) throw new Error("Proposal membership is incomplete");
  if (proposal.digest !== proposalDigest(proposal.entries)) throw new Error("Proposal digest mismatch");
  return { valid: true };
}

export function buildCbnHistoricalReview(snapshot) {
  const proposal = buildCbnHistoricalProposal(snapshot);
  const proposed = new Map(proposal.entries.map((entry) => [entry.id, entry]));
  const records = sorted(snapshot.records.map((record) => {
    const entry = proposed.get(record.id);
    return entry
      ? { id: record.id, category: "propose_manual_review_noise", title: record.title, link: record.link, reason: entry.reason, contentFingerprint: entry.contentFingerprint, relations: entry.relations }
      : { id: record.id, category: "relevant_or_uncertain", title: record.title, link: record.link, reason: "preserve_relevant_or_uncertain", contentFingerprint: fingerprint(record), relations: relationCounts(record) };
  }));
  const counts = { propose_manual_review_noise: records.filter((record) => record.category === "propose_manual_review_noise").length, relevant_or_uncertain: records.filter((record) => record.category === "relevant_or_uncertain").length };
  const categoryTotal = Object.values(counts).reduce((sum, count) => sum + count, 0);
  if (categoryTotal !== snapshot.total) throw new Error("Review category sums do not match snapshot");
  return { version: REVIEW_VERSION, mode: "preparation-only", mutation: "none", deletionApproval: "none", feed: { ...CBN_HISTORICAL_REVIEW_FEED }, snapshot: { total: snapshot.total, categoryTotal, uniqueMembership: records.length }, counts, proposalDigest: proposal.digest, records };
}

export function parseCbnHistoricalReviewArgs(argv = []) {
  if (!Array.isArray(argv)) throw new Error("Arguments must be an array");
  if (argv.length === 0) return {};
  const forbidden = new Set(["--apply", "--delete", "--execute"]);
  if (argv.some((argument) => forbidden.has(argument))) throw new Error("This read-only preparation review has no apply, delete, or execute option");
  throw new Error(`Unknown or unsupported arguments: ${argv.join(" ")}`);
}

export const CBN_HISTORICAL_FINGERPRINT_SERIALIZATION = "SHA256 over JSON.stringify of ordered [field, value] pairs: id, title, summary, contentSnippet, link, canonicalLink, source, pubDate, feed.name, feed.rssUrl. Only null becomes an empty string; values are never trimmed or otherwise normalized.";

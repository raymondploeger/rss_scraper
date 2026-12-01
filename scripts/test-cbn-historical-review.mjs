import assert from "node:assert/strict";
import { execFile as execFileCallback } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { CBN_HISTORICAL_REVIEW_FEED, buildCbnHistoricalReview, buildCbnHistoricalProposal, parseCbnHistoricalReviewArgs, validateCbnHistoricalProposal } from "../backend/src/services/cbnHistoricalReviewService.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const plan = (name) => resolve(root, "cleanup-plans", name);
const [snapshotText, proposalText, reviewText, csvText, markdownText] = await Promise.all(["cbn-historical-snapshot-v1.json", "cbn-historical-cleanup-proposal-v1.json", "cbn-historical-review-v1.json", "cbn-historical-noise-candidates-v1.csv", "cbn-historical-review-v1.md"].map((name) => readFile(plan(name), "utf8")));
const snapshot = JSON.parse(snapshotText);
const targets = [
  ["833ce00d828d2e1fd3339846a4fb27cc860c207526d57c0cecfee50acab9530a", "Recent News – CBN", "https://www.cbnco.com/news/", "manual_reviewed_navigation_recent_news"],
  ["d0f7f2abf04f0d1ed71f64f7845446b0f46f5ce69879597315669f2ffe8438b2", "Meet The Team – CBN", "https://www.cbnco.com/meet-the-team/", "manual_reviewed_team_navigation"],
  ["d926926727f604a14e132b5b8e544590720039ac84ff3c1d13c52e3c4dd80ba4", "CBN – We solve problems that our customers care about", "https://www.cbnco.com/#media-center", "manual_reviewed_home_media_center_navigation"],
];
const byId = new Map(snapshot.records.map((record) => [record.id, record]));
const allow = new Map(targets.map(([id, title, link, reason]) => [id, { id, title, link, reason }]));
const fields = ["id", "title", "summary", "contentSnippet", "link", "canonicalLink", "source", "pubDate", "feed.name", "feed.rssUrl"];
const sha256 = (value) => createHash("sha256").update(value, "utf8").digest("hex");
const sorted = (items) => [...items].sort((left, right) => left.id.localeCompare(right.id));

// Independently reproduces the documented ordered SHA256 serialization.
function fingerprint(record) {
  return sha256(JSON.stringify(fields.map((field) => {
    const value = field.startsWith("feed.") ? record.feed?.[field.slice(5)] : record[field];
    assert.notEqual(value, undefined, "fixture supplies " + field);
    assert.ok(value === null || typeof value === "string", "fixture has string/null " + field);
    return [field, value === null ? "" : value];
  })));
}
function digest(entries) {
  return sha256(JSON.stringify({ version: "cbn-historical-cleanup-proposal-v1", feed: CBN_HISTORICAL_REVIEW_FEED, entries: sorted(entries) }));
}
function entry(record, expected) {
  assert.equal(record.title, expected.title, "literal allowlisted title");
  assert.equal(record.link, expected.link, "literal allowlisted link");
  return { id: record.id, title: record.title, link: record.link, reason: expected.reason, contentFingerprint: fingerprint(record), relations: { wishlistMatches: record._count.wishlistMatches, noiseFeedback: record._count.noiseFeedback } };
}
function rebuild() {
  const entries = sorted(targets.map(([id]) => entry(byId.get(id), allow.get(id))));
  const proposal = { version: "cbn-historical-cleanup-proposal-v1", mode: "preparation-only", mutation: "none", deletionApproval: "none", feed: { ...CBN_HISTORICAL_REVIEW_FEED }, entries, digest: digest(entries) };
  const candidates = new Map(entries.map((item) => [item.id, item]));
  const records = sorted(snapshot.records.map((record) => {
    const candidate = candidates.get(record.id);
    return candidate
      ? { id: record.id, category: "propose_manual_review_noise", title: record.title, link: record.link, reason: candidate.reason, contentFingerprint: candidate.contentFingerprint, relations: candidate.relations }
      : { id: record.id, category: "relevant_or_uncertain", title: record.title, link: record.link, reason: "preserve_relevant_or_uncertain", contentFingerprint: fingerprint(record), relations: { wishlistMatches: record._count.wishlistMatches, noiseFeedback: record._count.noiseFeedback } };
  }));
  const counts = { propose_manual_review_noise: entries.length, relevant_or_uncertain: records.length - entries.length };
  return { proposal, review: { version: "cbn-historical-review-v1", mode: "preparation-only", mutation: "none", deletionApproval: "none", feed: { ...CBN_HISTORICAL_REVIEW_FEED }, snapshot: { total: snapshot.total, categoryTotal: records.length, uniqueMembership: records.length }, counts, proposalDigest: proposal.digest, records } };
}
function csv(proposal) {
  const cell = (value) => '"' + String(value ?? "").replaceAll('"', '""') + '"';
  return [["id", "title", "link", "reason", "contentFingerprint", "wishlistMatches", "noiseFeedback"].join(","), ...proposal.entries.map((item) => [item.id, item.title, item.link, item.reason, item.contentFingerprint, item.relations.wishlistMatches, item.relations.noiseFeedback].map(cell).join(","))].join("\n") + "\n";
}
function csvIds(text) {
  const lines = text.trimEnd().split("\n");
  assert.equal(lines[0], "id,title,link,reason,contentFingerprint,wishlistMatches,noiseFeedback", "exact CSV header");
  return lines.slice(1).map((line) => {
    const match = /^"([a-f0-9]{64})",/.exec(line);
    assert.ok(match, "well-formed CSV row");
    return match[1];
  });
}
function audit(artifacts) {
  const expected = rebuild();
  assert.deepEqual(JSON.parse(artifacts.proposalText), expected.proposal, "persisted proposal equals independent rebuild");
  assert.deepEqual(JSON.parse(artifacts.reviewText), expected.review, "persisted review equals independent rebuild");
  assert.equal(artifacts.csvText, csv(expected.proposal), "persisted CSV exact equality");
  assert.deepEqual(csvIds(artifacts.csvText), expected.proposal.entries.map((item) => item.id), "CSV exact membership");
  assert.equal(new Set(csvIds(artifacts.csvText)).size, expected.proposal.entries.length, "CSV no duplicates");
  assert.match(artifacts.markdownText, /grants no execution authorization/i);
  assert.match(artifacts.markdownText, /deletion approval: \`none\`/i);
  assert.ok(artifacts.markdownText.includes("Proposed manual-review candidates: " + expected.review.counts.propose_manual_review_noise + "; retained relevant or uncertain: " + expected.review.counts.relevant_or_uncertain));
  assert.ok(artifacts.markdownText.includes("Proposal digest: \`" + expected.proposal.digest + "\`"));
  for (const record of expected.review.records) {
    const title = record.title.replaceAll("|", "\\|");
    assert.ok(artifacts.markdownText.includes("| " + record.id + " | " + record.category + " | " + title + " |"), "Markdown renders literal title for " + record.id);
  }
}

const expected = rebuild();
const artifacts = { proposalText, reviewText, csvText, markdownText };
audit(artifacts);
assert.deepEqual(buildCbnHistoricalProposal(snapshot), expected.proposal, "service agrees with independent proposal");
assert.deepEqual(buildCbnHistoricalReview(snapshot), expected.review, "service agrees with independent review");
assert.equal(validateCbnHistoricalProposal(snapshot, JSON.parse(proposalText)).valid, true);
for (const corrupt of [
  { ...artifacts, proposalText: proposalText.replace(expected.proposal.digest, "0".repeat(64)) },
  { ...artifacts, reviewText: reviewText.replace("Border Security – CBN", "Corrupted title") },
  { ...artifacts, csvText: csvText.trimEnd() + "\n" + csvText.split("\n")[1] + "\n" },
  { ...artifacts, markdownText: markdownText.replace(snapshot.records[0].id, "missing-audited-id") },
]) assert.throws(() => audit(corrupt), /./, "corrupt in-memory durable artifact fails audit");

function invalid(mutator) { const copy = structuredClone(snapshot); mutator(copy); return copy; }
function rejects(label, mutator, pattern) { assert.throws(() => buildCbnHistoricalProposal(invalid(mutator)), pattern, label); }
rejects("duplicate record", (copy) => { copy.records.push(structuredClone(copy.records[0])); copy.total += 1; }, /duplicate/i);
rejects("missing record", (copy) => { copy.records.pop(); copy.total -= 1; }, /missing|mismatched/i);
rejects("malformed ID", (copy) => { copy.records[0].id = "malformed-id"; }, /malformed/i);
rejects("foreign feed", (copy) => { copy.records[0].feed.name = "Foreign"; }, /feed/i);
rejects("changed title", (copy) => { copy.records.find((record) => record.id === targets[0][0]).title = "Changed title"; }, /allowlist/i);
rejects("missing relations", (copy) => { delete copy.records[0]._count; }, /relation/i);
rejects("wishlist protection", (copy) => { copy.records.find((record) => record.id === targets[0][0])._count.wishlistMatches = 1; }, /protected/i);
rejects("noise feedback protection", (copy) => { copy.records.find((record) => record.id === targets[0][0])._count.noiseFeedback = 1; }, /protected/i);
rejects("negative noise feedback", (copy) => { copy.records[0]._count.noiseFeedback = -1; }, /relation/i);
rejects("noninteger wishlist count", (copy) => { copy.records[0]._count.wishlistMatches = "1"; }, /relation/i);

const retained = byId.get("c5c1a475424694a959cd6aff3b07b1534a222321a37cfcaf3d6c0d76b5428734");
const retainedEntry = { id: retained.id, title: retained.title, link: retained.link, reason: "preserve_relevant_or_uncertain", contentFingerprint: fingerprint(retained), relations: { wishlistMatches: retained._count.wishlistMatches, noiseFeedback: retained._count.noiseFeedback } };
assert.equal(retainedEntry.contentFingerprint, expected.review.records.find((record) => record.id === retained.id).contentFingerprint, "actual retained fingerprint is independently recomputed");
const widened = structuredClone(expected.proposal);
widened.entries = sorted([...widened.entries, retainedEntry]);
widened.digest = digest(widened.entries);
assert.equal(widened.digest, digest(widened.entries), "widened forged digest self-consistent");
assert.throws(() => validateCbnHistoricalProposal(snapshot, widened), /membership|allowlist/i, "re-digested membership widening rejected");
const replacement = structuredClone(expected.proposal);
replacement.entries = sorted([...replacement.entries.slice(1), retainedEntry]);
replacement.digest = digest(replacement.entries);
assert.equal(replacement.entries.length, expected.proposal.entries.length, "replacement has same size");
assert.equal(replacement.digest, digest(replacement.entries), "same-size forged digest self-consistent");
assert.throws(() => validateCbnHistoricalProposal(snapshot, replacement), /membership|allowlist/i, "length alone cannot bypass allowlist");
const titleTampered = structuredClone(expected.proposal);
const changed = structuredClone(byId.get(titleTampered.entries[0].id));
changed.title = "Tampered title";
titleTampered.entries[0] = { ...titleTampered.entries[0], title: changed.title, contentFingerprint: fingerprint(changed) };
titleTampered.entries = sorted(titleTampered.entries);
titleTampered.digest = digest(titleTampered.entries);
assert.equal(titleTampered.digest, digest(titleTampered.entries), "title forged digest self-consistent");
assert.throws(() => validateCbnHistoricalProposal(snapshot, titleTampered), /literal|fingerprint|evidence/i, "re-fingerprinted title tampering rejected against frozen snapshot");

assert.deepEqual(parseCbnHistoricalReviewArgs([]), {});
for (const args of [["--apply"], ["--delete"], ["--execute"], ["--unknown"], ["--snapshot", "x"], ["--output", "x"], ["--apply", "--apply"]]) assert.throws(() => parseCbnHistoricalReviewArgs(args), /read-only|unknown|arguments/i);
const execFile = promisify(execFileCallback);
for (const argument of ["--apply", "--delete", "--execute"]) {
  await assert.rejects(execFile(process.execPath, [resolve(root, "backend/scripts/review-cbn-history.js"), argument], { cwd: root }), (error) => {
    assert.notEqual(error.code, 0, argument + " CLI call is nonzero");
    assert.equal(String(error.stdout || "").includes('"mode":"preparation-only"'), false, argument + " CLI has no success output");
    return true;
  }, argument + " is rejected without zero-argument writing mode");
}
process.stdout.write(JSON.stringify({ status: "passed" }) + "\n");

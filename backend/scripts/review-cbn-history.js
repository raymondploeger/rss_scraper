import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CBN_HISTORICAL_FINGERPRINT_SERIALIZATION,
  buildCbnHistoricalProposal,
  buildCbnHistoricalReview,
  parseCbnHistoricalReviewArgs,
  validateCbnHistoricalProposal,
} from "../src/services/cbnHistoricalReviewService.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const paths = Object.freeze({
  snapshot: resolve(root, "cleanup-plans/cbn-historical-snapshot-v1.json"),
  review: resolve(root, "cleanup-plans/cbn-historical-review-v1.json"),
  csv: resolve(root, "cleanup-plans/cbn-historical-noise-candidates-v1.csv"),
  proposal: resolve(root, "cleanup-plans/cbn-historical-cleanup-proposal-v1.json"),
  markdown: resolve(root, "cleanup-plans/cbn-historical-review-v1.md"),
});
function csvCell(value) { return `"${String(value ?? "").replaceAll('"', '""')}"`; }
function markdown(review, proposal) {
  const tableText = (value) => String(value).replaceAll("|", String.raw`\|`);
  return `# Canadian Bank Note historical review v1\n\nPreparation-only review for Canadian Bank Note News. This report is not an executor and grants no execution authorization. Mutation: \`none\`; deletion approval: \`none\`.\n\n- Feed name: \`${review.feed.name}\`\n- Feed URL: \`${review.feed.rssUrl}\`\n- Audited records: ${review.snapshot.total}; category total: ${review.snapshot.categoryTotal}\n- Proposed manual-review candidates: ${review.counts.propose_manual_review_noise}; retained relevant or uncertain: ${review.counts.relevant_or_uncertain}\n- Proposal digest: \`${proposal.digest}\`\n\n## Fingerprints\n\n${CBN_HISTORICAL_FINGERPRINT_SERIALIZATION}\n\nThe overall proposal digest is SHA256 over JSON serialization of the proposal version, exact feed identity, and entries sorted by ID. Each proposed row must match the independent literal ID/title/link allowlist, its snapshot fingerprint, and zero Wishlist/noise-feedback counts.\n\n## Full audit\n\n| ID | Category | Title | Reason | Wishlist | Noise feedback |\n| --- | --- | --- | --- | ---: | ---: |\n${review.records.map((record) => `| ${record.id} | ${record.category} | ${tableText(record.title)} | ${record.reason} | ${record.relations.wishlistMatches} | ${record.relations.noiseFeedback} |`).join("\n")}\n`;
}
export async function main(argv = process.argv.slice(2)) {
  parseCbnHistoricalReviewArgs(argv); // Reject all args before any filesystem IO.
  const snapshot = JSON.parse(await readFile(paths.snapshot, "utf8"));
  const proposal = buildCbnHistoricalProposal(snapshot);
  validateCbnHistoricalProposal(snapshot, proposal);
  const review = buildCbnHistoricalReview(snapshot);
  const candidates = proposal.entries;
  const csv = [["id", "title", "link", "reason", "contentFingerprint", "wishlistMatches", "noiseFeedback"].join(","), ...candidates.map((entry) => [entry.id, entry.title, entry.link, entry.reason, entry.contentFingerprint, entry.relations.wishlistMatches, entry.relations.noiseFeedback].map(csvCell).join(","))].join("\n");
  await Promise.all([
    writeFile(paths.review, `${JSON.stringify(review, null, 2)}\n`, "utf8"),
    writeFile(paths.csv, `${csv}\n`, "utf8"),
    writeFile(paths.proposal, `${JSON.stringify(proposal, null, 2)}\n`, "utf8"),
    writeFile(paths.markdown, markdown(review, proposal), "utf8"),
  ]);
  process.stdout.write(`${JSON.stringify({ mode: review.mode, mutation: review.mutation, deletionApproval: review.deletionApproval, auditedRecords: review.snapshot.total, proposedCandidates: candidates.length, reportPaths: paths })}\n`);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((error) => { process.stderr.write(`${error.stack || error}\n`); process.exitCode = 1; });

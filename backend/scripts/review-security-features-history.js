import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { connectDatabase, disconnectDatabase } from "../src/config/db.js";
import {
  buildSecurityFeaturesHistoricalReview,
  parseSecurityFeaturesHistoricalReviewArgs,
  takeSecurityFeaturesHistoricalSnapshot,
} from "../src/services/securityFeaturesHistoricalReviewService.js";

const defaultOutputDirectory = "/home/rploeger/.hermes/cache/scratch";
const CSV_COLUMNS = ["id", "category", "reason", "evidence", "title", "summary", "contentSnippet", "link", "source", "pubDate", "classifications", "hasWishlistMatch", "hasNoiseFeedback"];

function csvCell(value) {
  const text = Array.isArray(value) ? value.join("|") : typeof value === "object" && value !== null ? JSON.stringify(value) : String(value ?? "");
  return `"${text.replaceAll('"', '""')}"`;
}

function boundedExamples(records, category, limit = 10) {
  return records.filter((record) => record.category === category).slice(0, limit).map(({ id, title, reason, link }) => ({ id, title, reason, link }));
}

export async function writeSecurityFeaturesHistoricalReviewReport(review, outputDirectory = defaultOutputDirectory) {
  const directory = resolve(outputDirectory);
  const scratchDirectory = resolve(defaultOutputDirectory);
  if (directory !== scratchDirectory && !directory.startsWith(`${scratchDirectory}/`)) {
    throw new Error(`Reports must be written under ${scratchDirectory}`);
  }
  await mkdir(directory, { recursive: true });
  const stamp = new Date().toISOString().replaceAll(/[:.]/g, "-");
  const stem = `security-features-historical-review-${stamp}`;
  const jsonPath = resolve(directory, `${stem}.json`);
  const csvPath = resolve(directory, `${stem}.csv`);
  const report = {
    ...review,
    reportFiles: { jsonPath, csvPath },
    examples: {
      candidates: boundedExamples(review.records, "candidate_high_confidence_noise"),
      retained: boundedExamples(review.records, "preserve_relevant_or_uncertain"),
    },
    // Records contain the full review snapshot metadata and decision evidence.
    // Relation identifiers are intentionally not selected or reported.
    noiseCandidateAudit: review.noiseCandidateAudit,
  };
  const csv = [CSV_COLUMNS.join(","), ...review.records.map((record) => CSV_COLUMNS.map((column) => csvCell(record[column])).join(","))].join("\n");
  await writeFile(jsonPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  await writeFile(csvPath, `${csv}\n`, "utf8");
  return { jsonPath, csvPath, report };
}

export async function main(argv = process.argv.slice(2)) {
  const { outputDir } = parseSecurityFeaturesHistoricalReviewArgs(argv);
  const prisma = await connectDatabase();
  try {
    const snapshot = await takeSecurityFeaturesHistoricalSnapshot(prisma);
    const review = buildSecurityFeaturesHistoricalReview(snapshot);
    const output = await writeSecurityFeaturesHistoricalReviewReport(review, outputDir || defaultOutputDirectory);
    console.log(JSON.stringify({
      mode: "read-only",
      deletionApproval: "none",
      feed: review.feed,
      snapshot: review.snapshot,
      counts: review.counts,
      byRule: review.byRule,
      noiseCandidateAudit: { ...review.noiseCandidateAudit, records: undefined },
      reportFiles: { jsonPath: output.jsonPath, csvPath: output.csvPath },
      examples: output.report.examples,
    }, null, 2));
  } finally {
    await disconnectDatabase();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error?.stack || error);
    process.exitCode = 1;
  });
}

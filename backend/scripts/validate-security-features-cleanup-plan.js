import { readFile, mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { connectDatabase, disconnectDatabase } from "../src/config/db.js";
import {
  buildSecurityFeaturesCleanupValidationReport,
  fetchSecurityFeaturesCleanupValidationSnapshot,
  parseSecurityFeaturesCleanupValidationArgs,
  validateSecurityFeaturesCleanupManifest,
} from "../src/services/securityFeaturesCleanupPlanValidationService.js";

const manifestPath = resolve(fileURLToPath(new URL("../../cleanup-plans/security-features-historical-noise-v1.json", import.meta.url)));
const reportPath = "/home/rploeger/.hermes/cache/scratch/security-features-cleanup-plan-validation-latest.json";

async function writeReport(report) {
  await mkdir(dirname(reportPath), { recursive: true });
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
}

export async function main(argv = process.argv.slice(2), dependencies = {}) {
  parseSecurityFeaturesCleanupValidationArgs(argv); // fail before connecting
  const manifest = validateSecurityFeaturesCleanupManifest(JSON.parse(await readFile(manifestPath, "utf8")));
  const connect = dependencies.connectDatabase || connectDatabase;
  const disconnect = dependencies.disconnectDatabase || disconnectDatabase;
  let prisma;
  try {
    prisma = await connect();
  } catch (error) {
    const report = {
      mode: "read-only-validation",
      mutation: "none",
      executorImplemented: false,
      outcome: "blocked",
      blocker: "database_unavailable",
      plan: { version: manifest.version, entriesDigest: manifest.entriesDigest, expectedCount: manifest.entries.length },
      feed: manifest.scope.feed,
      counts: { validated: 0, database_unavailable: 1 },
    };
    await writeReport(report);
    console.log(JSON.stringify({ ...report, reportPath }, null, 2));
    process.exitCode = 2;
    return report;
  }
  try {
    const snapshot = await fetchSecurityFeaturesCleanupValidationSnapshot(prisma, manifest);
    const report = buildSecurityFeaturesCleanupValidationReport(manifest, snapshot);
    await writeReport(report);
    console.log(JSON.stringify({ ...report, statuses: undefined, reportPath }, null, 2));
    if (report.outcome === "blocked") process.exitCode = 2;
    return report;
  } finally { await disconnect(); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error?.stack || error); process.exitCode = 1; });
}

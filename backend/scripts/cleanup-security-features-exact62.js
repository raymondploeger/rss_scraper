import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { connectDatabase, disconnectDatabase } from "../src/config/db.js";
import { profileCacheService } from "../src/services/profileCacheService.js";
import { verifySecurityFeaturesCleanupProfileCaches } from "../src/services/securityFeaturesCleanupCacheVerificationService.js";
import {
  applySecurityFeaturesCleanup,
  buildSecurityFeaturesCleanupDryRun,
  parseSecurityFeaturesCleanupExecutorArgs,
  SecurityFeaturesCleanupPostCommitError,
  validateSecurityFeaturesCleanupExecutorManifest,
} from "../src/services/securityFeaturesCleanupExecutorService.js";

const manifestPath = resolve(fileURLToPath(new URL("../../cleanup-plans/security-features-historical-noise-v1.json", import.meta.url)));

export async function main(argv = process.argv.slice(2), dependencies = {}) {
  const { apply } = parseSecurityFeaturesCleanupExecutorArgs(argv); // never connect before every flag is validated
  const manifest = validateSecurityFeaturesCleanupExecutorManifest(JSON.parse(await readFile(manifestPath, "utf8")));
  const connect = dependencies.connectDatabase || connectDatabase;
  const disconnect = dependencies.disconnectDatabase || disconnectDatabase;
  const rebuildProfileCaches = dependencies.rebuildProfileCaches || (() => profileCacheService.rebuildAll());
  const prisma = await connect();
  try {
    if (!apply) {
      const report = await buildSecurityFeaturesCleanupDryRun(prisma, manifest);
      console.log(JSON.stringify(report, null, 2));
      return report;
    }
    const verifyProfileCaches = dependencies.verifyProfileCaches || ((proof) => verifySecurityFeaturesCleanupProfileCaches(prisma, proof));
    const report = await applySecurityFeaturesCleanup(prisma, manifest, { rebuildProfileCaches, verifyProfileCaches });
    console.log(JSON.stringify(report, null, 2));
    return report;
  } catch (error) {
    if (error instanceof SecurityFeaturesCleanupPostCommitError) {
      console.error(JSON.stringify({ ...error.report, error: error.message }, null, 2));
      process.exitCode = 2;
      return error.report;
    }
    throw error;
  } finally { await disconnect(); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error?.stack || error); process.exitCode = 1; });
}

import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
export const repositoryRoot = path.resolve(scriptDirectory, "..");
export const safeDatabaseUrl = "postgresql://offline:offline@127.0.0.1:9/rss_scraper_offline?connect_timeout=1";
const maxOutputBytes = 256 * 1024;
const timeoutMs = 30_000;
const terminationGraceMs = 250;

export function parseArguments(args) {
  const options = { includeLoopback: false, list: false };
  for (const arg of args) {
    if (arg === "--include-loopback") options.includeLoopback = true;
    else if (arg === "--list") options.list = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return options;
}

export function validateManifest(manifest, actualScripts) {
  if (!manifest || manifest.version !== 1 || !Array.isArray(manifest.tests)) throw new Error("Malformed offline test manifest");
  if (!manifest.tests.length) throw new Error("Offline test manifest must not be empty");
  const names = new Set();
  for (const entry of manifest.tests) {
    if (!entry || Object.keys(entry).some((key) => !["script", "category"].includes(key))
      || typeof entry.script !== "string" || !/^test-[A-Za-z0-9][A-Za-z0-9.-]*\.mjs$/.test(entry.script)
      || path.basename(entry.script) !== entry.script || !["pure/mocked", "loopback"].includes(entry.category)
    ) {
      throw new Error("Malformed manifest entry");
    }
    if (names.has(entry.script)) throw new Error(`Duplicate manifest entry: ${entry.script}`);
    names.add(entry.script);
  }
  const actual = new Set(actualScripts);
  const unknown = [...actual].filter((name) => !names.has(name));
  const missing = [...names].filter((name) => !actual.has(name));
  if (unknown.length || missing.length) {
    throw new Error(`Manifest/source mismatch: unknown=${unknown.join(",") || "none"}; missing=${missing.join(",") || "none"}`);
  }
  return manifest.tests;
}

export function safeChildEnvironment(baseEnvironment = process.env) {
  const environment = {};
  for (const key of ["PATH", "SystemRoot", "WINDIR", "ComSpec", "PATHEXT"]) {
    if (baseEnvironment[key]) environment[key] = baseEnvironment[key];
  }
  const temporaryRoot = baseEnvironment.TMPDIR || os.tmpdir();
  const runnerTemporaryRoot = path.join(temporaryRoot, "rss-scraper-offline-tests");
  mkdirSync(runnerTemporaryRoot, { recursive: true });
  const temporaryDirectory = mkdtempSync(path.join(runnerTemporaryRoot, "child-"));
  environment.NODE_ENV = "test";
  environment.RSS_SCRAPER_OFFLINE_TEST = "1";
  environment.DATABASE_URL = safeDatabaseUrl;
  environment.CLASSIFICATION_MODULE = pathToFileURL(path.join(repositoryRoot, "backend/src/services/articleClassificationService.js")).href;
  environment.TZ = "UTC";
  environment.TMPDIR = temporaryDirectory;
  return environment;
}

export function executeTest({ scriptPath, environment, timeout = timeoutMs, outputLimit = maxOutputBytes, nodeArguments = [], spawnProcess = spawn }) {
  return new Promise((resolve) => {
    let child;
    let settled = false;
    let terminating = false;
    let timedOut = false;
    let overflow = false;
    let timeoutTimer;
    let killTimer;
    let closeTimer;
    let closeResult;
    let ownedGroupCleanupRequired = false;
    let ownedGroupCleanupComplete = false;
    let stdoutEnded = false;
    let stderrEnded = false;
    let stdoutBytes = 0;
    let stderrBytes = 0;
    const chunks = { stdout: [], stderr: [] };
    const cleanup = () => {
      clearTimeout(timeoutTimer);
      clearTimeout(killTimer);
      clearTimeout(closeTimer);
      child?.stdout?.removeListener("data", onStdout);
      child?.stderr?.removeListener("data", onStderr);
      child?.stdout?.removeListener("end", onStdoutEnd);
      child?.stderr?.removeListener("end", onStderrEnd);
      child?.removeListener("error", onError);
      child?.removeListener("close", onClose);
    };
    const settle = (result) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };
    const signalChild = (signal) => {
      if (spawnProcess === spawn && process.platform !== "win32" && Number.isInteger(child?.pid) && child.pid > 0) {
        try { process.kill(-child.pid, signal); return; } catch { /* The owned group may already be gone. */ }
      }
      try { child?.kill(signal); } catch { /* A concurrently closed child needs no further action. */ }
    };
    const terminate = () => {
      if (terminating || settled) return;
      terminating = true;
      ownedGroupCleanupRequired = spawnProcess === spawn && process.platform !== "win32" && Number.isInteger(child?.pid) && child.pid > 0;
      signalChild("SIGTERM");
      killTimer = setTimeout(() => {
        if (!settled) signalChild("SIGKILL");
        ownedGroupCleanupComplete = true;
        settleClosedResult();
      }, terminationGraceMs);
    };
    const add = (stream, chunk) => {
      const bytes = Buffer.byteLength(chunk);
      if (stream === "stdout") stdoutBytes += bytes;
      else stderrBytes += bytes;
      if ((stream === "stdout" ? stdoutBytes : stderrBytes) > outputLimit) {
        overflow = true;
        terminate();
        return;
      }
      chunks[stream].push(Buffer.from(chunk));
    };
    const onStdout = (chunk) => add("stdout", chunk);
    const onStderr = (chunk) => add("stderr", chunk);
    const onError = (error) => settle({ status: "SPAWN_ERROR", error: error.message });
    const settleClosedResult = () => {
      if (!closeResult || (ownedGroupCleanupRequired && !ownedGroupCleanupComplete)) return;
      settle({
        status: overflow ? "OUTPUT_OVERFLOW" : timedOut ? "TIMEOUT" : closeResult.signal ? "SIGNAL" : closeResult.code === 0 ? "PASS" : "FAIL",
        ...closeResult, stdout: Buffer.concat(chunks.stdout).toString(), stderr: Buffer.concat(chunks.stderr).toString(),
      });
    };
    const maybeSettleClosedResult = () => {
      if (closeResult && stdoutEnded && stderrEnded) settleClosedResult();
    };
    const onStdoutEnd = () => { stdoutEnded = true; maybeSettleClosedResult(); };
    const onStderrEnd = () => { stderrEnded = true; maybeSettleClosedResult(); };
    const onClose = (code, signal) => {
      closeResult = { code, signal };
      maybeSettleClosedResult();
      closeTimer = setTimeout(settleClosedResult, 50);
    };
    try {
      child = spawnProcess(process.execPath, [...nodeArguments, scriptPath], {
        cwd: repositoryRoot, env: environment, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32",
      });
    } catch (error) {
      settle({ status: "SPAWN_ERROR", error: error.message }); return;
    }
    timeoutTimer = setTimeout(() => { timedOut = true; terminate(); }, timeout);
    child.stdout?.on("data", onStdout);
    child.stderr?.on("data", onStderr);
    if (!child.stdout) stdoutEnded = true;
    else child.stdout.once("end", onStdoutEnd);
    if (!child.stderr) stderrEnded = true;
    else child.stderr.once("end", onStderrEnd);
    child.once("error", onError);
    child.once("close", onClose);
  });
}

function loadValidatedManifest() {
  const manifestPath = path.join(scriptDirectory, "offline-test-manifest.json");
  let manifest;
  try { manifest = JSON.parse(readFileSync(manifestPath, "utf8")); }
  catch (error) { throw new Error(`Cannot read offline test manifest: ${error.message}`); }
  const actualScripts = readdirSync(scriptDirectory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /^test-.*\.mjs$/.test(entry.name)).map((entry) => entry.name);
  return validateManifest(manifest, actualScripts);
}

export async function main(args = process.argv.slice(2)) {
  const options = parseArguments(args);
  const entries = loadValidatedManifest();
  const selected = entries.filter((entry) => options.includeLoopback || entry.category === "pure/mocked");
  if (options.list) {
    for (const entry of selected) console.log(`${entry.category}\t${entry.script}`);
    console.log(`Selected ${selected.length}/${entries.length} reviewed tests.`);
    return 0;
  }
  const results = [];
  for (const entry of selected) {
    const result = await executeTest({ scriptPath: path.join(scriptDirectory, entry.script), environment: safeChildEnvironment() });
    const label = result.status;
    results.push({ ...result, entry, label });
    console.log(`${label}\t${entry.script}`);
  }
  const counts = Object.groupBy(results, ({ label }) => label);
  const failureCount = results.filter(({ label }) => label !== "PASS").length;
  console.log(`Summary: selected=${selected.length} pass=${counts.PASS?.length || 0} failures=${failureCount}`);
  return failureCount ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => { process.exitCode = code; }).catch((error) => { console.error(`Offline test manifest preflight failed: ${error.message}`); process.exitCode = 1; });
}

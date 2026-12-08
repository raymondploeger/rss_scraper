import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { executeTest, parseArguments, safeChildEnvironment, safeDatabaseUrl, validateManifest } from "./run-offline-test-manifest.mjs";

const temporaryRoot = await mkdtemp(path.join(process.env.TMPDIR || os.tmpdir(), "runner-selftest-"));
const writeFixture = async (name, source) => {
  const target = path.join(temporaryRoot, name);
  await writeFile(target, source);
  return target;
};
const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
const processState = async (pid) => {
  try { return (await readFile(`/proc/${pid}/stat`, "utf8")).split(") ")[1]?.[0]; }
  catch { return undefined; }
};

assert.deepEqual(
  validateManifest({ version: 1, tests: [{ script: "test-a.mjs", category: "pure/mocked" }] }, ["test-a.mjs"]),
  [{ script: "test-a.mjs", category: "pure/mocked" }],
  "a healthy manifest needs no known-failure annotation"
);
assert.throws(() => validateManifest({ version: 1, tests: [] }, []), /must not be empty/);
assert.throws(() => validateManifest({ version: 1, tests: [{ script: "test-a.mjs", category: "pure/mocked" }, { script: "test-a.mjs", category: "pure/mocked" }] }, ["test-a.mjs"]), /Duplicate/);
assert.throws(() => validateManifest({ version: 1, tests: [{ script: "../test-a.mjs", category: "pure/mocked" }] }, ["test-a.mjs"]), /Malformed/);
assert.throws(() => validateManifest({ version: 1, tests: [{ script: "test-canonical-link-dedupe.mjs", category: "pure/mocked", knownBaselineFailure: "obsolete" }] }, ["test-canonical-link-dedupe.mjs"]), /Malformed/);
assert.throws(() => validateManifest({ version: 1, tests: [{ script: "test-a.mjs", category: "pure/mocked" }] }, ["test-a.mjs", "test-unreviewed.mjs"]), /mismatch/);
assert.throws(() => parseArguments(["--not-a-runner-option"]), /Unknown argument/);

const environment = safeChildEnvironment({ PATH: process.env.PATH, NODE_OPTIONS: "--inspect", DATABASE_URL: "unsafe", CLASSIFICATION_MODULE: "unsafe", API_TOKEN: "unsafe" });
assert.equal(environment.DATABASE_URL, safeDatabaseUrl);
assert.equal(environment.NODE_OPTIONS, undefined);
assert.equal(environment.API_TOKEN, undefined);
assert.equal(environment.CLASSIFICATION_MODULE.startsWith("file:"), true);
const suppliedTemporaryRoot = await mkdtemp(path.join(os.tmpdir(), "runner-supplied-tmp-"));
const suppliedEnvironment = safeChildEnvironment({ PATH: process.env.PATH, TMPDIR: suppliedTemporaryRoot });
assert.equal(suppliedEnvironment.TMPDIR.startsWith(suppliedTemporaryRoot + path.sep), true);
const spawnActualFixture = (...args) => {
  const realChild = spawn(...args);
  const child = new EventEmitter();
  child.stdout = new EventEmitter(); child.stderr = new EventEmitter();
  child.kill = (signal) => realChild.kill(signal);
  realChild.stdout.on("data", (chunk) => child.stdout.emit("data", chunk));
  realChild.stderr.on("data", (chunk) => child.stderr.emit("data", chunk));
  realChild.on("error", (error) => child.emit("error", error));
  realChild.on("close", (code, signal) => child.emit("close", code, signal));
  return child;
};

const pass = await writeFixture("pass.mjs", "process.stdout.write('ok')");
const fail = await writeFixture("fail.mjs", "process.stderr.write('failed'); process.exit(7)");
const wait = await writeFixture("wait.mjs", "setTimeout(() => {}, 1000)");
const ignoreTerm = await writeFixture("ignore-term.mjs", "import { appendFileSync } from 'node:fs'; appendFileSync(process.env.TERMINATION_MARKER, 'READY\\n'); process.stdout.write('READY\\n'); process.on('SIGTERM', () => { appendFileSync(process.env.TERMINATION_MARKER, 'TERM_IGNORED\\n'); process.stderr.write('TERM_IGNORED\\n'); }); setInterval(() => {}, 1000)");
const overflowIgnoreTerm = await writeFixture("overflow-ignore-term.mjs", "import { appendFileSync, writeSync } from 'node:fs'; appendFileSync(process.env.TERMINATION_MARKER, 'READY\\n'); process.on('SIGTERM', () => { appendFileSync(process.env.TERMINATION_MARKER, 'TERM_IGNORED\\n'); process.stderr.write('TERM_IGNORED\\n'); }); setInterval(() => writeSync(1, 'READY\\n' + 'x'.repeat(4096)), 100)");
const overflowMarker = path.join(temporaryRoot, "overflow-marker");
const ignoredOverflow = await executeTest({ scriptPath: overflowIgnoreTerm, environment: { ...environment, TERMINATION_MARKER: overflowMarker }, timeout: 3_000, outputLimit: 128, spawnProcess: spawnActualFixture });
assert.equal(ignoredOverflow.status, "OUTPUT_OVERFLOW");
assert.equal(ignoredOverflow.signal, "SIGKILL");
assert.equal(await (await import("node:fs/promises")).readFile(overflowMarker, "utf8"), "READY\nTERM_IGNORED\n");
const timeoutMarker = path.join(temporaryRoot, "timeout-marker");
const ignoredTimeout = await executeTest({ scriptPath: ignoreTerm, environment: { ...environment, TERMINATION_MARKER: timeoutMarker }, timeout: 1_000, spawnProcess: spawnActualFixture });
assert.equal(ignoredTimeout.status, "TIMEOUT");
assert.equal(ignoredTimeout.signal, "SIGKILL");
assert.equal(await (await import("node:fs/promises")).readFile(timeoutMarker, "utf8"), "READY\nTERM_IGNORED\n");
if (process.platform !== "win32" && process.platform === "linux") {
  const descendantSource = "process.on('SIGTERM', () => {}); process.send('READY'); setInterval(() => {}, 1000);";
  const ownedProcessInfo = path.join(temporaryRoot, "owned-process-info");
  const leaderExits = await writeFixture("leader-exits-descendant-ignores-term.mjs", `import { spawn } from 'node:child_process'; import { writeFileSync } from 'node:fs'; const descendant = spawn(process.execPath, ['--input-type=module', '-e', ${JSON.stringify(descendantSource)}], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] }); descendant.once('message', () => { const ready = 'READY ' + process.pid + ' ' + descendant.pid; writeFileSync(process.env.OWNED_PROCESS_INFO, ready + '\\n'); process.stdout.write(ready + '\\n'); }); process.on('SIGTERM', () => process.exit(0)); setInterval(() => {}, 1000);`);
  let ownedGroup;
  try {
    const leaderExitResult = await executeTest({ scriptPath: leaderExits, environment: { ...environment, OWNED_PROCESS_INFO: ownedProcessInfo }, timeout: 1_000 });
    assert.equal(leaderExitResult.status, "TIMEOUT");
    const ready = /^READY (\d+) (\d+)$/m.exec(await readFile(ownedProcessInfo, "utf8"));
    assert.ok(ready, "fixture did not report its synchronized owned process group");
    ownedGroup = Number(ready[1]);
    const descendantPid = Number(ready[2]);
    await delay(500);
    const descendantState = await processState(descendantPid);
    assert.ok(!descendantState || descendantState === "Z", `owned descendant survived leader close after termination grace (${descendantState})`);
  } finally {
    if (!ownedGroup) {
      const ready = /^READY (\d+) (\d+)$/m.exec(await readFile(ownedProcessInfo, "utf8").catch(() => ""));
      ownedGroup = Number(ready?.[1]);
    }
    if (Number.isInteger(ownedGroup) && ownedGroup > 0) {
      try { process.kill(-ownedGroup, "SIGKILL"); } catch { /* The owned group already exited. */ }
    }
  }
}
assert.equal((await executeTest({ scriptPath: pass, environment })).status, "PASS");
assert.equal((await executeTest({ scriptPath: fail, environment })).status, "FAIL");
assert.equal((await executeTest({ scriptPath: wait, environment, timeout: 50 })).status, "TIMEOUT");
const overflowingSpawn = () => {
  const child = new EventEmitter();
  child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.kill = () => {};
  queueMicrotask(() => { child.stdout.emit("data", Buffer.alloc(128)); child.emit("close", 0, null); });
  return child;
};
assert.equal((await executeTest({ scriptPath: pass, environment, outputLimit: 32, spawnProcess: overflowingSpawn })).status, "OUTPUT_OVERFLOW");

const cliScripts = path.join(temporaryRoot, "cli-scripts");
await mkdir(cliScripts);
const cliRunner = path.join(cliScripts, "run-offline-test-manifest.mjs");
const cliManifest = path.join(cliScripts, "offline-test-manifest.json");
const cliChild = path.join(cliScripts, "test-child.mjs");
await writeFile(cliRunner, await readFile(path.join(process.cwd(), "scripts/run-offline-test-manifest.mjs"), "utf8"));
await writeFile(cliManifest, JSON.stringify({ version: 1, tests: [{ script: "test-child.mjs", category: "pure/mocked" }] }));
await writeFile(cliChild, "process.stderr.write('API dedupe must use canonical URL first and title only without a canonical URL'); process.exit(7)");
const failingAggregate = await executeTest({ scriptPath: cliRunner, environment });
assert.equal(failingAggregate.status, "FAIL");
assert.equal(failingAggregate.code, 1);
await writeFile(cliChild, "process.stdout.write('pass')");
const passingAggregate = await executeTest({ scriptPath: cliRunner, environment });
assert.equal(passingAggregate.status, "PASS");
assert.equal(passingAggregate.code, 0);

const marker = path.join(temporaryRoot, "dotenv-called");
const loader = await writeFixture("dotenv-loader.mjs", `export async function resolve(specifier, context, nextResolve) { if (specifier === 'dotenv') return { url: 'data:text/javascript,import%20%7BwriteFileSync%7D%20from%20%22node%3Afs%22%3Bexport%20default%20%7Bconfig()%7BwriteFileSync(process.env.DOTENV_MARKER%2C%22called%22)%7D%7D', shortCircuit: true }; return nextResolve(specifier, context); }`);
const probe = await writeFixture("env-probe.mjs", `await import(${JSON.stringify(pathToFileURL(path.join(process.cwd(), "backend/src/config/env.js")).href)} + '?selftest=' + process.env.PROBE_MODE);`);
const offlineEnvironment = { ...environment, DOTENV_MARKER: marker, PROBE_MODE: "offline" };
assert.equal((await executeTest({ scriptPath: probe, environment: offlineEnvironment, nodeArguments: ["--experimental-loader", loader] })).status, "PASS");
await assert.rejects(() => import("node:fs/promises").then(({ access }) => access(marker)));
const ordinaryEnvironment = { ...environment, NODE_ENV: "development", DOTENV_MARKER: marker, PROBE_MODE: "ordinary" };
assert.equal((await executeTest({ scriptPath: probe, environment: ordinaryEnvironment, nodeArguments: ["--experimental-loader", loader] })).status, "PASS");
assert.equal(await readFile(marker, "utf8"), "called");

process.stdout.write("offline test runner self-test: PASS\n");

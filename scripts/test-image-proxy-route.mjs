import assert from "node:assert/strict";
import http from "node:http";
import { Duplex, Readable } from "node:stream";
import { inflateSync } from "node:zlib";
import { createApp } from "../backend/src/app.js";
import { createImageProxy } from "../backend/src/services/imageProxyService.js";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNIqJjwHwAFDAJo9fIeegAAAABJRU5ErkJggg==", "base64");
const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
// Genuine 1x1 AVIF. Its ftyp major brand is mif1 and avif remains compatible.
const MIF1_AVIF = Buffer.from("AAAAIGZ0eXBtaWYxAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADrbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAAB5pbG9jAAAAAEQAAAEAAQAAAAEAAAETAAAAJQAAAChpaW5mAAAAAAABAAAAGmluZmUCAAAAAAEAAGF2MDFDb2xvcgAAAABqaXBycAAAAEtpcGNvAAAAFGlzcGUAAAAAAAAAAQAAAAEAAAAQcGl4aQAAAAADCAgIAAAADGF2MUOBAAwAAAAAE2NvbHJuY2x4AAEADQAGgAAAABdpcG1hAAAAAAAAAAEAAQQBAoMEAAAALW1kYXQSAAoIGAAGiAhoNCAyFxeHh4YhhJJJJlAAAABIVDZhqafnn9mA", "base64");
const publicDns = async () => [{ address: "93.184.216.34", family: 4 }];

function decodePngIdat(png) {
  assert.deepEqual(png.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const idat = [];
  let offset = 8;
  while (offset < png.length) {
    assert.ok(offset + 12 <= png.length, "PNG chunk is bounded by the fixture");
    const length = png.readUInt32BE(offset);
    const end = offset + 12 + length;
    assert.ok(end <= png.length, "PNG chunk payload is bounded by the fixture");
    const type = png.toString("ascii", offset + 4, offset + 8);
    if (type === "IDAT") idat.push(png.subarray(offset + 8, offset + 8 + length));
    offset = end;
    if (type === "IEND") break;
  }
  assert.ok(idat.length > 0, "PNG contains IDAT data");
  return inflateSync(Buffer.concat(idat));
}

assert.doesNotThrow(() => decodePngIdat(PNG), "PNG IDAT fixture inflates completely");

function response(statusCode, headers, body = PNG) {
  return { statusCode, headers, body: Readable.from([body]) };
}

const mif1AvifProxy = createImageProxy({
  dnsLookup: publicDns,
  transport: async () => response(200, { "content-type": "image/avif" }, MIF1_AVIF),
});
const mif1Avif = await mif1AvifProxy.fetch("https://news.notafilia.pl/compatible.avif");
assert.equal(mif1Avif.contentType, "image/avif");
assert.deepEqual(mif1Avif.body, MIF1_AVIF);

let expiredLookupCount = 0;
let expiredClock = 0;
const expiredDnsProxy = createImageProxy({
  maxActive: 1, requestBudget: 1, budgetWindowMs: 1, now: () => expiredClock, timeoutMs: 10,
  dnsLookup: () => { expiredLookupCount += 1; return new Promise(() => {}); },
  transport: () => { throw new Error("DNS must settle before transport"); },
});
for (let request = 0; request < 3; request += 1) {
  await assert.rejects(expiredDnsProxy.fetch("https://news.notafilia.pl/timeout.gif"), (error) => error.code === "timeout");
  expiredClock += 1;
}
assert.equal(expiredLookupCount, 1, "expired requests share one unresolved underlying DNS lookup per host");

for (const malformedAvif of [
  Buffer.from([0, 0, 0, 12, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66, 0, 0, 0, 0]),
  Buffer.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x69, 0x66, 0x31, 0, 0, 0, 0]),
  Buffer.from([0, 0, 0, 16, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x69, 0x66, 0x31, 0x61, 0x76, 0x69, 0x66]),
  Buffer.from([0, 0, 0, 16, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x69, 0x66, 0x31, 0, 0, 0, 0, 0x61, 0x76, 0x69, 0x66]),
]) {
  const proxy = createImageProxy({ dnsLookup: publicDns, transport: async () => response(200, { "content-type": "image/avif" }, malformedAvif) });
  await assert.rejects(proxy.fetch("https://news.notafilia.pl/malformed.avif"), (error) => error.code === "content_mismatch");
}

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((nextResolve, nextReject) => { resolve = nextResolve; reject = nextReject; });
  return { promise, resolve, reject };
};
let sharedDnsCalls = 0;
const sharedDns = deferred();
const sharedProxy = createImageProxy({
  maxActive: 2, timeoutMs: 500,
  dnsLookup: () => { sharedDnsCalls += 1; return sharedDns.promise; },
  transport: async () => response(200, { "content-type": "image/png" }),
});
const firstShared = new AbortController();
const firstSharedRequest = sharedProxy.fetch("https://news.notafilia.pl/first-shared", { signal: firstShared.signal });
const secondSharedRequest = sharedProxy.fetch("https://news.notafilia.pl/second-shared");
await new Promise((resolve) => setImmediate(resolve));
assert.equal(sharedDnsCalls, 1, "concurrent same-host waiters share one DNS job");
firstShared.abort();
await assert.rejects(firstSharedRequest, (error) => error.code === "timeout");
sharedDns.resolve([{ address: "93.184.216.34", family: 4 }]);
await secondSharedRequest;

let abandonedDnsCalls = 0;
const abandonedDns = deferred();
const abandonedProxy = createImageProxy({
  maxActive: 2, timeoutMs: 500,
  dnsLookup: () => { abandonedDnsCalls += 1; return abandonedDns.promise; },
  transport: async () => response(200, { "content-type": "image/png" }),
});
const abandonedOne = new AbortController();
const abandonedTwo = new AbortController();
const abandonedRequests = [
  abandonedProxy.fetch("https://news.notafilia.pl/abandoned-one", { signal: abandonedOne.signal }),
  abandonedProxy.fetch("https://news.notafilia.pl/abandoned-two", { signal: abandonedTwo.signal }),
];
await new Promise((resolve) => setImmediate(resolve));
abandonedOne.abort(); abandonedTwo.abort();
await Promise.all(abandonedRequests.map((request) => assert.rejects(request, (error) => error.code === "timeout")));
const recoveredRequest = abandonedProxy.fetch("https://news.notafilia.pl/recovered");
await new Promise((resolve) => setImmediate(resolve));
assert.equal(abandonedDnsCalls, 1, "an abandoned DNS job remains the sole underlying lookup until it settles");
abandonedDns.resolve([{ address: "93.184.216.34", family: 4 }]);
await recoveredRequest;

let failingDnsCalls = 0;
const failureProxy = createImageProxy({
  dnsLookup: () => { failingDnsCalls += 1; return failingDnsCalls === 1 ? Promise.reject(new Error("dns failure")) : Promise.resolve([{ address: "93.184.216.34", family: 4 }]); },
  transport: async () => response(200, { "content-type": "image/png" }),
});
await assert.rejects(failureProxy.fetch("https://news.notafilia.pl/dns-failure"), (error) => error.code === "dns_failed");
await failureProxy.fetch("https://news.notafilia.pl/dns-recovery");
assert.equal(failingDnsCalls, 2, "settled DNS failure is removed before the next lookup");

let redirectDnsCalls = 0;
let redirectTransportCalls = 0;
const freshRedirectProxy = createImageProxy({
  dnsLookup: () => {
    redirectDnsCalls += 1;
    return Promise.resolve(redirectDnsCalls === 1 ? [{ address: "93.184.216.34", family: 4 }] : [{ address: "10.0.0.1", family: 4 }]);
  },
  transport: async () => { redirectTransportCalls += 1; return response(302, { location: "https://news.notafilia.pl/changed-answer" }); },
});
await assert.rejects(freshRedirectProxy.fetch("https://news.notafilia.pl/redirect-fresh-dns"), (error) => error.code === "unsafe_destination");
assert.equal(redirectDnsCalls, 2, "each redirect resolves again after the prior lookup completed");
assert.equal(redirectTransportCalls, 1, "a changed private redirect answer is blocked before transport");

async function withRoute(proxy, run) {
  await run(createApp({ imageProxy: proxy }));
}

async function get(app, url) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const socket = new Duplex({ read() {}, write(chunk, _encoding, callback) { chunks.push(Buffer.from(chunk)); callback(); } });
    const request = new http.IncomingMessage(socket);
    request.method = "GET";
    request.url = `/api/image?url=${encodeURIComponent(url)}`;
    const reply = new http.ServerResponse(request);
    reply.assignSocket(socket);
    reply.once("finish", () => {
      const raw = Buffer.concat(chunks);
      const separator = raw.indexOf("\r\n\r\n");
      resolve({ status: reply.statusCode, headers: reply.getHeaders(), body: separator >= 0 ? raw.subarray(separator + 4) : raw });
    });
    reply.once("error", reject);
    app.handle(request, reply, reject);
  });
}

let outbound = [];
const capturedPaths = [];
const proxy = createImageProxy({
  dnsLookup: publicDns,
  transport: async (request) => {
    outbound.push(request.url.hostname);
    capturedPaths.push(`${request.url.pathname}${request.url.search}`);
    await new Promise((resolve, reject) => request.lookup(request.url.hostname, { all: true }, (error, records) => error ? reject(error) : (assert.deepEqual(records, [{ address: "93.184.216.34", family: 4 }]), resolve())));
    if (request.url.pathname === "/redirect") return response(302, { location: "https://www.dam.mediacorp.sg/ok?token=still%2Bsigned" });
    return response(200, { "content-type": request.url.hostname.includes("mediacorp") ? "image/gif" : "image/png", "content-length": request.url.hostname.includes("mediacorp") ? GIF.length : PNG.length }, request.url.hostname.includes("mediacorp") ? GIF : PNG);
  },
});

await withRoute(proxy, async (app) => {
  let result = await get(app, "https://news.notafilia.pl/cover.png?Signature=a%2Bb%3D%3D");
  assert.equal(result.status, 200); assert.deepEqual(result.body, PNG); assert.equal(result.headers["x-content-type-options"], "nosniff");
  assert.equal(capturedPaths.at(-1), "/cover.png?Signature=a%2Bb%3D%3D");
  result = await get(app, "https://dam.mediacorp.sg/a.gif");
  assert.equal(result.status, 200); assert.deepEqual(result.body, GIF);
  result = await get(app, "https://news.notafilia.pl/redirect");
  assert.equal(result.status, 200); assert.equal(outbound.at(-1), "www.dam.mediacorp.sg");
  const before = outbound.length;
  for (const value of ["https://evilnews.notafilia.pl/x", "https://news.notafilia.pl.evil/x", "https://user@news.notafilia.pl/x", "https://news.notafilia.pl:444/x", "file:///tmp/x", "x" ]) {
    result = await get(app, value); assert.ok([400, 403].includes(result.status));
  }
  assert.equal(outbound.length, before, "rejected target made no outbound request");
});

const logged = [];
const originalLog = console.log;
console.log = (...parts) => logged.push(parts.join(" "));
try {
  await withRoute(proxy, async (app) => {
    const request = new http.IncomingMessage(new Duplex({ read() {}, write(_chunk, _encoding, callback) { callback(); } }));
    // Express normalizes this spelling to the image route but request.url still has the secret.
    request.method = "GET"; request.url = "/API/IMAGE/?url=https%3A%2F%2Fnews.notafilia.pl%2Fx%3FSignature%3Dtop-secret";
    const reply = new http.ServerResponse(request); reply.assignSocket(request.socket);
    app.handle(request, reply, () => {});
    await new Promise((resolve) => reply.once("finish", resolve));
  });
} finally { console.log = originalLog; }
assert.ok(logged.every((line) => !line.includes("top-secret")), "all image route spellings redact signed URLs from logs");

for (const records of [
  [{ address: "127.0.0.1", family: 4 }], [{ address: "::1", family: 6 }], [{ address: "::ffff:127.0.0.1", family: 6 }], [{ address: "::ffff:7f00:1", family: 6 }],
  [{ address: "93.184.216.34", family: 4 }, { address: "10.0.0.1", family: 4 }],
]) {
  let calls = 0;
  const blocked = createImageProxy({ dnsLookup: async () => records, transport: async () => { calls += 1; return response(200, { "content-type": "image/png" }); } });
  await withRoute(blocked, async (app) => { assert.equal((await get(app, "https://news.notafilia.pl/a")).status, 502); });
  assert.equal(calls, 0, "unsafe DNS never reaches transport");
}

const rejectedAddresses = [
  ["0.0.0.0", 4], ["10.0.0.1", 4], ["100.64.0.1", 4], ["127.0.0.1", 4], ["169.254.1.1", 4], ["172.16.0.1", 4],
  ["192.0.0.1", 4], ["192.0.2.1", 4], ["192.88.99.1", 4], ["192.168.1.1", 4], ["198.18.0.1", 4], ["198.51.100.1", 4], ["203.0.113.1", 4], ["224.0.0.1", 4], ["168.63.129.16", 4],
  ["::", 6], ["0:0:0:0:0:0:0:1", 6], ["::ffff:127.0.0.1", 6], ["0:0:0:0:0:ffff:a00:1", 6], ["100::1", 6], ["64:ff9b:1::a00:1", 6], ["fec0::1", 6], ["2001:0::1", 6], ["2001:db8::1", 6], ["2002::1", 6], ["3fff::1", 6],
  ["1.1.1.1", 6], ["2606:4700::1111", 4], ["1.1.1.1", "4"], ["fe80::1%lo", 6],
];
for (const [address, family] of rejectedAddresses) {
  let calls = 0;
  const candidate = createImageProxy({ dnsLookup: async () => [{ address, family }], transport: async () => { calls += 1; return response(200, { "content-type": "image/png" }); } });
  await assert.rejects(candidate.fetch("https://news.notafilia.pl/policy"), (error) => error.code === "unsafe_destination");
  assert.equal(calls, 0, `${address} is rejected before transport`);
}
for (const [address, family] of [["1.1.1.1", 4], ["2606:4700::1111", 6]]) {
  let pinned;
  const candidate = createImageProxy({ dnsLookup: async () => [{ address, family }], transport: async (request) => { request.lookup(request.url.hostname, { all: true }, (_error, records) => { pinned = records; }); return response(200, { "content-type": "image/png", "content-length": PNG.length }); } });
  await candidate.fetch("https://news.notafilia.pl/public");
  assert.deepEqual(pinned, [{ address, family }]);
}

let abortDnsCalls = 0; let abortTransportCalls = 0;
const alreadyAborted = new AbortController(); alreadyAborted.abort();
await assert.rejects(createImageProxy({ dnsLookup: async () => { abortDnsCalls += 1; return publicDns(); }, transport: async () => { abortTransportCalls += 1; return response(200, { "content-type": "image/png" }); } }).fetch("https://news.notafilia.pl/abort", { signal: alreadyAborted.signal }), (error) => error.code === "timeout");
assert.equal(abortDnsCalls, 0); assert.equal(abortTransportCalls, 0);

let releaseFirst;
const firstPending = new Promise((resolve) => { releaseFirst = resolve; });
let concurrentCalls = 0;
const concurrent = createImageProxy({ maxActive: 1, dnsLookup: publicDns, transport: async () => { concurrentCalls += 1; await firstPending; return response(200, { "content-type": "image/png", "content-length": PNG.length }); } });
const first = concurrent.fetch("https://news.notafilia.pl/first");
await new Promise((resolve) => setImmediate(resolve));
await assert.rejects(concurrent.fetch("https://news.notafilia.pl/second"), (error) => error.code === "concurrency");
releaseFirst(); await first;
await concurrent.fetch("https://news.notafilia.pl/after"); assert.equal(concurrentCalls, 2, "active slot releases after success");

let redirectCalls = 0;
const blockedRedirect = createImageProxy({ dnsLookup: async (host) => host === "news.notafilia.pl" ? [{ address: "93.184.216.34", family: 4 }] : [{ address: "10.0.0.1", family: 4 }], transport: async () => { redirectCalls += 1; return response(302, { location: "https://dam.mediacorp.sg/private" }); } });
await withRoute(blockedRedirect, async (app) => assert.equal((await get(app, "https://news.notafilia.pl/r")).status, 502));
assert.equal(redirectCalls, 1, "blocked redirect is checked before its outbound request");

for (const [headers, body, expected] of [
  [{ "content-type": "image/png", "content-length": "99999999" }, PNG, 413],
  [{ "content-type": "image/png" }, Buffer.alloc(12), 415],
  [{ "content-type": "image/svg+xml" }, Buffer.from("<svg/>"), 415],
]) {
  const limited = createImageProxy({ maxBytes: 16, dnsLookup: publicDns, transport: async () => response(200, headers, body) });
  await withRoute(limited, async (app) => assert.equal((await get(app, "https://news.notafilia.pl/a")).status, expected));
}

let active = 0; let released = false;
const constrained = createImageProxy({ maxActive: 1, requestBudget: 1, dnsLookup: publicDns, transport: async () => { active += 1; return response(200, { "content-type": "image/png" }); } });
await withRoute(constrained, async (app) => {
  assert.equal((await get(app, "https://news.notafilia.pl/a")).status, 200);
  assert.equal((await get(app, "https://news.notafilia.pl/b")).status, 429);
  released = active === 1;
});
assert.equal(released, true);

const looping = createImageProxy({ dnsLookup: publicDns, maxRedirects: 1, transport: async () => response(302, { location: "https://news.notafilia.pl/again" }) });
await withRoute(looping, async (app) => assert.equal((await get(app, "https://news.notafilia.pl/again")).status, 502));

let redirectHop = 0;
const redirectDeadline = createImageProxy({ timeoutMs: 20, dnsLookup: publicDns, transport: async ({ signal }) => {
  if (redirectHop++ === 0) return response(302, { location: "https://news.notafilia.pl/final" });
  return new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true }));
} });
await assert.rejects(redirectDeadline.fetch("https://news.notafilia.pl/start"), (error) => error.code === "timeout");

let clock = 0; let budgetCalls = 0;
const rollingBudget = createImageProxy({ now: () => clock, requestBudget: 1, budgetWindowMs: 10, dnsLookup: publicDns, transport: async () => { budgetCalls += 1; return response(200, { "content-type": "image/png", "content-length": PNG.length }); } });
await rollingBudget.fetch("https://news.notafilia.pl/one");
await assert.rejects(rollingBudget.fetch("https://news.notafilia.pl/two"), (error) => error.code === "request_budget");
clock = 10; await rollingBudget.fetch("https://news.notafilia.pl/three"); assert.equal(budgetCalls, 2, "budget resets only at its rolling window boundary");

const slow = createImageProxy({ timeoutMs: 10, dnsLookup: publicDns, transport: async ({ signal }) => new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true })) });
await withRoute(slow, async (app) => assert.equal((await get(app, "https://news.notafilia.pl/slow")).status, 504));

process.stdout.write("image proxy route policy regressions: PASS\n");

import assert from "node:assert/strict";
import http from "node:http";
import { setTimeout as pause } from "node:timers/promises";
import { createApp } from "../backend/src/app.js";
import { createImageProxy } from "../backend/src/services/imageProxyService.js";

const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
const listen = (server) => new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(0, "127.0.0.1", () => resolve(server.address().port));
});
const close = async (server) => {
  server?.closeAllConnections();
  if (server) await new Promise((resolve) => server.close(resolve));
};

let vendor;
let application;
let timedApp;
const fixtureTimers = new Set();
const realRequest = http.request;
try {
  const closed = new Set();
  const closeWaiters = new Map();
  let receivedDisconnect;
  const disconnectReceived = new Promise((resolve) => { receivedDisconnect = resolve; });
  const waitForClose = (path) => closed.has(path) ? Promise.resolve() : new Promise((resolve) => closeWaiters.set(path, resolve));
  const fixtureTimeout = (callback, delay) => {
    const timer = setTimeout(() => { fixtureTimers.delete(timer); callback(); }, delay);
    fixtureTimers.add(timer);
    return timer;
  };
  vendor = http.createServer((request, response) => {
    response.once("close", () => {
      closed.add(request.url);
      closeWaiters.get(request.url)?.();
      closeWaiters.delete(request.url);
    });
    if (request.url === "/advertised.gif") {
      response.writeHead(200, { "content-type": "image/gif", "content-length": "1000000" }); response.write(GIF); return;
    }
    if (request.url === "/chunked.gif") {
      response.writeHead(200, { "content-type": "image/gif" }); response.write(GIF);
      const interval = setInterval(() => response.write(Buffer.alloc(64)), 10);
      fixtureTimers.add(interval);
      response.once("close", () => { clearInterval(interval); fixtureTimers.delete(interval); }); return;
    }
    if (request.url === "/slow.gif" || request.url === "/disconnect.gif") {
      if (request.url === "/disconnect.gif") receivedDisconnect();
      response.writeHead(200, { "content-type": "image/gif" }); response.write(GIF);
      const timer = fixtureTimeout(() => response.end(), 300);
      response.once("close", () => { clearTimeout(timer); fixtureTimers.delete(timer); }); return;
    }
    response.writeHead(200, { "content-type": "image/gif", "content-length": String(GIF.length) }); response.end(GIF);
  });
  const vendorPort = await listen(vendor);
  http.request = (options, callback) => {
    assert.equal(options.hostname, "news.notafilia.pl");
    assert.equal(options.agent, false);
    assert.equal(options.servername, "news.notafilia.pl");
    assert.equal(options.rejectUnauthorized, true);
    options.lookup(options.hostname, { all: true }, (error, records) => { assert.ifError(error); assert.deepEqual(records, [{ address: "1.1.1.1", family: 4 }]); });
    return realRequest({ ...options, hostname: "127.0.0.1", port: vendorPort, lookup: undefined, headers: { ...options.headers, Host: options.hostname } }, callback);
  };
  application = http.createServer(createApp({ imageProxy: createImageProxy({
    dnsLookup: async () => [{ address: "1.1.1.1", family: 4 }], maxBytes: 128, timeoutMs: 1000,
  }) }));
  const port = await listen(application);
  const target = (path) => `http://127.0.0.1:${port}/api/image?url=${encodeURIComponent(`http://news.notafilia.pl${path}`)}`;
  let result = await fetch(target("/ok.gif"));
  assert.equal(result.status, 200); assert.deepEqual(Buffer.from(await result.arrayBuffer()), GIF);
  result = await fetch(target("/advertised.gif")); assert.equal(result.status, 413); await result.arrayBuffer();
  await pause(150);
  assert.ok(closed.has("/advertised.gif"), "advertised oversize closes the native upstream socket");
  result = await fetch(target("/chunked.gif")); assert.equal(result.status, 413); await result.arrayBuffer(); await pause(80);
  assert.ok(closed.has("/chunked.gif"), "streamed oversize closes the native upstream socket");
  const timedProxy = createImageProxy({ dnsLookup: async () => [{ address: "1.1.1.1", family: 4 }], maxBytes: 128, timeoutMs: 40 });
  timedApp = http.createServer(createApp({ imageProxy: timedProxy })); const timedPort = await listen(timedApp);
  result = await fetch(`http://127.0.0.1:${timedPort}/api/image?url=${encodeURIComponent("http://news.notafilia.pl/slow.gif")}`); assert.equal(result.status, 504); await result.arrayBuffer(); await pause(30);
  assert.ok(closed.has("/slow.gif"), "body deadline closes the native upstream socket"); await close(timedApp); timedApp = undefined;
  const disconnected = http.get(target("/disconnect.gif")); disconnected.on("error", () => {}); await disconnectReceived; disconnected.destroy(); await waitForClose("/disconnect.gif");
  assert.ok(closed.has("/disconnect.gif"), "client disconnect closes the native upstream socket");
  result = await fetch(target("/ok.gif")); assert.equal(result.status, 200, "a request succeeds after cleanup failures"); await result.arrayBuffer();
  process.stdout.write("native route socket cleanup and pinning: PASS\n");
} finally {
  http.request = realRequest;
  for (const timer of fixtureTimers ?? []) clearTimeout(timer);
  fixtureTimers?.clear();
  await close(timedApp);
  await close(application);
  await close(vendor);
}

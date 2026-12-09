import assert from "node:assert/strict";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import axios from "../backend/node_modules/axios/index.js";
import { readFile } from "node:fs/promises";
import { env } from "../backend/src/config/env.js";
import { extractWebsiteItems, fetchAndParseRss } from "../backend/src/services/rssService.js";

const fixture = (name) => readFile(new URL(`./fixtures/source-extractors/${name}`, import.meta.url), "utf8");
const realIo = { axiosAdapter: 0, httpRequest: 0, httpsRequest: 0, netConnect: 0, fetch: 0 };
const forbidden = (boundary) => () => { realIo[boundary] += 1; throw new Error(`real I/O attempted through ${boundary}`); };
const original = { axiosAdapter: axios.defaults.adapter, httpRequest: http.request, httpsRequest: https.request, netConnect: net.connect, fetch: globalThis.fetch };
axios.defaults.adapter = forbidden("axiosAdapter");
http.request = forbidden("httpRequest");
https.request = forbidden("httpsRequest");
net.connect = forbidden("netConnect");
globalThis.fetch = forbidden("fetch");
const assertNoRealIo = (label) => assert.deepEqual(realIo, { axiosAdapter: 0, httpRequest: 0, httpsRequest: 0, netConnect: 0, fetch: 0 }, `${label} must remain fully fixture-backed`);
let fixtureHttpCalls = 0;
const makeHttp = (body, requests = []) => ({ get: async (url, options) => { fixtureHttpCalls += 1; requests.push({ url, options }); return { data: body, request: { res: { responseUrl: "https://fixtures.invalid/listing" } } }; } });
const assertWebsiteRequest = (request, url) => {
  assert.equal(request.url, url, "website transport keeps its URL");
  assert.deepEqual({
    timeout: request.options.timeout,
    responseType: request.options.responseType,
    maxRedirects: request.options.maxRedirects,
    maxContentLength: request.options.maxContentLength,
    maxBodyLength: request.options.maxBodyLength,
    headers: request.options.headers,
  }, {
    timeout: env.requestTimeoutMs,
    responseType: "text",
    maxRedirects: 5,
    maxContentLength: env.sourceResponseMaxBytes,
    maxBodyLength: env.sourceResponseMaxBytes,
    headers: { "User-Agent": "RSS Monitor Dashboard/2.0", Accept: "text/html,application/xhtml+xml" },
  }, "website transport keeps exact bounds and headers");
  assert.equal(request.options.validateStatus(200), true);
  assert.equal(request.options.validateStatus(399), true);
  assert.equal(request.options.validateStatus(199), false);
  assert.equal(request.options.validateStatus(400), false);
};

try {
  const rssRequests = [];
  const rss = await fetchAndParseRss("https://fixtures.invalid/rss", { Accept: "application/x-synthetic-rss", "X-Synthetic-Caller": "retained" }, { httpClient: makeHttp(await fixture("feed-rss.xml"), rssRequests) });
  assert.equal(rss.items.length, 1); assert.equal(rss.items[0].title, "Synthetic retained RSS article"); assert.equal(rss.items[0].link, "https://fixtures.invalid/rss-retained"); assert.equal(rss.items[0].contentSnippet, "RSS fixture snippet.");
  assert.deepEqual(rss.items[0].source, ["Synthetic source metadata"], "configured source custom field is retained"); assert.equal(rss.items[0]["media:content"]?.[0]?.$?.url, "https://fixtures.invalid/rss-media.jpg", "configured media URL custom field is retained"); assert.equal(rss.items[0]["media:content"]?.[0]?.$?.type, "image/jpeg", "configured media type custom field is retained");
  assert.deepEqual(rssRequests, [{ url: "https://fixtures.invalid/rss", options: { timeout: env.requestTimeoutMs, responseType: "text", maxRedirects: 5, maxContentLength: env.sourceResponseMaxBytes, maxBodyLength: env.sourceResponseMaxBytes, headers: { "User-Agent": "RSS Monitor Dashboard/2.0", Accept: "application/x-synthetic-rss", "X-Synthetic-Caller": "retained" }, validateStatus: rssRequests[0].options.validateStatus } }], "RSS fetch keeps exact transport bounds and caller header overrides");
  assert.equal(rssRequests[0].options.validateStatus(200), true); assert.equal(rssRequests[0].options.validateStatus(399), true); assert.equal(rssRequests[0].options.validateStatus(199), false); assert.equal(rssRequests[0].options.validateStatus(400), false);
  assertNoRealIo("RSS parsing");
  const atom = await fetchAndParseRss("https://fixtures.invalid/atom", {}, { httpClient: makeHttp(await fixture("feed-atom.xml")) });
  assert.equal(atom.items.length, 1); assert.equal(atom.items[0].title, "Synthetic retained Atom article"); assert.equal(atom.items[0].link, "https://fixtures.invalid/atom-retained"); assert.match(atom.items[0].isoDate, /^2024-01-03/);
  assertNoRealIo("Atom parsing");
  await assert.rejects(fetchAndParseRss("https://fixtures.invalid/bad", {}, { httpClient: makeHttp("<rss><channel><item>") }), /unexpected|unclosed|invalid/i);
  assertNoRealIo("malformed RSS rejection");
  const httpRejection = new Error("Synthetic HTTP rejection identity");
  await assert.rejects(fetchAndParseRss("https://fixtures.invalid/rejected", {}, { httpClient: { get: async () => { fixtureHttpCalls += 1; throw httpRejection; } } }), (error) => error === httpRejection, "HTTP rejection identity propagates unchanged");
  assertNoRealIo("HTTP rejection propagation");
  const validationCalls = [];
  const validation = async (link, title) => { validationCalls.push({ link, title }); return { accepted: true, title: `Validated: ${title}`, isoDate: "2024-02-04T10:00:00.000Z", image: "https://fixtures.invalid/validated.jpg", contentSnippet: "Validated synthetic snippet." }; };
  const generic = await extractWebsiteItems({ id: "generic", name: "Synthetic generic", rssUrl: "https://fixtures.invalid/listing", sourceType: "website", topic: "General" }, { httpClient: makeHttp(await fixture("generic-listing.html")), validateWebsiteArticleCandidate: validation });
  assert.equal(generic.length, 1); assert.deepEqual(validationCalls, [{ link: "https://fixtures.invalid/news/synthetic-retained", title: "Synthetic generic retained article" }], "generic title/link are parser output passed to validation"); assert.equal(generic[0].title, "Validated: Synthetic generic retained article", "title is intentionally validation-enriched"); assert.equal(generic[0].isoDate, "2024-02-04T10:00:00.000Z", "date is intentionally validation-enriched"); assert.equal(generic[0].image, "https://fixtures.invalid/validated.jpg"); assert.equal(generic[0].contentSnippet, "Validated synthetic snippet.");
  assertNoRealIo("generic website extraction");
  const retryUrl = "https://fixtures.invalid/retry-listing";
  const retryRequests = [];
  let retryCalls = 0;
  const retryValidationCalls = [];
  const retryResult = await extractWebsiteItems({ id: "generic-retry", name: "Synthetic generic retry", rssUrl: retryUrl, sourceType: "website", topic: "General" }, {
    httpClient: { get: async (url, options) => {
      fixtureHttpCalls += 1;
      retryCalls += 1;
      retryRequests.push({ url, options });
      if (retryCalls <= env.scrapeRetryAttempts) throw new Error(`Synthetic retry failure ${retryCalls}`);
      return { data: "<html><body><nav><a href='/about'>About</a></nav></body></html>", request: { res: { responseUrl: retryUrl } } };
    } },
    validateWebsiteArticleCandidate: async (...args) => { retryValidationCalls.push(args); return { accepted: true }; },
  });
  assert.deepEqual(retryResult, [], "generic dispatcher accepts the final allowed HTTP attempt");
  assert.equal(retryCalls, env.scrapeRetryAttempts + 1, "website HTTP retries through its final allowed attempt");
  retryRequests.forEach((request) => assertWebsiteRequest(request, retryUrl));
  assert.deepEqual(retryValidationCalls, [], "navigation-only retry success invokes no validator");
  assertNoRealIo("website retry success");
  const exhaustedUrl = "https://fixtures.invalid/exhausted-listing";
  const exhaustedRequests = [];
  const exhaustedErrors = [];
  const exhaustedValidationCalls = [];
  await assert.rejects(extractWebsiteItems({ id: "generic-exhausted", name: "Synthetic generic exhausted", rssUrl: exhaustedUrl, sourceType: "website", topic: "General" }, {
    httpClient: { get: async (url, options) => {
      fixtureHttpCalls += 1;
      exhaustedRequests.push({ url, options });
      const error = new Error(`Synthetic exhausted failure ${exhaustedErrors.length + 1}`);
      exhaustedErrors.push(error);
      throw error;
    } },
    validateWebsiteArticleCandidate: async (...args) => { exhaustedValidationCalls.push(args); return { accepted: true }; },
  }), (error) => error === exhaustedErrors.at(-1), "exhausted website retries rethrow the exact final error");
  assert.equal(exhaustedRequests.length, env.scrapeRetryAttempts + 1, "exhausted website HTTP uses every allowed attempt");
  exhaustedRequests.forEach((request) => assertWebsiteRequest(request, exhaustedUrl));
  assert.deepEqual(exhaustedValidationCalls, [], "exhausted website HTTP invokes no validator");
  assertNoRealIo("website retry exhaustion");
  const defaultWebsiteCallsBefore = fixtureHttpCalls;
  const originalAxiosGet = axios.get;
  try {
    axios.get = async () => {
      fixtureHttpCalls += 1;
      return { data: "<html><body><nav><a href='/about'>About</a></nav></body></html>", request: { res: { responseUrl: "https://fixtures.invalid/listing" } } };
    };
    const defaultWebsite = await extractWebsiteItems({ id: "default-client", name: "Synthetic default client", rssUrl: "https://fixtures.invalid/listing", sourceType: "website", topic: "General" });
    assert.deepEqual(defaultWebsite, [], "default website extraction uses the shared axios boundary for navigation-only HTML");
    assert.equal(fixtureHttpCalls, defaultWebsiteCallsBefore + 1, "default website extraction makes exactly one fixture HTTP call");
    assertNoRealIo("default website extraction");
  } finally {
    axios.get = originalAxiosGet;
  }
  const defaultRssCallsBefore = fixtureHttpCalls;
  const originalRssAxiosGet = axios.get;
  try {
    axios.get = async () => {
      fixtureHttpCalls += 1;
      return { data: await fixture("feed-rss.xml"), request: { res: { responseUrl: "https://fixtures.invalid/rss" } } };
    };
    const defaultRss = await fetchAndParseRss("https://fixtures.invalid/rss");
    assert.equal(defaultRss.items.length, 1, "default RSS extraction retains the fixture item");
    assert.equal(fixtureHttpCalls, defaultRssCallsBefore + 1, "default RSS extraction makes exactly one fixture HTTP call");
    assertNoRealIo("default RSS extraction");
  } finally {
    axios.get = originalRssAxiosGet;
  }
  const ofs = await extractWebsiteItems({ id: "ofs", name: "Synthetic OFS", rssUrl: "https://ofs.ch/en/insights", sourceType: "website", topic: "General" }, { httpClient: makeHttp(await fixture("ofs-embedded.json.html")), validateWebsiteArticleCandidate: validation });
  assert.equal(ofs.length, 1); assert.deepEqual(validationCalls.at(-1), { link: "https://ofs.ch/en/synthetic-insight", title: "Synthetic banknote security printing insight" }, "OFS embedded fields are parser output passed to validation"); assert.equal(ofs[0].title, "Validated: Synthetic banknote security printing insight"); assert.equal(ofs[0].image, "https://fixtures.invalid/validated.jpg"); assert.equal(ofs[0].contentSnippet, "Validated synthetic snippet.");
  assertNoRealIo("OFS embedded JSON extraction");
  const rejectedOfs = await extractWebsiteItems({ id: "ofs-validation-error", name: "Synthetic OFS validation error", rssUrl: "https://ofs.ch/en/insights", sourceType: "website", topic: "General" }, { httpClient: makeHttp(await fixture("ofs-embedded.json.html")), validateWebsiteArticleCandidate: async () => { throw new Error("Synthetic OFS validation failure"); } });
  assert.deepEqual(rejectedOfs, [], "OFS validation exceptions must be skipped by the real website dispatcher");
  assertNoRealIo("OFS validation exception handling");
  const callsBeforeNegativeCases = validationCalls.length;
  for (const body of [await fixture("ofs-empty-embedded.json.html"), await fixture("ofs-malformed-embedded.json.html"), "<html><body><nav><a href='/about'>About</a></nav></body></html>"]) {
    const empty = await extractWebsiteItems({ id: "empty", name: "Synthetic empty", rssUrl: "https://ofs.ch/en/insights", sourceType: "website", topic: "General" }, { httpClient: makeHttp(body), validateWebsiteArticleCandidate: validation });
    assert.deepEqual(empty, []); assert.equal(validationCalls.length, callsBeforeNegativeCases, "empty, malformed, and navigation-only listings must not validate candidates"); assertNoRealIo("negative website extraction");
  }
  assert.equal(fixtureHttpCalls, 12 + (2 * (env.scrapeRetryAttempts + 1)), "each parser path must use its injected fixture HTTP boundary");
  process.stdout.write("source parser contracts: PASS\\n");
} finally {
  axios.defaults.adapter = original.axiosAdapter; http.request = original.httpRequest; https.request = original.httpsRequest; net.connect = original.netConnect; globalThis.fetch = original.fetch;
}

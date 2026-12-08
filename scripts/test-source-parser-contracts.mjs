import assert from "node:assert/strict";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import axios from "../backend/node_modules/axios/index.js";
import { readFile } from "node:fs/promises";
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
const makeHttp = (body) => ({ get: async () => { fixtureHttpCalls += 1; return { data: body, request: { res: { responseUrl: "https://fixtures.invalid/listing" } } }; } });

try {
  const rss = await fetchAndParseRss("https://fixtures.invalid/rss", {}, { httpClient: makeHttp(await fixture("feed-rss.xml")) });
  assert.equal(rss.items.length, 1); assert.equal(rss.items[0].title, "Synthetic retained RSS article"); assert.equal(rss.items[0].link, "https://fixtures.invalid/rss-retained"); assert.equal(rss.items[0].contentSnippet, "RSS fixture snippet.");
  assertNoRealIo("RSS parsing");
  const atom = await fetchAndParseRss("https://fixtures.invalid/atom", {}, { httpClient: makeHttp(await fixture("feed-atom.xml")) });
  assert.equal(atom.items.length, 1); assert.equal(atom.items[0].title, "Synthetic retained Atom article"); assert.equal(atom.items[0].link, "https://fixtures.invalid/atom-retained"); assert.match(atom.items[0].isoDate, /^2024-01-03/);
  assertNoRealIo("Atom parsing");
  await assert.rejects(fetchAndParseRss("https://fixtures.invalid/bad", {}, { httpClient: makeHttp("<rss><channel><item>") }), /unexpected|unclosed|invalid/i);
  assertNoRealIo("malformed RSS rejection");
  const validationCalls = [];
  const validation = async (link, title) => { validationCalls.push({ link, title }); return { accepted: true, title: `Validated: ${title}`, isoDate: "2024-02-04T10:00:00.000Z", image: "https://fixtures.invalid/validated.jpg", contentSnippet: "Validated synthetic snippet." }; };
  const generic = await extractWebsiteItems({ id: "generic", name: "Synthetic generic", rssUrl: "https://fixtures.invalid/listing", sourceType: "website", topic: "General" }, { httpClient: makeHttp(await fixture("generic-listing.html")), validateWebsiteArticleCandidate: validation });
  assert.equal(generic.length, 1); assert.deepEqual(validationCalls, [{ link: "https://fixtures.invalid/news/synthetic-retained", title: "Synthetic generic retained article" }], "generic title/link are parser output passed to validation"); assert.equal(generic[0].title, "Validated: Synthetic generic retained article", "title is intentionally validation-enriched"); assert.equal(generic[0].isoDate, "2024-02-04T10:00:00.000Z", "date is intentionally validation-enriched"); assert.equal(generic[0].image, "https://fixtures.invalid/validated.jpg"); assert.equal(generic[0].contentSnippet, "Validated synthetic snippet.");
  assertNoRealIo("generic website extraction");
  const ofs = await extractWebsiteItems({ id: "ofs", name: "Synthetic OFS", rssUrl: "https://ofs.ch/en/insights", sourceType: "website", topic: "General" }, { httpClient: makeHttp(await fixture("ofs-embedded.json.html")), validateWebsiteArticleCandidate: validation });
  assert.equal(ofs.length, 1); assert.deepEqual(validationCalls.at(-1), { link: "https://ofs.ch/en/synthetic-insight", title: "Synthetic banknote security printing insight" }, "OFS embedded fields are parser output passed to validation"); assert.equal(ofs[0].title, "Validated: Synthetic banknote security printing insight"); assert.equal(ofs[0].image, "https://fixtures.invalid/validated.jpg"); assert.equal(ofs[0].contentSnippet, "Validated synthetic snippet.");
  assertNoRealIo("OFS embedded JSON extraction");
  const callsBeforeNegativeCases = validationCalls.length;
  for (const body of [await fixture("ofs-empty-embedded.json.html"), await fixture("ofs-malformed-embedded.json.html"), "<html><body><nav><a href='/about'>About</a></nav></body></html>"]) {
    const empty = await extractWebsiteItems({ id: "empty", name: "Synthetic empty", rssUrl: "https://ofs.ch/en/insights", sourceType: "website", topic: "General" }, { httpClient: makeHttp(body), validateWebsiteArticleCandidate: validation });
    assert.deepEqual(empty, []); assert.equal(validationCalls.length, callsBeforeNegativeCases, "empty, malformed, and navigation-only listings must not validate candidates"); assertNoRealIo("negative website extraction");
  }
  assert.equal(fixtureHttpCalls, 8, "each parser path must use its injected fixture HTTP boundary");
  process.stdout.write("source parser contracts: PASS\\n");
} finally {
  axios.defaults.adapter = original.axiosAdapter; http.request = original.httpRequest; https.request = original.httpsRequest; net.connect = original.netConnect; globalThis.fetch = original.fetch;
}

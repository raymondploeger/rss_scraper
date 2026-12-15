import assert from "node:assert/strict";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import axios from "../backend/node_modules/axios/index.js";
import * as cheerio from "../backend/node_modules/cheerio/dist/esm/index.js";
import { readFile } from "node:fs/promises";
import { env } from "../backend/src/config/env.js";
import { extractWebsiteItems, fetchAndParseRss } from "../backend/src/services/rssService.js";
import { sanitizeFeedText } from "../backend/src/utils/text.js";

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
const ppgApiUrl = "https://news.ppg.com/feed/PressRelease.svc/GetPressReleaseList";
const ppgNewsroomUrl = "https://news.ppg.com/home/default.aspx";
const assertPpgRequest = (request) => {
  assert.equal(request.url, ppgApiUrl, "PPG keeps its public structured-data endpoint");
  assert.deepEqual({
    timeout: request.options.timeout,
    maxContentLength: request.options.maxContentLength,
    maxBodyLength: request.options.maxBodyLength,
    headers: request.options.headers,
    params: request.options.params,
  }, {
    timeout: env.requestTimeoutMs,
    maxContentLength: env.sourceResponseMaxBytes,
    maxBodyLength: env.sourceResponseMaxBytes,
    headers: { "User-Agent": "RSS Monitor Dashboard/2.0", Accept: "application/json" },
    params: { LanguageId: 1, pageSize: 100, pageNumber: 0, tagList: "", includeTags: true, year: -1, excludeSelection: 1, bodyType: 2, pressReleaseDateFilter: 3, categoryId: "1cb807d2-208f-4bc3-9133-6a9ad45ac3b0" },
  }, "PPG keeps exact API bounds, headers, and query parameters");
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
  const ppgFeed = { id: "ppg", name: "PPG TESLIN Newsroom", rssUrl: ppgNewsroomUrl, sourceType: "website", topic: "General" };
  const originalPpgAxiosGet = axios.get;
  try {
    const ppgRequests = [];
    axios.get = async (url, options) => {
      fixtureHttpCalls += 1;
      ppgRequests.push({ url, options });
      return { data: JSON.parse(await fixture("ppg-newsroom.json")) };
    };
    const ppgItems = await extractWebsiteItems(ppgFeed, { httpClient: makeHttp("unused") });
    assert.deepEqual(ppgItems, [
      { title: "TESLIN & credential security release", link: "https://news.ppg.com/home/teslin-credential-security.aspx", isoDate: "2025-03-04T05:06:07.000Z", image: "https://news.ppg.com/media/primary.jpg", contentSnippet: "TESLIN supports secure credential documents.", author: "", source: "PPG" },
      { title: "TESLIN credential thumbnail fallback", link: "https://news.ppg.com/home/teslin-thumbnail.aspx", isoDate: "2025-03-05T05:06:07.000Z", image: "https://news.ppg.com/media/thumbnail-only.jpg", contentSnippet: "TESLIN credential materials.", author: "", source: "PPG" },
      { title: "TESLIN credential path fallback", link: "https://news.ppg.com/home/teslin-path.aspx", isoDate: "2025-03-06T05:06:07.000Z", image: "https://news.ppg.com/media/path-only.jpg", contentSnippet: "TESLIN credential materials.", author: "", source: "PPG" },
      { title: "TESLIN credential without image", link: "https://news.ppg.com/home/teslin-no-image.aspx", isoDate: "2025-03-07T05:06:07.000Z", image: "", contentSnippet: "TESLIN credential materials.", author: "", source: "PPG" },
    ], "PPG normalizes synthetic TESLIN releases, filters paired invalid/duplicate/irrelevant entries, and preserves metadata");
    assert.equal(ppgRequests.length, 1, "PPG makes one shared-Axios request per invocation and ignores generic dependencies");
    assertPpgRequest(ppgRequests[0]);
    assertNoRealIo("PPG synthetic mapping and negatives");

    for (const body of [{ GetPressReleaseListResult: [] }, {}, { GetPressReleaseListResult: {} }]) {
      const wrapperRequests = [];
      axios.get = async (url, options) => {
        fixtureHttpCalls += 1;
        wrapperRequests.push({ url, options });
        return { data: body };
      };
      assert.deepEqual(await extractWebsiteItems(ppgFeed), [], "PPG missing, empty, and non-array wrappers produce no items");
      assert.equal(wrapperRequests.length, 1, "each PPG wrapper invocation makes one HTTP request");
      assertPpgRequest(wrapperRequests[0]);
      assertNoRealIo("PPG empty wrapper");
    }

    const ppgRejection = new Error("Synthetic PPG Axios rejection identity");
    const rejectionRequests = [];
    axios.get = async (url, options) => {
      fixtureHttpCalls += 1;
      rejectionRequests.push({ url, options });
      throw ppgRejection;
    };
    await assert.rejects(extractWebsiteItems(ppgFeed), (error) => error === ppgRejection, "PPG Axios rejection propagates unchanged");
    assert.equal(rejectionRequests.length, 1, "PPG rejection does not retry");
    assertPpgRequest(rejectionRequests[0]);
    assertNoRealIo("PPG Axios rejection propagation");
  } finally {
    axios.get = originalPpgAxiosGet;
  }
  const vttUrl = "https://www.vttresearch.com/en/news-stories/news-and-stories";
  const vttFeed = { id: "vtt", name: "VTT News and Stories", rssUrl: vttUrl, sourceType: "website", topic: "Shared Security Printing" };
  const vttListingRequests = [];
  const vttArticleUrl = "https://www.vttresearch.com/en/news-and-ideas/synthetic-undated-vtt";
  const originalVttAxiosGet = axios.get;
  try {
    axios.get = async (url, options) => {
      fixtureHttpCalls += 1;
      assert.equal(url, vttArticleUrl, "VTT missing listing date fetches its resolved article URL through shared Axios");
      assertWebsiteRequest({ url, options }, vttArticleUrl);
      return { data: await fixture("vtt-article.html"), request: { res: { responseUrl: vttArticleUrl } } };
    };
    const vttItems = await extractWebsiteItems(vttFeed, {
      httpClient: { get: async (url, options) => {
        fixtureHttpCalls += 1;
        vttListingRequests.push({ url, options });
        return { data: await fixture("vtt-listing.html"), request: { res: { responseUrl: vttUrl } } };
      } },
    });
    assert.deepEqual(vttItems, [
      { title: "Synthetic VTT dated article", link: "https://www.vttresearch.com/en/news-and-ideas/synthetic-dated-vtt", isoDate: "2025-04-05T06:07:08.000Z", contentSnippet: "Synthetic VTT dated excerpt.", author: "", source: "vttresearch.com" },
      { title: "Synthetic VTT fallback-date article", link: vttArticleUrl, isoDate: "2025-04-06T07:08:09.000Z", contentSnippet: "Synthetic VTT fallback excerpt.", author: "", source: "vttresearch.com" },
    ], "VTT retains selector-shaped listing candidates, resolves relative links, canonical-deduplicates before relevance, and keeps no image field");
    assert.equal(vttListingRequests.length, 1, "VTT listing performs one injected HTTP request");
    assertWebsiteRequest(vttListingRequests[0], vttUrl);
    assertNoRealIo("VTT listing and fallback article extraction");

    const emptyVttRequests = [];
    assert.deepEqual(await extractWebsiteItems(vttFeed, { httpClient: { get: async (url, options) => {
      fixtureHttpCalls += 1;
      emptyVttRequests.push({ url, options });
      return { data: "<html><body><nav><a href='/en/news-and-ideas/navigation'>Navigation only</a></nav></body></html>", request: { res: { responseUrl: vttUrl } } };
    } } }), [], "VTT legitimate empty listings return no items");
    assert.equal(emptyVttRequests.length, 1, "VTT empty listing performs one injected HTTP request");
    assertWebsiteRequest(emptyVttRequests[0], vttUrl);
    assertNoRealIo("VTT empty listing");
  } finally {
    axios.get = originalVttAxiosGet;
  }
  const kinegramUrl = "https://www.kinegram.com/events-insights/insights";
  const kinegramFeed = { id: "kinegram", name: "OVD Kinegram Insights", rssUrl: kinegramUrl, sourceType: "website", topic: "General" };
  const kinegramListingRequests = [];
  const kinegramPrimaryUrl = "https://www.kinegram.com/events-insights/details/synthetic-primary";
  const kinegramListingDateUrl = "https://www.kinegram.com/events-insights/details/synthetic-listing-date";
  const kinegramFetchDateUrl = "https://www.kinegram.com/events-insights/details/synthetic-fetch-date";
  const kinegramNearbyUrl = "https://www.kinegram.com/events-insights/details/synthetic-nearby-heading";
  const kinegramRejectedUrl = "https://www.kinegram.com/events-insights/details/synthetic-rejected";
  const kinegramFailureUrl = "https://www.kinegram.com/events-insights/details/synthetic-validation-failure";
  const kinegramArticle = await fixture("kinegram-article.html");
  const kinegramUndatedArticle = kinegramArticle.replace('<meta property="article:published_time" content="2025-05-01T02:03:04.000Z">', "");
  const kinegramFallbackArticle = kinegramUndatedArticle.replace("</head>", '<meta property="article:published_time" content="2025-07-03T04:05:06.000Z"></head>');
  const originalKinegramAxiosGet = axios.get;
  try {
    const kinegramArticleRequests = [];
    const perUrlCalls = new Map();
    axios.get = async (url, options) => {
      fixtureHttpCalls += 1;
      kinegramArticleRequests.push({ url, options });
      assertWebsiteRequest({ url, options }, url);
      perUrlCalls.set(url, (perUrlCalls.get(url) || 0) + 1);
      if (url === kinegramFailureUrl) throw new Error("Synthetic Kinegram validation fetch failure");
      if (url === kinegramRejectedUrl) return { data: "<html><head><title>Synthetic rejected article</title></head><body>no article signals</body></html>", request: { res: { responseUrl: url } } };
      if (url === kinegramListingDateUrl) return { data: kinegramUndatedArticle, request: { res: { responseUrl: url } } };
      if (url === kinegramFetchDateUrl) return { data: perUrlCalls.get(url) === 1 ? kinegramUndatedArticle : kinegramFallbackArticle, request: { res: { responseUrl: url } } };
      if ([kinegramPrimaryUrl, kinegramNearbyUrl].includes(url)) return { data: kinegramArticle, request: { res: { responseUrl: url } } };
      throw new Error(`Unexpected synthetic Kinegram URL: ${url}`);
    };
    const kinegramItems = await extractWebsiteItems(kinegramFeed, {
      httpClient: { get: async (url, options) => {
        fixtureHttpCalls += 1;
        kinegramListingRequests.push({ url, options });
        return { data: await fixture("kinegram-listing.html"), request: { res: { responseUrl: kinegramUrl } } };
      } },
      validateWebsiteArticleCandidate: async () => { throw new Error("Kinegram must ignore injected validator poison guard"); },
    });
    assert.deepEqual(kinegramItems, [
      { title: "Synthetic validated Kinegram article", link: kinegramPrimaryUrl, isoDate: "2025-05-01T02:03:04.000Z", image: "https://www.kinegram.com/assets/synthetic-meaningful.jpg", contentSnippet: "These deliberately synthetic article words provide a sufficiently substantial article body for the real validator to recognize article-shaped content without claiming anything about a live Kinegram publication or its availability.", author: "", source: "kinegram.com" },
      { title: "Synthetic validated Kinegram article", link: kinegramListingDateUrl, isoDate: "2025-06-02T03:04:05.000Z", image: "https://www.kinegram.com/assets/synthetic-meaningful.jpg", contentSnippet: "These deliberately synthetic article words provide a sufficiently substantial article body for the real validator to recognize article-shaped content without claiming anything about a live Kinegram publication or its availability.", author: "", source: "kinegram.com" },
      { title: "Synthetic validated Kinegram article", link: kinegramFetchDateUrl, isoDate: "2025-07-03T04:05:06.000Z", image: "https://www.kinegram.com/assets/synthetic-meaningful.jpg", contentSnippet: "These deliberately synthetic article words provide a sufficiently substantial article body for the real validator to recognize article-shaped content without claiming anything about a live Kinegram publication or its availability.", author: "", source: "kinegram.com" },
      { title: "Synthetic validated Kinegram article", link: kinegramNearbyUrl, isoDate: "2025-05-01T02:03:04.000Z", image: "https://www.kinegram.com/assets/synthetic-meaningful.jpg", contentSnippet: "These deliberately synthetic article words provide a sufficiently substantial article body for the real validator to recognize article-shaped content without claiming anything about a live Kinegram publication or its availability.", author: "", source: "kinegram.com" },
    ], "Kinegram uses its real dispatcher, candidate policy, shared heading/date helpers, and private article validator");
    assert.deepEqual(kinegramListingRequests.map(({ url }) => url), [kinegramUrl], "Kinegram keeps its exact listing URL");
    assertWebsiteRequest(kinegramListingRequests[0], kinegramUrl);
    assert.deepEqual(kinegramArticleRequests.map(({ url }) => url), [
      kinegramPrimaryUrl, kinegramListingDateUrl, kinegramListingDateUrl, kinegramFetchDateUrl, kinegramFetchDateUrl, kinegramNearbyUrl, kinegramRejectedUrl,
      ...Array(env.scrapeRetryAttempts + 1).fill(kinegramFailureUrl),
    ], "Kinegram makes the independently expected validation and date-fallback requests");
    assertNoRealIo("Kinegram listing, validation, and date fallbacks");
    const kinegramEmptyRequests = [];
    assert.deepEqual(await extractWebsiteItems(kinegramFeed, { httpClient: { get: async (url, options) => {
      fixtureHttpCalls += 1;
      kinegramEmptyRequests.push({ url, options });
      return { data: "<html><body><nav><a href='/events-insights/overview'>Navigation only</a></nav></body></html>", request: { res: { responseUrl: kinegramUrl } } };
    } } }), [], "Kinegram legitimate empty listings return no items");
    assert.equal(kinegramEmptyRequests.length, 1, "Kinegram empty listing makes one injected HTTP request");
    assertWebsiteRequest(kinegramEmptyRequests[0], kinegramUrl);
    assertNoRealIo("Kinegram empty listing");
  } finally {
    axios.get = originalKinegramAxiosGet;
  }
  const polyvantisUrl = "https://www.polyvantis.com/en/press";
  const polyvantisFeed = { id: "polyvantis", name: "POLYVANTIS Press", rssUrl: polyvantisUrl, sourceType: "website", topic: "General" };
  const polyvantisPrimaryUrl = "https://www.polyvantis.com/en/press/synthetic-primary";
  const polyvantisChildHeadingUrl = "https://www.polyvantis.com/en/press/synthetic-child-heading";
  const polyvantisContainerUrl = "https://www.polyvantis.com/en/press/synthetic-container";
  const polyvantisAnchorUrl = "https://www.polyvantis.com/en/press/synthetic-anchor";
  const polyvantisMissingDateUrl = "https://www.polyvantis.com/en/press/synthetic-missing-date";
  const polyvantisWrongSourceUrl = "https://www.polyvantis.com/en/press/synthetic-wrong-source";
  const polyvantisCopyUrl = "https://www.polyvantis.com/en/press/synthetic-copy";
  const polyvantisFailureUrl = "https://www.polyvantis.com/en/press/synthetic-failure";
  const polyvantisArticle = await fixture("polyvantis-article.html");
  const polyvantisListingRequests = [];
  const originalPolyvantisAxiosGet = axios.get;
  try {
    const polyvantisArticleRequests = [];
    const polyvantisPerUrlCalls = new Map();
    axios.get = async (url, options) => {
      fixtureHttpCalls += 1;
      polyvantisArticleRequests.push({ url, options });
      assertWebsiteRequest({ url, options }, url);
      polyvantisPerUrlCalls.set(url, (polyvantisPerUrlCalls.get(url) || 0) + 1);
      if (url === polyvantisFailureUrl) throw new Error("Synthetic Polyvantis article fetch failure");
      if (url === polyvantisContainerUrl || url === polyvantisAnchorUrl) return { data: "", request: { res: { responseUrl: url } } };
      if (url === polyvantisWrongSourceUrl) return { data: polyvantisArticle.replace('/en/press/synthetic-primary-resolved', 'https://fixtures.invalid/en/not-press/not-polyvantis'), request: { res: { responseUrl: url } } };
      if (url === polyvantisCopyUrl) return { data: polyvantisArticle.replace('/en/press/synthetic-primary-resolved', '/en/press/synthetic-copy-copy'), request: { res: { responseUrl: url } } };
      if (url === polyvantisMissingDateUrl || url === "https://www.polyvantis.com/en/press/synthetic-missing-date-redirected") {
        const undated = polyvantisArticle.replace('<link rel="canonical" href="/en/press/synthetic-primary-resolved">', '').replace('<meta property="article:published_time" content="2025-01-12T03:04:05.000Z">', '');
        return { data: url === polyvantisMissingDateUrl ? undated : undated.replace('</head>', '<meta property="article:published_time" content="2025-04-13T04:05:06.000Z"></head>'), request: { res: { responseUrl: "https://www.polyvantis.com/en/press/synthetic-missing-date-redirected" } } };
      }
      if (url === polyvantisChildHeadingUrl) {
        return { data: polyvantisArticle.replace('<link rel="canonical" href="/en/press/synthetic-primary-resolved">', '').replace('<h1>Synthetic Polyvantis resolved heading</h1>', '').replace('Synthetic Polyvantis document title', 'Synthetic Polyvantis document title fallback').replace('</head>', '<meta property="og:title" content="Synthetic Polyvantis OG title"></head>'), request: { res: { responseUrl: "https://www.polyvantis.com/en/press/synthetic-child-heading-redirected" } } };
      }
      if (url === polyvantisPrimaryUrl) return { data: polyvantisArticle, request: { res: { responseUrl: polyvantisPrimaryUrl } } };
      throw new Error(`Unexpected synthetic Polyvantis URL: ${url}`);
    };
    const polyvantisItems = await extractWebsiteItems(polyvantisFeed, {
      httpClient: { get: async (url, options) => {
        fixtureHttpCalls += 1;
        polyvantisListingRequests.push({ url, options });
        return { data: await fixture("polyvantis-listing.html"), request: { res: { responseUrl: polyvantisUrl } } };
      } },
      validateWebsiteArticleCandidate: async () => { throw new Error("Polyvantis must ignore generic validator injection"); },
    });
    assert.deepEqual(polyvantisItems, [
      { title: "Synthetic Polyvantis resolved heading", link: "https://www.polyvantis.com/en/press/synthetic-primary-resolved", isoDate: "2025-01-12T03:04:05.000Z", contentSnippet: "These deliberately synthetic Polyvantis article words provide a sufficiently substantial body for the offline extractor contract without asserting anything about a live publication, availability, or production source content.", author: "", source: "polyvantis.com" },
      { title: "Synthetic Polyvantis OG title", link: "https://www.polyvantis.com/en/press/synthetic-child-heading-redirected", isoDate: "2025-01-12T03:04:05.000Z", contentSnippet: "These deliberately synthetic Polyvantis article words provide a sufficiently substantial body for the offline extractor contract without asserting anything about a live publication, availability, or production source content.", author: "", source: "polyvantis.com" },
      { title: "Synthetic Polyvantis container heading", link: polyvantisContainerUrl, isoDate: "2025-03-11T00:00:00.000Z", contentSnippet: "More 11. March 2025", author: "", source: "polyvantis.com" },
      { title: "Synthetic Polyvantis anchor title", link: polyvantisAnchorUrl, isoDate: "2025-03-12T00:00:00.000Z", contentSnippet: "12 March 2025", author: "", source: "polyvantis.com" },
      { title: "Synthetic Polyvantis resolved heading", link: "https://www.polyvantis.com/en/press/synthetic-missing-date-redirected", isoDate: "2025-04-13T04:05:06.000Z", contentSnippet: "These deliberately synthetic Polyvantis article words provide a sufficiently substantial body for the offline extractor contract without asserting anything about a live publication, availability, or production source content.", author: "", source: "polyvantis.com" },
    ], "Polyvantis uses its real dispatcher, listing selector shapes, shared fetcher, source policy, canonical resolution, and date fallback");
    assert.deepEqual(polyvantisListingRequests.map(({ url }) => url), [polyvantisUrl], "Polyvantis keeps its exact listing URL");
    assertWebsiteRequest(polyvantisListingRequests[0], polyvantisUrl);
    assert.deepEqual(polyvantisArticleRequests.map(({ url }) => url), [
      polyvantisPrimaryUrl, polyvantisChildHeadingUrl, polyvantisContainerUrl, polyvantisAnchorUrl, polyvantisMissingDateUrl, "https://www.polyvantis.com/en/press/synthetic-missing-date-redirected",
      polyvantisWrongSourceUrl, polyvantisCopyUrl, ...Array(env.scrapeRetryAttempts + 1).fill(polyvantisFailureUrl),
    ], "Polyvantis makes the independently expected article, canonical-rejection, date-fallback, and retry requests");
    assertNoRealIo("Polyvantis listing, article resolution, and date fallback");
    const emptyPolyvantisRequests = [];
    assert.deepEqual(await extractWebsiteItems(polyvantisFeed, { httpClient: { get: async (url, options) => {
      fixtureHttpCalls += 1;
      emptyPolyvantisRequests.push({ url, options });
      return { data: "<html><body><main><nav><a href='/en/press'>Navigation only</a></nav></main></body></html>", request: { res: { responseUrl: polyvantisUrl } } };
    } } }), [], "Polyvantis legitimate empty listings return no items");
    assert.equal(emptyPolyvantisRequests.length, 1, "Polyvantis empty listing performs one injected HTTP request");
    assertWebsiteRequest(emptyPolyvantisRequests[0], polyvantisUrl);
    assertNoRealIo("Polyvantis empty listing");
  } finally {
    axios.get = originalPolyvantisAxiosGet;
  }
  const landqartUrl = "https://www.landqart.com/en/stories/news";
  const landqartFeed = { id: "landqart", name: "Landqart News", rssUrl: landqartUrl, sourceType: "website", topic: "General" };
  const originalLandqartAxiosGet = axios.get;
  try {
    const landqartRequests = [];
    axios.get = async (url, options) => {
      fixtureHttpCalls += 1;
      landqartRequests.push({ url, options });
      return { data: await fixture("landqart-listing.html"), request: { res: { responseUrl: landqartUrl } } };
    };
    const landqartItems = await extractWebsiteItems(landqartFeed, {
      validateWebsiteArticleCandidate: async () => { throw new Error("Landqart must ignore generic validator injection"); },
    });
    assert.deepEqual(landqartItems, [
      { title: "Synthetic Landqart nearby heading", link: "https://www.landqart.com/en/stories/news/synthetic-heading", isoDate: "2025-08-01T02:03:04.000Z", contentSnippet: "Synthetic Landqart heading excerpt.", author: "", source: "landqart.com" },
      { title: "Synthetic Landqart generic heading", link: "https://www.landqart.com/en/stories/news/synthetic-generic", isoDate: "2025-08-02T00:00:00.000Z", contentSnippet: "Synthetic Landqart generic action excerpt.", author: "", source: "landqart.com" },
      { title: "Synthetic Landqart anchor fallback", link: "https://www.landqart.com/en/stories/news/synthetic-anchor", isoDate: "2025-08-03T00:00:00.000Z", contentSnippet: "Synthetic Landqart anchor fallback excerpt.", author: "", source: "landqart.com" },
      { title: "Synthetic Landqart undated heading", link: "https://www.landqart.com/en/stories/news/synthetic-undated", isoDate: "", contentSnippet: "Synthetic Landqart undated excerpt.", author: "", source: "landqart.com" },
    ], "Landqart uses its real dispatcher, shared heading/date helpers, source policy, relevance bypass, and canonical deduplication without article fetches");
    assert.deepEqual(landqartRequests.map(({ url }) => url), [landqartUrl], "Landqart makes exactly one listing request and no article fetches");
    assertWebsiteRequest(landqartRequests[0], landqartUrl);
    assertNoRealIo("Landqart listing extraction");
    const emptyLandqartRequests = [];
    assert.deepEqual(await extractWebsiteItems(landqartFeed, { httpClient: { get: async (url, options) => {
      fixtureHttpCalls += 1;
      emptyLandqartRequests.push({ url, options });
      return { data: "<html><body><main><nav><a href='/en/stories/news'>Navigation only</a></nav></main></body></html>", request: { res: { responseUrl: landqartUrl } } };
    } } }), [], "Landqart legitimate empty listings return no items");
    assert.equal(emptyLandqartRequests.length, 1, "Landqart empty listing performs one injected HTTP request");
    assertWebsiteRequest(emptyLandqartRequests[0], landqartUrl);
    assertNoRealIo("Landqart empty listing");
  } finally {
    axios.get = originalLandqartAxiosGet;
  }
  const linxensUrl = "https://www.linxens.com/en/news-events";
  const linxensAjaxUrl = "https://www.linxens.com/en/ajax/news-events";
  const linxensFeed = { id: "linxens", name: "Linxens News & Events", rssUrl: linxensUrl, sourceType: "website", topic: "General" };
  const linxensPage1 = await fixture("linxens-page-1.html");
  const linxensPage2 = await fixture("linxens-page-2.html");
  const linxensArticle = await fixture("linxens-article.html");
  const originalLinxensAxiosGet = axios.get;
  try {
    const linxensListingRequests = [];
    const linxensAjaxRequests = [];
    axios.get = async (url, options) => {
      fixtureHttpCalls += 1;
      linxensAjaxRequests.push({ url, options });
      assertWebsiteRequest({ url, options }, url);
      if (url === `${linxensAjaxUrl}?page=1`) return { data: linxensPage1, request: { res: { responseUrl: url } } };
      if (url === `${linxensAjaxUrl}?page=2`) return { data: linxensPage2, request: { res: { responseUrl: url } } };
      if (url === "https://www.linxens.com/en/news-events/synthetic-linxens-fallback") return { data: linxensArticle, request: { res: { responseUrl: url } } };
      throw new Error(`Unexpected synthetic Linxens URL: ${url}`);
    };
    const linxensItems = await extractWebsiteItems(linxensFeed, {
      httpClient: { get: async (url, options) => {
        fixtureHttpCalls += 1;
        linxensListingRequests.push({ url, options });
        return { data: "<html><body>Ignored synthetic listing HTML.</body></html>", request: { res: { responseUrl: url } } };
      } },
      validateWebsiteArticleCandidate: async () => { throw new Error("Linxens must ignore generic validator injection"); },
    });
    assert.deepEqual(linxensItems, [
      { title: "Synthetic Linxens primary title", link: "https://www.linxens.com/en/news-events/synthetic-linxens-primary?utm_source=listing", isoDate: "2025-08-01T00:00:00.000Z", contentSnippet: "Synthetic Linxens primary excerpt.", image: "https://www.linxens.com/media/synthetic-linxens-primary.jpg", author: "", source: "linxens.com" },
      { title: "Synthetic Linxens fallback title", link: "https://www.linxens.com/en/news-events/synthetic-linxens-fallback", isoDate: "2025-08-03T04:05:06.000Z", contentSnippet: "Synthetic Linxens fallback excerpt.", image: "https://www.linxens.com/en/news-events/images/synthetic-linxens-fallback.jpg", author: "", source: "linxens.com" },
    ], "Linxens uses its real dispatcher, AJAX listing route, canonical deduplication, listing date, article-date fallback, and image resolution");
    assert.deepEqual(linxensListingRequests.map(({ url }) => url), [linxensUrl], "Linxens always fetches the public listing before its AJAX discovery route");
    assertWebsiteRequest(linxensListingRequests[0], linxensUrl);
    assert.deepEqual(linxensAjaxRequests.map(({ url }) => url), [
      `${linxensAjaxUrl}?page=1`, `${linxensAjaxUrl}?page=2`, "https://www.linxens.com/en/news-events/synthetic-linxens-fallback",
    ], "Linxens collects every advertised discovery page before its missing-date article fallback");
    assertNoRealIo("Linxens multipage listing and date fallback");

    const duplicateOnlyRequests = [];
    axios.get = async (url, options) => {
      fixtureHttpCalls += 1;
      duplicateOnlyRequests.push({ url, options });
      assertWebsiteRequest({ url, options }, url);
      if (url === `${linxensAjaxUrl}?page=1`) return { data: linxensPage1, request: { res: { responseUrl: url } } };
      if (url === `${linxensAjaxUrl}?page=2`) return { data: linxensPage2.replace(/<article class="my-3">[\s\S]*?<\/article>/, "").replace('data-page="2">2</a>', 'data-page="3">3</a>'), request: { res: { responseUrl: url } } };
      throw new Error(`Unexpected duplicate-only Linxens URL: ${url}`);
    };
    assert.deepEqual(await extractWebsiteItems(linxensFeed, { httpClient: makeHttp("<html>ignored</html>"), validateWebsiteArticleCandidate: async () => { throw new Error("Linxens must ignore generic validator injection"); } }), [
      { title: "Synthetic Linxens primary title", link: "https://www.linxens.com/en/news-events/synthetic-linxens-primary?utm_source=listing", isoDate: "2025-08-01T00:00:00.000Z", contentSnippet: "Synthetic Linxens primary excerpt.", image: "https://www.linxens.com/media/synthetic-linxens-primary.jpg", author: "", source: "linxens.com" },
    ], "Linxens stops a later advertised page when it adds no acceptable discovery candidate");
    assert.deepEqual(duplicateOnlyRequests.map(({ url }) => url), [`${linxensAjaxUrl}?page=1`, `${linxensAjaxUrl}?page=2`], "Linxens does not fetch a higher advertised page after duplicate-only discovery");
    assertNoRealIo("Linxens duplicate-only later page");

    const emptyFirstRequests = [];
    axios.get = async (url, options) => { fixtureHttpCalls += 1; emptyFirstRequests.push({ url, options }); assertWebsiteRequest({ url, options }, url); return { data: "<html><body>No cards.</body></html>", request: { res: { responseUrl: url } } }; };
    assert.deepEqual(await extractWebsiteItems(linxensFeed, { httpClient: makeHttp("<html>ignored</html>") }), [], "Linxens empty first AJAX page without pagination returns no items");
    assert.deepEqual(emptyFirstRequests.map(({ url }) => url), [`${linxensAjaxUrl}?page=1`], "Linxens empty first AJAX page makes one AJAX request");
    assertNoRealIo("Linxens empty first page without pagination");

    const emptyFirstPaginationRequests = [];
    axios.get = async (url, options) => {
      fixtureHttpCalls += 1;
      emptyFirstPaginationRequests.push({ url, options });
      assertWebsiteRequest({ url, options }, url);
      if (url === `${linxensAjaxUrl}?page=1`) return { data: "<html><body><a data-page=\"2\">2</a></body></html>", request: { res: { responseUrl: url } } };
      if (url === `${linxensAjaxUrl}?page=2`) return { data: linxensPage1.replace('synthetic-linxens-primary?utm_source=listing', 'synthetic-linxens-second-page').replace('<a data-page="1">1</a><a data-page="2">2</a>', ''), request: { res: { responseUrl: url } } };
      throw new Error(`Unexpected empty-first paginated Linxens URL: ${url}`);
    };
    const emptyFirstPaginationItems = await extractWebsiteItems(linxensFeed, { httpClient: makeHttp("<html>ignored</html>") });
    assert.equal(emptyFirstPaginationItems.length, 1, "Linxens continues after an empty first AJAX page when pagination advertises another page");
    assert.deepEqual(emptyFirstPaginationRequests.map(({ url }) => url), [`${linxensAjaxUrl}?page=1`, `${linxensAjaxUrl}?page=2`], "Linxens empty first paginated discovery fetches the advertised next page");
    assertNoRealIo("Linxens empty first page with pagination");

    const linxensRetryErrors = [];
    const linxensRetryRequests = [];
    axios.get = async (url, options) => { fixtureHttpCalls += 1; linxensRetryRequests.push({ url, options }); assertWebsiteRequest({ url, options }, url); const error = new Error(`Synthetic Linxens AJAX failure ${linxensRetryErrors.length + 1}`); linxensRetryErrors.push(error); throw error; };
    await assert.rejects(extractWebsiteItems(linxensFeed, { httpClient: makeHttp("<html>ignored</html>") }), (error) => error === linxensRetryErrors.at(-1), "Linxens AJAX retry exhaustion propagates the exact final shared-fetch error");
    assert.deepEqual(linxensRetryRequests.map(({ url }) => url), Array(env.scrapeRetryAttempts + 1).fill(`${linxensAjaxUrl}?page=1`), "Linxens AJAX retry exhaustion makes no article calls");
    assertNoRealIo("Linxens AJAX retry exhaustion");
  } finally {
    axios.get = originalLinxensAxiosGet;
  }
  const koenigUrl = "https://www.koenig-bauer.com/en/newsroom/press-releases";
  const koenigFeed = { id: "koenig-bauer", name: "Koenig & Bauer Newsroom", rssUrl: koenigUrl, sourceType: "website", topic: "General" };
  const koenigListing = await fixture("koenig-bauer-listing.html");
  const koenigArchive = await fixture("koenig-bauer-archive.html");
  const koenigArticle = await fixture("koenig-bauer-article.html");
  const koenigPrimaryUrl = "https://www.koenig-bauer.com/en/newsroom/press-releases/article/synthetic-primary?utm_source=listing";
  const koenigFallbackUrl = "https://www.koenig-bauer.com/en/newsroom/press-releases/article/synthetic-fallback";
  const originalKoenigAxiosGet = axios.get;
  try {
    const koenigRequests = [];
    axios.get = async (url, options) => {
      fixtureHttpCalls += 1; koenigRequests.push({ url, options }); assertWebsiteRequest({ url, options }, url);
      if (url === `${koenigUrl}/page-2`) return { data: koenigArchive, request: { res: { responseUrl: `${koenigUrl}/page-2` } } };
      if (url === `${koenigUrl}/page-3`) return { data: koenigArchive.replace("synthetic-fallback", "synthetic-primary?utm_campaign=duplicate"), request: { res: { responseUrl: `${koenigUrl}/page-3` } } };
      if (url === koenigPrimaryUrl) return { data: koenigArticle, request: { res: { responseUrl: url } } };
      if (url === koenigFallbackUrl) return { data: koenigArticle.replace(/<meta property="og:title"[\s\S]*?<\/head>/, "</head>").replace(/<img[^>]*>/, "").replace(/<p>[\s\S]*?<\/p>/, "<p>Short synthetic validation body.</p>"), request: { res: { responseUrl: url } } };
      throw new Error(`Unexpected synthetic Koenig URL: ${url}`);
    };
    const koenigListingRequests = [];
    const koenigItems = await extractWebsiteItems(koenigFeed, { httpClient: { get: async (url, options) => {
      fixtureHttpCalls += 1; koenigListingRequests.push({ url, options }); assertWebsiteRequest({ url, options }, koenigUrl);
      return { data: koenigListing, request: { res: { responseUrl: koenigUrl } } };
    } }, validateWebsiteArticleCandidate: async () => { throw new Error("Koenig Bauer must ignore generic validator injection"); } });
    assert.deepEqual(koenigItems, [
      { title: "Synthetic Koenig validated article title", link: koenigPrimaryUrl, isoDate: "2025-05-03T04:05:06.000Z", image: "https://www.koenig-bauer.com/media/synthetic-koenig-article.jpg", contentSnippet: "These deliberately synthetic Koenig Bauer article words provide a sufficiently substantial body for the offline contract. They describe no live release, availability, publication, customer, product, service, or current newsroom content and exist solely to exercise the real article validator.", author: "", source: "koenig-bauer.com" },
      { title: "Synthetic Koenig listing fallback", link: koenigFallbackUrl, isoDate: "2025-05-02T00:00:00.000Z", image: "https://www.koenig-bauer.com/media/synthetic-koenig-listing-fallback.jpg", contentSnippet: "Synthetic Koenig fallback listing excerpt deliberately exceeds the short validated article text while remaining a clearly labelled offline selector-shape example.", author: "", source: "koenig-bauer.com" },
    ], "Koenig Bauer uses its real dispatcher, private validator, canonical discovery dedupe, relative response URL, and validated/listing metadata fallbacks");
    assert.deepEqual(koenigListingRequests.map(({ url }) => url), [koenigUrl], "Koenig Bauer first fetches its real public listing URL");
    assert.deepEqual(koenigRequests.map(({ url }) => url), [`${koenigUrl}/page-2`, `${koenigUrl}/page-3`, koenigPrimaryUrl, koenigFallbackUrl], "Koenig Bauer collects archives before validation and stops after a duplicate-only archive page");
    assertNoRealIo("Koenig Bauer multipage discovery and metadata fallback");

    const koenigFailureRequests = [];
    axios.get = async (url, options) => { fixtureHttpCalls += 1; koenigFailureRequests.push({ url, options }); assertWebsiteRequest({ url, options }, url); if (url === koenigPrimaryUrl) return { data: koenigArticle, request: { res: { responseUrl: url } } }; throw new Error("Synthetic Koenig archive failure"); };
    assert.equal((await extractWebsiteItems(koenigFeed, { httpClient: { get: async (url, options) => { fixtureHttpCalls += 1; assertWebsiteRequest({ url, options }, koenigUrl); return { data: koenigListing, request: { res: { responseUrl: koenigUrl } } }; } } })).length, 1, "Koenig Bauer preserves initial candidates when archive fetching exhausts shared retries");
    assert.deepEqual(koenigFailureRequests.map(({ url }) => url), [...Array(env.scrapeRetryAttempts + 1).fill(`${koenigUrl}/page-2`), koenigPrimaryUrl], "Koenig Bauer breaks after the archive retry limit without propagating it");
    assertNoRealIo("Koenig Bauer archive failure");

    const rejectedUrl = "https://www.koenig-bauer.com/en/newsroom/press-releases/article/synthetic-rejected";
    const koenigRejectedListing = koenigListing.replace("</section>", `<article class="news-item"><a class="stretched-link" href="${rejectedUrl}" title="Synthetic rejected">Synthetic rejected</a><p>Rejected synthetic listing excerpt.</p><time datetime="2025-05-04">4 May 2025</time></article></section>`);
    const koenigValidationRequests = [];
    axios.get = async (url, options) => { fixtureHttpCalls += 1; koenigValidationRequests.push({ url, options }); assertWebsiteRequest({ url, options }, url); if (url === `${koenigUrl}/page-2`) return { data: "<html></html>", request: { res: { responseUrl: url } } }; if (url === koenigPrimaryUrl) return { data: koenigArticle, request: { res: { responseUrl: url } } }; if (url === rejectedUrl) throw new Error("Synthetic individual validation failure"); throw new Error(`Unexpected synthetic Koenig validation URL: ${url}`); };
    assert.equal((await extractWebsiteItems(koenigFeed, { httpClient: { get: async (url, options) => { fixtureHttpCalls += 1; assertWebsiteRequest({ url, options }, koenigUrl); return { data: koenigRejectedListing, request: { res: { responseUrl: koenigUrl } } }; } } })).length, 1, "Koenig Bauer skips an individually rejected validation without losing a valid candidate");
    assert.deepEqual(koenigValidationRequests.map(({ url }) => url), [`${koenigUrl}/page-2`, koenigPrimaryUrl, ...Array(env.scrapeRetryAttempts + 1).fill(rejectedUrl)], "Koenig Bauer retries an individual failed validation through the shared fetcher");
    assertNoRealIo("Koenig Bauer individual validation failure");

    const cappedCards = Array.from({ length: 30 }, (_, index) => `<article class="news-item"><a class="stretched-link" href="/en/newsroom/press-releases/article/synthetic-cap-${index}" title="Synthetic cap ${index}">Synthetic cap ${index}</a><p>Cap excerpt ${index}</p><time datetime="2025-06-${String(index % 28 + 1).padStart(2, "0")}">date</time></article>`).join("");
    const koenigCapRequests = [];
    axios.get = async (url, options) => { fixtureHttpCalls += 1; koenigCapRequests.push({ url, options }); assertWebsiteRequest({ url, options }, url); if (url.includes("synthetic-cap-")) return { data: koenigArticle, request: { res: { responseUrl: url } } }; throw new Error(`Unexpected synthetic Koenig cap URL: ${url}`); };
    assert.equal((await extractWebsiteItems(koenigFeed, { httpClient: { get: async (url, options) => { fixtureHttpCalls += 1; assertWebsiteRequest({ url, options }, koenigUrl); return { data: `<html><body>${cappedCards}</body></html>`, request: { res: { responseUrl: koenigUrl } } }; } } })).length, 28, "Koenig Bauer caps discovery before filtering and validation");
    assert.equal(koenigCapRequests.length, 28, "Koenig Bauer has no archive HTTP and validates only the first 28 capped candidates"); assertNoRealIo("Koenig Bauer candidate cap");

    const koenigArchiveCapRequests = [];
    axios.get = async (url, options) => { fixtureHttpCalls += 1; koenigArchiveCapRequests.push({ url, options }); assertWebsiteRequest({ url, options }, url); if (/\/page-[2-4]$/.test(url)) return { data: koenigArchive.replace("synthetic-fallback", `synthetic-page-${url.at(-1)}`), request: { res: { responseUrl: url } } }; if (url.includes("/article/")) return { data: koenigArticle, request: { res: { responseUrl: url } } }; throw new Error(`Unexpected synthetic Koenig archive-cap URL: ${url}`); };
    assert.equal((await extractWebsiteItems(koenigFeed, { httpClient: { get: async (url, options) => { fixtureHttpCalls += 1; assertWebsiteRequest({ url, options }, koenigUrl); return { data: koenigListing, request: { res: { responseUrl: koenigUrl } } }; } } })).length, 4, "Koenig Bauer scans archive pages through its fixed page-four bound");
    assert.deepEqual(koenigArchiveCapRequests.map(({ url }) => url), [`${koenigUrl}/page-2`, `${koenigUrl}/page-3`, `${koenigUrl}/page-4`, koenigPrimaryUrl, "https://www.koenig-bauer.com/en/newsroom/press-releases/article/synthetic-page-2", "https://www.koenig-bauer.com/en/newsroom/press-releases/article/synthetic-page-3", "https://www.koenig-bauer.com/en/newsroom/press-releases/article/synthetic-page-4"], "Koenig Bauer uses all three bounded archives before any validation"); assertNoRealIo("Koenig Bauer archive page cap");

    const koenigEmptyInitialRequests = [];
    axios.get = async (url, options) => { fixtureHttpCalls += 1; koenigEmptyInitialRequests.push({ url, options }); assertWebsiteRequest({ url, options }, url); if (url === `${koenigUrl}/page-2`) return { data: koenigArchive, request: { res: { responseUrl: url } } }; if (url === `${koenigUrl}/page-3`) return { data: "<html></html>", request: { res: { responseUrl: url } } }; if (url === koenigFallbackUrl) return { data: koenigArticle.replace(/<meta property="og:title"[\s\S]*?<\/head>/, "</head>").replace(/<img[^>]*>/, "").replace(/<p>[\s\S]*?<\/p>/, "<p>Short synthetic validation body.</p>"), request: { res: { responseUrl: url } } }; throw new Error(`Unexpected synthetic Koenig empty-initial URL: ${url}`); };
    assert.equal((await extractWebsiteItems(koenigFeed, { httpClient: { get: async (url, options) => { fixtureHttpCalls += 1; assertWebsiteRequest({ url, options }, koenigUrl); return { data: "<html></html>", request: { res: { responseUrl: koenigUrl } } }; } } })).length, 1, "Koenig Bauer attempts archives after an empty initial listing and can retain archive discovery");
    assert.deepEqual(koenigEmptyInitialRequests.map(({ url }) => url), [`${koenigUrl}/page-2`, `${koenigUrl}/page-3`, koenigFallbackUrl], "Koenig Bauer only stops archive discovery after a zero-new-candidate later page"); assertNoRealIo("Koenig Bauer empty initial listing");
  } finally {
    axios.get = originalKoenigAxiosGet;
  }
  const atlanticUrl = "https://www.atlanticzeiser.com/en/news";
  const atlanticFeed = { id: "atlantic-zeiser", name: "Atlantic Zeiser News", rssUrl: atlanticUrl, sourceType: "website", topic: "General" };
  const atlanticListing = await fixture("atlantic-zeiser-listing.html");
  const atlanticArchive = await fixture("atlantic-zeiser-archive.html");
  const atlanticDuplicateUntitled = await fixture("atlantic-zeiser-duplicate-untitled.html");
  const atlanticArticle = await fixture("atlantic-zeiser-article.html");
  const atlanticRejected = await fixture("atlantic-zeiser-rejected.html");
  let atlanticFixtureHttpCalls = 0;
  const recordAtlanticCall = () => { fixtureHttpCalls += 1; atlanticFixtureHttpCalls += 1; };
  const atlanticPrimaryUrl = "https://www.atlanticzeiser.com/en/news/synthetic-primary?utm_source=listing";
  const atlanticRejectedUrl = "https://www.atlanticzeiser.com/en/news/synthetic-rejected";
  const atlanticFailedUrl = "https://www.atlanticzeiser.com/en/news/synthetic-failed";
  const originalAtlanticAxiosGet = axios.get;
  try {
    const atlanticSharedRequests = [];
    axios.get = async (url, options) => {
      recordAtlanticCall(); atlanticSharedRequests.push({ url, options }); assertWebsiteRequest({ url, options }, url);
      if (url === `${atlanticUrl}?page=1`) return { data: atlanticDuplicateUntitled, request: { res: { responseUrl: `${atlanticUrl}?page=1` } } };
      if (url === atlanticPrimaryUrl) return { data: atlanticArticle, request: { res: { responseUrl: url } } };
      if (url === atlanticRejectedUrl) return { data: atlanticRejected, request: { res: { responseUrl: url } } };
      if (url === atlanticFailedUrl) throw new Error("Synthetic Atlantic validation failure");
      throw new Error(`Unexpected synthetic Atlantic URL: ${url}`);
    };
    const atlanticInitialRequests = [];
    const atlanticItems = await extractWebsiteItems(atlanticFeed, {
      httpClient: { get: async (url, options) => { recordAtlanticCall(); atlanticInitialRequests.push({ url, options }); assertWebsiteRequest({ url, options }, atlanticUrl); return { data: atlanticListing, request: { res: { responseUrl: atlanticUrl } } }; } },
      validateWebsiteArticleCandidate: async () => { throw new Error("Atlantic Zeiser must ignore generic validator injection"); },
    });
    assert.deepEqual(atlanticItems, [{
      title: "Synthetic Atlantic listing title wins", link: atlanticPrimaryUrl, isoDate: "2025-08-09T10:11:12.000Z",
      image: "https://www.atlanticzeiser.com/media/listing-small.jpg",
      contentSnippet: "These deliberately synthetic Atlantic Zeiser article words provide a sufficiently substantial body for the offline characterization contract. They describe no live release, availability, publication, customer, product, service, or current newsroom content and exist solely to exercise the private article validator and its metadata priorities.", author: "", source: "atlanticzeiser.com",
    }], "Atlantic Zeiser uses title selection and canonical deduplication before its private validator, skips rejected/failed articles, and prioritizes validated date/snippet but listing image");
    assert.deepEqual(atlanticInitialRequests.map(({ url }) => url), [atlanticUrl], "Atlantic Zeiser injected initial listing uses the dispatcher HTTP client exactly once");
    assert.deepEqual(atlanticSharedRequests.map(({ url }) => url), [`${atlanticUrl}?page=1`, atlanticPrimaryUrl, atlanticRejectedUrl, ...Array(env.scrapeRetryAttempts + 1).fill(atlanticFailedUrl)], "Atlantic Zeiser archives and validation use the original shared client, stop on duplicate/untitled discovery, and retry failed articles");
    assertNoRealIo("Atlantic Zeiser injected listing, private validation, dedupe, and failures");

    const emptyInitialRequests = [];
    const emptyArchiveRequests = [];
    axios.get = async (url, options) => {
      recordAtlanticCall(); emptyArchiveRequests.push({ url, options }); assertWebsiteRequest({ url, options }, url);
      if (url === `${atlanticUrl}?page=1`) return { data: atlanticArchive, request: { res: { responseUrl: "https://fixtures.invalid/redirected/archive/section/" } } };
      if (url === "https://fixtures.invalid/en/news/synthetic-response-relative") return { data: atlanticArticle.replace('2025-08-09T10:11:12Z', ''), request: { res: { responseUrl: url } } };
      if (url === `${atlanticUrl}?page=2`) return { data: "<html></html>", request: { res: { responseUrl: url } } };
      throw new Error(`Unexpected synthetic Atlantic empty-listing URL: ${url}`);
    };
    const emptyInitialItems = await extractWebsiteItems(atlanticFeed, { httpClient: { get: async (url, options) => { recordAtlanticCall(); emptyInitialRequests.push({ url, options }); assertWebsiteRequest({ url, options }, atlanticUrl); return { data: "<html></html>", request: { res: { responseUrl: atlanticUrl } } }; } } });
    assert.deepEqual(emptyInitialItems, [{ title: "Synthetic response-relative listing title", link: "https://fixtures.invalid/en/news/synthetic-response-relative", isoDate: "2025-07-05T00:00:00.000Z", image: "https://fixtures.invalid/media/archive-listing.jpg", contentSnippet: "Synthetic response-relative archive excerpt deliberately exceeds the validated article body so the characterization contract retains this clearly labelled listing snippet rather than invented live content. It is an offline selector-shape sentence only, with no claim about an actual release, publication, customer, product, service, availability, or current newsroom material. 5 July 2025", author: "", source: "fixtures.invalid" }], "Atlantic Zeiser probes archives after an empty initial listing, resolves from response URL, and falls back to listing date/image/snippet");
    assert.deepEqual(emptyInitialRequests.map(({ url }) => url), [atlanticUrl]);
    assert.deepEqual(emptyArchiveRequests.map(({ url }) => url), [`${atlanticUrl}?page=1`, `${atlanticUrl}?page=2`, "https://fixtures.invalid/en/news/synthetic-response-relative"], "Atlantic Zeiser continues from empty initial through archives 1 and 2 before validation");
    assertNoRealIo("Atlantic Zeiser empty initial listing and response URL resolution");

    const threePageRequests = [];
    axios.get = async (url, options) => {
      recordAtlanticCall(); threePageRequests.push({ url, options }); assertWebsiteRequest({ url, options }, url);
      if ([`${atlanticUrl}?page=1`, `${atlanticUrl}?page=2`].includes(url)) return { data: atlanticArchive.replace("synthetic-response-relative", `synthetic-page-${url.at(-1)}`), request: { res: { responseUrl: url } } };
      if (url.includes("/en/news/synthetic-")) return { data: atlanticArticle, request: { res: { responseUrl: url } } };
      throw new Error(`Unexpected synthetic Atlantic three-page URL: ${url}`);
    };
    const threePageItems = await extractWebsiteItems(atlanticFeed, { httpClient: { get: async (url, options) => { recordAtlanticCall(); assertWebsiteRequest({ url, options }, atlanticUrl); return { data: atlanticArchive.replace("synthetic-response-relative", "synthetic-page-0"), request: { res: { responseUrl: atlanticUrl } } }; } } });
    assert.equal(threePageItems.length, 3, "Atlantic Zeiser collects and validates pages 0, 1, and 2 only");
    assert.deepEqual(threePageItems.map(({ link }) => link), ["https://www.atlanticzeiser.com/en/news/synthetic-page-0", "https://www.atlanticzeiser.com/en/news/synthetic-page-1", "https://www.atlanticzeiser.com/en/news/synthetic-page-2"], "Atlantic Zeiser retains page discovery order in its output");
    assert.deepEqual(threePageRequests.map(({ url }) => url), [`${atlanticUrl}?page=1`, `${atlanticUrl}?page=2`, "https://www.atlanticzeiser.com/en/news/synthetic-page-0", "https://www.atlanticzeiser.com/en/news/synthetic-page-1", "https://www.atlanticzeiser.com/en/news/synthetic-page-2"], "Atlantic Zeiser has the existing fixed three-page bound before validation");
    assertNoRealIo("Atlantic Zeiser fixed archive page bound");

    const capUrls = Array.from({ length: 26 }, (_, index) => `https://www.atlanticzeiser.com/en/news/synthetic-cap-${index}`);
    const capListing = `<html><body><section class="view-content">${capUrls.map((url, index) => `<div class="views-row"><a class="news-block" href="${url}">Synthetic cap ${index}</a><div class="field--name-title">Synthetic cap ${index}</div></div>`).join("")}</section></body></html>`;
    const capRequests = [];
    axios.get = async (url, options) => { recordAtlanticCall(); capRequests.push({ url, options }); assertWebsiteRequest({ url, options }, url); return { data: Number(url.match(/cap-(\d+)/)?.[1]) % 2 ? atlanticRejected : atlanticArticle, request: { res: { responseUrl: url } } }; };
    const capItems = await extractWebsiteItems(atlanticFeed, { httpClient: { get: async (url, options) => { recordAtlanticCall(); assertWebsiteRequest({ url, options }, atlanticUrl); return { data: capListing, request: { res: { responseUrl: atlanticUrl } } }; } } });
    assert.equal(capItems.length, 12, "Atlantic Zeiser applies its pre-validation cap of 24 despite mixed accepted and rejected candidates");
    assert.deepEqual(capItems.map(({ link }) => link), capUrls.slice(0, 24).filter((_, index) => index % 2 === 0), "Atlantic Zeiser preserves accepted-candidate order under its cap");
    assert.deepEqual(capRequests.map(({ url }) => url), capUrls.slice(0, 24), "Atlantic Zeiser requests exactly the first 24 candidate URLs and no archives after reaching its discovery cap");
    assertNoRealIo("Atlantic Zeiser pre-validation candidate cap");

    const archiveFailureRequests = [];
    axios.get = async (url, options) => { recordAtlanticCall(); archiveFailureRequests.push({ url, options }); assertWebsiteRequest({ url, options }, url); if (url === atlanticPrimaryUrl) return { data: atlanticArticle, request: { res: { responseUrl: url } } }; throw new Error("Synthetic Atlantic archive failure"); };
    assert.equal((await extractWebsiteItems(atlanticFeed, { httpClient: { get: async (url, options) => { recordAtlanticCall(); assertWebsiteRequest({ url, options }, atlanticUrl); return { data: `<html><body><div class="views-row"><a class="news-block" href="${atlanticPrimaryUrl}">Synthetic retained initial</a><div class="field--name-title">Synthetic retained initial</div></div></body></html>`, request: { res: { responseUrl: atlanticUrl } } }; } } })).length, 1, "Atlantic Zeiser swallows exhausted archive failures and keeps initial discoveries");
    assert.deepEqual(archiveFailureRequests.map(({ url }) => url), [...Array(env.scrapeRetryAttempts + 1).fill(`${atlanticUrl}?page=1`), atlanticPrimaryUrl], "Atlantic Zeiser archive retry exhaustion is swallowed after the final shared-client error");
    assertNoRealIo("Atlantic Zeiser archive retry exhaustion");

    const initialErrors = [];
    await assert.rejects(extractWebsiteItems(atlanticFeed, { httpClient: { get: async (url, options) => { recordAtlanticCall(); assertWebsiteRequest({ url, options }, atlanticUrl); const error = new Error(`Synthetic Atlantic initial failure ${initialErrors.length + 1}`); initialErrors.push(error); throw error; } } }), (error) => error === initialErrors.at(-1), "Atlantic Zeiser initial final-error identity propagates unchanged");
    assert.equal(initialErrors.length, env.scrapeRetryAttempts + 1, "Atlantic Zeiser retries injected initial listing through the final allowed attempt");
    assertNoRealIo("Atlantic Zeiser initial retry exhaustion");

    const defaultRequests = [];
    axios.get = async (url, options) => { recordAtlanticCall(); defaultRequests.push({ url, options }); assertWebsiteRequest({ url, options }, url); if (url === atlanticUrl) return { data: atlanticArchive.replace("synthetic-response-relative", "synthetic-default"), request: { res: { responseUrl: atlanticUrl } } }; if (url === `${atlanticUrl}?page=1`) return { data: "<html></html>", request: { res: { responseUrl: url } } }; if (url === "https://www.atlanticzeiser.com/en/news/synthetic-default") return { data: atlanticArticle, request: { res: { responseUrl: url } } }; throw new Error(`Unexpected synthetic Atlantic default-client URL: ${url}`); };
    assert.equal((await extractWebsiteItems(atlanticFeed, { validateWebsiteArticleCandidate: async () => { throw new Error("Atlantic default client must ignore generic validator injection"); } })).length, 1, "Atlantic Zeiser production default-client branch uses shared Axios for initial, archive, and private validation fetches");
    assert.deepEqual(defaultRequests.map(({ url }) => url), [atlanticUrl, `${atlanticUrl}?page=1`, "https://www.atlanticzeiser.com/en/news/synthetic-default"]);
    assertNoRealIo("Atlantic Zeiser production default-client branch");
  } finally {
    axios.get = originalAtlanticAxiosGet;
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
  // GOV.UK characterization: these are fixed before any GOV.UK invocation.
  // Every successful feed case is exactly [listing, Atom/RSS]; the nested parser
  // fetch has no retry wrapper, while the initial listing retains the shared retry.
  const expectedGovUkFixtureHttpCalls = 22 + env.scrapeRetryAttempts;
  const govUkUrl = "https://www.gov.uk/search/news-and-communications";
  const govUkResponseUrl = "https://fixtures.invalid/redirected/search/deep/";
  const govUkAtomUrl = "https://fixtures.invalid/redirected/search/feeds/gov-uk-atom.xml";
  const govUkRssUrl = "https://fixtures.invalid/feeds/gov-uk-rss.xml";
  const govUkFeed = { id: "govuk", name: "GOV.UK News and Communications", rssUrl: govUkUrl, sourceType: "website", topic: "General" };
  const govUkListing = await fixture("gov-uk-listing.html");
  const govUkRssListing = govUkListing.replace("../feeds/gov-uk-atom.xml", "/feeds/gov-uk-rss.xml");
  const govUkAtom = await fixture("gov-uk-atom.xml");
  const govUkRss = await fixture("gov-uk-rss.xml");
  const assertGovUkFeedRequest = (request, url) => {
    assert.equal(request.url, url, "GOV.UK nested parser keeps its resolved feed URL");
    assert.deepEqual({
      timeout: request.options.timeout, responseType: request.options.responseType, maxRedirects: request.options.maxRedirects,
      maxContentLength: request.options.maxContentLength, maxBodyLength: request.options.maxBodyLength, headers: request.options.headers,
    }, {
      timeout: env.requestTimeoutMs, responseType: "text", maxRedirects: 5,
      maxContentLength: env.sourceResponseMaxBytes, maxBodyLength: env.sourceResponseMaxBytes,
      headers: { "User-Agent": "RSS Monitor Dashboard/2.0", Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, text/plain;q=0.8, */*;q=0.5" },
    }, "GOV.UK nested parser keeps its exact RSS/Atom transport bounds and headers");
    assert.equal(request.options.validateStatus(200), true);
    assert.equal(request.options.validateStatus(399), true);
    assert.equal(request.options.validateStatus(400), false);
  };
  const makeGovUkListingClient = (requests, body = govUkListing) => ({ get: async (url, options) => {
    fixtureHttpCalls += 1; requests.push({ url, options }); assertWebsiteRequest({ url, options }, govUkUrl);
    return { data: body, request: { res: { responseUrl: govUkResponseUrl } } };
  } });
  const makeGovUkRssBody = (item) => `<?xml version="1.0"?><rss version="2.0"><channel><title>Offline GOV.UK</title><link>https://fixtures.invalid/</link><description>Offline only</description>${item}</channel></rss>`;
  const originalGovUkAxiosGet = axios.get;
  try {
    const rssListingRequests = [];
    const rssFeedRequests = [];
    let genericValidatorPoisonCalls = 0;
    axios.get = async (url, options) => {
      fixtureHttpCalls += 1; rssFeedRequests.push({ url, options }); assertGovUkFeedRequest({ url, options }, govUkRssUrl);
      return { data: govUkRss, request: { res: { responseUrl: govUkRssUrl } } };
    };
    const rssItems = await extractWebsiteItems(govUkFeed, {
      httpClient: makeGovUkListingClient(rssListingRequests, govUkRssListing),
      validateWebsiteArticleCandidate: async () => { genericValidatorPoisonCalls += 1; throw new Error("GOV.UK must not use generic validator injection"); },
    });
    assert.deepEqual(rssItems, [
      { title: "Synthetic RSS retained title", link: "https://fixtures.invalid/government/news/rss-retained?utm_source=fixture", isoDate: "2025-09-02T10:11:12.000Z", contentSnippet: "RSS snippet & detail.", author: "Synthetic RSS Author", source: "gov.uk" },
      { title: "Same retained title", link: "https://fixtures.invalid/government/news/same-title-one", isoDate: "", contentSnippet: "", author: "", source: "gov.uk" },
      { title: "Same retained title", link: "https://fixtures.invalid/government/news/same-title-two", isoDate: "", contentSnippet: "", author: "", source: "gov.uk" },
    ], "GOV.UK uses real RSS parsing, sanitization, policy, and first-wins canonical identity before final title filtering");
    assert.deepEqual(rssListingRequests.map(({ url }) => url), [govUkUrl]);
    assert.deepEqual(rssFeedRequests.map(({ url }) => url), [govUkRssUrl], "GOV.UK requests no article HTML after its listing and feed");
    assert.equal(genericValidatorPoisonCalls, 0, "GOV.UK does not use generic validator injection");
    assertNoRealIo("GOV.UK RSS mapping, policy, deduplication, and no article fetch");

    const atomListingRequests = [];
    const atomFeedRequests = [];
    axios.get = async (url, options) => {
      fixtureHttpCalls += 1; atomFeedRequests.push({ url, options }); assertGovUkFeedRequest({ url, options }, govUkAtomUrl);
      return { data: govUkAtom, request: { res: { responseUrl: govUkAtomUrl } } };
    };
    const atomItems = await extractWebsiteItems(govUkFeed, { httpClient: makeGovUkListingClient(atomListingRequests) });
    assert.deepEqual(atomItems, [{ title: "Synthetic <b>Atom</b> retained title", link: "https://fixtures.invalid/government/news/atom-retained?utm_source=fixture", isoDate: "2025-09-01T10:11:12.000Z", contentSnippet: "Atom <em>summary</em> & detail.", author: "Synthetic Atom Author", source: "gov.uk" }], "GOV.UK selects the first matching Atom alternate, resolves it from the response URL, and maps real Atom parser fields");
    assert.deepEqual(atomListingRequests.map(({ url }) => url), [govUkUrl]);
    assert.deepEqual(atomFeedRequests.map(({ url }) => url), [govUkAtomUrl]);
    assertNoRealIo("GOV.UK Atom alternate and response-base resolution");

    for (const [label, listing] of [
      ["wrong-type-only", '<html><head><link rel="alternate" type="application/rss+xml" href="/feeds/gov-uk-rss.xml"></head></html>'],
      ["empty-href", '<html><head><link rel="alternate" type="application/atom+xml" href=""></head></html>'],
      ["unresolvable-href", '<html><head><link rel="alternate" type="application/atom+xml" href="http://["></head></html>'],
    ]) {
      const listingRequests = [];
      let unexpectedNestedCalls = 0;
      axios.get = async () => { unexpectedNestedCalls += 1; throw new Error(`GOV.UK ${label} alternate must not fetch a nested feed`); };
      assert.deepEqual(await extractWebsiteItems(govUkFeed, { httpClient: makeGovUkListingClient(listingRequests, listing) }), [], `GOV.UK ${label} Atom alternate produces no items`);
      assert.deepEqual(listingRequests.map(({ url }) => url), [govUkUrl], `GOV.UK ${label} Atom alternate makes one initial-listing request`);
      assert.equal(unexpectedNestedCalls, 0, `GOV.UK ${label} Atom alternate makes zero nested-feed calls`);
      assertNoRealIo(`GOV.UK ${label} Atom alternate`);
    }

    for (const [label, item] of [
      ["missing", "<item><title>Missing</title></item>"],
      ["empty", "<item><title>Empty</title><link></link></item>"],
      ["unresolvable", "<item><title>Unresolvable</title><link>not a valid absolute URL</link></item>"],
    ]) {
      const listingRequests = []; const feedRequests = [];
      axios.get = async (url, options) => {
        fixtureHttpCalls += 1; feedRequests.push({ url, options }); assertGovUkFeedRequest({ url, options }, govUkRssUrl);
        return { data: makeGovUkRssBody(item), request: { res: { responseUrl: govUkRssUrl } } };
      };
      assert.deepEqual(await extractWebsiteItems(govUkFeed, { httpClient: makeGovUkListingClient(listingRequests, govUkRssListing) }), [], `GOV.UK ${label} item links produce no items`);
      assert.deepEqual(listingRequests.map(({ url }) => url), [govUkUrl]);
      assert.deepEqual(feedRequests.map(({ url }) => url), [govUkRssUrl]);
      assertNoRealIo(`GOV.UK ${label} item link`);
    }

    const emptyListingRequests = []; const emptyFeedRequests = [];
    axios.get = async (url, options) => {
      fixtureHttpCalls += 1; emptyFeedRequests.push({ url, options }); assertGovUkFeedRequest({ url, options }, govUkRssUrl);
      return { data: makeGovUkRssBody(""), request: { res: { responseUrl: govUkRssUrl } } };
    };
    assert.deepEqual(await extractWebsiteItems(govUkFeed, { httpClient: makeGovUkListingClient(emptyListingRequests, govUkRssListing) }), [], "GOV.UK empty parsed feeds produce no items");
    assert.deepEqual(emptyListingRequests.map(({ url }) => url), [govUkUrl]);
    assert.deepEqual(emptyFeedRequests.map(({ url }) => url), [govUkRssUrl]);
    assertNoRealIo("GOV.UK empty feed");

    const malformedListingRequests = []; const malformedFeedRequests = [];
    axios.get = async (url, options) => {
      fixtureHttpCalls += 1; malformedFeedRequests.push({ url, options }); assertGovUkFeedRequest({ url, options }, govUkRssUrl);
      return { data: "<rss><channel><item>", request: { res: { responseUrl: govUkRssUrl } } };
    };
    await assert.rejects(extractWebsiteItems(govUkFeed, { httpClient: makeGovUkListingClient(malformedListingRequests, govUkRssListing) }), /unexpected|unclosed|invalid/i, "GOV.UK malformed XML rejects through the real parser");
    assert.deepEqual(malformedListingRequests.map(({ url }) => url), [govUkUrl]);
    assert.deepEqual(malformedFeedRequests.map(({ url }) => url), [govUkRssUrl]);
    assertNoRealIo("GOV.UK malformed feed rejection");

    const nestedListingRequests = []; const nestedFeedRequests = [];
    const nestedRejection = new Error("Synthetic GOV.UK nested feed rejection identity");
    axios.get = async (url, options) => { fixtureHttpCalls += 1; nestedFeedRequests.push({ url, options }); assertGovUkFeedRequest({ url, options }, govUkRssUrl); throw nestedRejection; };
    await assert.rejects(extractWebsiteItems(govUkFeed, { httpClient: makeGovUkListingClient(nestedListingRequests, govUkRssListing) }), (error) => error === nestedRejection, "GOV.UK nested feed rejection preserves identity");
    assert.deepEqual(nestedListingRequests.map(({ url }) => url), [govUkUrl]);
    assert.deepEqual(nestedFeedRequests.map(({ url }) => url), [govUkRssUrl], "GOV.UK nested feed rejection has no retry");
    assertNoRealIo("GOV.UK nested feed rejection");

    const initialErrors = [];
    let unexpectedNestedCalls = 0;
    axios.get = async () => { unexpectedNestedCalls += 1; throw new Error("GOV.UK initial retry must not fetch a nested feed"); };
    await assert.rejects(extractWebsiteItems(govUkFeed, { httpClient: { get: async (url, options) => {
      fixtureHttpCalls += 1; assertWebsiteRequest({ url, options }, govUkUrl); const error = new Error(`Synthetic GOV.UK initial failure ${initialErrors.length + 1}`); initialErrors.push(error); throw error;
    } } }), (error) => error === initialErrors.at(-1), "GOV.UK initial listing retries and preserves its final error identity");
    assert.equal(initialErrors.length, env.scrapeRetryAttempts + 1, "GOV.UK initial listing has the shared retry budget");
    assert.equal(unexpectedNestedCalls, 0, "GOV.UK initial failure never reaches the nested feed");
    assertNoRealIo("GOV.UK initial listing retry rejection");

    const defaultRequests = [];
    axios.get = async (url, options) => {
      fixtureHttpCalls += 1; defaultRequests.push({ url, options });
      if (url === govUkUrl) { assertWebsiteRequest({ url, options }, govUkUrl); return { data: govUkListing, request: { res: { responseUrl: govUkResponseUrl } } }; }
      assertGovUkFeedRequest({ url, options }, govUkAtomUrl);
      return { data: govUkAtom, request: { res: { responseUrl: govUkAtomUrl } } };
    };
    assert.equal((await extractWebsiteItems(govUkFeed, { validateWebsiteArticleCandidate: async () => { throw new Error("GOV.UK default client must ignore generic validator injection"); } })).length, 1, "GOV.UK production default-client listing and nested parser use shared Axios only");
    assert.deepEqual(defaultRequests.map(({ url }) => url), [govUkUrl, govUkAtomUrl], "GOV.UK default client has the fixed two-request sequence and no article fetch");
    assertNoRealIo("GOV.UK default-client dispatcher");

  } finally {
    axios.get = originalGovUkAxiosGet;
  }
  // CBP characterization: fixed offline HTTP budgets and sequences are declared before any CBP invocation.
  const cbpUrl = "https://www.cbp.gov/newsroom/media-releases/all";
  const cbpResponseUrl = "https://www.cbp.gov/newsroom/media-releases/all?synthetic-response-path=1";
  const cbpRelocatedResponseUrl = "https://fixtures.invalid/relocated/deep/listing/";
  const cbpRelocatedArticleUrl = "https://fixtures.invalid/relocated/deep/newsroom/national-media-release/synthetic-response-base";
  const cbpFeed = { id: "cbp-news", name: "CBP Newsroom", rssUrl: cbpUrl, sourceType: "website", topic: "General" };
  const cbpTextUrl = "https://www.cbp.gov/newsroom/national-media-release/synthetic-text";
  const cbpAttributeUrl = "https://www.cbp.gov/newsroom/local-media-release/synthetic-attribute";
  const cbpHeadingUrl = "https://www.cbp.gov/newsroom/media-release/synthetic-heading";
  const cbpRetainedUrl = "https://www.cbp.gov/newsroom/national-media-release/synthetic-retained";
  const cbpFallbackUrl = "https://www.cbp.gov/newsroom/local-media-release/synthetic-fallback";
  const cbpAnnouncementUrl = "https://www.cbp.gov/newsroom/announcements/synthetic-announcement";
  const cbpRejectedUrl = "https://www.cbp.gov/newsroom/national-media-release/synthetic-rejected";
  const cbpFailureUrl = "https://www.cbp.gov/newsroom/national-media-release/synthetic-validation-failure";
  const cbpAcceptedUrls = [cbpTextUrl, cbpAttributeUrl, cbpHeadingUrl, cbpRetainedUrl, cbpFallbackUrl, cbpAnnouncementUrl];
  const expectedCbpFixtureHttpCalls = 41 + (2 * env.scrapeRetryAttempts);
  let cbpFixtureHttpCalls = 0;
  const recordCbpCall = () => { fixtureHttpCalls += 1; cbpFixtureHttpCalls += 1; };
  const cbpArticle = await fixture("cbp-news-article.html");
  const cbpFallbackArticle = await fixture("cbp-news-article-fallback.html");
  const cbpListingFixture = await fixture("cbp-news-listing.html");
  const cbpFirstListingExcerpt = cbpListingFixture.match(/<p>([^<]+)<\/p>/)?.[1]?.trim() || "";
  const originalCbpAxiosGet = axios.get;
  try {
    let cbpGenericValidatorPoisonCalls = 0;
    const cbpListingRequests = [];
    const cbpArticleRequests = [];
    axios.get = async (url, options) => {
      recordCbpCall(); cbpArticleRequests.push({ url, options }); assertWebsiteRequest({ url, options }, url);
      if (url === cbpFailureUrl) throw new Error("Synthetic CBP per-article validation failure");
      if (url === cbpRejectedUrl) return { data: "<html><head><title>Contact us</title></head><body></body></html>", request: { res: { responseUrl: url } } };
      if (url === cbpFallbackUrl) return { data: cbpFallbackArticle, request: { res: { responseUrl: url } } };
      if (cbpAcceptedUrls.includes(url) || url.includes("/synthetic-cap-")) return { data: cbpArticle, request: { res: { responseUrl: url } } };
      throw new Error(`Unexpected synthetic CBP article URL: ${url}`);
    };
    const cbpItems = await extractWebsiteItems(cbpFeed, {
      httpClient: { get: async (url, options) => {
        recordCbpCall(); cbpListingRequests.push({ url, options }); assertWebsiteRequest({ url, options }, cbpUrl);
        return { data: cbpListingFixture, request: { res: { responseUrl: cbpResponseUrl } } };
      } },
      validateWebsiteArticleCandidate: async () => { cbpGenericValidatorPoisonCalls += 1; throw new Error("CBP must ignore generic validator injection"); },
    });
    const cbpExpected = [
      { title: "Synthetic text title", link: cbpTextUrl, isoDate: "2025-09-10T11:12:13.000Z", image: "https://www.cbp.gov/media/synthetic-cbp.jpg", contentSnippet: "Synthetic CBP article body used solely for an offline contract. It is intentionally short but article-shaped, has a publication date, and makes no claim about a real CBP release, policy, service, availability, or current newsroom material.", author: "", source: "cbp.gov" },
      { title: "Synthetic title attribute", link: cbpAttributeUrl, isoDate: "2025-09-10T11:12:13.000Z", image: "https://www.cbp.gov/media/synthetic-cbp.jpg", contentSnippet: "Synthetic CBP article body used solely for an offline contract. It is intentionally short but article-shaped, has a publication date, and makes no claim about a real CBP release, policy, service, availability, or current newsroom material.", author: "", source: "cbp.gov" },
      { title: "Synthetic nearby heading", link: cbpHeadingUrl, isoDate: "2025-09-10T11:12:13.000Z", image: "https://www.cbp.gov/media/synthetic-cbp.jpg", contentSnippet: "Synthetic CBP article body used solely for an offline contract. It is intentionally short but article-shaped, has a publication date, and makes no claim about a real CBP release, policy, service, availability, or current newsroom material.", author: "", source: "cbp.gov" },
      { title: "Synthetic retained after skipped media heading", link: cbpRetainedUrl, isoDate: "2025-09-10T11:12:13.000Z", image: "https://www.cbp.gov/media/synthetic-cbp.jpg", contentSnippet: "Synthetic CBP article body used solely for an offline contract. It is intentionally short but article-shaped, has a publication date, and makes no claim about a real CBP release, policy, service, availability, or current newsroom material.", author: "", source: "cbp.gov" },
      { title: "Synthetic fallback title", link: cbpFallbackUrl, isoDate: "2025-05-06T07:08:09.000Z", image: "", contentSnippet: "Synthetic CBP fallback article body used solely for an offline contract. It remains article-shaped through its newsroom context and substantial text while deliberately retaining the discovery title and listing date without asserting anything about public content.", author: "", source: "cbp.gov" },
      { title: "Synthetic announcement rejection", link: cbpAnnouncementUrl, isoDate: "2025-09-10T11:12:13.000Z", image: "https://www.cbp.gov/media/synthetic-cbp.jpg", contentSnippet: "Synthetic CBP article body used solely for an offline contract. It is intentionally short but article-shaped, has a publication date, and makes no claim about a real CBP release, policy, service, availability, or current newsroom material.", author: "", source: "cbp.gov" },
    ];
    assert.deepEqual(cbpItems, cbpExpected, "CBP uses the real dispatcher, root helpers, candidate policy, and private validator");
    assert.ok(cbpFirstListingExcerpt.length > cbpItems[0].contentSnippet.length, "CBP fixture listing excerpt is demonstrably longer than the validated article body");
    assert.equal(cbpItems[0].contentSnippet, cbpExpected[0].contentSnippet, "CBP still selects the shorter nonempty validated snippet");
    assert.equal(cbpListingRequests.length, 1, "CBP injected listing makes one request");
    assert.equal(cbpGenericValidatorPoisonCalls, 0, "CBP never invokes the generic injected validator");
    assert.deepEqual(cbpArticleRequests.map(({ url }) => url), [...cbpAcceptedUrls.slice(0, 4), cbpFallbackUrl, cbpAnnouncementUrl, cbpRejectedUrl, ...Array(env.scrapeRetryAttempts + 1).fill(cbpFailureUrl)], "CBP canonical-deduplicates before private validation, skips media-heading before reservation, and swallows rejected/exhausted siblings");
    assertNoRealIo("CBP injected listing and private validation");

    const cbpEmptyRequests = [];
    assert.deepEqual(await extractWebsiteItems(cbpFeed, { httpClient: { get: async (url, options) => { recordCbpCall(); cbpEmptyRequests.push({ url, options }); assertWebsiteRequest({ url, options }, cbpUrl); return { data: "<html><body></body></html>", request: { res: { responseUrl: cbpResponseUrl } } }; } } }), [], "CBP empty listing returns no items");
    assert.deepEqual(cbpEmptyRequests.map(({ url }) => url), [cbpUrl]); assertNoRealIo("CBP empty listing");

    const cbpCapUrls = Array.from({ length: 25 }, (_, index) => `https://www.cbp.gov/newsroom/national-media-release/synthetic-cap-${index}`);
    const cbpCapRequests = [];
    const cbpCapListing = `<html><body>${cbpCapUrls.map((url, index) => `<article><a href="${url}">Synthetic CBP cap ${index}</a></article>`).join("")}</body></html>`;
    const capItems = await extractWebsiteItems(cbpFeed, { httpClient: { get: async (url, options) => { recordCbpCall(); assertWebsiteRequest({ url, options }, cbpUrl); return { data: cbpCapListing, request: { res: { responseUrl: cbpResponseUrl } } }; } } });
    assert.equal(capItems.length, 25, "CBP has no artificial pre-validation candidate cap");
    assert.deepEqual(cbpArticleRequests.slice(-25).map(({ url }) => url), cbpCapUrls, "CBP validates every bounded synthetic candidate in discovery order");
    assertNoRealIo("CBP uncapped candidate characterization");

    const initialErrors = [];
    await assert.rejects(extractWebsiteItems(cbpFeed, { httpClient: { get: async (url, options) => { recordCbpCall(); assertWebsiteRequest({ url, options }, cbpUrl); const error = new Error(`Synthetic CBP initial failure ${initialErrors.length + 1}`); initialErrors.push(error); throw error; } } }), (error) => error === initialErrors.at(-1), "CBP initial listing preserves the shared final error identity");
    assert.equal(initialErrors.length, env.scrapeRetryAttempts + 1, "CBP initial listing uses the shared retry budget"); assertNoRealIo("CBP initial retry exhaustion");

    const cbpDefaultRequests = [];
    axios.get = async (url, options) => { recordCbpCall(); cbpDefaultRequests.push({ url, options }); assertWebsiteRequest({ url, options }, url); if (url === cbpUrl) return { data: `<html><body><article><a href="${cbpTextUrl}">Synthetic default CBP title</a></article></body></html>`, request: { res: { responseUrl: cbpResponseUrl } } }; if (url === cbpTextUrl) return { data: cbpArticle, request: { res: { responseUrl: url } } }; throw new Error(`Unexpected synthetic CBP default URL: ${url}`); };
    assert.deepEqual(await extractWebsiteItems(cbpFeed, { validateWebsiteArticleCandidate: async () => { cbpGenericValidatorPoisonCalls += 1; throw new Error("CBP default client must ignore generic validator injection"); } }), [{ ...cbpExpected[0], title: "Synthetic default CBP title" }], "CBP production default-client listing and validation use shared Axios and private validation");
    assert.equal(cbpGenericValidatorPoisonCalls, 0, "CBP default client never invokes the generic injected validator");
    assert.deepEqual(cbpDefaultRequests.map(({ url }) => url), [cbpUrl, cbpTextUrl], "CBP default client has the fixed listing/article sequence without pagination"); assertNoRealIo("CBP default-client dispatcher");

    const cbpResponseRelativeRequests = [];
    axios.get = async (url, options) => {
      recordCbpCall(); cbpResponseRelativeRequests.push({ url, options }); assertWebsiteRequest({ url, options }, url);
      if (url === cbpRelocatedArticleUrl) return { data: cbpArticle, request: { res: { responseUrl: url } } };
      throw new Error(`Unexpected synthetic CBP response-relative article URL: ${url}`);
    };
    assert.deepEqual(await extractWebsiteItems(cbpFeed, {
      httpClient: { get: async (url, options) => {
        recordCbpCall(); cbpResponseRelativeRequests.push({ url, options }); assertWebsiteRequest({ url, options }, cbpUrl);
        return { data: '<html><body><article><a href="../newsroom/national-media-release/synthetic-response-base">Synthetic response-relative CBP title</a></article></body></html>', request: { res: { responseUrl: cbpRelocatedResponseUrl } } };
      } },
      validateWebsiteArticleCandidate: async () => { cbpGenericValidatorPoisonCalls += 1; throw new Error("CBP response-relative case must ignore generic validator injection"); },
    }), [{ title: "Synthetic response-relative CBP title", link: cbpRelocatedArticleUrl, isoDate: "2025-09-10T11:12:13.000Z", image: "https://fixtures.invalid/media/synthetic-cbp.jpg", contentSnippet: cbpExpected[0].contentSnippet, author: "", source: "fixtures.invalid" }], "CBP resolves response-path-relative candidates and article images from the actual response URL");
    assert.equal(cbpGenericValidatorPoisonCalls, 0, "CBP response-relative case never invokes the generic validator");
    assert.deepEqual(cbpResponseRelativeRequests.map(({ url }) => url), [cbpUrl, cbpRelocatedArticleUrl], "CBP response-relative case has exactly one listing and one private-validator article fetch"); assertNoRealIo("CBP response-relative dispatcher");
  } finally {
    axios.get = originalCbpAxiosGet;
  }
  // SICPA characterization: use the real dispatcher and private validator; only listing/Axios boundaries are synthetic.
  const sicpaUrl = "https://request.invalid/en/newsroom/listing";
  const sicpaResponseUrl = "https://response.invalid/relocated/newsroom/landing/index.html";
  const sicpaHeadingUrl = "https://response.invalid/relocated/newsroom/news/sicpa-heading";
  const sicpaFullUrl = "https://original.invalid/news/sicpa-full?utm_source=synthetic";
  const sicpaAnchorUrl = "https://original.invalid/news/sicpa-anchor";
  const sicpaTitlelessUrl = "https://original.invalid/news/sicpa-titleless";
  const sicpaFallbackUrl = "https://original.invalid/news/sicpa-fallback";
  const sicpaRejectedUrl = "https://original.invalid/news/sicpa-rejected";
  const sicpaFailureUrl = "https://original.invalid/news/sicpa-failure";
  const sicpaLaterGoodUrl = "https://original.invalid/news/sicpa-later-good";
  const sicpaFeed = { id: "sicpa-contract", name: "SICPA Newsroom", rssUrl: sicpaUrl, sourceType: "website", topic: "General" };
  const sicpaArticle = await fixture("sicpa-news-article.html");
  const sicpaFallbackArticle = await fixture("sicpa-news-article-fallback.html");
  const sicpaListing = await fixture("sicpa-news-listing.html");
  const sicpaExpectedValidationOrder = [sicpaFullUrl, sicpaHeadingUrl, sicpaAnchorUrl, sicpaFallbackUrl, sicpaRejectedUrl, ...Array(env.scrapeRetryAttempts + 1).fill(sicpaFailureUrl), sicpaLaterGoodUrl];
  const expectedSicpaFixtureHttpCalls = 39 + (2 * env.scrapeRetryAttempts);
  let sicpaFixtureHttpCalls = 0;
  const recordSicpaCall = () => { fixtureHttpCalls += 1; sicpaFixtureHttpCalls += 1; };
  const originalSicpaAxiosGet = axios.get;
  const originalSicpaConsoleLog = console.log;
  const originalSicpaConsoleWarn = console.warn;
  const sicpaLogs = [];
  const sicpaWarnings = [];
  try {
    console.log = (...args) => { sicpaLogs.push(args.map(String).join(" ")); };
    console.warn = (...args) => { sicpaWarnings.push(args.map(String).join(" ")); };
    let sicpaGenericValidatorPoisonCalls = 0;
    const sicpaListingRequests = [];
    const sicpaArticleRequests = [];
    axios.get = async (url, options) => {
      recordSicpaCall(); sicpaArticleRequests.push({ url, options }); assertWebsiteRequest({ url, options }, url);
      if (url === sicpaFailureUrl) throw new Error("Synthetic SICPA per-article validation failure");
      if (url === sicpaRejectedUrl) return { data: "<html><head><title>Contact us</title></head><body>synthetic reject</body></html>", request: { res: { responseUrl: url } } };
      if (url === sicpaFallbackUrl) return { data: sicpaFallbackArticle, request: { res: { responseUrl: url } } };
      if ([sicpaFullUrl, sicpaHeadingUrl, sicpaAnchorUrl, sicpaLaterGoodUrl].includes(url) || url.includes("/news/sicpa-cap-")) return { data: sicpaArticle, request: { res: { responseUrl: url } } };
      throw new Error(`Unexpected synthetic SICPA article URL: ${url}`);
    };
    const sicpaItems = await extractWebsiteItems(sicpaFeed, {
      httpClient: { get: async (url, options) => { recordSicpaCall(); sicpaListingRequests.push({ url, options }); assertWebsiteRequest({ url, options }, sicpaUrl); return { data: sicpaListing, request: { res: { responseUrl: sicpaResponseUrl } } }; } },
      validateWebsiteArticleCandidate: async () => { sicpaGenericValidatorPoisonCalls += 1; throw new Error("SICPA must ignore generic validator injection"); },
    });
    const sicpaSnippet = "Synthetic validated SICPA article body. It is intentionally shorter than the listing excerpt while remaining long enough to exercise the real private article validator without making any claim about SICPA content, products, availability, or publications. The remaining words are synthetic filler for that validator boundary only.";
    assert.deepEqual(sicpaItems, [
      { title: "Synthetic SICPA list title wins", link: sicpaFullUrl, isoDate: "2025-01-02T03:04:05.000Z", contentSnippet: sicpaSnippet, author: "", source: "original.invalid" },
      { title: "Synthetic SICPA heading title wins", link: sicpaHeadingUrl, isoDate: "2025-01-03T00:00:00.000Z", contentSnippet: sicpaSnippet, author: "", source: "response.invalid" },
      { title: "Synthetic SICPA anchor title wins", link: sicpaAnchorUrl, isoDate: "2025-01-04T00:00:00.000Z", contentSnippet: sicpaSnippet, author: "", source: "original.invalid" },
      { title: "Synthetic article title enriches titleless discovery", link: sicpaFallbackUrl, isoDate: "2025-01-06T00:00:00.000Z", contentSnippet: "Synthetic fallback article body with no publication date. It is deliberately substantial enough for the private validator and exists only to establish that the existing SICPA mapping falls back to the listing date when validation has no date. It makes no claim about public source material.", author: "", source: "original.invalid" },
      { title: "Synthetic later GOOD candidate", link: sicpaLaterGoodUrl, isoDate: "", contentSnippet: sicpaSnippet, author: "", source: "original.invalid" },
    ], "SICPA uses full-link/list-title/heading/anchor discovery order, response-base links, real private validation, and no image output");
    assert.equal(sicpaItems.every((item) => !("image" in item)), true, "SICPA intentionally omits image even when validated articles provide one");
    const sicpaListingDescription = sanitizeFeedText(cheerio.load(sicpaListing)(".list-description").first().text(), "");
    assert.ok(sicpaListingDescription.length > sicpaItems[0].contentSnippet.length, "SICPA first listing description is demonstrably longer than the actual validated snippet");
    assert.equal(sicpaGenericValidatorPoisonCalls, 0, "SICPA ignores generic validator injection");
    assert.deepEqual(sicpaListingRequests.map(({ url }) => url), [sicpaUrl], "SICPA injected listing makes one request with no pagination");
    assert.deepEqual(sicpaArticleRequests.map(({ url }) => url), sicpaExpectedValidationOrder, "SICPA filters after canonical first-wins reservation and continues past rejected and retry-exhausted validation");
    assert.equal(sicpaLogs.filter((line) => line.startsWith("[SICPA_NEWSROOM]")).join("\n"), "[SICPA_NEWSROOM] articles_discovered count=13\n[SICPA_NEWSROOM] articles_validated count=5\n[SICPA_NEWSROOM] articles_skipped count=8", "SICPA preserves exact discovery/validation/skip counters");
    assert.ok(sicpaLogs.some((line) => line.includes(`Rejected website candidate ${sicpaTitlelessUrl}: blocked-title`)), "SICPA discovers titleless links but the private validator rejects them before article enrichment");
    assert.ok(sicpaLogs.some((line) => line.includes(`Rejected website candidate ${sicpaRejectedUrl}: blocked-page-title`)), "SICPA logs private-validator rejection reason");
    assert.equal(sicpaWarnings.filter((line) => line.includes(sicpaFailureUrl)).length, 1, "SICPA warns once after per-article retry exhaustion and swallows it");
    assertNoRealIo("SICPA injected listing and private validation");

    const sicpaEmptyRequests = [];
    const emptyLogsStart = sicpaLogs.length;
    assert.deepEqual(await extractWebsiteItems(sicpaFeed, { httpClient: { get: async (url, options) => { recordSicpaCall(); sicpaEmptyRequests.push({ url, options }); assertWebsiteRequest({ url, options }, sicpaUrl); return { data: "<html><body></body></html>", request: { res: { responseUrl: sicpaResponseUrl } } }; } } }), [], "SICPA empty listing returns no items");
    assert.deepEqual(sicpaEmptyRequests.map(({ url }) => url), [sicpaUrl]);
    assert.equal(sicpaLogs.slice(emptyLogsStart).filter((line) => line.startsWith("[SICPA_NEWSROOM]")).join("\n"), "[SICPA_NEWSROOM] articles_discovered count=0\n[SICPA_NEWSROOM] articles_validated count=0\n[SICPA_NEWSROOM] articles_skipped count=0", "SICPA empty listing retains zero counters");
    assertNoRealIo("SICPA empty listing");

    const sicpaCapUrls = Array.from({ length: 25 }, (_, index) => `https://original.invalid/news/sicpa-cap-${index}`);
    const sicpaCapListingRequests = [];
    const sicpaCapListing = `<html><body>${sicpaCapUrls.map((url, index) => `<div class="views-row"><a href="${url}">Synthetic SICPA cap ${index}</a></div>`).join("")}</body></html>`;
    const capItems = await extractWebsiteItems(sicpaFeed, { httpClient: { get: async (url, options) => { recordSicpaCall(); sicpaCapListingRequests.push(url); assertWebsiteRequest({ url, options }, sicpaUrl); return { data: sicpaCapListing, request: { res: { responseUrl: sicpaResponseUrl } } }; } } });
    assert.equal(capItems.length, 25, "SICPA has no artificial candidate cap");
    assert.deepEqual(sicpaCapListingRequests, [sicpaUrl], "SICPA cap case has no pagination request");
    assert.deepEqual(sicpaArticleRequests.slice(-25).map(({ url }) => url), sicpaCapUrls, "SICPA validates every bounded accepted candidate in discovery order");
    assertNoRealIo("SICPA uncapped candidate characterization");

    const sicpaInitialErrors = [];
    const sicpaInitialRequests = [];
    await assert.rejects(extractWebsiteItems(sicpaFeed, { httpClient: { get: async (url, options) => { recordSicpaCall(); sicpaInitialRequests.push(url); assertWebsiteRequest({ url, options }, sicpaUrl); const error = new Error(`Synthetic SICPA initial failure ${sicpaInitialErrors.length + 1}`); sicpaInitialErrors.push(error); throw error; } } }), (error) => error === sicpaInitialErrors.at(-1), "SICPA initial retry exhaustion preserves final error identity");
    assert.equal(sicpaInitialErrors.length, env.scrapeRetryAttempts + 1, "SICPA initial listing uses the shared retry budget");
    assert.deepEqual(sicpaInitialRequests, Array(env.scrapeRetryAttempts + 1).fill(sicpaUrl), "SICPA initial retries have the fixed listing-only request sequence");
    assertNoRealIo("SICPA initial retry exhaustion");

    const sicpaDefaultRequests = [];
    axios.get = async (url, options) => { recordSicpaCall(); sicpaDefaultRequests.push({ url, options }); assertWebsiteRequest({ url, options }, url); if (url === sicpaUrl) return { data: `<html><body><div class="views-row"><a href="${sicpaLaterGoodUrl}">Synthetic default SICPA title</a></div></body></html>`, request: { res: { responseUrl: sicpaResponseUrl } } }; if (url === sicpaLaterGoodUrl) return { data: sicpaArticle, request: { res: { responseUrl: url } } }; throw new Error(`Unexpected synthetic SICPA default URL: ${url}`); };
    assert.deepEqual(await extractWebsiteItems(sicpaFeed, { validateWebsiteArticleCandidate: async () => { sicpaGenericValidatorPoisonCalls += 1; throw new Error("SICPA default client must ignore generic validator injection"); } }), [{ title: "Synthetic default SICPA title", link: sicpaLaterGoodUrl, isoDate: "", contentSnippet: sicpaSnippet, author: "", source: "original.invalid" }], "SICPA production default-client listing and private validation use shared Axios");
    assert.equal(sicpaGenericValidatorPoisonCalls, 0, "SICPA default client never invokes generic validator injection");
    assert.deepEqual(sicpaDefaultRequests.map(({ url }) => url), [sicpaUrl, sicpaLaterGoodUrl], "SICPA default-client sequence has one listing and one article request");
    assertNoRealIo("SICPA default-client dispatcher");

    let sicpaMalformedArticleCalls = 0;
    axios.get = async () => { sicpaMalformedArticleCalls += 1; throw new Error("SICPA malformed discovery must not start article validation"); };
    await assert.rejects(extractWebsiteItems(sicpaFeed, { httpClient: { get: async (url, options) => { recordSicpaCall(); assertWebsiteRequest({ url, options }, sicpaUrl); return { data: `<html><body><div class="views-row"><a href="${sicpaLaterGoodUrl}">Prior valid discovery</a></div><div class="views-row"><a href="http://[">Malformed later link</a></div></body></html>`, request: { res: { responseUrl: sicpaResponseUrl } } }; } } }), /Invalid URL/, "SICPA malformed later href rejects from new URL");
    assert.equal(sicpaMalformedArticleCalls, 0, "SICPA malformed discovery rejects before any article fetch");
    assertNoRealIo("SICPA malformed discovery rejection");
  } finally {
    axios.get = originalSicpaAxiosGet;
    console.log = originalSicpaConsoleLog;
    console.warn = originalSicpaConsoleWarn;
  }
  // IQ Structures characterization: the dispatcher binds its real root-private validator; only listing/Axios boundaries are synthetic.
  const iqUrl = "https://www.iqstructures.com/en/blog";
  const iqResponseUrl = "https://response.iqstructures-synthetic.invalid/relocated/deep/listing/";
  const iqPrimaryUrl = "https://response.iqstructures-synthetic.invalid/relocated/deep/en/article/primary";
  const iqBoxUrl = "https://response.iqstructures-synthetic.invalid/relocated/deep/en/article/box";
  const iqArticleLinkFallbackUrl = "https://response.iqstructures-synthetic.invalid/relocated/deep/en/article/article-link-fallback";
  const iqArticleHrefFallbackUrl = "https://response.iqstructures-synthetic.invalid/relocated/deep/en/article/article-href-fallback";
  const iqGenericFallbackResponseUrl = "https://response.iqstructures-synthetic.invalid/separate/response/en/article/";
  const iqGenericFallbackHref = "plain-generic-fallback";
  const iqGenericFallbackUrl = "https://response.iqstructures-synthetic.invalid/separate/response/en/article/plain-generic-fallback";
  const iqUntitledUrl = "https://www.iqstructures.com/en/article/untitled-same";
  const iqPermittedHostUrl = "https://partner-iqstructures-example.invalid/en/article/permitted-host";
  const iqHyphenHostUrl = "https://www.iq-structures-example.invalid/en/article/hyphen-host";
  const iqFallbackUrl = "https://www.iqstructures.com/en/article/fallback-date";
  const iqRejectedUrl = "https://www.iqstructures.com/en/article/rejected";
  const iqFailureUrl = "https://www.iqstructures.com/en/article/failure";
  const iqLaterGoodUrl = "https://www.iqstructures.com/en/article/later-good";
  const iqAcceptedUrls = [iqPrimaryUrl, iqBoxUrl, iqArticleLinkFallbackUrl, iqArticleHrefFallbackUrl, iqUntitledUrl, iqPermittedHostUrl, iqHyphenHostUrl, iqFallbackUrl, iqLaterGoodUrl];
  const iqExpectedValidationOrder = [...iqAcceptedUrls.slice(0, 7), iqFallbackUrl, iqRejectedUrl, ...Array(env.scrapeRetryAttempts + 1).fill(iqFailureUrl), iqLaterGoodUrl];
  const expectedIqFixtureHttpCalls = 45 + (2 * env.scrapeRetryAttempts);
  let iqFixtureHttpCalls = 0;
  const recordIqCall = () => { fixtureHttpCalls += 1; iqFixtureHttpCalls += 1; };
  const iqArticle = await fixture("iq-structures-news-article.html");
  const iqFallbackArticle = await fixture("iq-structures-news-article-fallback.html");
  const iqListing = await fixture("iq-structures-news-listing.html");
  const iqValidatedSnippet = "Synthetic IQ Structures article body used solely for an offline characterization. It is intentionally substantial enough for the existing private article validator and deliberately has no title metadata, so the discovery selector result remains observable without making any claim about public content, products, availability, or publications.";
  const originalIqAxiosGet = axios.get;
  const originalIqConsoleLog = console.log;
  const originalIqConsoleWarn = console.warn;
  const iqLogs = [];
  const iqWarnings = [];
  try {
    console.log = (...args) => { iqLogs.push(args.map(String).join(" ")); };
    console.warn = (...args) => { iqWarnings.push(args.map(String).join(" ")); };
    let iqGenericValidatorPoisonCalls = 0;
    const iqListingRequests = [];
    const iqArticleRequests = [];
    axios.get = async (url, options) => {
      recordIqCall(); iqArticleRequests.push({ url, options }); assertWebsiteRequest({ url, options }, url);
      if (url === iqFailureUrl) throw new Error("Synthetic IQ Structures per-article validation failure");
      if (url === iqRejectedUrl) return { data: "<html><head><title>Contact us</title></head><body>synthetic reject</body></html>", request: { res: { responseUrl: url } } };
      if (url === iqFallbackUrl) return { data: iqFallbackArticle, request: { res: { responseUrl: url } } };
      if (iqAcceptedUrls.includes(url) || url === iqGenericFallbackUrl || url.includes("/en/article/iq-cap-")) return { data: iqArticle, request: { res: { responseUrl: url } } };
      throw new Error(`Unexpected synthetic IQ Structures article URL: ${url}`);
    };
    const iqItems = await extractWebsiteItems({ id: "iq-structures-contract", name: "IQ Structures Newsroom", rssUrl: iqUrl, sourceType: "website", topic: "General" }, {
      httpClient: { get: async (url, options) => { recordIqCall(); iqListingRequests.push({ url, options }); assertWebsiteRequest({ url, options }, iqUrl); return { data: iqListing, request: { res: { responseUrl: iqResponseUrl } } }; } },
      validateWebsiteArticleCandidate: async () => { iqGenericValidatorPoisonCalls += 1; throw new Error("IQ Structures must ignore generic validator injection"); },
    });
    assert.equal(iqItems.length, 9, "IQ Structures keeps accepted candidates after filtered, rejected, and exhausted siblings");
    assert.deepEqual(iqItems.map(({ title, link, isoDate, contentSnippet, author, source }) => ({ title, link, isoDate, contentSnippet, author, source })), [
      { title: "First DOM heading title wins", link: iqPrimaryUrl, isoDate: "2025-11-12T13:14:15.000Z", contentSnippet: iqValidatedSnippet, author: "", source: "response.iqstructures-synthetic.invalid" },
      { title: "Synthetic box title", link: iqBoxUrl, isoDate: "2025-11-12T13:14:15.000Z", contentSnippet: iqValidatedSnippet, author: "", source: "response.iqstructures-synthetic.invalid" },
      { title: "Synthetic article-link fallback title", link: iqArticleLinkFallbackUrl, isoDate: "2025-11-12T13:14:15.000Z", contentSnippet: iqValidatedSnippet, author: "", source: "response.iqstructures-synthetic.invalid" },
      { title: "Synthetic article href fallback title", link: iqArticleHrefFallbackUrl, isoDate: "2025-11-12T13:14:15.000Z", contentSnippet: iqValidatedSnippet, author: "", source: "response.iqstructures-synthetic.invalid" },
      { title: "Later titled same URL accepted", link: iqUntitledUrl, isoDate: "2025-11-12T13:14:15.000Z", contentSnippet: iqValidatedSnippet, author: "", source: "iqstructures.com" },
      { title: "Permitted broad iqstructures hostname", link: iqPermittedHostUrl, isoDate: "2025-11-12T13:14:15.000Z", contentSnippet: iqValidatedSnippet, author: "", source: "partner-iqstructures-example.invalid" },
      { title: "Permitted broad iq-structures hostname", link: iqHyphenHostUrl, isoDate: "2025-11-12T13:14:15.000Z", contentSnippet: iqValidatedSnippet, author: "", source: "iq-structures-example.invalid" },
      { title: "Synthetic listing-date fallback", link: iqFallbackUrl, isoDate: "2024-02-03T04:05:06.000Z", contentSnippet: "Synthetic IQ Structures fallback article body has no publication date and is intentionally substantial enough for the existing private article validator. It exists only to characterize listing-date fallback with invented offline text and makes no claim about public content, products, availability, or publications.", author: "", source: "iqstructures.com" },
      { title: "Synthetic later GOOD candidate", link: iqLaterGoodUrl, isoDate: "2025-11-12T13:14:15.000Z", contentSnippet: iqValidatedSnippet, author: "", source: "iqstructures.com" },
    ], "IQ Structures retains real validator metadata precedence, listing fallback, response-base links, and hostname mapping");
    assert.equal(iqItems.every((item) => !("image" in item)), true, "IQ Structures intentionally omits image output even when validation finds an image");
    const iqFirstListingExcerpt = sanitizeFeedText(cheerio.load(iqListing)(".blog__item").first().find(".blog__item-perex, .perex, .excerpt, p").first().text(), "");
    assert.ok(iqFirstListingExcerpt.length > iqValidatedSnippet.length, "IQ Structures measures a first selected listing excerpt field longer than the nonempty validated snippet");
    assert.equal(iqItems[0].contentSnippet, iqValidatedSnippet, "IQ Structures gives the shorter nonempty validated snippet precedence over the measured selected listing excerpt");
    assert.equal(iqGenericValidatorPoisonCalls, 0, "IQ Structures ignores generic validator injection");
    assert.deepEqual(iqListingRequests.map(({ url }) => url), [iqUrl], "IQ Structures injected listing has one request and no pagination");
    assert.deepEqual(iqArticleRequests.map(({ url }) => url), iqExpectedValidationOrder, "IQ Structures keeps the fixed private-validation sequence after canonical reservation and URL filters");
    assert.equal(iqLogs.filter((line) => line.startsWith("[IQ_STRUCTURES_NEWSROOM]")).join("\n"), `[IQ_STRUCTURES_NEWSROOM] source id=iq-structures-contract name=IQ Structures Newsroom requestedUrl=${iqUrl} fetchedUrl=${iqResponseUrl}\n[IQ_STRUCTURES_NEWSROOM] articles_discovered count=19\n[IQ_STRUCTURES_NEWSROOM] skipped link=https://www.iqstructures.com/en/article/reserved#first reason=non-article-url\n[IQ_STRUCTURES_NEWSROOM] skipped link=https://unrelated.example/en/article/unrelated-host reason=unexpected-hostname\n[IQ_STRUCTURES_NEWSROOM] skipped link=https://www.iqstructures.com/en/blog/no-required-article-segment reason=non-article-url\n[IQ_STRUCTURES_NEWSROOM] skipped link=https://www.iqstructures.com/en/article/en/tag/synthetic reason=non-article-url\n[IQ_STRUCTURES_NEWSROOM] skipped link=https://www.iqstructures.com/en/article/en/media/synthetic reason=non-article-url\n[IQ_STRUCTURES_NEWSROOM] skipped link=https://www.iqstructures.com/en/article/synthetic.pdf reason=non-article-url\n[IQ_STRUCTURES_NEWSROOM] skipped link=https://www.iqstructures.com/en/article/page?page=2 reason=non-article-url\n[IQ_STRUCTURES_NEWSROOM] skipped link=https://www.iqstructures.com/en/article/fragment#section reason=non-article-url\n[IQ_STRUCTURES_NEWSROOM] rejected link=${iqRejectedUrl} reason=blocked-page-title\n[IQ_STRUCTURES_NEWSROOM] articles_validated count=9\n[IQ_STRUCTURES_NEWSROOM] articles_skipped count=10`, "IQ Structures retains exact source, skip, rejection, and counter logs");
    assert.equal(iqWarnings.filter((line) => line.includes(iqFailureUrl)).length, 1, "IQ Structures warns once after per-article retry exhaustion and continues");
    assertNoRealIo("IQ Structures injected listing and private validation");

    const iqGenericFallbackListingRequests = [];
    const iqGenericFallbackArticleRequestsStart = iqArticleRequests.length;
    assert.equal(iqGenericFallbackHref.includes("/en/article/"), false, "IQ Structures generic fallback fixture href has no article-path text");
    const iqGenericFallbackItems = await extractWebsiteItems({ id: "iq-structures-contract", name: "IQ Structures Newsroom", rssUrl: iqUrl, sourceType: "website", topic: "General" }, {
      httpClient: { get: async (url, options) => { recordIqCall(); iqGenericFallbackListingRequests.push({ url, options }); assertWebsiteRequest({ url, options }, iqUrl); return { data: `<html><body><div class="blog__item"><a href="${iqGenericFallbackHref}">Synthetic plain generic fallback</a><h3>Synthetic plain generic fallback title</h3><p>Synthetic plain generic fallback excerpt.</p></div></body></html>`, request: { res: { responseUrl: iqGenericFallbackResponseUrl } } }; } },
    });
    assert.deepEqual(iqGenericFallbackItems.map(({ title, link, isoDate, contentSnippet, author, source }) => ({ title, link, isoDate, contentSnippet, author, source })), [{ title: "Synthetic plain generic fallback title", link: iqGenericFallbackUrl, isoDate: "2025-11-12T13:14:15.000Z", contentSnippet: iqValidatedSnippet, author: "", source: "response.iqstructures-synthetic.invalid" }], "IQ Structures generic href fallback resolves a plain basename from an /en/article/ response directory");
    assert.deepEqual(iqGenericFallbackListingRequests.map(({ url }) => url), [iqUrl], "IQ Structures generic fallback dispatcher has one listing request");
    assert.deepEqual(iqArticleRequests.slice(iqGenericFallbackArticleRequestsStart).map(({ url }) => url), [iqGenericFallbackUrl], "IQ Structures generic fallback uses the shared private article fetch in order");
    assertNoRealIo("IQ Structures generic fallback dispatcher");

    const iqEmptyRequests = []; const iqEmptyLogsStart = iqLogs.length;
    assert.deepEqual(await extractWebsiteItems({ id: "iq-structures-contract", name: "IQ Structures Newsroom", rssUrl: iqUrl, sourceType: "website", topic: "General" }, { httpClient: { get: async (url, options) => { recordIqCall(); iqEmptyRequests.push({ url, options }); assertWebsiteRequest({ url, options }, iqUrl); return { data: "<html><body></body></html>", request: { res: { responseUrl: iqResponseUrl } } }; } } }), [], "IQ Structures empty listing returns no items");
    assert.deepEqual(iqEmptyRequests.map(({ url }) => url), [iqUrl]);
    assert.equal(iqLogs.slice(iqEmptyLogsStart).filter((line) => line.startsWith("[IQ_STRUCTURES_NEWSROOM]")).join("\n"), `[IQ_STRUCTURES_NEWSROOM] source id=iq-structures-contract name=IQ Structures Newsroom requestedUrl=${iqUrl} fetchedUrl=${iqResponseUrl}\n[IQ_STRUCTURES_NEWSROOM] articles_discovered count=0\n[IQ_STRUCTURES_NEWSROOM] articles_validated count=0\n[IQ_STRUCTURES_NEWSROOM] articles_skipped count=0`);
    assertNoRealIo("IQ Structures empty listing");

    const iqCapUrls = Array.from({ length: 25 }, (_, index) => `https://www.iqstructures.com/en/article/iq-cap-${index}`);
    const iqCapRequests = [];
    const iqCapListing = `<html><body>${iqCapUrls.map((url, index) => `<div class="blog__item"><a class="blog__item-link" href="${url}">Synthetic IQ cap ${index}</a></div>`).join("")}</body></html>`;
    const iqCapItems = await extractWebsiteItems({ id: "iq-structures-contract", name: "IQ Structures Newsroom", rssUrl: iqUrl, sourceType: "website", topic: "General" }, { httpClient: { get: async (url, options) => { recordIqCall(); iqCapRequests.push({ url, options }); assertWebsiteRequest({ url, options }, iqUrl); return { data: iqCapListing, request: { res: { responseUrl: iqResponseUrl } } }; } } });
    assert.equal(iqCapItems.length, 25, "IQ Structures has no artificial candidate cap");
    assert.deepEqual(iqCapRequests.map(({ url }) => url), [iqUrl], "IQ Structures cap case has no pagination request");
    assert.deepEqual(iqArticleRequests.slice(-25).map(({ url }) => url), iqCapUrls, "IQ Structures validates every bounded accepted candidate in discovery order");
    assertNoRealIo("IQ Structures uncapped candidate characterization");

    const iqInitialErrors = []; const iqInitialRequests = [];
    await assert.rejects(extractWebsiteItems({ id: "iq-structures-contract", name: "IQ Structures Newsroom", rssUrl: iqUrl, sourceType: "website", topic: "General" }, { httpClient: { get: async (url, options) => { recordIqCall(); iqInitialRequests.push({ url, options }); assertWebsiteRequest({ url, options }, iqUrl); const error = new Error(`Synthetic IQ Structures initial failure ${iqInitialErrors.length + 1}`); iqInitialErrors.push(error); throw error; } } }), (error) => error === iqInitialErrors.at(-1), "IQ Structures initial retry exhaustion preserves final error identity");
    assert.equal(iqInitialErrors.length, env.scrapeRetryAttempts + 1, "IQ Structures initial listing has the shared retry budget");
    assert.deepEqual(iqInitialRequests.map(({ url }) => url), Array(env.scrapeRetryAttempts + 1).fill(iqUrl), "IQ Structures initial retries have the fixed listing-only request sequence");
    assertNoRealIo("IQ Structures initial retry exhaustion");

    const iqDefaultUrl = "https://www.iqstructures.com/en/article/default-client";
    const iqDefaultRequests = [];
    axios.get = async (url, options) => { recordIqCall(); iqDefaultRequests.push({ url, options }); assertWebsiteRequest({ url, options }, url); if (url === iqUrl) return { data: `<html><body><div class="blog__item"><a class="blog__item-link" href="${iqDefaultUrl}">Synthetic IQ default title</a></div></body></html>`, request: { res: { responseUrl: iqResponseUrl } } }; if (url === iqDefaultUrl) return { data: iqArticle, request: { res: { responseUrl: url } } }; throw new Error(`Unexpected synthetic IQ Structures default URL: ${url}`); };
    assert.deepEqual(await extractWebsiteItems({ id: "iq-structures-contract", name: "IQ Structures Newsroom", rssUrl: iqUrl, sourceType: "website", topic: "General" }, { validateWebsiteArticleCandidate: async () => { iqGenericValidatorPoisonCalls += 1; throw new Error("IQ Structures default client must ignore generic validator injection"); } }), [{ title: "Synthetic IQ default title", link: iqDefaultUrl, isoDate: "2025-11-12T13:14:15.000Z", contentSnippet: iqValidatedSnippet, author: "", source: "iqstructures.com" }], "IQ Structures production default client uses shared Axios for listing and private validation");
    assert.equal(iqGenericValidatorPoisonCalls, 0, "IQ Structures default client never invokes generic validator injection");
    assert.deepEqual(iqDefaultRequests.map(({ url }) => url), [iqUrl, iqDefaultUrl], "IQ Structures default-client sequence has one listing and one article request");
    assertNoRealIo("IQ Structures default-client dispatcher");

    let iqMalformedArticleCalls = 0;
    axios.get = async () => { iqMalformedArticleCalls += 1; throw new Error("IQ Structures malformed discovery must not start article validation"); };
    await assert.rejects(extractWebsiteItems({ id: "iq-structures-contract", name: "IQ Structures Newsroom", rssUrl: iqUrl, sourceType: "website", topic: "General" }, { httpClient: { get: async (url, options) => { recordIqCall(); assertWebsiteRequest({ url, options }, iqUrl); return { data: `<html><body><div class="blog__item"><a class="blog__item-link" href="${iqLaterGoodUrl}">Prior valid discovery</a></div><div class="blog__item"><a class="blog__item-link" href="http://[">Malformed later link</a></div></body></html>`, request: { res: { responseUrl: iqResponseUrl } } }; } } }), /Invalid URL/, "IQ Structures malformed later href rejects from new URL");
    assert.equal(iqMalformedArticleCalls, 0, "IQ Structures malformed discovery rejects before any article request");
    assertNoRealIo("IQ Structures malformed discovery rejection");
  } finally {
    axios.get = originalIqAxiosGet;
    console.log = originalIqConsoleLog;
    console.warn = originalIqConsoleWarn;
  }
  // eu-LISA characterization: preserve the central dispatcher/private-validator boundary while isolating it offline.
  const euLisaUrl = "https://www.eulisa.europa.eu/news-and-events";
  const euLisaResponseUrl = "https://www.eulisa.europa.eu/news-and-events/relocated/listing/";
  const euLisaFeed = { id: "eulisa-contract", name: "eu-LISA Updates", rssUrl: euLisaUrl, sourceType: "website", topic: "General" };
  const euLisaPrimaryUrl = "https://www.eulisa.europa.eu/newsroom/synthetic-primary";
  const euLisaNewsUrl = "https://www.eulisa.europa.eu/news-and-events/news/synthetic-news";
  const euLisaEventUrl = "https://www.eulisa.europa.eu/news-and-events/events/synthetic-event";
  const euLisaFallbackUrl = "https://www.eulisa.europa.eu/newsroom/synthetic-fallback";
  const euLisaRetainedUrl = "https://www.eulisa.europa.eu/newsroom/synthetic-retained-after-nav";
  const euLisaRejectedUrl = "https://www.eulisa.europa.eu/newsroom/synthetic-rejected";
  const euLisaFailureUrl = "https://www.eulisa.europa.eu/newsroom/synthetic-validation-failure";
  const euLisaLaterGoodUrl = "https://www.eulisa.europa.eu/newsroom/synthetic-later-good";
  const euLisaAcceptedUrls = [euLisaPrimaryUrl, euLisaNewsUrl, euLisaEventUrl, euLisaFallbackUrl, euLisaRetainedUrl, euLisaLaterGoodUrl];
  const euLisaExpectedValidationOrder = [...euLisaAcceptedUrls.slice(0, 5), euLisaRejectedUrl, ...Array(env.scrapeRetryAttempts + 1).fill(euLisaFailureUrl), euLisaLaterGoodUrl];
  const expectedEuLisaFixtureHttpCalls = 44 + (2 * env.scrapeRetryAttempts);
  let euLisaFixtureHttpCalls = 0;
  const recordEuLisaCall = () => { fixtureHttpCalls += 1; euLisaFixtureHttpCalls += 1; };
  const euLisaListing = await fixture("eulisa-news-listing.html");
  const euLisaArticle = await fixture("eulisa-news-article.html");
  const euLisaFallbackArticle = await fixture("eulisa-news-article-fallback.html");
  const euLisaListingDocument = cheerio.load(euLisaListing);
  const euLisaPrimaryAnchor = euLisaListingDocument('main article a[href="../../../newsroom/synthetic-primary"]').first();
  assert.equal(euLisaPrimaryAnchor.find("time").attr("datetime"), "2024-01-02T03:04:05Z", "eu-LISA primary selected anchor contains its conflicting listing datetime");
  const euLisaValidatedSnippet = "Synthetic eu-LISA article body used solely for offline characterization. It has intentionally conflicting nonempty article metadata and text so the real private validator's output mapping remains observable without claiming any public publication, event, service, availability, policy, or current source markup.";
  const euLisaFallbackSnippet = "Synthetic eu-LISA fallback article body exists only to characterize existing listing-date and empty-image fallback behavior. Its invented text is sufficiently article-shaped through the current newsroom context and makes no public-content, availability, or markup claim.";
  const originalEuLisaAxiosGet = axios.get;
  const originalEuLisaConsoleLog = console.log;
  const originalEuLisaConsoleWarn = console.warn;
  try {
    const euLisaLogs = []; const euLisaWarnings = [];
    console.log = (...args) => { euLisaLogs.push(args.map(String).join(" ")); };
    console.warn = (...args) => { euLisaWarnings.push(args.map(String).join(" ")); };
    let euLisaGenericValidatorPoisonCalls = 0;
    const euLisaListingRequests = []; const euLisaArticleRequests = [];
    axios.get = async (url, options) => {
      recordEuLisaCall(); euLisaArticleRequests.push({ url, options }); assertWebsiteRequest({ url, options }, url);
      if (url === euLisaFailureUrl) throw new Error("Synthetic eu-LISA per-article validation failure");
      if (url === euLisaRejectedUrl) return { data: "<html><head><title>Contact us</title></head><body>synthetic rejection</body></html>", request: { res: { responseUrl: url } } };
      if (url === euLisaFallbackUrl) return { data: euLisaFallbackArticle, request: { res: { responseUrl: url } } };
      if (euLisaAcceptedUrls.includes(url) || url.includes("/synthetic-cap-")) return { data: euLisaArticle, request: { res: { responseUrl: url } } };
      throw new Error(`Unexpected synthetic eu-LISA article URL: ${url}`);
    };
    const euLisaItems = await extractWebsiteItems(euLisaFeed, {
      httpClient: { get: async (url, options) => { recordEuLisaCall(); euLisaListingRequests.push({ url, options }); assertWebsiteRequest({ url, options }, euLisaUrl); return { data: euLisaListing, request: { res: { responseUrl: euLisaResponseUrl } } }; } },
      validateWebsiteArticleCandidate: async () => { euLisaGenericValidatorPoisonCalls += 1; throw new Error("eu-LISA must ignore generic validator injection"); },
    });
    assert.deepEqual(euLisaItems, [
      { title: "Synthetic eu-LISA article title wins", link: euLisaPrimaryUrl, isoDate: "2025-12-13T14:15:16.000Z", image: "https://www.eulisa.europa.eu/media/synthetic-eulisa.jpg", contentSnippet: euLisaValidatedSnippet, author: "", source: "eulisa.europa.eu" },
      { title: "Synthetic eu-LISA article title wins", link: euLisaNewsUrl, isoDate: "2025-12-13T14:15:16.000Z", image: "https://www.eulisa.europa.eu/media/synthetic-eulisa.jpg", contentSnippet: euLisaValidatedSnippet, author: "", source: "eulisa.europa.eu" },
      { title: "Synthetic eu-LISA article title wins", link: euLisaEventUrl, isoDate: "2025-12-13T14:15:16.000Z", image: "https://www.eulisa.europa.eu/media/synthetic-eulisa.jpg", contentSnippet: euLisaValidatedSnippet, author: "", source: "eulisa.europa.eu" },
      { title: "Synthetic listing-date fallback", link: euLisaFallbackUrl, isoDate: "2024-05-06T07:08:09.000Z", image: "", contentSnippet: euLisaFallbackSnippet, author: "", source: "eulisa.europa.eu" },
      { title: "Synthetic eu-LISA article title wins", link: euLisaRetainedUrl, isoDate: "2025-12-13T14:15:16.000Z", image: "https://www.eulisa.europa.eu/media/synthetic-eulisa.jpg", contentSnippet: euLisaValidatedSnippet, author: "", source: "eulisa.europa.eu" },
      { title: "Synthetic eu-LISA article title wins", link: euLisaLaterGoodUrl, isoDate: "2025-12-13T14:15:16.000Z", image: "https://www.eulisa.europa.eu/media/synthetic-eulisa.jpg", contentSnippet: euLisaValidatedSnippet, author: "", source: "eulisa.europa.eu" },
    ], "eu-LISA keeps root-private validation metadata, listing fallbacks, and output mapping");
    assert.equal(euLisaGenericValidatorPoisonCalls, 0, "eu-LISA never invokes the generic injected validator");
    assert.deepEqual(euLisaListingRequests.map(({ url }) => url), [euLisaUrl], "eu-LISA injects only its initial listing and does not paginate");
    assert.deepEqual(euLisaArticleRequests.map(({ url }) => url), euLisaExpectedValidationOrder, "eu-LISA accepts the four observed URL families, canonicalizes first-wins, and continues after rejected/exhausted siblings");
    assert.equal(euLisaWarnings.filter((line) => line.includes(euLisaFailureUrl)).length, 1, "eu-LISA warns once after private-validator retry exhaustion");
    assertNoRealIo("eu-LISA injected listing and private validation");

    const euLisaEmptyRequests = [];
    assert.deepEqual(await extractWebsiteItems(euLisaFeed, { httpClient: { get: async (url, options) => { recordEuLisaCall(); euLisaEmptyRequests.push({ url, options }); assertWebsiteRequest({ url, options }, euLisaUrl); return { data: "<html><body></body></html>", request: { res: { responseUrl: euLisaResponseUrl } } }; } } }), [], "eu-LISA empty listing returns no items");
    assert.deepEqual(euLisaEmptyRequests.map(({ url }) => url), [euLisaUrl]); assertNoRealIo("eu-LISA empty listing");

    const euLisaBareCapUrl = "https://eulisa.europa.eu/newsroom/synthetic-cap-0";
    const euLisaCapUrls = Array.from({ length: 32 }, (_, index) => index === 0 ? euLisaBareCapUrl : `https://www.eulisa.europa.eu/${index % 4 === 0 ? "newsroom" : index % 4 === 1 ? "news-and-events/newsroom" : index % 4 === 2 ? "news-and-events/events" : "news-and-events/news"}/synthetic-cap-${index}`);
    const euLisaBoundedUrls = euLisaCapUrls.slice(0, 30);
    const euLisaCapRequests = []; const euLisaCapArticleStart = euLisaArticleRequests.length;
    axios.get = async (url, options) => {
      recordEuLisaCall(); euLisaArticleRequests.push({ url, options }); assertWebsiteRequest({ url, options }, url);
      if (euLisaBoundedUrls.indexOf(url) % 2 === 1) return { data: "<html><head><title>Contact us</title></head><body>synthetic cap rejection</body></html>", request: { res: { responseUrl: url } } };
      if (euLisaBoundedUrls.includes(url)) return { data: euLisaArticle, request: { res: { responseUrl: url } } };
      throw new Error(`eu-LISA must not validate beyond slice(0,30): ${url}`);
    };
    const euLisaCapListing = `<html><body>${euLisaCapUrls.map((url, index) => `<article><a href="${url}">Synthetic eu-LISA cap ${index}</a></article>`).join("")}</body></html>`;
    const euLisaCapItems = await extractWebsiteItems(euLisaFeed, { httpClient: { get: async (url, options) => { recordEuLisaCall(); euLisaCapRequests.push({ url, options }); assertWebsiteRequest({ url, options }, euLisaUrl); return { data: euLisaCapListing, request: { res: { responseUrl: euLisaResponseUrl } } }; } } });
    assert.deepEqual(euLisaCapRequests.map(({ url }) => url), [euLisaUrl], "eu-LISA cap case performs only its initial listing request");
    assert.deepEqual(euLisaArticleRequests.slice(euLisaCapArticleStart).map(({ url }) => url), euLisaBoundedUrls, "eu-LISA validates the exact first 30 mixed candidates in discovery order");
    assert.ok(euLisaArticleRequests.slice(euLisaCapArticleStart).map(({ url }) => url).includes(euLisaBareCapUrl), "eu-LISA validates the accepted bare-host cap candidate within slice(0,30)");
    assert.deepEqual(euLisaCapItems.map(({ link }) => link), euLisaBoundedUrls.filter((_, index) => index % 2 === 0), "eu-LISA's pre-validation cap retains accepted mixed candidates in order");
    assertNoRealIo("eu-LISA pre-validation cap");

    const euLisaInitialErrors = []; const euLisaInitialRequests = [];
    await assert.rejects(extractWebsiteItems(euLisaFeed, { httpClient: { get: async (url, options) => { recordEuLisaCall(); euLisaInitialRequests.push({ url, options }); assertWebsiteRequest({ url, options }, euLisaUrl); const error = new Error(`Synthetic eu-LISA initial failure ${euLisaInitialErrors.length + 1}`); euLisaInitialErrors.push(error); throw error; } } }), (error) => error === euLisaInitialErrors.at(-1), "eu-LISA initial shared fetch preserves exact final error identity");
    assert.deepEqual(euLisaInitialRequests.map(({ url }) => url), Array(env.scrapeRetryAttempts + 1).fill(euLisaUrl), "eu-LISA initial retry request sequence is fixed");
    assertNoRealIo("eu-LISA initial retry exhaustion");

    const euLisaDefaultRequests = [];
    axios.get = async (url, options) => { recordEuLisaCall(); euLisaDefaultRequests.push({ url, options }); assertWebsiteRequest({ url, options }, url); if (url === euLisaUrl) return { data: `<html><body><article><a href="${euLisaPrimaryUrl}">Synthetic default eu-LISA title</a></article></body></html>`, request: { res: { responseUrl: euLisaResponseUrl } } }; if (url === euLisaPrimaryUrl) return { data: euLisaArticle, request: { res: { responseUrl: url } } }; throw new Error(`Unexpected synthetic eu-LISA default URL: ${url}`); };
    assert.deepEqual(await extractWebsiteItems(euLisaFeed, { validateWebsiteArticleCandidate: async () => { euLisaGenericValidatorPoisonCalls += 1; throw new Error("eu-LISA default client must ignore generic validator injection"); } }), [{ title: "Synthetic eu-LISA article title wins", link: euLisaPrimaryUrl, isoDate: "2025-12-13T14:15:16.000Z", image: "https://www.eulisa.europa.eu/media/synthetic-eulisa.jpg", contentSnippet: euLisaValidatedSnippet, author: "", source: "eulisa.europa.eu" }], "eu-LISA production default client uses shared Axios for listing and private validation");
    assert.equal(euLisaGenericValidatorPoisonCalls, 0, "eu-LISA default client never invokes generic validator injection");
    assert.deepEqual(euLisaDefaultRequests.map(({ url }) => url), [euLisaUrl, euLisaPrimaryUrl], "eu-LISA default client has the fixed listing/article sequence");
    assertNoRealIo("eu-LISA default-client dispatcher");
  } finally {
    axios.get = originalEuLisaAxiosGet;
    console.log = originalEuLisaConsoleLog;
    console.warn = originalEuLisaConsoleWarn;
  }
  const expectedLandqartFixtureHttpCalls = 1 + 1;
  const expectedLinxensFixtureHttpCalls = 4 + 3 + 2 + 3 + (env.scrapeRetryAttempts + 2);
  const expectedKoenigFixtureHttpCalls = 53 + (2 * env.scrapeRetryAttempts);
  const expectedAtlanticFixtureHttpCalls = 47 + (3 * env.scrapeRetryAttempts);
  assert.equal(sicpaFixtureHttpCalls, expectedSicpaFixtureHttpCalls, "SICPA must use its fixed fixture HTTP call budget");
  assert.equal(iqFixtureHttpCalls, expectedIqFixtureHttpCalls, "IQ Structures must use its fixed fixture HTTP call budget");
  assert.equal(euLisaFixtureHttpCalls, expectedEuLisaFixtureHttpCalls, "eu-LISA must use its fixed fixture HTTP call budget");
  assert.equal(atlanticFixtureHttpCalls, expectedAtlanticFixtureHttpCalls, "Atlantic Zeiser must use its fixed fixture HTTP call budget");
  assert.equal(cbpFixtureHttpCalls, expectedCbpFixtureHttpCalls, "CBP must use its fixed fixture HTTP call budget");
  assert.equal(fixtureHttpCalls, 12 + (2 * (env.scrapeRetryAttempts + 1)) + 5 + 3 + 10 + env.scrapeRetryAttempts + 11 + env.scrapeRetryAttempts + expectedLandqartFixtureHttpCalls + expectedLinxensFixtureHttpCalls + expectedKoenigFixtureHttpCalls + expectedAtlanticFixtureHttpCalls + expectedGovUkFixtureHttpCalls + expectedCbpFixtureHttpCalls + expectedSicpaFixtureHttpCalls + expectedIqFixtureHttpCalls + expectedEuLisaFixtureHttpCalls, "each parser path must use its injected fixture HTTP boundary");
  process.stdout.write("source parser contracts: PASS\\n");
} finally {
  axios.defaults.adapter = original.axiosAdapter; http.request = original.httpRequest; https.request = original.httpsRequest; net.connect = original.netConnect; globalThis.fetch = original.fetch;
}

import assert from "node:assert/strict";
import {
  ArticleRequestError,
  resolveArticleFeedScope,
} from "../backend/src/controllers/articleController.js";

const stampboxx = {
  id: "stampboxx-feed",
  name: "Stampboxx",
  rssUrl: "https://stampboxx.com/blogs/articles.atom",
  sourceType: "rss",
  sourceGroup: "Vendors",
};
const alert = {
  id: "alert-feed",
  name: "Banknotes Google Alert",
  rssUrl: "https://www.google.com/alerts/feeds/example",
};
const feeds = [stampboxx, alert];

function assertInvalid(query, label) {
  assert.throws(
    () => resolveArticleFeedScope(query, feeds),
    (error) => error instanceof ArticleRequestError && error.status === 400 && /source scope|feed/i.test(error.message),
    label,
  );
}

assertInvalid({ feed: "UNKNOWN" }, "unknown legacy feed labels fail closed");
assertInvalid({ feedId: "" }, "an explicit empty feedId cannot become an all-source request");
assertInvalid({ feedIds: "" }, "an explicit empty feedIds cannot become an all-source request");
assertInvalid({ feedIds: ["stampboxx-feed", "unknown-feed"] }, "mixed known and unknown repeated feed ids fail closed");
assertInvalid({ feedIds: "stampboxx-feed,unknown-feed" }, "mixed known and unknown comma-separated feed ids fail closed");

assert.deepEqual(
  resolveArticleFeedScope({}, feeds),
  { feedId: "", feedIds: [], publisherArticleAssociations: [] },
  "an absent source scope retains the legacy all-source listing",
);
assert.deepEqual(
  resolveArticleFeedScope({ feed: "stampboxx" }, feeds).feedId,
  stampboxx.id,
  "legacy feed-name source selection remains supported",
);
assert.deepEqual(
  resolveArticleFeedScope({ feed: "stampboxx.com" }, feeds).feedId,
  stampboxx.id,
  "legacy feed-domain source labels remain supported",
);
assert.deepEqual(
  resolveArticleFeedScope({ feedId: alert.id }, feeds),
  { feedId: alert.id, feedIds: [], publisherArticleAssociations: [] },
  "a valid selected nonpublisher feed remains an exact source scope",
);
const selectedStampboxx = resolveArticleFeedScope({ feedId: stampboxx.id }, feeds);
assert.equal(selectedStampboxx.feedId, stampboxx.id, "a valid Stampboxx feed id remains selected");
assert.equal(selectedStampboxx.publisherArticleAssociations.length, 1, "trusted selected feeds retain Stampboxx association resolution");
assert.deepEqual(
  resolveArticleFeedScope({ feedIds: [stampboxx.id, alert.id, stampboxx.id] }, feeds).feedIds,
  [stampboxx.id, alert.id],
  "valid repeated feedIds remain supported and are de-duplicated without broadening scope",
);

console.log("Article controller source-scope checks passed.");

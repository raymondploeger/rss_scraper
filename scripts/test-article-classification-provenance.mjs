import assert from "node:assert/strict";
import * as classificationModule from "../backend/src/services/articleClassificationService.js";

const input = {
  title: "Synthetic banknote bulletin",
  contentSnippet: "Synthetic supporting context.",
  link: "https://example.test/ignored-signed-url?token=synthetic-secret",
};
// The fallback keeps this a behavioral RED assertion: before the opt-in
// diagnostic exists, classification still works but provides no rule evidence.
const explained = (classificationModule.explainArticleClassification
  ? classificationModule.explainArticleClassification(input)
  : { ...classificationModule.classifyArticleForIngest(input), provenance: { rules: [] } });

assert.deepEqual(explained.classifications, ["banknotes"]);
assert.deepEqual(explained.provenance.rules, [{
  ruleId: "banknotes",
  score: 1,
  contributions: [{
    kind: "local_text",
    term: "banknote",
    inputFields: ["title"],
    contribution: 1,
  }],
}]);

const titleOnly = classificationModule.explainArticleClassification({ title: "Synthetic passport notice" });
const snippetOnly = classificationModule.explainArticleClassification({
  title: "Synthetic update",
  contentSnippet: "Synthetic passport notice.",
});
assert.deepEqual(titleOnly.provenance.rules[0].contributions[0].inputFields, ["title"]);
assert.deepEqual(snippetOnly.provenance.rules[0].contributions[0].inputFields, ["contentSnippet"]);

const urlOnly = classificationModule.explainArticleClassification({
  title: "Synthetic update",
  contentSnippet: "No local classification terms.",
  source: "Synthetic source",
  feedName: "Synthetic feed",
  keywords: ["synthetic metadata"],
  link: "https://example.test/passport-banknote?signature=do-not-copy",
});
assert.deepEqual(urlOnly.classifications, []);
assert.equal(JSON.stringify(urlOnly.provenance).includes("signature"), false, "URL values must never be copied into provenance");

const sourceOnly = classificationModule.explainArticleClassification({ title: "Synthetic update", source: "BanknoteNews" });
assert.deepEqual(sourceOnly.provenance.rules[0].contributions, [{
  kind: "approved_source_exception", term: "banknotenews", inputFields: ["source"], contribution: 1,
}]);
const feedNameOnly = classificationModule.explainArticleClassification({ title: "Synthetic update", feedName: "Notafilia" });
assert.deepEqual(feedNameOnly.provenance.rules[0].contributions, [{
  kind: "approved_source_exception", term: "notafilia", inputFields: ["feedName"], contribution: 1,
}]);

const sourceTopicCause = classificationModule.explainArticleClassification({
  title: "Synthetic update",
  source: "BanknoteNews",
  topic: "General",
});
assert.deepEqual(sourceTopicCause.provenance.topic, {
  result: "Banknotes",
  kind: "banknotes_source_or_current_topic",
  ruleId: "banknotes",
  sourceEvidence: [{ term: "banknotenews", inputFields: ["source"] }],
  currentTopicMatchesBanknotes: false,
});

const feedNameTopicCause = classificationModule.explainArticleClassification({
  title: "Synthetic update",
  feedName: "Notafilia",
  topic: "General",
});
assert.deepEqual(feedNameTopicCause.provenance.topic, {
  result: "Banknotes",
  kind: "banknotes_source_or_current_topic",
  ruleId: "banknotes",
  sourceEvidence: [{ term: "notafilia", inputFields: ["feedName"] }],
  currentTopicMatchesBanknotes: false,
});

const currentTopicCause = classificationModule.explainArticleClassification({
  title: "Synthetic banknote update",
  topic: "Banknotes",
});
assert.deepEqual(currentTopicCause.provenance.topic, {
  result: "Banknotes",
  kind: "banknotes_source_or_current_topic",
  ruleId: "banknotes",
  sourceEvidence: [],
  currentTopicMatchesBanknotes: true,
});

const bothTopicCauses = classificationModule.explainArticleClassification({
  title: "Synthetic banknote update",
  feedName: "Notafilia",
  topic: "Banknotes",
});
assert.deepEqual(bothTopicCauses.provenance.topic, {
  result: "Banknotes",
  kind: "banknotes_source_or_current_topic",
  ruleId: "banknotes",
  sourceEvidence: [{ term: "notafilia", inputFields: ["feedName"] }],
  currentTopicMatchesBanknotes: true,
});

const noBanknoteMatch = classificationModule.explainArticleClassification({
  title: "Synthetic update",
  keywords: ["banknotes"],
  topic: "Banknotes",
});
assert.deepEqual(noBanknoteMatch.provenance.topic, {
  result: "Banknotes",
  kind: "retained_current_topic",
});

const keywordOnly = classificationModule.explainArticleClassification({ title: "Synthetic update", keywords: ["banknotes"] });
assert.deepEqual(keywordOnly.classifications, []);
assert.deepEqual(keywordOnly.provenance.keywordDomainOnly, [{
  ruleId: "banknotes", term: "banknotes", inputFields: ["keywords"], contribution: 0, domains: ["banknotes"],
}]);
assert.deepEqual(classificationModule.explainArticleClassification({ title: "Synthetic update", keywords: ["banknotes-report"] }).provenance.keywordDomainOnly, []);

const repeated = classificationModule.explainArticleClassification({ title: "banknote banknote", contentSnippet: "banknote" });
assert.equal(repeated.provenance.rules[0].contributions.filter(({ term }) => term === "banknote").length, 1);
assert.deepEqual(repeated.provenance.rules[0].contributions[0].inputFields, ["title", "contentSnippet"]);

const combined = classificationModule.explainArticleClassification({ title: "bank", contentSnippet: "note synthetic update" });
assert.deepEqual(combined.provenance.rules[0].contributions, [{
  kind: "local_text", term: "bank note", inputFields: ["combined_local"], contribution: 1,
}]);

const conditionalNegative = classificationModule.explainArticleClassification({ title: "Synthetic security features update" });
assert.deepEqual(conditionalNegative.classifications, []);
assert.deepEqual(conditionalNegative.provenance.rejectedConditions, [{
  ruleId: "security_features", term: "security features", inputFields: ["title"], reason: "missing_local_corroboration",
}]);
const conditionalPositive = classificationModule.explainArticleClassification({ title: "Synthetic security features for a banknote" });
const conditionalContribution = conditionalPositive.provenance.rules.find(({ ruleId }) => ruleId === "security_features").contributions[0];
assert.equal(conditionalContribution.kind, "conditional_local_text");
assert.deepEqual(conditionalContribution.corroboratingEvidence, [{ term: "banknote", inputFields: ["title"] }]);

const borderGated = classificationModule.explainArticleClassification({ title: "Synthetic frontier update" });
assert.deepEqual(borderGated.classifications, ["border_control"]);
assert.deepEqual(borderGated.profileSignals, []);
assert.deepEqual(borderGated.provenance.profileSignals, [{
  ruleId: "border_control", profileId: "border_control", included: false, gate: "restricted_border_control", titleEvidence: [], contentEvidence: [],
}]);

const retainedTopic = classificationModule.explainArticleClassification({ title: "Synthetic update", topic: "Identity Documents" });
assert.deepEqual(retainedTopic.provenance.topic, { result: "Identity Documents", kind: "retained_current_topic" });

const multiLabelInput = { title: "Synthetic passport with hologram and banknote", topic: "General" };
assert.deepEqual(
  (() => {
    const { provenance, ...classification } = classificationModule.explainArticleClassification(multiLabelInput);
    return classification;
  })(),
  classificationModule.classifyArticleForIngest(multiLabelInput),
  "diagnostic classification must preserve normal ordered multi-label output"
);

process.stdout.write(`${JSON.stringify({ status: "passed" })}\n`);

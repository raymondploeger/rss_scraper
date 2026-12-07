import assert from "node:assert/strict";
// CLASSIFICATION_MODULE lets this same repository-local contract exercise an
// ephemeral historical module for a RED proof without adding a fixture copy.
const { classifyArticleForIngest } = await import(
  process.env.CLASSIFICATION_MODULE || "../backend/src/services/articleClassificationService.js"
);

function assertIncludes(values, expected, label) {
  assert.ok(values.includes(expected), `${label}: expected ${expected}, got ${JSON.stringify(values)}`);
}

function assertUrlOnlyDoesNotClassify(link, label) {
  const classification = classifyArticleForIngest({
    title: "Quarterly market update",
    contentSnippet: "Market activity remained broadly stable.",
    link,
    source: "Example News",
    feedName: "General News",
  });

  assert.deepEqual(classification.classifications, [], `${label}: URL-only terms must not create an article classification`);
  assert.deepEqual(classification.domains, [], `${label}: URL-only terms must not create an article domain`);
  assert.deepEqual(classification.profileSignals, [], `${label}: URL-only terms must not create a profile signal`);
}

// Positive controls: evidence in a title or snippet must keep its established
// classification, independently of the retained link API parameter.
const titleOnlyBanknote = classifyArticleForIngest({
  title: "Central bank unveils a new banknote",
  link: "https://example.test/ordinary-update",
});
assertIncludes(titleOnlyBanknote.classifications, "banknotes", "title-only banknote");
assertIncludes(titleOnlyBanknote.profileSignals, "central_bank", "title-only banknote");

const snippetOnlyPassport = classifyArticleForIngest({
  title: "Government update",
  contentSnippet: "The new passport issuance programme begins next month.",
  link: "https://example.test/ordinary-update",
});
assertIncludes(snippetOnlyPassport.classifications, "passports", "snippet-only passport");
assertIncludes(snippetOnlyPassport.profileSignals, "passport_authority", "snippet-only passport");

const titleOnlySecurity = classifyArticleForIngest({
  title: "New hologram protects the passport booklet",
  link: "https://example.test/ordinary-update",
});
assertIncludes(titleOnlySecurity.classifications, "security_features", "title-only security feature");
assertIncludes(titleOnlySecurity.profileSignals, "security_printer", "title-only security feature");

const snippetOnlyIdentityAuthentication = classifyArticleForIngest({
  title: "Service update",
  contentSnippet: "The service adds identity verification and authentication for applicants.",
  link: "https://example.test/ordinary-update",
});
assertIncludes(snippetOnlyIdentityAuthentication.classifications, "identity_verification", "snippet-only identity authentication");
assertIncludes(snippetOnlyIdentityAuthentication.profileSignals, "identity_verification", "snippet-only identity authentication");

// A URL is transport metadata, not article evidence, for every rule family.
[
  ["https://example.test/central-bank-new-banknote", "banknotes"],
  ["https://example.test/passport-renewal", "passports"],
  ["https://example.test/hologram-security-thread", "security printing"],
  ["https://example.test/identity-authentication", "identity authentication"],
  ["https://example.test/border-control-entry-exit", "border control"],
].forEach(([link, label]) => assertUrlOnlyDoesNotClassify(link, label));

assertUrlOnlyDoesNotClassify(
  "https://example.test/passport-banknote-hologram-identity-authentication-border-control",
  "irrelevant article with a highly topical slug"
);

// Preserve intentional metadata exceptions. They are narrowly scoped and are
// not URL-derived evidence: the exact keyword adds only a banknotes domain,
// while the trusted source rule retains its banknote classification.
const keywordOnlyBanknote = classifyArticleForIngest({
  title: "Quarterly market update",
  topic: "General",
  keywords: ["banknotes"],
});
assert.deepEqual(keywordOnlyBanknote.classifications, [], "keyword-only banknotes must not create a classification");
assert.deepEqual(keywordOnlyBanknote.profileSignals, [], "keyword-only banknotes must not create a profile signal");
assert.deepEqual(keywordOnlyBanknote.domains, ["banknotes"], "exact keyword whitelist keeps its domain-only exception");

const sourceOnlyBanknote = classifyArticleForIngest({
  title: "Quarterly market update",
  topic: "General",
  source: "BanknoteNews",
});
assertIncludes(sourceOnlyBanknote.classifications, "banknotes", "trusted banknote source exception");
assert.equal(sourceOnlyBanknote.topic, "Banknotes", "trusted banknote source keeps its primary topic");

const strongestLocalTopic = classifyArticleForIngest({
  title: "New passport includes a hologram",
  topic: "Banknotes",
});
assert.equal(strongestLocalTopic.topic, "Identity Documents", "strongest local rule keeps the primary topic behavior");

process.stdout.write(`${JSON.stringify({ status: "passed", checks: 32 })}\n`);

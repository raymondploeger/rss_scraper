# Article-classification evidence

`classifyArticleForIngest` remains the normal, pure ingest classifier. It
returns only the established classification fields and does not create
diagnostic traces.

`explainArticleClassification` is an opt-in, pure offline diagnostic. It
returns those same fields plus `provenance`. The trace records each matched
rule's score and one contribution for each configured term that matched. A
term is counted once per configured term, even if it occurs repeatedly.

- `local_text` records title, snippet, both, or `combined_local` when a term
  only exists across the joined title/snippet boundary.
- `approved_source_exception` records the existing BanknoteNews/Notafilia
  source-term behavior, including whether it came from `source` or `feedName`.
- `keywordDomainOnly` records the exact `banknote`/`banknotes` keyword
  exception. Its contribution is zero: it can add the established banknotes
  domain only, never a classification, topic, or profile signal.
- Conditional rule evidence includes the actual local corroborating terms;
  an uncorroborated trigger appears in `rejectedConditions` and adds no score.
- Border-control rule matching and its restricted profile-signal gate are
  reported separately. A classification match therefore does not imply a
  `border_control` profile signal.

`link` is intentionally ignored by both classifier and diagnostic. It is not
used as evidence or a profile signal and is never copied into provenance.
`provenance.topic` distinguishes a matched-rule choice, the existing
banknote source/current-topic choice, and a retained current-topic fallback.
For `kind: "banknotes_source_or_current_topic"`, it also includes
`sourceEvidence` (the actual matched configured source term and its
`inputFields`, either `source` or `feedName`) and
`currentTopicMatchesBanknotes` (whether the normalized incoming topic was
`Banknotes`). These fields report the actual causes independently, including
when both apply. This Banknotes topic choice is emitted only after the
`banknotes` rule matched; a keyword-domain-only match never invents that rule
match or causes this topic choice.

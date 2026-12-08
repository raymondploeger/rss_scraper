# Source maintenance identity

Destructive discovery-feed-quality maintenance is authorized only by the immutable four-record registry in `discoveryFeedQualityCleanupService`: an exact literal feed name paired with its exact pinned RSS URL. This same pair is required both when querying the snapshot and when constructing a plan from supplied records. Names, hostnames, URL prefixes, groups, topics, and near matches do not authorize membership.

For supplied cleanup records, identity is decoded from one coherent representation: a complete literal-string `feed.name` plus `feed.rssUrl`, or, only when `feed` is absent or `null`, complete legacy `feedName` plus `feedRssUrl`. A present nested feed that is incomplete, malformed, an array, or a string is rejected and cannot fall back to flat metadata. When nested identity is used, any supplied flat alias must be the same nonblank string; conflicts, blanks, and nonstrings are ambiguous and rejected. The validated identity is used for both plan membership and quality assessment without coercion or normalization.

Retirement of strategic feeds resolves only the configured RSS URL and verifies that the fetched record has both the configured literal URL and name before it can be deactivated or, where already configured, purged. It never falls back to a name-only lookup. Invalid definitions and per-definition lookup failures are isolated and counted without mutating another record.

These controls are maintenance-only; they do not change future ingest, feed creation/update policy, or article classification.

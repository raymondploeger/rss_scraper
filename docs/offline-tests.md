# Offline test aggregate

This is local test tooling only: it does not enable CI, commit or publish code, deploy the application, or change stored articles/classifications. CI workflows and their secret policy, publication/deployment, and any production database action remain separate approval gates. A green offline suite is not production database or deployment verification.

Run `npm run test:offline` to execute the explicitly reviewed `pure/mocked` scripts serially. The manifest is an allowlist: before any child starts, the runner rejects malformed or duplicate entries, missing reviewed scripts, and any new top-level `scripts/test-*.mjs` not yet reviewed in the manifest.

`npm run test:offline -- --list` only reports the selected reviewed scripts. `npm run test:offline -- --include-loopback` additionally runs the one reviewed loopback fixture, `test-image-proxy-native.mjs`; it may be unavailable in a restricted sandbox.

Children receive a small safe environment, fixed dummy database URL, repository-local classifier module, UTC timezone, and a fresh runner-owned directory beneath `TMPDIR` (or the platform temporary directory). In the exact offline test mode, configuration refuses any other database URL and does not load dotenv. This is isolation for reviewed tests, not a sandbox for untrusted code. A timeout or per-stream output overflow sends one `SIGTERM`, then escalates after a short grace period to `SIGKILL`; on POSIX the runner owns a detached child process group so descendants are also terminated, even if the group leader closes before escalation.

`test-canonical-link-dedupe.mjs` records the established identity order: the first nonempty trimmed canonical URL, then link, then ID. Equal titles alone never discard distinct articles; event grouping is separate. The obsolete title-fallback expectation was corrected without changing application or storage behavior. Every non-PASS child result makes the aggregate exit nonzero.

The source-parser and feed-sync contract tests use only labelled synthetic fixtures and injected boundaries; see `docs/source-extractor-contracts.md`.

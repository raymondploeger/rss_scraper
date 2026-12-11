# Synthetic source-extractor fixtures

These small files are deliberately synthetic, offline examples. They are not captures and do not assert historical or live source content or availability. Their shape is derived from the production RSS/Atom parser, generic website listing path, OFS embedded-JSON selector, PPG response handling, VTT selectors, and Kinegram's details-link listing route. `ppg-newsroom.json` is synthetic contract data, not a capture of the live PPG API schema or content. `vtt-listing.html` and `vtt-article.html` exercise the VTT listing selectors and an article-date metadata fallback using invented content. `kinegram-listing.html` and `kinegram-article.html` use labelled invented paths and metadata to exercise the Kinegram dispatcher and real private validator offline.

`polyvantis-listing.html` and `polyvantis-article.html` are labelled selector-shape examples for the Polyvantis press dispatcher, canonical resolution, and article-date fallback; they are not live captures.

`landqart-listing.html` is a labelled synthetic listing for the Landqart news dispatcher. It exercises existing heading, generic-action-label, date, canonical-deduplication, and empty-date behavior offline; it is not a live capture or source-content claim.

`linxens-page-1.html`, `linxens-page-2.html`, and `linxens-article.html` are labelled synthetic selector shapes for the Linxens AJAX discovery route and article-date fallback. They cover pagination, canonical duplication, listing dates, image resolution, and missing-date metadata without claiming live content or availability.

`koenig-bauer-listing.html`, `koenig-bauer-archive.html`, and `koenig-bauer-article.html` are labelled synthetic selector shapes for the Koenig & Bauer public listing, bounded archive discovery, and real private article validation. They make no live-content, publication, availability, or current-site claim.

`atlantic-zeiser-listing.html`, `atlantic-zeiser-archive.html`, `atlantic-zeiser-duplicate-untitled.html`, `atlantic-zeiser-article.html`, and `atlantic-zeiser-rejected.html` are labelled synthetic selector shapes for the Atlantic Zeiser dispatcher. They characterize its injected-initial-listing and shared-client archive/article paths, candidate canonical deduplication, response-URL resolution, bounded archive collection, and private article validation without representing live source content or availability.

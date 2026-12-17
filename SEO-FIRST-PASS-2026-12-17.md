# Restore Theory: organic search first pass (December 17, 2026)

This is an implementation snapshot, not a ranking forecast. It supersedes the route counts and prices in the November 18 historical `SEO-PLAN.md`. No production deployment, index request, paid campaign change, or customer submission was made in this pass.

## Verified site inventory

The current `main` checkout contains 36 indexable static routes, all represented once in `sitemap.xml` and reachable through local links from the home page:

| Group | Count | Routes |
| --- | ---: | --- |
| Home | 1 | `/` |
| Services | 8 | `/services/`, `/interior-detailing/`, `/essential-detail/`, `/deep-clean-protect/`, `/full-detail-polish/`, `/mobile-hand-car-wash/`, `/mobile-rv-detailing/`, `/car-upholstery-leather-cleaning/` |
| Service areas | 11 | `/service-areas/`, `/mobile-detailing-4s-ranch/`, `/mobile-detailing-carmel-mountain-ranch/`, `/mobile-detailing-mira-mesa/`, `/mobile-detailing-miramar/`, `/mobile-detailing-poway/`, `/mobile-detailing-rancho-bernardo/`, `/mobile-detailing-rancho-penasquitos/`, `/mobile-detailing-sabre-springs/`, `/mobile-detailing-scripps-ranch/`, `/mobile-detailing-torrey-highlands/` |
| Real results | 9 | `/results/`, `/results/bmw-interior-detail/`, `/results/brown-leather-cabin-detail/`, `/results/chevrolet-front-cabin-detail/`, `/results/lexus-tan-interior-detail/`, `/results/lincoln-rear-seat-deep-clean/`, `/results/mercedes-cabin-detail/`, `/results/range-rover-exterior-detail/`, `/results/tesla-rear-cabin-refresh/` |
| Guides and blog | 4 | `/blog/`, `/blog/interior-stains-and-extraction/`, `/guides/choose-a-detailing-package/`, `/guides/prepare-for-mobile-detailing/` |
| Booking and legal | 3 | `/request-a-quote/`, `/privacy/`, `/terms/` |

The `services` and `areas` hubs, RV, hand wash and upholstery service pages already exist in `main`; they should not be recreated. The three new result cases with confirmed local attribution are Mercedes in Rancho Peñasquitos, BMW in Carmel Mountain Ranch and a brown leather cabin in Poway. Do not transfer those locations to other photographs or jobs. The existing Tesla rear-cabin result is a different job from the December 13 Tesla Model 3 Full Detail.

## First technical pass

The existing static-site check verified a unique title and description per route, one H1, a self canonical, Open Graph fields, parseable JSON-LD, local assets and fragments, and reachability. The sitemap matched the 36 indexable routes. No local broken link, missing asset, duplicate metadata, orphan route, or accidental noindex was found by that check. It does not verify external URLs, deployed HTTP responses, Google-selected canonicals, indexing, actual mobile performance, or rich-result eligibility.

This branch expands the CI check to reject duplicate sitemap entries, images without intrinsic dimensions, and a `robots.txt` file that omits the canonical sitemap declaration. All current routes pass. These are preventive checks; the audit did not find those defects on `main`.

Technical follow-up after deployment approval: sample production HTTP status and redirect chains, URL Inspection for the main commercial pages, field Core Web Vitals, mobile browser layouts, and external link checks. Do not equate a clean source tree or a submitted sitemap with Google indexing.

## Existing-page priority order

This order combines commercial intent, current Search Console impressions, and available real proof. Search Console observations are from a limited December 1–15, 2026 finalized page/query extract and should be compared with a longer period before drawing trend conclusions. Semrush's separate December 9–16 San Diego desktop tracker reported no tracked keywords in the top 100; its keyword set and measurement differ from Search Console and do not imply zero indexing.

| Priority | Existing page | Main opportunity | Next content or internal-link action |
| ---: | --- | --- | --- |
| 1 | `/results/` | Strongest observed impressions, including before/after queries; no observed clicks in the extract | Improve the page's specific photo captions and link each result to its relevant service and confirmed area; test a clearer search snippet after sufficient data. |
| 2 | `/essential-detail/` | Full Detail is a primary paid service and has search impressions | Verify the package boundaries and price, then add a real completed Full Detail case when the December Tesla evidence is ready. |
| 3 | `/interior-detailing/` | Primary paid service with impressions | Clarify ordinary interior cleaning versus separately quoted extraction; connect real interior cases and the stain guide. |
| 4 | `/mobile-detailing-mira-mesa/` | Local commercial page with relevant search queries | Add a verified local job or owner-specific access advice if available; preserve the booking path. |
| 5 | `/mobile-detailing-poway/` | Local page with impressions and an owner-confirmed case | Connect the brown leather case and answer real parking and access questions; avoid generic city prose. |
| 6 | `/mobile-detailing-rancho-penasquitos/` | Local page with impressions and an owner-confirmed case | Keep the Mercedes case prominent and check relevant query growth. |
| 7 | `/mobile-detailing-carmel-mountain-ranch/` | Existing Ford/BMW work and commercial relevance | Use the verified BMW case, precise service descriptions and direct booking link. |
| 8 | `/mobile-detailing-miramar/` | Search impressions including a Miramar detailing query | Collect actual Miramar job proof before expanding locality claims. |
| 9 | `/service-areas/` | Discovery hub with impressions | Make the location choices and service links easy to scan; avoid extra near-duplicate local pages. |
| 10 | `/services/` | Service discovery and internal-link hub | Confirm that each service card differentiates the offer and leads to booking or proof. |

The first four rows are the main near-term review set; the remaining rows are prioritized for evidence collection and internal linking, not wholesale rewrites. No ranking uplift is claimed.

## Five candidate pages, not a publishing quota

1. **Tesla Model 3 Full Detail case**: a distinct paid job with owner-confirmed facts, photos and permission would support `/results/` and `/essential-detail/`. Hold until the source material below is supplied.
2. **Del Sur mobile detailing area page**: a coverage gap relative to the stated target geography. Hold until service coverage and a genuinely local job, testimonial, or useful operating detail are confirmed; otherwise link Del Sur from the existing hub.
3. **Pet hair removal service page**: possible distinct service intent, but publish only if this is an actual offered treatment with scope, pricing or quote rules, and real proof. Otherwise add a concise section to Interior Detail.
4. **Tesla detailing service guide**: potentially useful for owner questions about materials and service scope. Publish only if it differs substantially from the Full Detail page and is backed by real work; otherwise enrich that existing page.
5. **Mobile detailing at apartments and workplaces guide**: useful logistical intent, especially shared parking and property rules. Publish only if the owner can supply concrete advice from real visits; otherwise improve `/guides/prepare-for-mobile-detailing/`.

No candidate should become a location or model-name swap of an existing page. Each eventual page needs a unique intent, actual evidence, a fitting service path and at least one relevant internal link.

## Existing photographs and first material request

The repo already has `images/portfolio/normalized/` before/after pairs for Lincoln, Chevrolet, Range Rover, Lexus and a Tesla rear cabin. `images/results/` includes three paired local case images, and `images/results/categories/` contains service gallery variants. `images/areas/` contains illustrative neighborhood visuals; a file name alone is not evidence that a photo depicts that location. Existing source case assertions live in `results/cases.json`. Reuse these files instead of generating or relabeling work photos.

For **one new Tesla Model 3 Full Detail case**, ask the owner for a small, concrete batch: (1) two to four original before/after photos from the December 13 paid job, identified by view and cleared for publication; (2) the actual work performed and visible outcome, including anything separately quoted; (3) whether the owner permits naming the neighborhood and Tesla Model 3 publicly. Known business context: a $250 payment including tips and less than 2.5 hours of work. Those financial details are not needed on the public case page. Do not reuse the old Tesla rear-cabin comparison as if it documented this job. Draft the case only after matching photos to the stated work, then link it from Full Detail, Results and an area page only if the location is confirmed.

## Verification and remaining limits

- `python3 tools/check-site.py` passed all 36 routes after the checker change.
- `python3 tools/sync-sitemap.py --check` should remain a required gate before merge.
- Source-level checks cannot prove inbox delivery, booked jobs, Google indexing, search ranking or paid-order ROI.
- The separate Semrush tracker is a narrow tracked-keyword view; Search Console has recorded real impressions. Neither establishes attributable paid orders from organic search in this pass.
- Review and approval are required before merging or publishing this branch. Candidate pages and the new Tesla case are not implemented.

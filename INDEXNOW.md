# IndexNow notifications

This free integration is for the native GitHub Pages site at restoretheory.net. IndexNow is a URL-change notification, not a ranking guarantee and not a Google Search indexing submission.

- Only pushes to main run the notifier. It calculates added/modified directory-index HTML paths from the push's exact before/after commits. Unchanged, deleted, non-sitemap, noncanonical, noindex, documentation, internal and verification pages are excluded. Non-HTML-only changes are a no-op by design.
- The workflow waits for the successful native Pages deployment of the exact new commit. It then verifies the public ownership file, live robots.txt and sitemap, and each page's HTTP 200/content type/self-canonical/indexability and exact deployed bytes. Redirects and stale pages are never submitted. If verification fails, the job fails visibly without a submission; retry the failed Actions job after Pages is live.
- The only POST destination is https://api.indexnow.org/indexnow and the payload contains the public host, public proof key/file URL and changed public URLs. The proof key must be served publicly per the IndexNow protocol; it is not a credential for GitHub, Google or any customer system. No extra secrets, paid services, user data or Search Console API access are involved.
- 200 means accepted; 202 means the key is pending verification. Neither means a URL is indexed. Check participating search engines for indexing independently. Other statuses fail visibly. Do not repeatedly retry rate-limited requests.
- This PR itself changes only the notifier, tests, documentation and proof file; the first future changed eligible HTML page on main will trigger the first submission. No bulk resubmission.
- Existing Pages deployment remains unchanged. To disable, revert this PR or disable the IndexNow workflow.
- Protocol: https://www.indexnow.org/documentation

Test: `python3 -m unittest discover -s tests -p 'test_indexnow.py'` (all network calls mocked).

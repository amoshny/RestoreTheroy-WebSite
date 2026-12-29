# Draft: Stage-only private Google Sheet receipt adapter

**Inactive; not installed or authorized.** This is a separate project, not the existing
`tracking/apps-script` CRM. Do not merge for deployment, add a trigger, or run on a
production sheet. This adapter cannot replace the existing intake or authorize Ads
events. It stores no names, phones, email addresses, or click IDs, even simulated ones.

After explicit owner approval:
1. Create a private, unshared spreadsheet named exactly `Restore Theory - Isolated Quote QA`,
   with exactly one sheet named `Synthetic Lead Outbox`. Add the seven exact
   headers shown in `Stage.gs`. Use Extensions → Apps Script bound to that workbook.
2. Install only `Stage.gs` and `appsscript.json` in that isolated Apps Script project.
   Authorized scopes are current spreadsheet only and outbound HTTPS. There is
   no Gmail/MailApp, Drive-wide, Ads, or public execution scope. No trigger.
3. Owner securely sets script properties `RT_STAGE_BOOK_ID` to the isolated workbook ID,
   `RT_STAGE_OUTBOX_TOKEN` to the pre-existing stage-only bearer token (never in
   code or chat), and `RT_STAGE_ENABLED` to true. If secure credential entry is
   unavailable, stop; do not expose or rotate a production credential.
4. Submit synthetic data through existing stage-only /qa; manually run
   `rtStagePollOnce`. Validate exact receipt, Test TRUE, Measurement Allowed FALSE,
   distinct stage provenance and queued notification intent. Verify D1 pending
   count decreases and payload erasure after authenticated ACK. Repeat a
   fresh run after ACK response loss; one row per request ID, no duplicate.
5. Notification pilot requires *separate* approval: add a narrowly scoped owner-only
   MailApp sender to a separate isolated project or use an approved existing
   notification mechanism. Send only a marked internal test reference, never
   customer data. Require an explicitly confirmed owner destination; record a
   durable attempt ID and send state before sending. A lost response is
   `UNKNOWN` and must be reconciled, never automatically retried. A receipt's
   notification intent is not proof of delivery. No real mail was sent by this draft.
6. A later production adapter needs its own privacy/security review, exact origin,
   dedicated production credentials, explicit test marker and consent, authenticated
   provenance distinct from existing FormSubmit Gmail verification, and rollback.
   Do not silently spoof FormSubmit messages, dual-submit, or add test rows to
   the real CRM. A production cutover requires separate owner approval.

Mock tests exercise isolated workbook refusal, strict synthetic payload validation,
durable write-before-ACK, retry following both save failure and ACK response loss,
zero duplicate rows, and exact test/consent/provenance flags. No actual Google authorization,
remote requests, email or customer data are involved.

Prior native D1 readback (Dec 29): total 1, pending 0, acked 1, erased 1
from the Dec 27 stage pilot; query 0.38 ms (console response 475 ms). Prior edge
sample 389 ms after Turnstile readiness: single measurement, not p50/p95.
New multi-sample pilot awaits safe stage-only credential provisioning.

# Production Booking transition — candidate, not deployed
This is a continuation of PR #67 and the tested PR #75 isolated stage receipt adapter.
No production account resource, CRM, notification, tracking tag, customer request, budget
or site deployment is created by this draft. Main remains PR #79 at 96cc6ea0. Flag is OFF.

## Pre-cutover gates
- Confirm the exact main/PR79 guided form. PR80 live QA had one submission without ACK at
  95.048 seconds, and the reference was not found in inbox/CRM by 13:37 PT. Do not resend
  that uncertain reference or infer that all customer messages are lost.
- Existing stage: stage Worker active, one isolated 389ms durable ACK sample from Dec27
  after Turnstile, no p95. Use PR75 exact stage receipt and optional marked owner email.
  Stage-only token securely provisioned, private QA workbook, real fresh Turnstile,
  5–10 unique synthetic staged cases; verify one durable D1 acceptance, one QA row,
  readback and ACK for each; verify exact marked internal inbox messages independently.
  Record browser challenge time, submit-to-accept, receipt, notification, failures, and
  dedup separately. Never call queued notification intent a delivered message.
- Owner approves no costs and processor/privacy treatment before real PII. Review
  Cloudflare data location, backup/access/retention (pending rows must never auto-delete;
  erased payload after consumer ACK, UUID/HMAC tombstone retained >=30 days). Production
  D1 must be separate from staging. Payload AES-GCM encrypted with dedicated 256-bit
  random key; stage code/config never use it. Store all secrets only in native account
  and owner Script Properties, never in repo/frontend/chat/logs. Do not rotate the
  encryption or idempotency key while pending requests exist.
- Provision a distinct Free production Worker/DB/rate binding and real Managed
  Turnstile widget restricted to restoretheory.net (server verifies hostname+action).
  Confirm native free quota and no paid upgrade; proposed workers.dev host must be
  verified; if a different host is assigned, update exact allowlists in code/config.
  No DNS move. Keep edge endpoint inaccessible or disabled until explicitly approved.
- Review privacy notice (third-party Turnstile/Cloudflare processing) and existing full
  tracking/consent audit. New edge payload sends click IDs and UTM only after
  affirmative stored permission, no test attribution. Legacy default-on analytics
  behavior is not otherwise rewritten by this PR. CRM mapping retains existing three
  UTM columns; extra UTM fields do not acquire a new CRM schema here.
- Install Worker.gs ONLY in the existing private CRM project after owner approves.
  Use the alternate appsscript-worker.example.json scopes (adds external HTTPS +
  send_mail, preserving existing Gmail read-only); no public executable web app.
  Set RT_WORKER_ORIGIN exact approved worker origin, RT_WORKER_OUTBOX_TOKEN securely,
  leave RT_WORKER_ENABLED false until approved. Verify same project lock is shared by
  existing FormSubmit importer. Check Leads first25 headers and Journal; never replace
  customer data or use a duplicate reporting system. Existing rows and Ads export remain
  untouched. Distinct WORKER_RECEIPT provenance is not accepted by existing export
  qualification guard; do not broaden it or import artificially until P1 review.
- RT_WORKER_NOTIFY_ENABLED true and RT_WORKER_NOTIFY_TO exact verified owner mailbox
  only after approval. Manual rtWorkerPollOnce and rtWorkerNotifyOne during controlled
  pilot; notification intent persisted before D1 ACK, notification send attempt persisted
  before MailApp. Only ACKed rows can notify. EMAIL sent state means returned, not delivered;
  manual Gmail exact-reference verification required. Unknown/attempted state not
  automatically retried. No external customer mail.
- Approve owner-only trigger schedule only after successful pilot: one shared project
  lock; one guarded polling/notification cycle every 5 minutes by default (1 minute only after
  quota review and measured execution time). Set RT_WORKER_TRIGGER_ENABLED=true and
  RT_WORKER_POLL_MINUTES=5, then manually run rtInstallWorkerTrigger once after the
  owner approves. The installer refuses duplicates (existing trigger stays unchanged),
  and preserves rtImportMail. Set trigger flag false to halt automatic cycles; remove
  only rtWorkerRunCycle after drain/approval. No automatic trigger installation in this draft.
  Monitor authenticated /internal/health aggregate pending/oldest age, failures, CRM exact UUID integrity, notification unresolved states,
  quota; aggregate logs only, no secrets or customer PII.

## Approval and actual production test
1. Owner approval to provision production separately, then explicit enable of the native
   production route and internal synthetic route. Use a unique temporary INTERNAL_TEST_TOKEN
   in controlled runner secure configuration; never browser bundle or user-facing link.
2. Use a controlled browser against the canonical production page (inject only approved
   candidate JS and edge flag into this isolated test browser; no public site switch)
   with the actual PR79/edge mobile UI against
   protected /v1/internal-test-quote route, injected authorization header from controlled
   test runner only (not website source), testLead:true, reserved 858-555-0100..0199
   test phone; consent disabled/GPC true and no tags/ad identifiers. Keep the real UI
   Turnstile challenge enabled; no bypass. Five different mobile cases:
   Full Sedan $239, Full Mid-size SUV $264, Full Large SUV $289, Interior Sedan $179,
   Interior Large SUV $229; expected exact UI price (no price edits), one unique UUID
   and one POST each. Test route rejects real phones and all attribution.
3. Record response after exact durable commit; a wrong reference/5xx/timeout is unknown,
   never automatic second sender. CRM row Test Lead TRUE/Measurement FALSE and no GCLID,
   GBRAID/WBRAID, no qualification or export. Confirm one actual owner inbox message by
   UUID, one CRM row, ACK/payload erased and stable repeat behavior. Any failure stops
   expansion. Record successes and elapsed p50/p95 only from actual measurements.
4. Once >=5 successful verified protected cases, owner approves site endpoint switch.
   Enable integrations.js booking.edge.enabled TRUE and exact endpoint/public site key.
   Production real route requires validated Turnstile, rate limit and durable encrypted
   D1 write; customer sees Request Received only after exact UUID ACK. No silent fallback
   to FormSubmit. Browser default front-end timeout 15s, uncertainty guard preserved.
   Existing call/SMS always remain available. Test path and token disabled/revoked after QA.
5. Keep Search PAUSED; no Ads/LSA changes. Confirm ordinary route GET/static assets and
   mobile checks, owner observes real request separately, monitor aggregate delivery.
   Restart advertising is separate owner decision only.

## Rollback
If acceptance errors, p95 >3s after challenge, pending >10 minutes, quota warnings or
unconfirmed notifications, stop rollout. Atomically disable edge flag and, given the
known slow FormSubmit behavior, prefer direct-call/SMS-only mode (verified=false, no
custom endpoint) pending owner decision. If separately approving FormSubmit rollback,
only future NEW UUIDs may use it; never resend any unknown/accepted edge request. Keep
production worker owner outbox accessible to drain/reconcile accepted UUIDs; retain the guarded consumer
   cycle or manually run poll/notify until all accepted work is reconciled; do not
turn off decryption keys or erase pending records. Do not dual-submit. Restore previous
website commit/config only after endpoint/CRM state is reconciled. The stage Worker
remains unchanged and never sees real PII.

## Test evidence in this PR
- Existing stage ISO/SQL/Turnstile/CORS/replay tests retained.
- production-worker.test.mjs includes five synthetic package/size accepts, encrypted
  durable write, exact replay/ACK, strict test+consent flags, protected route, no public
  QA, wrong origin/token, reject, storage failure, conflict.
- production-crm-worker.test.cjs includes five simulated receipts with native CRM shape,
  receipt-before-ACK, lost ACK reconciliation, existing collision refusal, one owner-only
  notification intent and no retry on unknown. Tests use simulated MailApp/Sheets; not live.
- edge-quote-browser.cjs tests real local PR79 mobile guided entry with all external
  requests mocked/blocked; no live Cloudflare, Google, mail or Ads traffic. Only
  mock ACKs authorize success. No measured production SLO claimed until actual pilot.

First candidate exact head e829d0010871c1e24db2b672cf4d26f7d0249a92: GitHub Actions run 53044064180 SUCCESS (logic/static and browser mock checks). Final follow-up hardens private aggregate health, narrow Turnstile sizing and guarded owner trigger; rerun CI on exact updated head before any review.

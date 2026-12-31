# Isolated fast quote acceptance experiment (isolated staging deployed; production inactive)
   
## Why
An actual owner-submitted website QA request took approximately 56 seconds from
frontend preparation to authenticated FormSubmit email; the private CRM imported
it approximately 4m15s later. The website waits on one FormSubmit AJAX
acknowledgement before displaying success. The private importer is downstream,
so it cannot explain the browser wait. This is one observation; provider,
network, anti-spam and SMTP timing were not individually measured.

## Architecture and scope
The page should wait only for a durable database commit, not email delivery.
This **staging-only** prototype never accepts production customer requests:
MODE=staging, dedicated HTTPS staging origin (both production hosts rejected),
reserved 858-555-0100..0199 phone, explicit testLead=true and
measurementAllowed=false, synthetic text and optionally example.test email.
All ad attribution fields are rejected. There is no production-mode branch.
Nothing connects to the live website, Gmail, GA4, Ads or CRM.

Browser POST /v1/quote with exact Origin, application/json, max 12KB,
UUIDv4 requestId, version=1, createdAt, customerName, phone, five-digit zip,
service ID, optional controlled fields, measurementAllowed=false,
testLead=true, honeypot website blank and fresh Turnstile token.
The Worker must verify Turnstile server-side, expected hostname/action
quote_request, enforce per-IP platform rate limit, then insert with primary key
UUID and keyed HMAC fingerprint. One D1 batch transaction performs insert and
readback. Success is HTTP 200 {ok:true,requestId:exact UUID} only after the
durable write; repeat exact payload with fresh challenge is idempotent.
Conflicting reuse returns 409; storage/verification failure cannot report success.

Internal GET /internal/outbox requires a separate >=32-character server-side
Bearer secret, returns max 20 unacknowledged synthetic records oldest first.
POST /internal/ack with authenticated {requestId} removes payload only after
consumer confirms its durable write. Repeated ack is safe; UUID/HMAC tombstone
remains for replay dedup. No credentials in the public browser or repository,
no public list or status endpoint, no PII in errors or logs, no automatic
fallback to a second provider. No automatic cleanup yet: stage records dummy
only; agree production retention policy including failed/undelivered requests,
D1 backups, tombstones (at least 30 days), and retention verification before
cutover. D1 TLS/encryption at rest provided by Cloudflare; consider
application-level encryption and separate restricted owner-only access for
real PII. Understand third-party processing, privacy notice and location
configuration before adding production data.

## Staged tests
Run node --test tests/quote-edge.test.mjs on Node 22.13+ (SQLite module).
Tests use actual SQLite schema in memory with a D1-shaped adapter, mocked
Turnstile and rate limiter; no remote calls. This is contract logic and SQL
verification, not measured Cloudflare latency or account deployment.

## Free-only deployment and production gates
1. Confirm a separate owner-controlled Cloudflare Free account/project (no card
   or paid upgrade, no DNS move) and grant only necessary Worker/D1 permissions.
   Create a dedicated dummy staging D1 and private staging origin, no live users.
2. Use example config as a starting point, confirm native D1 limits, rate limit
   binding availability on free plan, and turn on a test Worker endpoint.
   Do not use production domain or enable live routes. Provision secrets in
   account/CLI or key vault only, no credentials committed. On free plan limits
   are hard stop; no automatic paid escalation or additional provider.
3. Add staging-only frontend with preloaded/managed Turnstile; verify actual
   Siteverify hostname/action; use invented data only. Run actual D1 tests:
   p50/p95 acceptance (target <3 seconds, not guaranteed), errors, duplicate and
   conflict, expired/reused token, concurrent use, owner-outbox auth, outages,
   replay after ack. Trigger app acceptance solely on returned exact UUID.
4. Use separately approved private synthetic consumer/CRM (not live spreadsheet):
   private Apps Script uses UrlFetchApp with Script Property OUTBOX_TOKEN;
   lock, fetch /internal/outbox, enforce synthetic marker/consent/UUID, append
   once to restricted dummy sheet, then authenticated ack only after readback.
   Failure leaves pending record for retry. There is intentionally no
   public execute-as-owner Apps Script web app and no direct anonymous Sheet
   access. Do not add Gmail/MailApp scope until explicit approval.
5. Only if staging result passes and owner separately approves a production
   implementation: add server-side customer-schema validation and distinct
   protected internal test path; record explicit measurement consent; collect
   click IDs only with permission and never infer a paid match from UTM.
   Preserve one request UUID and existing CRM dedup; separate Worker provenance
   from the verified FormSubmit-email Journal and audit Ads export eligibility
   (never fabricate authenticated mail provenance). Existing custom endpoint
   contract needs measurement/test provenance fields and frontend Turnstile
   integration. Do not expose current private source or any CRM credentials.
   Keep owner notification asynchronous; approved private poll+ack uses
   idempotent import and owner-only alert, failure recovery and alerting. The
   existing 5-minute trigger can be evaluated based on quota; actual email
   notification is separate from browser acceptance. Do not call existing
   mail endpoint from Worker or dual-submit. Preserve canonical fields,
   contact policy, opt-out and GA4 success only on accepted acknowledgement.
6. Separate production small-traffic release approval, audit rollback,
   no false Ads/GA conversions, verify genuine confirmed request. Retain
   FormSubmit as explicit whole-system rollback (not automatic fallback after
   uncertain acceptance) and call/text reference as customer fallback.

## Cost and official references
- Workers Free: 100,000 requests/day. https://developers.cloudflare.com/workers/platform/limits/
- D1 Free: 100,000 rows written/day; 5GB account storage; hard limits enforced;
  https://developers.cloudflare.com/d1/platform/pricing/ .
- D1 transactional batch: https://developers.cloudflare.com/d1/worker-api/d1-database/
- D1 data security and locality: https://developers.cloudflare.com/d1/reference/data-security/
  https://developers.cloudflare.com/d1/configuration/data-location/
- Turnstile Free and mandatory token validation:
  https://developers.cloudflare.com/turnstile/plans/
  https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
- Worker Rate Limiting binding requires Wrangler 4.36+;
  https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/
  rate limit is not a strong global quota; also enforce Turnstile and bounded
  request/SQL exposure, monitor abuse. Verify native tier configuration before
  provisioning.
- Queue Free exists, but retention is 24h. No queue dependency in this design:
  https://developers.cloudflare.com/queues/platform/limits/
- Apps Script quota and execution identity:
  https://developers.google.com/apps-script/guides/services/quotas
  https://developers.google.com/apps-script/guides/web
- FormSubmit AJAX documentation does not promise response latency:
  https://formsubmit.co/ajax-documentation

Stage Worker and isolated D1 provisioned on the owner-confirmed Free plan. No paid features, billing/card, production form, DNS, Ads, GA4, external email, or live CRM changes. Secrets exist only in stage configuration; never in the repository. Production is inactive.


## Verified staging results — 2026-12-27
- Free plan confirmed native ($0). Stage Worker active version 581c8889; single dedicated workers.dev hostname, D1 binding plus 5 requests/min rate limiter, Managed Turnstile and server-side hostname/action verification, no preclearance, logging/tracing disabled. The example config remains inactive; no production domains.
- Actual single new synthetic request: HTTP 200 in 389 ms submit-to-confirmed-durable-commit, measured after Turnstile readiness. Exact UUID retry 135 ms HTTP 200, one pending row; altered payload 409 in 106 ms; unauthenticated outbox 401; authenticated poll 200 returned one synthetic-only row; acknowledge 200, subsequent pending count zero; replay after acknowledgement 133 ms HTTP 200, pending count still zero. Independent SQL readback was blocked by expired dashboard session. Do not interpret these measurements as p95 or full website load-to-confirmation timing.
- Local Node/SQLite 7/7 tests: durable dummy lead plus one notification intent in a private local SQLite file, storage outage leaves source pending and no ACK, lost ACK then process restart preserves deduplicated row and notification intent, successful ACK clears payload; duplicate notification simulation still one record. No actual Google spreadsheet, Gmail, SMS, or customer data used. A real private Apps Script consumer remains a later approval gate.

## Exact next pilot and rollback
1. Renew authorized stage dashboard session and rotate the stage-only outbox secret (never send a secret in chat). Run independent SQL aggregate readback: count records/ack timestamps/NULL payloads only, no personal fields. Verify no pending rows. Reuse the public dummy QA page with synthetic data only; 5–10 independent requests across windows respecting the 5/minute control, fresh valid challenge for each, p50/p95 separately for page-load to challenge readiness and submit to durable confirmation. ACK each only after dummy consumer persistence. Failure pre-ACK leaves source pending; repeated poll and ACK must be safe. No production conversion tracking or notifications.
2. Implement a separate production adapter PR with exact customer schema, production-only origin, privacy notice/processor review, dedicated production DB/keys/widget, authenticated CRM provenance, explicit measurement permission, no ad-ID collection without consent; private polling consumer with a lock, unique request UUID and durable notification-intent ledger. Use owner-approved internal TEST marker and gate all test conversions/export. Review actual retry/reconciliation and quotas. Do NOT use the stage worker or production data in stage.
3. Before cutover, run controlled private end-to-end production-equivalent synthetic pilot (separate test provider and test sheet), verify customer UI confirms only after exact UUID durable acceptance, private importer receives and widens no privileges, notification only to authorized owner if separately approved; no duplicate when provider returns unknown. Define monitoring: response errors, p50/p95, pending >10 min, storage rate limits; don't include test as real lead. No ad changes.
4. Explicit owner approval for production switch; versioned site endpoint changes and feature toggle, one transport active per request. Keep FormSubmit as manually selectable whole-system rollback for future new submissions only. If abnormal errors or unresolved pending queue, revert website/config atomically; do not resend ambiguous accepted requests; continue private drain/reconcile by UUID for requests already accepted by edge, preserve durable records and exclude tests from reporting. Rollback must not turn on a second simultaneous sender. Verify the public form with no ad click and consent off, then monitor genuine customer conversions separately.

## Dec31 production candidate continuation
The staging entry remains stage-only. A separate disabled production entry and existing private CRM adapter are prepared in this draft; see [PRODUCTION-CUTOVER.md](PRODUCTION-CUTOVER.md). No production deployment or actual CRM/notification writes.

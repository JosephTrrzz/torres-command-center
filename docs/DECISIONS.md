# Torres OS architecture decisions

Updated 2026-09-01.

## D-001 — evolve the existing product

Decision: Torres OS extends the production Command Center. It is not a clean-room rewrite.

Reason: authentication, client records, portal activation, Google reporting, notifications, reports, custom-domain hosting, and RLS already work. Replacing them would add migration and reliability risk without user value.

## D-002 — modular monolith

Decision: keep one Next.js/Cloudflare deployable application with explicit domain modules.

Reason: current scale does not justify service fragmentation. Domain and adapter boundaries preserve a later extraction path.

## D-003 — additive organization migration

Decision: introduce organizations and memberships beside `profiles.role` and `profiles.client_id`, then migrate routes and Functions incrementally.

Reason: a flag-day authorization rewrite would risk locking out current admins and clients. Compatibility reads remain until tenant tests and production backfills are verified.

## D-004 — server boundary for privileged work

Decision: provider calls, service-role writes, invitation generation, membership changes, exports, website receptionist requests, and background-job control run in Cloudflare Functions.

Reason: browser bundles cannot protect credentials or enforce privileged authorization reliably.

## D-005 — verified state only

Decision: connection, health, metric, and automation states must reflect persisted evidence and provider results.

Reason: setup cards and optimistic labels previously made readiness difficult to judge. Torres OS must distinguish authorization, resource mapping, freshness, and errors.

## D-006 — outbox before distributed infrastructure

Decision: use a Postgres event outbox as the durable contract before selecting additional queue infrastructure.

Reason: it provides transactional handoff, retries, observability, and a future queue migration path while fitting the current stack.

## D-007 — approval-gated AI

Historical decision: AI could read, summarize, recommend, and draft; consequential external actions required a separate approval record. Superseded by D-015 and D-016.

Reason: this makes automation useful without obscuring responsibility or creating unsafe side effects.

## D-008 — Cloudflare remains production hosting

Decision: continue Cloudflare Pages and Pages Functions; Vercel is not part of the production path.

Reason: the active projects, domains, environment variables, and automatic GitHub deployments are already configured on Cloudflare.

## D-009 — normalized, resumable onboarding

Decision: store business identity, locations, services, goals, and onboarding progress in organization-scoped tables, with one resumable workflow exposed to both authorized agency staff and the client.

Reason: onboarding must survive interrupted sessions, show the agency exactly what remains, and feed later CRM, reporting, recommendation, and automation domains. A temporary synchronization back to the legacy `clients` record keeps the current product operational while normalized reads are adopted incrementally.

## D-010 — milestone-derived delivery progress

Decision: project progress is calculated from completed milestones and is never entered as an independent percentage.

Reason: milestone-derived progress gives agency staff and clients the same explainable view, prevents optimistic or contradictory status, and provides an auditable foundation for notifications, reports, and automations.

## D-011 — reversible Inbox organization

Decision: Inbox categories use a controlled taxonomy, and archive is a reversible state rather than deletion. Archived conversations remain available to authorized staff but are removed from active workload totals and client portal visibility until restored.

Reason: durable categories make triage consistent across devices, while reversible archiving preserves communication history and prevents an old thread from disappearing permanently or remaining actionable to a client.

## D-012 — CRM owns pre-client communication

Decision: website inquiries and qualified receptionist conversations remain organization-wide CRM leads until they are intentionally linked to a client. Staff can reply through the provider-tracked CRM workflow, pin important leads, and reversibly archive website-chat transcripts. New email leads receive one idempotent acknowledgment when the organization setting is enabled.

Reason: prospects are not clients yet. Keeping acquisition communication in CRM avoids inventing tenant relationships, while the shared delivery ledger, reversible archive state, and configurable acknowledgment preserve operational truth and communication history.

## D-013 — private, cited, read-only AI first

Historical decision: Torres AI began as a private Cloudflare Agent behind an authenticated Pages Function and private service binding. It retrieved a bounded tenant-scoped evidence set before model execution, verified every citation server-side, disabled provider payload logging, and exposed no action tools.

Superseded by D-015.

## D-014 — layered edge and identity abuse protection

Decision: protect static assets, Pages Functions, public intake, and direct Supabase authentication with separate controls. Repository middleware owns bounded requests and response policy; Supabase owns CAPTCHA verification for password flows; Cloudflare zone rules own managed attack detection, distributed rate limiting, and bot mitigation.

Reason: no single layer sees every request. In particular, the static login page sends password authentication directly to Supabase, while signed webhooks and server-to-server intake must not be challenged like browsers. Layered, path-aware controls reduce bypass risk without breaking legitimate providers.

## D-015 — retire the operating assistant

Decision: remove Torres AI from the product, including its navigation, route, browser API, private Cloudflare Worker, service binding, shared secret, and role permission. Preserve existing private AI records under revoked application access until a separate retention or deletion decision is approved.

Reason: retiring the complete execution path avoids a hidden or partially active AI surface while preserving data-governance control over existing records. The public website receptionist remains a separate lead-intake workflow.

## D-016 — website receptionist is the only AI exception

Decision (2026-09-21): retain the public website receptionist and its CRM transcript, lead capture, staff handoff, and availability controls. All other AI product features are excluded from the Command Center. Reporting, opportunity scoring, and future automations use explicit calculations and rules rather than generative AI unless the owner approves a new scope.

Reason: the owner explicitly retained online reception while confirming removal of every other AI feature. Historical migration and retirement records remain for auditability; they do not restore application access.

## D-017 — receptionist allowances are independent of visitor tokens

November 29, 2026: retain the existing atomic Supabase claim and 30-per-minute allowance, but derive its bucket only from the trusted Cloudflare address and current window. Client-supplied tokens and origins cannot create fresh allowances. Missing edge identity and failed claims deny the request. No new schema or permissions are needed.

## 2026-11-29: Supabase social login with PKCE
Apple and Google use Supabase's hosted authorization endpoint with S256 PKCE and a fixed same-origin /login/ callback. The verifier stays in tab-scoped session storage for at most ten minutes and is consumed once. Callback codes are removed from browser history before exchange. Existing active profiles and workspace assignments determine access, never provider metadata. Unassigned customer sessions are revoked locally. Return paths reject external, backslash, control-character, and malformed encoded URLs. Login responses use no-referrer and no-store. Public Supabase publishable/anon and Turnstile site keys are intentionally public; provider secrets and service-role credentials must remain server-side.

Supabase currently reports Apple and Google disabled; email is enabled. Provider credentials, exact callback allowlisting, and real account sign-in tests remain external setup requirements. The integration does not create client memberships or enable public workspace enrollment. No schema migration is required.

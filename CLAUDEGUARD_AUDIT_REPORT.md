# ClauseGuard Forensic Audit Report

**Audit date:** 2026-12-07  
**Repository:** `D:\ClauseGuard-Public`  
**Branch / audited HEAD:** `main` / `176a663d9193d8ad05e5f7243bddc3077c45f947`

## Scope and evidence limits

This was a read-only audit of the specified repository. No application files were edited during the audit; this new report is the requested deliverable. At the start, `git status --short` showed many modified frontend files and untracked `.agents/`, `frontend/playwright.config.ts`, `frontend/src/components/ui/Table.tsx`, and `frontend/tests/`. Those pre-existing changes were preserved. The report path did not exist before writing.

Evidence includes source inspection, package/test configuration, backend safe-subset tests, backend/frontend typechecks and lint, and README/config inspection. No browser session, live MongoDB, live AI provider, Resend delivery, deployment, or real user flow was exercised. Runtime claims are therefore explicitly limited to test evidence and code paths. I did not inspect local environment-file values. The backend document-service unit test was excluded because it recursively deletes the configured upload directory. Playwright was not run because its current tests write screenshots into `frontend/test-results/`, an existing generated-output directory. The integration suites were skipped because `TEST_MONGODB_URI` was unset.

## 1. Executive Summary

ClauseGuard is an AI-assisted contract workspace: users upload text-based PDFs, the backend extracts text and asks Gemini or Groq for structured obligation candidates, and users are expected to review those candidates before relying on them. The architecture and core product flow are meaningfully implemented. This is more than a static prototype: it has a substantial React UI, REST API, MongoDB models, authentication, PDF parsing, provider adapters, reminder scheduling, and a nontrivial backend test suite.

The software is **not functionally complete or production-ready**. There are concrete gaps in reminder business rules, session revocation, contract lifecycle state, and recoverability of asynchronous work. The email-related unit tests fail in the audited environment, database-backed workflows were not run, and no browser workflow or deployment was verified. Local disk storage and in-process jobs limit production deployment options.

- **Engineering Completion: 72%** — substantial implementation, but critical workflows have gaps and runtime verification is incomplete.
- **Portfolio Readiness: 55%** — credible project foundation and documentation, but no verified demo/deployment, no complete E2E evidence, and visible behavior/configuration mismatches remain.
- **Verdict: NOT READY** for a public live demo or as a major resume project until the P1 work below is complete. It can be presented as an in-progress project if its limitations are stated honestly.

## 2. Project Architecture

```mermaid
flowchart LR
  Browser[React 19 + TypeScript + Vite] -->|Bearer token / JSON / multipart| API[Express REST API]
  API --> Auth[JWT auth + Zod validation + owner checks]
  API --> DB[(MongoDB / Mongoose)]
  API --> Disk[Local PDF storage]
  API -->|setImmediate processing| PDF[pdfjs-dist text extraction]
  PDF --> AI[Gemini or Groq REST provider]
  AI -->|schema-validated candidates| DB
  Scheduler[node-cron in API process] --> DB
  Scheduler --> Notify[Structured log or Resend email]
```

- **Frontend:** `frontend/src/main.tsx` and `frontend/src/App.tsx`; React Router routes, lazy-loaded pages, Zustand auth/theme/toast stores, Axios API modules, reusable hooks and UI components. Data flows through `frontend/src/api/`, with route-level pages in `frontend/src/pages/`.
- **Backend:** `backend/src/server.ts` bootstraps config, MongoDB, storage, Express, and scheduler. `backend/src/app.ts` configures Helmet, CORS, parsers, request context, rate limiters, API routes, and error handling. Routers/controllers/services/validators/models are separated under `backend/src/`.
- **Database:** MongoDB via Mongoose. `User`, `Contract`, `Obligation`, and `Reminder` schemas are in `backend/src/models/`. Owner and status indexes exist; reminders have a partial unique index preventing duplicate scheduled reminders for an obligation/date.
- **Authentication:** JWT bearer tokens, bcrypt password hashes, route middleware, token-version checks, password recovery tokens stored as hashes. Frontend persists the access token in localStorage (`frontend/src/api/client.ts`).
- **State management:** Zustand is used for session/theme/toast; feature data is fetched through hooks and local component state. No general query cache is present.
- **Jobs:** `backend/src/jobs/` uses in-process `node-cron`; contract analysis is launched with `setImmediate` in `backend/src/services/processing.service.ts`. Neither path is backed by a durable queue or distributed scheduler.
- **Testing:** Jest/ts-jest/Supertest backend suites, plus an untracked Playwright responsive test file. No frontend test script is declared in `frontend/package.json`.
- **Configuration:** Zod-validated backend environment in `backend/src/config/env.ts`; frontend API base is Vite build-time `VITE_API_BASE_URL` or `/api`. Vercel SPA rewrite exists at `frontend/vercel.json`; no backend deployment manifest was found.

No evidence was found in source inventory for a shared hook/data-cache layer, role-based authorization, OCR, a durable job queue, managed file storage, or production observability integration. I did not run static dependency-usage analysis, so dead-code and unused-dependency claims remain unverified.

## 3. Feature-by-Feature Audit

Status meanings follow the requested rubric. “Partial” means code exists but important behavior or verification is missing; it does not imply an entire feature was exercised live.

| Feature | Status | Evidence and missing work |
|---|---|---|
| Public landing/auth pages and routing | PARTIAL | Routes in `frontend/src/App.tsx`, pages in `frontend/src/pages/`; browser route/render checks were not run. |
| Registration/login/password hashing | PARTIAL | `auth.service.ts`, `password.ts`, validators, JWT middleware; API tests ran, but DB-backed flows skipped. |
| Password recovery | PARTIAL | Hashed single-use reset tokens and email service exist; four email-service tests fail under current environment configuration; real delivery unverified. |
| Profile/settings | PARTIAL | Profile and password endpoints/UI exist; password change does not revoke other active JWT sessions. |
| Contract upload and persistence | PARTIAL | Multer limits, MIME/extension checks, `%PDF` signature, checksum, local storage, metadata persistence; complete DB-backed upload flow skipped. |
| PDF extraction | PARTIAL | Sequential page extraction, normalization, truncation and encrypted/corrupt/no-text handling in `pdf.service.ts`; unit tests passed, but OCR/large-file runtime not exercised. |
| AI extraction | PARTIAL | Gemini/Groq adapters, prompts and Zod output schema connect to processing service. No live provider call was made; provider behavior is only stub/unit tested. |
| Human review of obligations | PARTIAL | State machine and edit/confirm/reject flows; transition unit tests passed. DB-backed review workflow skipped. |
| Reminder management | PARTIAL | CRUD, unique scheduled reminder constraint, claim/retry dispatcher, log/email channels; creation permits reminders for `potential` obligations and dispatch does not block them. |
| Dashboard and search/list views | PARTIAL | API-backed hooks and loading/empty/error handling exist in source; no authenticated browser session was exercised. |
| Cross-user isolation | UNVERIFIED | Service reads generally scope by `ownerId`; a database-backed isolation suite exists but was skipped. |
| Contract lifecycle completion | INCOMPLETE | Contract processing sets `review`; source search found no path that updates a contract to `completed`. |
| Responsive browser behavior | UNVERIFIED | `frontend/tests/responsive.spec.ts` exists but was not run; several checks are no-op assertions and it writes screenshots. |
| Production deployment | INCOMPLETE | Frontend Vercel rewrite exists; backend deployment, durable storage/jobs, production runtime and email delivery are not verified. |

## 4. Backend Audit

### Authentication and authorization

Registration hashes passwords with bcrypt; login uses a generic credential failure; JWTs have issuer and expiration; `authenticate` checks token version and user existence. Sensitive fields are excluded from normal user reads, and safe-user responses avoid password hashes. Password reset stores only a digest, is time-limited, atomically consumed, and increments token version. There is no role model, which is acceptable for a single-user-role application.

Two session-management gaps remain. There is no server-side logout/revocation endpoint: frontend logout only removes the token from localStorage. Also `backend/src/services/user.service.ts::changePassword` changes the password without incrementing `tokenVersion`, unlike password reset. Thus a copied JWT remains usable until expiry after logout/password change. This is a **MEDIUM security issue** for a demo and should be fixed before public use.

### Database and data integrity

Schemas enforce required values, enums, ranges, timestamps, unique email, and useful compound indexes. Most resource reads/mutations use owner-scoped queries and return 404 for non-owners. Pagination and escaped title searches are present. No role-based access is claimed.

Risks: multi-document deletion in contract and obligation services is not transactional; a failure partway through can leave orphan records/files. Local file and Mongo metadata cannot be transactionally coordinated. Contract detail aggregation filters by `contractId` after owner-scoping its parent, rather than also matching obligation `ownerId`; normal data creation ties them together, but defense-in-depth would add that owner filter. Production index creation is disabled by README-described Mongoose configuration and needs a deployment migration/procedure.

### Contracts, uploads, and PDFs

Upload requires authentication, rate limiting, one file, a configured size cap, accepted MIME type and `.pdf` extension, then verifies PDF magic bytes before writing. Filenames are sanitized; storage keys are generated UUIDs under owner subdirectories; path traversal is checked; files are mode `0600`; DB-write failure removes the stored file. Listing supports status/search/sort/pagination, and ownership-scoped detail/delete routes exist.

PDF text extraction rejects empty, encrypted, corrupt and image-only/no-text PDFs; reads pages sequentially and truncates AI input at a configured bound. There is no OCR. Multer memory storage means each upload buffers up to the configured file limit; combined concurrency can create memory pressure. No concurrency limit or streaming persistence is evident. Deletion is best effort and non-transactional. **Upload/PDF handling is code-complete in important areas, but end-to-end persistence and runtime behavior remain unverified.**

### AI extraction and obligations

The upload service schedules `processContract`; processing reads the stored PDF, extracts text, calls the configured provider, parses JSON, validates with a Zod schema, stores candidates as `potential`, and records stage-specific failures. Providers have request timeout configuration; README describes input truncation. Schema limits response sizes and candidate count. Human review state transitions are explicit in `backend/src/config/constants.ts` and `obligation.service.ts`; AI output is not auto-confirmed. These are good architectural safeguards.

No durable queue/retry exists for contract processing. A backend process stop after upload can leave a contract in `uploaded`, `processing`, or `analyzing` indefinitely; there is no recovery sweep. No live AI call verified extraction quality, limits, provider quotas or current model availability. Contract `completed` is defined and shown in frontend types/status UI, but no source path sets that state; processing ends in `review`.

### Reminders and background jobs

The scheduler claims due reminders atomically, retries delivery, allowlists stored provider error codes, and marks sent/failed/cancelled. The log channel is real; email is conditional on Resend config. Scheduler timezone is configurable, default UTC. No actual email or scheduled delivery was verified. In a multi-instance deploy each API process would run its own scheduler; atomic claim reduces duplicate delivery, but deployment strategy and recovery of stale claims need production validation.

**Business-rule gap:** `createReminder` rejects only `rejected`, not `potential`; the dispatcher only cancels missing, rejected, or completed obligations. A direct API caller can therefore schedule and send a reminder for an AI suggestion that has never been human-confirmed. This contradicts the human-review product rule. `updateReminder` also accepts status values from the entire reminder enum, allowing a caller to mark their own reminder `sent`/`failed` or re-arm a terminal reminder; constrain the state transitions to preserve delivery truth.

## 5. Frontend Audit

Discovered routes: `/`, `/login`, `/register`, `/forgot-password`, `/reset-password`, `/dashboard`, `/contracts`, `/contracts/upload`, `/contracts/:id`, `/obligations`, `/reminders`, `/settings`, `/unauthorized`, and fallback `*`. Protected routes are wrapped in `ProtectedRoute`; auth state initializes through `/auth/me`; Axios attaches the bearer token and centrally reacts to 401 responses.

The frontend is organized by pages, reusable components, API clients and data hooks. Contract upload validates locally and uses XHR progress plus contract polling. Lists support search/filter/sort/page; obligation and reminder forms call API mutations and surface toast errors; common loading/error/empty components are present. The React code is not just a static mock.

Runtime UI findings are **UNVERIFIED**: no route was loaded in a browser, no console/network behavior was observed, and no responsive assertion was executed. `frontend/tests/responsive.spec.ts` contains 72 route/viewport combinations plus additional checks, but the overlap/layout/accessibility counts are assigned to underscored variables and never asserted; the mobile-nav test accepts zero elements (`toBeGreaterThanOrEqual(0)`); theme tests make no final assertion. These tests cannot establish the claimed behavior and should be repaired before counting them as coverage. No frontend test command is configured.

Concrete presentation mismatch: `frontend/src/pages/SettingsPage.tsx` labels `health.aiConfigured` “Groq AI Engine” and “Connected & Ready”. The backend reports only whether the selected provider is configured; the project supports Gemini and Groq, and configuration does not prove live connectivity. Rename this to the selected/configured provider and avoid claiming connection without a health probe. Visual CSS tokens in `frontend/src/index.css` include the requested plum/mauve identity in light/dark themes; colors align with the stated direction. Accessibility, contrast and actual viewport behavior still need browser verification. No wholesale redesign is justified by the source audit.

## 6. End-to-End Workflow Results

| Workflow | Expected | Code evidence / result | Runtime evidence and confidence |
|---|---|---|---|
| New user | Register → login → dashboard → logout | Registration/login, protected routes, client logout exist. Logout only clears local token; account/password/session revocation nuance above. | DB/browser workflow not run. **UNVERIFIED**, medium confidence in source path. |
| Contract management | Upload PDF → validate/process/save/list/detail | Endpoint and frontend hook implement upload, polling and owner-scoped list/detail. | DB-backed integration suite skipped; browser not run. **UNVERIFIED**, medium confidence. |
| AI extraction | PDF → text → provider → schema → potential candidates | `processing.service.ts` wires the steps and persists `potential`. | AI is not live-tested; database flow skipped. **UNVERIFIED**, medium confidence in wiring, low in provider runtime. |
| Human review | Inspect/edit/confirm/reject and persist | UI/API/state machine implement review; unit transition tests pass. | DB-backed workflow skipped. **PARTIAL / UNVERIFIED**. |
| Reminders | Confirmed obligation → schedule → deliver → status | Scheduler and channel logic exist; API currently also permits potential obligations. | Dispatch unit tests passed; no DB scheduler or delivery run. **PARTIAL**, high confidence in rule gap. |
| Data isolation | User B cannot access User A resources | Owner-scoped service queries are present; an isolation integration suite exists. | Isolation suite skipped without test MongoDB. **UNVERIFIED**, medium confidence from source. |

No actual browser-level behavior is verified. No production data or credentials were used.

## 7. Security Audit

No confirmed critical or high-severity exploit was established from inspected source. Findings are practical risk reductions, not proof of exploitability.

| Severity | Finding | Evidence / impact |
|---|---|---|
| MEDIUM | Active JWTs are not revoked on logout or password change | Client-only logout; `changePassword` does not increment token version. A stolen token remains valid until expiry. |
| MEDIUM | Unconfirmed AI candidates can receive reminders | `createReminder` and `dispatchOne` do not require confirmed/overdue state; violates human approval boundary. |
| MEDIUM | Email/reset behavior is not verified and tests fail in current config | Four email service tests fail because required email settings are unavailable; reset UX can appear successful while delivery is skipped. |
| LOW | Content Security Policy is disabled in Helmet | `backend/src/app.ts` sets `contentSecurityPolicy: false`; relevant if API ever serves UI, while frontend hosting needs its own headers. |
| LOW | In-memory upload buffering can amplify concurrent memory use | Up to configured per-file cap per request; global API rate limiting is not a concurrency/memory bound. |
| INFORMATIONAL | localStorage bearer token increases impact of any future XSS | No concrete XSS sink was established in this source review; tokens are readable to same-origin script. |

Positive controls observed: password hashing; token expiry/signature/issuer checks; Zod request validation; owner-scoped operations; generic production 500 response; Helmet; explicit CORS validation; global/auth/reset/upload rate limits; PDF signature validation and path containment; safe error/log redaction patterns. Dependency vulnerability scanning was not run. Secrets were not printed or included in this report.

## 8. Testing Results

Commands run from existing dependency installations; no dependency installation or build was run.

| Check | Result |
|---|---|
| Backend typecheck (`npm run typecheck`) | PASS |
| Frontend typecheck (`npm run typecheck`) | PASS |
| Backend lint (`npm run lint`) | PASS |
| Frontend lint (`npm run lint`) | PASS |
| Backend Jest safe subset (`npm test -- --no-cache --testPathIgnorePatterns=tests/unit/document.service.test.ts`) | FAIL overall: 20 suites passed, 1 failed, 7 skipped; 161 passed, 4 failed, 59 skipped; 224 total. |
| Frontend Playwright | NOT RUN — writes screenshots into existing output directory; test assertions are also materially weak. |
| Production builds | NOT RUN — would write build artifacts; existing ignored `dist` directories were preserved. |

The failing suite is `tests/unit/email.service.test.ts`: four password-reset email expectations receive the safe “email skipped/configuration missing” branch instead of mocked delivery/provider response branches. This points to test/runtime config mismatch and means those paths are not verified in this checkout. Do not treat the 59 skipped tests as passes; database-backed suites are among them. The destructive document-service unit test was intentionally excluded because it calls `fs.rm(env.uploadDirAbsolute, { recursive: true, force: true })`.

No coverage percentage was emitted. Backend tests include meaningful unit coverage for PDF extraction, AI schemas/providers, password/JWT, state transitions, and reminder dispatch, plus integration suites; runtime DB coverage remains unavailable. Frontend has no meaningful automated UI coverage yet.

## 9. Deployment Readiness

- **Frontend:** Vite build config, `/api` development proxy, and Vercel SPA rewrite are present. Production `VITE_API_BASE_URL` must point to an API origin. Deployment itself/build was not verified.
- **Backend:** No deployment manifest/container/CI workflow found in inventory. Startup validates required environment and MongoDB; health and readiness endpoints exist.
- **Persistence:** Local filesystem uploads are not shared or durable across ephemeral/multi-instance hosts. Use durable object storage or a documented persistent volume with backups and access controls before public deployment.
- **Jobs:** Contract processing is volatile and scheduler is per-process. A restart can strand analysis; multiple instances need an explicit worker/scheduler strategy.
- **AI/email:** Environment-based provider setup exists. No real provider or Resend connectivity was tested. Readiness `aiConfigured` is configuration-only, not a connectivity probe.
- **CORS/secrets:** Production validation requires explicit HTTPS origins and email settings when enabled. Do not deploy until actual environment is configured outside the repository and verified without exposing values.

**Decision:** a local demo may be feasible with disposable local MongoDB and provider configuration, but deploy readiness is **INCOMPLETE** and public deployment is not recommended until P1 blockers close.

## 10. Portfolio Readiness

The product problem is clear, real-world, and technically appropriate for a MERN/full-stack portfolio. Root and backend READMEs describe architecture, local setup, environment names, API groups, tests, limitations, and human review/legal caveats. The README correctly discloses local storage, in-process processing/scheduling, unverified email and deployment, and lack of a license.

Missing or weak evidence for a professional showcase: no verified demo URL, screenshots, deployment, complete end-to-end run, or frontend test results. Public repository has no license, which means reuse terms are not granted. The current responsive test gives a misleading impression of coverage. Settings mislabels provider readiness. README setup is thorough but cannot substitute for an actual demo and verified workflow. Do not add fabricated metrics or claim real email/AI accuracy.

## 11. Completion Scorecard

Scores are weighted judgments based on implemented behavior, tests, and verification gaps; unverified runtime paths are not counted as complete. They are not code-line percentages.

| Area | Score | Status | Short basis |
|---|---:|---|---|
| Backend | 80% | PARTIAL | Layered API and tested logic; persistent job recovery and live flows absent. |
| Frontend | 74% | PARTIAL | Real API-integrated pages and shared states; browser behavior unverified and UI tests weak. |
| Database | 82% | PARTIAL | Good models/indexes/ownership patterns; transaction and integration verification gaps. |
| Authentication | 78% | PARTIAL | Hashing/JWT/reset implemented; logout/password change do not revoke sessions. |
| AI integration | 72% | PARTIAL | Complete-looking provider/schema/upload wiring; no live provider verification or durable processing. |
| Contract management | 76% | PARTIAL | Upload/list/detail/delete pipeline exists; crash recovery and completed state missing. |
| Obligation management | 78% | PARTIAL | Human review state machine exists; DB flow unverified and assignee is not modeled. |
| Reminders | 58% | PARTIAL | Scheduler and dispatch exist, but candidate gate and status integrity are wrong; live delivery unverified. |
| Security | 72% | PARTIAL | Strong baseline controls, with session revocation and business-rule concerns. |
| Testing | 62% | PARTIAL | Backend tests are substantial; 4 fail, DB tests skipped, dangerous test excluded, frontend checks weak. |
| Deployment | 38% | INCOMPLETE | Frontend config only; no verified backend hosting, durable storage, jobs, or live integrations. |
| Documentation | 78% | PARTIAL | Useful setup/API/limitations docs; needs verified demo/screenshots and license decision. |
| Portfolio presentation | 55% | PARTIAL | Strong product concept and implementation, lacks working public proof and reliable E2E evidence. |

**A. Engineering Completion: 72%.** Weighted toward backend/business workflows, persistence, security, and runtime evidence.  
**B. Portfolio Readiness: 55%.** Weighted toward demonstrable end-to-end behavior, deployment, trustworthy tests, docs, and public presentation.

## 12. Remaining Work

Estimates assume one developer familiar with TypeScript/MERN; infrastructure/provider setup may add waiting time. Paths are module targets, not exhaustive edit lists.

### P0 — Must Fix

**None confirmed at P0 severity from this audit.** The reminder confirmation gap is a high-priority business-rule issue for portfolio/demo use, but no evidence showed cross-user access or data loss in a tested live environment.

### P1 — Required Before Portfolio Launch

| Task / exact work | Why; affected modules | Dependencies | Effort | Acceptance criteria |
|---|---|---|---:|---|
| Enforce human approval for reminders | In `backend/src/services/reminder.service.ts` require `confirmed` or `overdue`; in `backend/src/jobs/reminder.job.ts` cancel/skip if state is no longer eligible; add API + dispatch tests. | None | 2–4 h | Direct API cannot schedule a `potential` reminder; dispatcher never delivers one; confirmed/overdue reminders still work. |
| Constrain reminder status transitions | `backend/src/services/reminder.service.ts`, `reminder.validator.ts`, reminder tests. Prevent client-forged `sent`/`failed`; define allowed cancel/rearm transitions. | None | 2–3 h | API clients cannot forge delivery outcome; only dispatcher sets sent/failed; cancellation/re-arm has tested rules. |
| Revoke sessions on credential change and define logout | `backend/src/services/user.service.ts`, auth routes/service, frontend auth store/API. Increment token version on password change; add revocation endpoint or clearly document expiry semantics. | Choose session policy | 3–5 h | Old bearer token rejected after password change; logout behavior is explicit and tested. |
| Fix and verify password-reset email paths | `backend/tests/unit/email.service.test.ts`, test setup/config and `email.service.ts` as evidence dictates; use explicit safe fake config in tests. Verify actual provider only with non-production test account if configured. | Test config; optional provider sandbox | 2–4 h | All four failing tests pass without secrets/network; real reset flow can be verified in sandbox or marked unavailable in demo. |
| Make contract state and processing recoverable | `backend/src/services/processing.service.ts`, `backend/src/jobs/`, `Contract` state; decide when `completed` is valid and add retry/recovery for stranded uploads. | Product lifecycle decision | 5–9 h | Every state has reachable meaning; restart simulation recovers/marks stale work; no upload remains indefinitely in transient state. |
| Verify end-to-end workflow and prepare safe demo deployment | Backend integration tests with disposable MongoDB, browser tests, deployment/runtime config; replace or provision persistent PDF storage and single-worker scheduling strategy. | P1 logic fixes; isolated infra | 10–16 h | Clean user can register, upload a sample PDF, review candidate, schedule confirmed reminder; data isolation passes; deploy health is green. |

### P2 — Important Improvements

| Task / exact work | Why; affected files/modules | Dependencies | Effort | Acceptance criteria |
|---|---|---|---:|---|
| Repair Playwright assertions and avoid overwriting shared artifacts | `frontend/tests/responsive.spec.ts`, `playwright.config.ts` | Browser available | 3–5 h | Authenticated routes tested with fixtures; overflow/nav/theme checks assert real outcomes; outputs go to isolated configured location. |
| Add frontend test script and core UI tests | `frontend/package.json`, page/hooks/forms | Test design | 4–8 h | CI/local command covers login errors, upload validation/polling, review mutations, reminder form. |
| Run DB integration suites safely | `backend/tests/integration/*`; configure disposable `TEST_MONGODB_URI` only in isolated environment | Disposable MongoDB | 2–4 h | Auth, upload, contract, review, reminder, and cross-user isolation suites pass; database name guard remains active. |
| Correct provider readiness copy | `frontend/src/pages/SettingsPage.tsx`, health contract | None | 1–2 h | UI names configured provider correctly and does not equate key presence with live connectivity. |
| Add owner filter to contract detail obligation aggregation; make cascades resilient | `backend/src/services/contract.service.ts`, obligation/contract deletion | None | 2–4 h | Aggregation scopes owner; partial failures are recoverable/idempotent or transactional. |
| Document/deploy backend and production storage/job choices | root/backend README, deployment configuration | Hosting choice | 4–8 h | Reproducible deployment steps, health checks, CORS/env names, persistent storage and worker topology documented and verified. |
| Add coverage reporting and endpoint-level integration coverage | Jest config/CI and tests | Disposable MongoDB | 4–8 h | Coverage is reported with meaningful thresholds; each API family has positive, validation, auth, and ownership tests. |

### P3 — Optional Enhancements

| Task / exact work | Why; affected modules | Dependencies | Effort | Acceptance criteria |
|---|---|---|---:|---|
| Choose and add an open-source license | repository root | Author chooses terms | 1–2 h | License file matches intended reuse and README reflects it. |
| Add OCR/long-document chunking only if product scope needs it | `pdf.service.ts`, AI pipeline | Product/provider design | 8–20 h | Scanned and long contracts have bounded, tested extraction with traceable source references. |

## 13. Recommended Execution Roadmap

1. **Phase 1 — Critical fixes (about 1 day):** enforce reminder eligibility and status transitions; repair session invalidation; fix deterministic email tests. Add tests for each regression.
2. **Phase 2 — Complete core workflows (about 1–2 days):** define contract `completed` semantics, recover stranded processing, and run API workflow/isolation tests on a disposable database.
3. **Phase 3 — Testing and security (about 1 day):** repair Playwright tests, add UI workflow coverage, verify upload and auth edge cases, run dependency audit in a safe environment, and confirm no sensitive content enters logs.
4. **Phase 4 — Deployment (about 1–2 days):** select persistent file storage and scheduler/worker topology; deploy API and frontend with HTTPS/CORS/env; verify health, AI config, email sandbox and restart recovery.
5. **Phase 5 — Portfolio polish (about half day):** capture truthful screenshots, document verified demo/setup/limitations, decide license, remove inaccurate provider status copy, and prepare a concise demo script.

## 14. Final Verdict

1. **Is ClauseGuard functionally complete?** No. Reminder eligibility, contract lifecycle completion, and processing recovery are incomplete.
2. **Is it technically stable?** Partially. Typechecks/lints pass and much backend logic has tests, but the email suite has four failures and DB/browser paths were not verified.
3. **Is it secure enough for a public demo?** Not yet for a public live service. No critical/high exploit was confirmed, but session revocation and unconfirmed-obligation reminders should be fixed first; use synthetic contracts only.
4. **Is it ready for deployment?** No. Backend deployment, persistent document storage, worker/scheduler strategy, and live integration checks remain.
5. **Is it ready for GitHub portfolio presentation?** The repo can be shown as an in-progress codebase, but it is not ready to be presented as a verified, complete product. Add honest limitations if shared now.
6. **Is it ready as a major resume project?** Not yet. It has a credible technical story, but should first have a verified core workflow and a stable demo.
7. **Five most important things remaining:** (1) block reminders for unconfirmed obligations and protect reminder status integrity; (2) revoke sessions after password changes and define logout semantics; (3) repair email tests and verify recovery behavior; (4) make contract processing recoverable and define completed state; (5) run full isolated DB/browser flows and deploy with durable storage/jobs.
8. **Realistic work to portfolio-ready:** approximately **35–55 focused engineering hours**, excluding provider-account setup delays and production infrastructure wait time.

### Terminal Summary

```text
Engineering Completion: 72%
Portfolio Readiness: 55%
Critical Issues: 0
High Priority Issues: 6
Remaining Tasks: 15
Estimated Hours to Portfolio Ready: 35–55
Final Verdict: NOT READY
```

High Priority Issues counts the six P1 tasks above; Remaining Tasks counts the six P1, seven P2, and two P3 tasks.

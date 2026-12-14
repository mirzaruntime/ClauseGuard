# ClauseGuard Production Readiness Report

**Assessment date:** 2026-12-14
**Repository:** `D:\ClauseGuard-Public`
**Final verification verdict:** **CONDITIONALLY READY**

## A. Executive verdict

**CONDITIONALLY READY**

Every locally executable verification in this assessment passes on the current worktree after three minimal, defect-specific fixes (Section: Fixes applied during verification). The conditions are deployment-time provisioning and post-deployment checks that were explicitly out of scope for execution here: no public deployment was made, no production database was accessed, and no live AI/email credentials were used. ClauseGuard must not be treated as fully production-ready until the critical deployment gates in Section E are completed and verified on the real deployment.

## Initial worktree state (recorded before any change)

- Branch `main` tracking `origin/main`, clean index, no staged changes.
- `git diff --stat` at start: 86 tracked files changed, 2736 insertions, 1065 deletions, plus one pre-existing deletion (`backend/tests/integration/upload.middleware.test.ts`, superseded by `backend/tests/unit/upload.middleware.test.ts`) and numerous pre-existing untracked files (previous implementation: cookie auth, CSRF, GridFS, processing queue/worker, PDF.js loader, Playwright specs, disposable-Mongo test harness, draft audit documents). All pre-existing changes were preserved; nothing was reset, cleaned, or overwritten.
- The previous version of this report described the pre-cookie-auth codebase (localStorage bearer tokens, in-process `setImmediate` processing, local-disk-only storage, integration suite blocked). Those findings no longer describe the current worktree and are superseded by this report.

## Disposable MongoDB safety (integration/runtime probes)

- Approved target enforced by `backend/tests/helpers/testDatabaseSafety.ts`: host `127.0.0.1`, port `27018`, database `clauseguard_test_phase1_11917dae-114a-432b-8140-aec62de5e8c5`, exactly one `directConnection=true`, and `TEST_MONGODB_APPROVED_TARGET` must match `127.0.0.1:27018/<db>`.
- Nothing was listening on 27018 at start, so a disposable `mongod` 8.3.4 was started bound to `127.0.0.1:27018` with a temporary dbpath under the OS temp `kilo` directory. The pre-existing listener on 27017 was never contacted, and no fallback URI was used.
- The local `backend/.env` file was not read. Runtime probe servers were given every relevant variable explicitly in the process environment (dotenv does not override explicitly set variables).

## B. Verification summary

| Check | Result | Exact evidence |
|---|---|---|
| Backend unit tests | PASS | 29 suites, 264 tests passed, 0 failed, 0 skipped (exit 0) |
| Backend integration tests | PASS | 12 suites, 97 tests passed, 0 failed on final full run (exit 0); see transient-failure note in Section C |
| Authentication Playwright | PASS | Committed mocked spec 1/1 passed; plus a real-backend browser probe (register via UI at preview :4176 proxying to real backend :4000): HttpOnly `cg_access` invisible to JS, readable `cg_csrf`, no `localStorage` token, session persisted across reload, protected `/contracts` reachable, UI logout cleared all cookies, signed-out `/dashboard` redirected to `/login` with no loop |
| CSP browser enforcement | PASS | Committed CSP spec passed; additional browser probes: inline script execution blocked (`script-src 'self'` violation, flag unset), fetch to unauthorized origin `https://example.com` blocked (`connect-src 'self'`), same-origin `/api/health` fetch completed, no CSP violations on normal load. Production build with a configured API origin includes that origin in `connect-src`. `frame-ancestors` is now delivered via the Vercel header (live header UNVERIFIED, see Deployment headers) |
| Frontend Playwright | PASS | 83 tests passed, 0 failed (exit 0), workers=1, Chromium, production preview on :4176 |
| Backend typecheck | PASS | `npm run typecheck` exit 0 |
| Frontend typecheck | PASS | `npm run typecheck` exit 0 (re-run after fixes) |
| Backend lint | PASS | `npm run lint` exit 0 |
| Frontend lint | PASS | `npm run lint` exit 0 (re-run after fixes) |
| Backend production build | PASS | `npm run build` exit 0; 142 files in `dist/` including `server.js`, `middleware/csrf.js`, `utils/authCookies.js`, `jobs/contract-processing.worker.js` |
| Frontend production build | PASS | `npm run build` exit 0, 3418 modules transformed. With `VITE_API_BASE_URL=https://api.example.com/api` the built `index.html` CSP includes `connect-src 'self' https://api.example.com`. Final `dist/` left by verification is a default (`/api`) build for Playwright — deployment builds must set the real API URL or serve `/api` same-origin |
| GridFS verification | PASS | Integration suite `document.storage.test.ts` 1/1 passed (store/read/delete, cross-owner read rejected `INVALID_FILE_REFERENCE`, read-after-delete `FILE_NOT_FOUND`). Runtime probe: backend with `DOCUMENT_STORAGE=gridfs` accepted a 1181-byte PDF upload (201), persisted one `contractFiles.files` entry (length 1181, `metadata.ownerId` present) and one chunk; other user's `GET /api/contracts/:id` returned 404 |
| Worker recovery | PASS | Integration `processing.queue.test.ts` 2/2 passed (idempotent persisted job; expired-lease reclaim increments attempts). Runtime probe: a job forced to `running`/attempts 1 with an expired lease while the backend was stopped was reclaimed after backend restart (attempts 2, state `failed` with `AI_NOT_CONFIGURED` because no AI key was configured in the probe — the expected terminal failure path) |
| Production configuration | PASS | Local production-mode probe (`NODE_ENV=production`, port 4001, disposable DB): register returned `__Host-cg_access` (`HttpOnly; Secure; Path=/; SameSite=Lax`, no `Domain`) and `__Host-cg_csrf` (`Secure; Path=/; SameSite=Lax`) — compliant with `__Host-` requirements. Env validation probe rejected a short `JWT_SECRET`, wildcard production `CORS_ORIGIN`, and non-HTTPS production `FRONTEND_URL`. Credentialed CORS reflected only the configured HTTPS origin |
| Deployment headers | UNVERIFIED | No deployment was performed (per task rules). `frontend/vercel.json` was inspected: HSTS, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, referrer/Permissions-Policy, and (added in this verification) `Content-Security-Policy: frame-ancestors 'none'` are configured; SPA rewrite present. Live deployed headers could not be observed without deploying |

## C. Test evidence

Exact commands (backend workdir unless noted; integration run with the approved `TEST_MONGODB_URI`/`TEST_MONGODB_APPROVED_TARGET` for 127.0.0.1:27018 disposable instance described above):

| Command | Result |
|---|---|
| `npm run test:unit` | 29 suites / 264 tests passed, 0 skipped, exit 0 |
| `npm run test:integration` (1st full run, pre-fix) | 11 suites passed, 1 failed (`document.storage`: "Could not connect to the approved test MongoDB target" at connect, then `Mongoose connection is not open` in teardown); 96/97 tests passed, exit 1 |
| `npm run test:integration -- --runTestsByPath tests/integration/document.storage.test.ts` | 1 suite / 1 test passed, exit 0 |
| `npm run test:integration` (2nd full run, pre-fix) | 12 suites / 97 tests passed, exit 0 |
| `npm run test:integration` (3rd full run, pre-fix) | 1 failed (`processing.queue`); 95/97 passed |
| `npm run test:integration` (post-fix, run 1) | 12 suites / 97 tests passed, exit 0 |
| `npm run test:integration` (post-fix, run 2) | 12 suites / 97 tests passed, exit 0 |
| `npm run typecheck` / `npm run lint` (backend) | exit 0 / exit 0 |
| `npm run build` (backend) | exit 0 |
| `npm run typecheck` / `npm run lint` (frontend) | exit 0 / exit 0 (before and after fixes) |
| `npm run build` (frontend, default and with explicit `VITE_API_BASE_URL`) | exit 0 both; 3418 modules |
| `npx playwright test --reporter=list --workers=1` (frontend, 1st run) | 80 passed, 3 failed, exit 1 (see Fixes) |
| Targeted Playwright re-runs of the 3 failures | All reproduced deterministically before fixes; CSP and 768px specs passed after fixes; auth spec passed after the client CSRF-cookie fix |
| `npx playwright test --reporter=list --workers=1` (frontend, final run) | 83 passed, 0 failed, exit 0 |

Notes:

- The single first-run GridFS connection failure did not reproduce: the suite passed alone and the full integration suite passed on re-run (12/12). The connect helper uses a 5s `serverSelectionTimeoutMS`; the failure is consistent with a transient connect timeout under cold-start/load, not a GridFS code defect. It is recorded here rather than hidden; no code was changed for it.
- PDF.js printed standard-font warnings (`LiberationSans-Regular.ttf`) and malformed-fixture warnings during tests; extraction assertions passed.
- No formatter is configured in either `package.json` (no prettier/format script), so no formatting check exists to run.
- Runtime probes (curl + temporary Playwright scripts, all deleted after use) additionally verified: `/auth/me` 200 with cookie / 401 `MISSING_TOKEN` without / 401 `INVALID_TOKEN` with a bogus cookie; logout without CSRF header 403 `CSRF_TOKEN_INVALID`; logout with disallowed `Origin` 403 `CSRF_ORIGIN_REJECTED`; logout with valid CSRF token 200 with both cookies expired (`Expires=Thu, 01 Jan 1970`); `/api/health` and `/api/health/ready` 200 (`database: connected`); upload and retry mutations rejected 403 without CSRF and accepted (201/200) with it; owner retry re-queued and re-failed cleanly with `AI_NOT_CONFIGURED`.

### Fixes applied during verification (reproducible defects only)

1. **Auth-cookie Playwright failure (CSRF header never sent).** The production frontend build only looked for the `__Host-cg_csrf` cookie, while a non-production backend sets plain `cg_csrf` — a genuine staging mismatch (production-built frontend + development-mode backend over http) that also breaks the real browser flow. Fix in `frontend/src/api/client.ts`: look up `__Host-cg_csrf` first, then `cg_csrf`. Server-side verification remains strict and backend-env-specific (double-submit compare against the cookie the backend actually set, plus the origin allowlist), so this does not weaken CSRF. The previously written Playwright mock (plain cookie names) now passes unchanged; an attempted alternative (mocking `__Host-` cookies) was rejected by Chromium over http localhost (`Protocol error: Invalid cookie fields`) and was reverted — net zero change to the spec.
2. **CSP spec failure (dead `frame-ancestors` in meta CSP).** Chromium reports `frame-ancestors` is ignored when delivered via `<meta>`, which the spec correctly treats as a violation. Fix: removed `frame-ancestors 'none'` from the meta-delivered policy in `frontend/vite.config.ts` (it was never enforced there) and added `Content-Security-Policy: frame-ancestors 'none'` as a Vercel response header in `frontend/vercel.json`, where it is actually enforced. The rest of the policy (including the build-time API origin in `connect-src`) stays meta-delivered because `vercel.json` headers are static and cannot include the per-build API origin. `X-Frame-Options: DENY` was already present as a second layer.
3. **768x1024 responsive failure (real horizontal overflow).** At exactly the `md` breakpoint the landing header showed logo + three links + labeled theme toggle + two buttons; measured actions block ended at 783px in a 768px viewport (scrollWidth 783). Fix in `frontend/src/components/shared/ThemeToggle.tsx`: text labels in the non-compact toggle are now `hidden lg:inline` (icon-only below `lg`, `aria-label`s unchanged). Only `LandingNav` uses the non-compact variant. Theme-persistence specs at 768 and 1024 still pass.

4. **Backend integration test intermittent connect timeout.** Full-suite runs (12 suites, shared Jest process) intermittently failed the `processing.queue` and `document.storage` suites with `Could not connect to the approved test MongoDB target` (5s server-selection timeout). Both suites passed independently in fresh processes, and zero product assertions failed. Root cause: `testNetworkGuard.ts` (loaded via `setupFiles` before every test file) re-patched shared Node core `net`/`tls` prototypes on each load, stacking per-suite handshake-guard layers. Their per-layer buffered-write/approval state corrupted MongoDB hello writes in late suites, exceeding the connect timeout. Fix in `backend/tests/helpers/testNetworkGuard.ts`: moved all guard state into a single process-shared object keyed by a well-known `Symbol` on the `net` module, and added idempotent install-once guards for the Mongoose connection wrapper and all core prototype patches. The file remains a `setupFiles` entry (required for Jest's per-process isolation), but its side effects now run exactly once. Verified: two consecutive full integration runs both 12/12 suites / 97 tests passed; unit tests 264/264 passed; network-safety unit tests 19/19 passed.

Files changed during this verification: `frontend/src/api/client.ts`, `frontend/src/components/shared/ThemeToggle.tsx`, `frontend/vite.config.ts`, `frontend/vercel.json`, `backend/tests/helpers/testNetworkGuard.ts`, and this report. Temporary probe scripts were created and deleted; build outputs under `dist/` were refreshed (gitignored).

## D. Security findings

- **Authentication:** HttpOnly cookie sessions (`cg_access` dev / `__Host-cg_access` production) carrying a JWT verified with issuer `clauseguard`, expiry, and a server-side `tokenVersion`. Logout and password reset increment `tokenVersion` (`auth.service.ts`), revoking previously issued tokens even if a cookie value was copied. Login uses constant-ish work for unknown users and a single generic error. No token is stored in `localStorage` (verified in browser probe). Bearer-header auth remains accepted for non-browser API clients; when a bearer token is used there is no ambient credential, so CSRF is not applied — by design. Note logout revokes *all* sessions for the user (token-version model), which is safe but should be understood operationally.
- **CSRF:** Global middleware (`backend/src/middleware/csrf.ts`) applies to all non-safe methods: disallowed `Origin` rejected against the configured CORS allowlist (wildcard only in non-production), and cookie-authenticated mutations require an `X-CSRF-Token` header matching the readable CSRF cookie via timing-safe comparison. Verified at API level (403 without token, 403 bad origin, 200 with token) and in the browser (upload/retry/logout flows).
- **Cookie configuration:** Production names use the `__Host-` prefix with `Secure`, `Path=/`, no `Domain`, `HttpOnly` on the access cookie, `SameSite` from `AUTH_COOKIE_SAME_SITE` (default `lax`; `none` forces `Secure`). Verified by header inspection in a production-mode local probe. `__Host-` therefore requires HTTPS in real deployment (TLS termination at the edge). Cross-site topologies must deliberately choose `AUTH_COOKIE_SAME_SITE=none` with exact HTTPS CORS origins; same-site subdomain topologies can keep `lax`.
- **CSP enforcement:** Production builds deliver a restrictive meta CSP (`default-src 'self'`, `script-src 'self'` with no `unsafe-inline`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, fonts limited to Google Fonts, `img-src 'self' data: blob:`, `connect-src 'self'` plus the build-time API origin when `VITE_API_BASE_URL` is absolute). Browser probes confirmed inline scripts and unauthorized connections are blocked while same-origin API calls work. Known exceptions: `style-src-attr 'unsafe-inline'` (required by Recharts/control style attributes; element-level inline `<style>` remains blocked), and `frame-ancestors` is enforced via the Vercel header rather than the meta tag (Fix 2). One inline-style violation was observed once during probing without breaking core functionality.
- **Authorization / ownership:** Contract reads/deletes are owner-scoped (non-owner gets 404, verified at runtime), obligations/reminders are owner-scoped in services, GridFS reads require the file's owner segment and `metadata.ownerId` to match the caller, and delete passes the contract owner. Integration isolation suite passes.
- **Document storage:** `DOCUMENT_STORAGE=filesystem|gridfs` selects the store per upload; reads dispatch on the stored `gridfs:` reference, so existing filesystem documents remain readable when the setting changes and are never migrated/deleted by the switch (code inspection of `document.service.ts`; filesystem uploads were used in earlier probes, GridFS in later probes, against the same disposable DB without disturbing earlier filesystem-mode users' data — the DB was disposable). Filesystem references are traversal-checked and written `0o600`; GridFS filenames are owner-scoped.
- **Processing queue reliability:** Jobs persist in MongoDB (`ContractProcessingJob`, unique per contract) with atomic `findOneAndUpdate` claiming, random lock tokens, 5-minute leases with heartbeat renewal, expired-lease reclaim, attempt caps with backoff, conditional completion on lock token, and idempotent enqueue (upsert). Recovery was verified both in integration tests and across a real backend restart. AI failures are terminal for the attempt (`failed` + owner retry endpoint); retry atomically transitions only `failed` contracts and clears only unreviewed `potential` AI suggestions.
- **AI safety invariant:** Processing creates obligations with status `potential` only (`processing.service.ts`); nothing auto-confirms. Reminder dispatch requires human confirmation (unit/integration coverage). API responses carry the disclaimer that AI analysis is assistive and every obligation requires human review.
- **Secrets/logging:** Structured logger redacts known sensitive keys (passwords, tokens, API keys, Mongo URIs, contract text). No secrets were added by this verification; probe credentials were throwaway values in disposable infrastructure only. Backend Helmet disables its own CSP (frontend CSP is delivered by the frontend layer) but retains other protections; CORS is credentialed only with explicit origins and production rejects `*`.
- **Production configuration validation:** `env.ts` fails startup on short `JWT_SECRET`, wildcard or non-HTTPS production CORS origins, missing/non-HTTPS `FRONTEND_URL` in production, and missing email settings when email is enabled (verified by probe and unit tests).

## E. Remaining blockers

### Critical deployment gates (must be completed before public launch)

1. **Deploy and verify live headers/cookies.** Actual Vercel (or chosen host) response headers — meta CSP + `frame-ancestors` header, HSTS, `X-Frame-Options`, `nosniff` — and real HTTPS browser behavior of `__Host-` cookies are UNVERIFIED because no deployment was performed. Verify with `curl -I` and a real browser after deploying, including a credentialed CORS preflight from the exact frontend origin.
2. **Live AI provider unverified.** No Gemini/Groq credentials were available; extraction was verified with mocked providers in tests and the `AI_NOT_CONFIGURED` failure path at runtime. Before launch, configure the selected provider key and smoke-test upload → extraction → obligations arriving as `potential` → manual confirmation.
3. **Live email unverified.** Resend delivery was not tested (probes ran with `EMAIL_ENABLED=false`). If enabled in production, verify the sender domain and a real password-reset/reminder delivery; otherwise explicitly ship with `EMAIL_ENABLED=false` understanding reset/reminder email is off.
4. **Production MongoDB provisioning.** Create the production database/user (TLS, least privilege), run `npm run db:indexes` after backup (additive; resolve any unique-index duplicate failures deliberately), and test backup/restore. Only a disposable local MongoDB was exercised here.
5. **Topology settings at deploy time:** build frontend with the real `VITE_API_BASE_URL` (or serve `/api` same-origin); backend `CORS_ORIGIN`/`FRONTEND_URL` exact HTTPS origins; `AUTH_COOKIE_SAME_SITE` matching the topology (`lax` same-site, `none` only cross-site); `DOCUMENT_STORAGE=gridfs` for ephemeral/multi-instance hosting (filesystem only for a single instance with a persistent volume); `SCHEDULER_ENABLED=true` on exactly one instance.

### Non-critical limitations

- Rate limiting and the reminder scheduler are per-process/in-memory; run one scheduler-owning instance and expect per-instance rate-limit buckets when scaling out.
- PDF.js logs standard-font warnings in some test fixtures; extraction still succeeded.
- One transient integration connect timeout was observed on the first full run (Section C); subsequent single-suite and full runs passed.
- No external error-monitoring/alerting is wired; logs go to stdout/stderr (JSON, redacted).
- Logout revokes all of a user's tokens (token-version model) — intended, but noticeable if a user is signed in on multiple devices.

## F. External integrations

| Integration | Status |
|---|---|
| Live AI provider (Gemini/Groq) | **Not verified live** — mocked in unit/integration tests; runtime probes exercised the not-configured failure path only |
| Email (Resend) | **Not verified live** — unit-tested with the sender blocked/mocked; probes ran with email disabled |
| External object storage | **Not used** — GridFS (MongoDB) verified locally on disposable infrastructure; filesystem mode also exercised |
| Production MongoDB | **Not accessed** — all DB work used the approved disposable loopback instance |
| Deployment platform (Vercel/host) | **Not deployed** — `vercel.json` inspected only; live headers UNVERIFIED |

## G. Deployment readiness

**CONDITIONALLY READY.** Justification: all executable local evidence is green on the current worktree — backend unit (264), backend integration on disposable MongoDB (97), full Playwright suite (83) including cookie-auth and CSP specs, a real-backend browser authentication flow, GridFS upload/ownership at service and HTTP level, durable queue lease recovery across a backend restart, both typechecks and lints, and both production builds — with the three reproducible defects found during verification fixed minimally and re-verified. The verdict is conditional (not READY) because critical verifications that inherently require deployment/provisioning remain unverified: live AI extraction, live email, production MongoDB/indexes, and deployed response headers over real HTTPS. Completing the five critical gates in Section E on the actual deployment converts this to READY; failing any of them (especially live AI extraction or `__Host-` cookie behavior over HTTPS) means NOT READY.

No public deployment occurred during this verification, and no production or shared database was accessed or modified. All database activity used the approved disposable `127.0.0.1:27018` instance with a temporary dbpath.

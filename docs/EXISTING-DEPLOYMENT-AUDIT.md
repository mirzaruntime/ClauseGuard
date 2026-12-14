# ClauseGuard Existing Deployment — Pre-Update Audit

**Audit date:** 2026-12-14
**Type:** Audit only. No deployment was made, no production settings were changed, the production database was not connected to or modified, no migrations/index commands were run, and no application code was modified. Secret values were never printed; environment inspection recorded only key names and present/empty/placeholder classifications.

**Classification key:** PASS = verified in the repository/local configuration · FAIL = known incompatible configuration/default that will break if carried over unchanged · BLOCKED = requires manual access to Vercel/Render/Atlas dashboards (not available in this environment: no `vercel`, `render`, or `mongosh` CLI installed, no `.vercel/` project link) · UNVERIFIED = cannot be determined from the available evidence.

## 1. Existing architecture

User-stated production topology (dashboard state itself is **UNVERIFIED** — see Section 11):

```
Browser
  └─ Vercel            frontend/  (Vite SPA, vercel.json headers + SPA rewrite)
       └─ HTTPS /api   ── VITE_API_BASE_URL baked at build time
            └─ Render  backend/  (Express API + in-process scheduler + processing worker)
                 ├─ MongoDB Atlas   (app database; GridFS bucket `contractFiles` if enabled)
                 └─ Resend / AI provider (as configured by env vars)
```

Repository-side corroboration:

| Item | Finding | Class |
|---|---|---|
| Frontend deploy target config | `frontend/vercel.json` exists (security headers incl. CSP `frame-ancestors 'none'`, HSTS, `nosniff`, `X-Frame-Options: DENY`, SPA rewrite to `/index.html`). No build/framework/output overrides in the file, so Vercel relies on project settings + Vite defaults. | PASS (repo) / dashboard settings BLOCKED |
| Backend deploy target config | **No `render.yaml`, Dockerfile, or Procfile anywhere in the repo.** Render service settings (root directory, build/start commands, plan, instance count, health checks, persistent disk) exist only in the Render dashboard and cannot be audited from here. | FAIL (no IaC) / settings BLOCKED |
| Database | Local `backend/.env` (dev machine only, says nothing about Render) contains an `mongodb+srv://` URI with credentials and a database path (values not printed). Whether the Render service points at the same Atlas cluster/database is **UNVERIFIED**. | UNVERIFIED |
| Frontend→backend wiring | `frontend/src/api/client.ts`: base URL is `VITE_API_BASE_URL` (build-time) or relative `/api`. No local frontend env files exist (`.env`/`.env.local` absent), so a local build would use relative `/api` (dev proxy only). | PASS (code) |
| Local `.env` relevance | The local backend `.env` is a development config (`NODE_ENV` = example/development value, placeholder CORS/frontend origins, placeholder Resend values, empty Gemini key, one non-placeholder AI key present). It must not be assumed to mirror Render dashboard values. | PASS (observation) |

## 2. Vercel update requirements

| # | Requirement | Class |
|---|---|---|
| V1 | **Root Directory = `frontend`.** `vercel.json` and the Vite app live in `frontend/`; if the project root is the repo root, Vercel will not find this config and will build the wrong thing. Verify in dashboard. | BLOCKED |
| V2 | **Build command `npm run build`** (`tsc -b && vite build`, 3418 modules at last verification) and **Output Directory `dist`** (Vite default). Confirm no stale dashboard overrides. | UNVERIFIED (dashboard) |
| V3 | **Environment variable `VITE_API_BASE_URL` must be set in the Production environment before building**, value `https://<render-service-host>/api`. It is baked into the JS bundle and into the built CSP `connect-src` at build time. If unset, the app calls relative `/api`, which the SPA rewrite answers with `index.html` — the API appears completely down. Changing it requires a rebuild/redeploy to take effect. | FAIL if unset (dashboard value BLOCKED) |
| V4 | **Node version:** no `engines` in `frontend/package.json` and no `.nvmrc`/`.node-version` in the repo. Vite 8 requires a recent Node (≥20.19/22.x line). Confirm the Vercel project's Node version setting is current. | UNVERIFIED |
| V5 | Production domain(s) must be recorded exactly — they must match backend `CORS_ORIGIN` and `FRONTEND_URL` character-for-character (scheme + host, https). Preview deployments get different hostnames and will fail credentialed CORS/cookie auth unless each preview origin is allow-listed; simplest is to not rely on authenticated preview flows. | BLOCKED |
| V6 | After deploy, verify live headers with `curl -I https://<domain>/` (CSP header `frame-ancestors`, HSTS, nosniff, XFO) and that the served `index.html` meta CSP contains the Render origin in `connect-src`. | UNVERIFIED until deployed |

## 3. Render update requirements

| # | Requirement | Class |
|---|---|---|
| R1 | **Root Directory = `backend`** (separate npm package; there is no root `package.json`). | BLOCKED |
| R2 | **Build command:** `npm ci && npm run build` (`tsc -p tsconfig.build.json`). **Start command:** `npm start` → `node dist/server.js`. Both scripts exist and were verified locally. | PASS (scripts) / dashboard commands BLOCKED |
| R3 | **Node ≥ 22.13.0** (`engines` in `backend/package.json`). No `.nvmrc` in repo, so the Render runtime version must be confirmed/set in the dashboard (`NODE_VERSION` env or runtime setting). | UNVERIFIED |
| R4 | **Port:** code binds `process.env.PORT` (Render-provided) with 4000 fallback; Express `listen` binds all interfaces. Set the Render health-check path to `/api/health` (exists; `/api/health/ready` reports DB/AI status). | PASS (code) / probe config BLOCKED |
| R5 | **Instance count = 1** while the scheduler is enabled (see R8). Plan/tier (incl. whether the service sleeps when idle) must be checked — a sleeping free-tier service delays the processing worker and cron reminders. | BLOCKED |
| R6 | **Persistent disk:** if the old service relied on disk storage, confirm whether a persistent disk is mounted at `UPLOAD_DIR`. Without it, `DOCUMENT_STORAGE=gridfs` is mandatory (Section 7). | BLOCKED |
| R7 | Environment variables: see Section 5. Values must be set in the Render dashboard; this audit could not read them. | BLOCKED |
| R8 | **Scheduler duplication:** `SCHEDULER_ENABLED` defaults to `true` and env vars are per-service (not per-instance), so with >1 instance every instance starts reminder/overdue cron jobs → duplicate dispatch attempts. The processing worker is safe to duplicate (atomic DB claim), the scheduler is not. Keep 1 instance, or split services before scaling. | FAIL if instances > 1 (count BLOCKED) |
| R9 | Graceful shutdown on SIGTERM is implemented (stop scheduler → close HTTP → stop worker → disconnect DB, 15s force-exit) — compatible with Render deploys/restarts. | PASS (code) |

## 4. MongoDB Atlas compatibility requirements

| # | Requirement | Class |
|---|---|---|
| M1 | Same database must be targeted at update time to preserve users/contracts/obligations (`MONGODB_URI` in Render must point to the existing Atlas database — verify db name in dashboard without exposing credentials). | BLOCKED |
| M2 | Atlas **Network Access** must allow Render egress. If the cluster is unchanged and the old service worked, this is already satisfied; a new cluster requires updating the IP access list (Render egress IPs are dynamic on most plans — the usual `0.0.0.0/0` trade-off must be a conscious decision). | UNVERIFIED |
| M3 | DB user should have read/write on the app database only. `maxPoolSize: 10` per backend instance in code; keep total connections within the cluster tier limit when counting instances. | UNVERIFIED |
| M4 | Features used (collections, unique/partial indexes, GridFS) are standard Atlas features (M0+). Tier/storage headroom for GridFS document growth is **UNVERIFIED** (plan unknown). | UNVERIFIED |
| M5 | TLS: `mongodb+srv://` URIs enforce TLS. The code passes the URI through unchanged. | PASS (code) |
| M6 | Back up before updating (Atlas cloud backup/snapshot and/or `mongodump` of users/contracts/obligations/reminders). Not performed in this audit. | BLOCKED (manual) |

## 5. Required environment variable names and configuration status

Local `.env` inspection recorded presence only (PRESENT = non-empty value; "placeholder" = exactly equal to the `.env.example` value; values never printed). **This describes the developer machine only — Render/Vercel dashboard values are BLOCKED in every row** unless noted as code defaults.

### Backend (Render service env)

| Variable | Production requirement | Default if unset | Local `.env` status | Class |
|---|---|---|---|---|
| `NODE_ENV` | `production` | `development` | placeholder (development) | Dashboard BLOCKED |
| `PORT` | Render-provided | `4000` | placeholder | PASS if Render sets it |
| `LOG_LEVEL` | `info` recommended | `info` | placeholder | PASS |
| `MONGODB_URI` | **Required.** Existing Atlas DB, with credentials | — (startup fails) | PRESENT, custom, `mongodb+srv`, with credentials + db path | Dashboard BLOCKED |
| `JWT_SECRET` | **Required, ≥32 chars, and must keep the existing value** (rotating it logs out every user and invalidates all sessions) | — (startup fails) | PRESENT, custom, ≥32 chars | Dashboard BLOCKED (maintainer compares fingerprint, never prints) |
| `JWT_EXPIRES_IN` | Keep consistent (cookie `Max-Age` derives from it); example `7d` | `7d` | placeholder | PASS with default |
| `AUTH_COOKIE_SAME_SITE` | **`none` if frontend/backend are cross-site** (e.g. `*.vercel.app` ↔ `*.onrender.com`); `lax` only if both share a registrable domain. `lax` on a cross-site pair silently withholds cookies from fetch/XHR → auth broken. `none` still gets `Secure` + `__Host-` in production. | `lax` | **MISSING → default `lax`** | **FAIL if cross-site** (domains BLOCKED) |
| `BCRYPT_SALT_ROUNDS` | 12 recommended (8–15 allowed); applies to new hashes only | `12` | placeholder | PASS |
| `FRONTEND_URL` | **Required, HTTPS, exact Vercel production origin** (used in password-reset links) | required in prod (startup fails) | placeholder (http localhost) | Dashboard BLOCKED |
| `EMAIL_ENABLED` | `true` only with real Resend values below; otherwise explicit `false` | **`true`** | **MISSING → default `true`** | **FAIL risk** (see next rows) |
| `RESEND_API_KEY` | Real key if email enabled. Note: a placeholder value passes startup validation (presence-only) but fails at send time. | — (prod validation fails if email on) | placeholder | Dashboard BLOCKED |
| `EMAIL_FROM` | Verified Resend sender if email enabled | — (prod validation fails if email on) | placeholder (example.com sender — will be rejected by Resend) | Dashboard BLOCKED |
| `AI_PROVIDER` | `gemini` or `groq`, matching the configured key | `gemini` | PRESENT, non-default value | Dashboard BLOCKED/UNVERIFIED |
| `GEMINI_API_KEY` | Required if provider=gemini (app boots without it, but all analysis fails `AI_NOT_CONFIGURED`) | — | EMPTY | **FAIL for core function if provider=gemini** |
| `GEMINI_MODEL` / `GEMINI_API_BASE_URL` | Optional overrides | model/base defaults in code | placeholders | PASS |
| `GROQ_API_KEY` | Required if provider=groq | — | PRESENT, custom (local only) | Dashboard BLOCKED |
| `GROQ_MODEL` / `GROQ_API_BASE_URL` | Optional overrides | defaults | PRESENT (one custom, one placeholder) | PASS |
| `AI_REQUEST_TIMEOUT_MS`, `AI_MAX_INPUT_CHARS` | Optional tuning | defaults | placeholders | PASS |
| `UPLOAD_DIR` | Only relevant in `filesystem` mode; irrelevant (no-op) in `gridfs` mode | `uploads` | placeholder | PASS |
| `MAX_FILE_SIZE` | Optional (default 10 MB) | `10485760` | placeholder | PASS |
| `DOCUMENT_STORAGE` | **`gridfs` on Render** (ephemeral disk) unless a persistent disk is mounted and protected | **`filesystem`** | **MISSING → default `filesystem`** | **FAIL if carried over unchanged** |
| `CORS_ORIGIN` | **Required: exact HTTPS frontend origin(s), comma-separated; `*` fails startup in production** (fail-closed) | `*` → prod validation rejects | placeholder (single http origin) | Dashboard BLOCKED |
| `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX`, `AUTH_RATE_LIMIT_MAX` | Optional; note limits are per-instance in-memory | defaults | placeholders | PASS |
| `SCHEDULER_ENABLED` | `true` on **exactly one** instance (default-on makes multi-instance unsafe, R8) | `true` | placeholder (=`true`) | FAIL if instances > 1 |
| `REMINDER_CRON`, `OVERDUE_CRON`, `SCHEDULER_TIMEZONE`, `REMINDER_BATCH_SIZE`, `REMINDER_MAX_ATTEMPTS` | Optional; crons validated at startup (invalid expression = crash) | defaults | placeholders | PASS |

### Frontend (Vercel project env, Production)

| Variable | Requirement | Local status | Class |
|---|---|---|---|
| `VITE_API_BASE_URL` | `https://<render-host>/api` (build-time; also lands in CSP `connect-src`). Unset ⇒ relative `/api` ⇒ broken against Vercel rewrite | No local frontend env files; documented only as a comment in `frontend/.env.example` | Dashboard BLOCKED; **FAIL if unset** |

### Production cookie / CSRF configuration (derived from code + prior local prod-mode probe)

| Aspect | Finding | Class |
|---|---|---|
| Cookie names | Production sets `__Host-cg_access` (HttpOnly) + `__Host-cg_csrf` (readable) with `Secure; Path=/`, no `Domain` — `__Host-` compliant (verified by header inspection in a local production-mode run) | PASS |
| SameSite | Driven by `AUTH_COOKIE_SAME_SITE` (default `lax`). Cross-site Vercel↔Render pairing requires `none`. Custom domains on one registrable domain would make `lax` valid — domains are **BLOCKED** on dashboard evidence | FAIL (default, cross-site) / BLOCKED (domains) |
| CSRF | Origin allowlist = `CORS_ORIGIN` origins; cookie mutations require a matching `X-CSRF-Token` header. Works cross-origin with `none` cookies + exact CORS origin + credentials. Verified locally in both modes | PASS (code) |
| CORS | Credentialed, explicit origins only in production; `*` rejected at startup | PASS (code) |

## 6. Database migration / index requirements

- **No schema migration is required** for existing collections: `User.tokenVersion` defaults to 0 for pre-existing records; new fields are optional/defaulted. PASS (code).
- **Indexes are NOT auto-created in production** (`autoIndex: !env.isProduction` in `database.ts`). Before (or alongside) the backend update, a maintainer must run, with production credentials in a one-off job (never pasted into chat/tickets):
  `npm run build && npm run db:indexes` → executes `dist/scripts/createIndexes.js`, which calls `createIndexes()` on User, ContractProcessingJob, Contract, Obligation, Reminder (`backend/src/scripts/createIndexes.ts`). This audit did **not** run it. Class: **BLOCKED (manual step required)**.
- Indexes to be created (additive only; script never drops indexes):
  - `users`: unique `email`; index `resetPasswordTokenHash`
  - `contractprocessingjobs` (new collection): unique `contractId`; `{state, availableAt, lockedUntil, createdAt}`
  - `contracts`: `{ownerId, createdAt -1}`, `{ownerId, status}`
  - `obligations`: `{ownerId, status}`, `{ownerId, deadline}`, `{contractId, status}`
  - `reminders`: `{status, reminderDate}`, `{ownerId, reminderDate}`, **partial unique** `{obligationId, reminderDate}` where `status='scheduled'`
- **Pre-flight data risk (BLOCKED — needs read-only prod inspection by maintainer):** unique-index builds fail if duplicates exist. Email uniqueness should already hold (old deployment had the unique index), but the new **partial-unique reminder index can fail** if duplicate `scheduled` reminders exist for the same obligation+timestamp. Check for duplicates in Atlas before running `db:indexes`; resolve deliberately (documented dedupe), do not drop the index to force it through.
- New collections `contractprocessingjobs` and GridFS `contractFiles.files/.chunks` are created automatically on first use; no action needed.

## 7. GridFS and background worker requirements

| # | Requirement | Class |
|---|---|---|
| G1 | Set **`DOCUMENT_STORAGE=gridfs`** on Render (default `filesystem` loses documents on redeploy/restart and breaks with >1 instance). Startup in gridfs mode skips the upload-directory requirement. | FAIL if unset (dashboard BLOCKED) |
| G2 | **Existing-document compatibility (code-verified):** reads dispatch on the stored reference — `gridfs:<ownerId>:<fileId>` → GridFS (owner segment + `metadata.ownerId` must match), otherwise treated as a filesystem path (traversal-checked). Switching the setting affects only new uploads; old filesystem documents remain readable **iff the files still exist on disk**. PASS (code) | PASS |
| G3 | Pre-existing filesystem documents on a Render service without a persistent disk are at risk of already being gone (ephemeral FS). Spot-check on the old deployment before/at update: open an older contract, check logs for `FILE_NOT_FOUND`. This audit did not access production. | BLOCKED (manual check) |
| G4 | Processing worker starts in-process after DB connect (`server.ts`), polls MongoDB every ~1s, claims jobs atomically with lock tokens + 5-min leases + heartbeat; expired leases are reclaimed after crashes/restarts (verified locally). Multiple instances may run the worker safely. | PASS (code, locally verified) |
| G5 | Scheduler (reminder dispatch + overdue sweep cron) starts in the same process when `SCHEDULER_ENABLED` is true (the default). Duplicate-instance risk: R8 / Section 5. Keep exactly one instance, or split later (follow-up code change, out of scope here). | FAIL if instances > 1 |
| G6 | Shutdown: SIGTERM/SIGINT → stop scheduler, close HTTP (drain), stop worker, disconnect DB, 15s force-exit. Compatible with Render deploys. | PASS (code) |
| G7 | `db:indexes` must have created the `contractprocessingjobs` queue index for efficient polling (Section 6). | BLOCKED (manual step) |

## 8. Risks to existing users and stored documents

1. **Forced browser logout (expected, communicate in advance).** The old frontend stored a bearer token in `localStorage`; the new frontend ignores it and uses HttpOnly cookies. Every browser user must log in once after the update. Passwords are unchanged. If `JWT_SECRET` is also rotated, API/bearer clients are logged out too — therefore preserve the existing `JWT_SECRET` value.
2. **Silent auth failure if SameSite/CORS are wrong.** Cross-site frontend↔backend with `AUTH_COOKIE_SAME_SITE=lax` (the current default) → browsers withhold cookies on API calls → users bounce to `/login`. This looks like an outage. Mitigation is in Section 5 (`none` + exact HTTPS `CORS_ORIGIN`), verified locally.
3. **Stored-document loss (pre-existing risk, not introduced by the update).** Filesystem-stored PDFs on ephemeral Render disk disappear on redeploy/restart and may already be missing (G3). GridFS documents created after the update are durable in Atlas. Note the asymmetry for rollback (Section 10).
4. **Index build failure.** The partial-unique reminder index (Section 6) can fail on duplicate scheduled reminders and abort `db:indexes`; backend still runs without it (slower polling/queries), but it must be resolved and re-run.
5. **Email startup/send failures.** `EMAIL_ENABLED` defaults to `true`; placeholder Resend key/sender pass startup validation but fail sends; a *missing* key/sender fails production startup entirely. Decide explicitly: real Resend values, or `EMAIL_ENABLED=false`.
6. **AI silently absent.** Backend boots without an AI key (warning only) but every analysis fails `AI_NOT_CONFIGURED`. Contracts would pile up as `failed` until the correct provider key is set in Render.
7. **Scheduler duplication / missed runs.** >1 instance duplicates cron dispatch; a sleeping (free-tier) instance delays both cron and the processing worker. Confirm plan + instance count (R5/R8).
8. **Preview-domain confusion.** Vercel preview origins are not in `CORS_ORIGIN` by default → authenticated flows fail on previews. Acceptable if previews are not used for auth testing; do not “fix” by wildcarding production CORS (startup rejects it anyway).
9. **Connection saturation.** 10 pooled connections per instance against Atlas tier limits if instances grow. Low risk at 1 instance.

## 9. Exact deployment sequence

Perform in order; steps marked 👤 need dashboard/manual access. Do not skip the backup.

0. **👤 Pre-flight (dashboards, read-only):** record current Vercel project settings (root dir, build/output, Node version, production domain, env var *names*), Render service settings (root dir, build/start commands, Node version, plan, instance count, persistent disk, health-check path, env var *names*), Atlas cluster (tier, db name, network access, DB user). Export/screenshot settings for rollback reference. Compare `JWT_SECRET` by fingerprint only.
1. **👤 Backup:** take an Atlas snapshot/cloud backup (and/or `mongodump` of `users`, `contracts`, `obligations`, `reminders`) before changing anything.
2. **👤 Atlas data pre-check (read-only):** check for duplicate `scheduled` reminders per (`obligationId`, `reminderDate`) and duplicate user emails (the latter should be impossible under the existing unique index). Resolve duplicates deliberately if found.
3. **Run additive indexes:** build the backend and execute `npm run db:indexes` against Atlas from a one-off job with credentials supplied via the job's env (Render one-off/shell or a maintainer machine). Confirm all five models report success and list indexes in Atlas. Safe to run before new code serves traffic (additive; old code ignores new indexes/collection).
4. **👤 Render backend env:** set/verify every variable in Section 5. Non-negotiables: `NODE_ENV=production`, existing `MONGODB_URI` (same DB), **unchanged `JWT_SECRET`**, `CORS_ORIGIN`/`FRONTEND_URL` = exact Vercel production origin(s) (https), `AUTH_COOKIE_SAME_SITE=none` if cross-site else `lax`, `DOCUMENT_STORAGE=gridfs`, `EMAIL_ENABLED` + real Resend values *or* explicit `false`, `AI_PROVIDER` + matching key, `SCHEDULER_ENABLED=true`, instance count 1, Node ≥22.13, root `backend`, build `npm ci && npm run build`, start `npm start`, health check `/api/health`.
5. **👤 Deploy backend first** (Render deploy of the new commit). Watch logs for `server.started`, `scheduler.started`, processing-worker start, and absence of `ai.not_configured` (unless intentionally keyless). Verify `GET /api/health` and `/api/health/ready` return `database: connected`.
6. **Backend smoke tests (curl/browser, test account you create):** register/login (check `__Host-` `Secure` cookies via the real HTTPS origin), `GET /api/auth/me`, upload a small PDF (expect GridFS file + job completion or clean `failed` with `AI_NOT_CONFIGURED` only if keyless), confirm another account gets 404 for the contract, logout clears cookies. Password-reset email test if email enabled.
7. **👤 Vercel frontend env:** set Production `VITE_API_BASE_URL=https://<render-host>/api` **before** deploying (build-time variable). Confirm root `frontend`, build `npm run build`, output `dist`, current Node version.
8. **👤 Deploy frontend.** Verify: `curl -I https://<domain>/` (CSP `frame-ancestors` header, HSTS, nosniff, XFO present), served `index.html` meta CSP contains the Render origin in `connect-src`, real-browser login/upload/obligation-review/logout flow, signed-out protected-route redirect. Existing users will need to log in once (Section 8.1) — expected.
9. **Monitor** Render logs + Atlas connections/metrics for 30–60 minutes; confirm reminder cron logs (`scheduler.started`, dispatch logs) and worker processing on a fresh upload.

## 10. Rollback strategy

- **Triggers:** backend fails to boot (env/index errors in logs), login/CSRF/CORS failures in real browsers, processing failures beyond missing-AI-key, or elevated 5xx. Prefer rolling forward a fix over a long rollback (see data constraint).
- **Frontend rollback:** Vercel “Promote previous deployment” (instant, no rebuild). Caveat: `VITE_API_BASE_URL` is baked at build time — if the backend host changed as part of this update, the previous frontend build points at the old host; either keep the same Render service/host so both builds work, or rebuild.
- **Backend rollback:** Render “Rollback to previous deploy” (or redeploy the previous commit with its previous env). Restore the exact previous env values if any were changed (especially `CORS_ORIGIN`, `FRONTEND_URL`, `JWT_SECRET` — keeping `JWT_SECRET` unchanged throughout means sessions survive a rollback).
- **Database:** no destructive rollback needed. New indexes and the `contractprocessingjobs`/`contractFiles` collections are additive; the old code ignores them. Do **not** drop indexes/collections during rollback.
- **Data constraint (important):** documents uploaded while the new version runs are stored in **GridFS**, which the old filesystem-only code cannot read. After a rollback those contracts’ files are inaccessible until rolling forward again. Keep any rollback window short, announce it, and prefer roll-forward. Conversely, pre-update filesystem documents remain readable by the new code (reference-based dispatch) as long as the files still exist on disk.
- **In-flight work:** stop the new backend (SIGTERM drains within 15s) before the old version serves traffic, so the old in-process processing path cannot double-process contracts the new durable worker has already claimed/completed.
- **Re-attempt:** fix the cause (usually env: SameSite, CORS, AI key, email values, or a failed unique index from Section 6), re-run Section 9 from step 3.

## 11. Blockers requiring manual dashboard access

Nothing in this section was verified live; each item needs a human with dashboard access. No CLI (`vercel`/`render`/`mongosh`) is installed/authenticated in this environment, and per the audit rules no production connection was attempted.

1. **Vercel project settings:** root directory, build/output commands, Node version, production + preview domains, and whether Production env contains `VITE_API_BASE_URL` (and that it survived — it must be set before the build that replaces the site).
2. **Render service settings:** root directory, build/start commands, Node runtime version (≥22.13), plan/tier incl. sleep behavior, instance count, persistent-disk presence/`UPLOAD_DIR`, health-check path.
3. **Render env values (👤 compare by fingerprint where secret):** `MONGODB_URI` targets the intended existing Atlas DB; `JWT_SECRET` is ≥32 chars and **identical to the current production value**; `CORS_ORIGIN`/`FRONTEND_URL` equal the real Vercel origin(s); `AUTH_COOKIE_SAME_SITE` matches the site topology (cross-site ⇒ `none`); `DOCUMENT_STORAGE=gridfs`; `EMAIL_ENABLED` decision with real Resend key + verified sender or explicit `false`; `AI_PROVIDER` + matching key present; `SCHEDULER_ENABLED=true` with exactly 1 instance.
4. **Custom domains:** whether frontend and backend share a registrable domain (decides `lax` vs `none` definitively).
5. **Atlas:** cluster tier/storage headroom, network-access entries covering Render egress, DB user privileges, current backup state; read-only duplicate checks (Section 6) and execution of `db:indexes` (Section 9 step 3); confirmation that old filesystem documents still exist on the old service (G3 spot-check via old deployment logs/API).
6. **Resend/AI provider consoles:** sender-domain verification (Resend) and API-key validity/quota (AI provider) — presence of a key in a dashboard does not prove it works; both need a live smoke test post-deploy (Section 9 steps 6–8).
7. **Repository deployment manifest (follow-up, not this audit):** consider adding a `render.yaml` (and pinning Node via `.nvmrc`/`engines` enforcement) so the next audit can verify Render config from the repo instead of dashboards.

---

*Evidence base: repository files inspected read-only (`frontend/vercel.json`, `frontend/vite.config.ts`, both `package.json` files, `backend/.env.example`, `backend/src/config/env.ts` + `database.ts`, `backend/src/server.ts`, `backend/src/jobs/*`, `backend/src/models/*`, `backend/src/scripts/createIndexes.ts`, `backend/src/services/document.service.ts`), presence-only classification of the local developer `.env` (values never printed), absence checks for deployment manifests/CLIs, and the prior local verification results in `docs/PRODUCTION-READINESS-REPORT.md`. No production system was contacted.*

# ClauseGuard Production Cleanup Plan

## Initial state

- Repository: `D:\ClauseGuard-Public`
- Branch: `main`
- HEAD: `176a663d9193d8ad05e5f7243bddc3077c45f947`
- Remote-tracking status: `main` tracks `origin/main` at the same HEAD.
- The working tree is dirty with modified production, test, and frontend files plus
  untracked test infrastructure and redesigned UI files.
- No reset, discard, stash, or unrelated deletion is authorized.

## File classification

### 1. Production application code

- Backend authentication, authorization, configuration, database, document,
  contract, processing, PDF, reminder, obligation, user, and notification code.
- Frontend application pages, routes, stores, API clients, hooks, layout,
  dashboard, contracts, obligations, reminders, settings, and shared components.

### 2. Required frontend dependencies

- `frontend/src/components/ui/Table.tsx`
- Existing `cn` utility, Tailwind/Vite configuration, package lock, and UI
  packages required by the redesigned contracts list.

### 3. Required backend dependencies

- PDF.js and native ESM loading support.
- MongoDB/Mongoose, authentication, PDF, AI provider, reminder, and test-safe
  configuration code.

### 4. Test infrastructure

- `backend/tests/runSafeJest.ts`
- `backend/tests/helpers/testDatabaseSafety.ts`
- `backend/tests/helpers/testNetworkGuard.ts`
- `backend/tests/helpers/testUploadDirectory.ts`
- `backend/tests/helpers/verifyTestRun.cjs`
- Jest unit/integration configurations.
- Playwright configuration and responsive test infrastructure.

### 5. Test cases

- Backend unit and integration test suites.
- Frontend Playwright tests and generated Playwright artifacts.

### 6. Temporary lifecycle diagnostics

- `backend/src/services/processing.testHooks.ts` is a test-hook design that
  currently mixes integration observation with lifecycle tracing.
- `backend/tests/helpers/lifecycleTrace.cjs`
- `backend/tests/helpers/lifecycleTestEnvironment.cjs`
- Lifecycle environment globals and `CLAUDEGUARD_PDF_LIFECYCLE_TRACE`.

These remain test-only until a final review. The first implementation step
removes production imports of them and retains them only in Jest/test code.

### 7. Documentation and audit reports

- `README.md`, backend/frontend READMEs, `.env.example`, and
  `CLAUDEGUARD_AUDIT_REPORT.md`.

### 8. Unrelated or uncertain changes

- None will be classified as disposable without file-specific evidence.
- `.agents/` and generated Playwright output will not be modified unless they
  are directly required for cleanup or validation.

## Implementation plan

1. Remove lifecycle and observer imports from `pdf.service.ts` and
   `processing.service.ts`.
2. Preserve native PDF.js ESM loading and add a shared in-flight import promise
   so concurrent first loads do not race.
3. Preserve PDF callbacks for original parser errors and warnings, cleanup
   behavior, and original parsing exceptions.
4. Move observer/lifecycle test support out of `src/` and update test imports.
5. Preserve the unconfirmed-obligation and reminder eligibility rules.
6. Preserve the frontend redesign and verify `Table.tsx` in the build.
7. Run only non-destructive typecheck, lint, build, and unit-safe validations.
8. Do not run integration tests unless the approved port 27018 test database is
   supplied and explicitly available.
9. Re-read the exact git diff/status and report deployment blockers.

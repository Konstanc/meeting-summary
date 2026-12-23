# Implementation notes, doubts, and items for your attention

This file records the items that could not be fully verified in this environment, choices worth a second look, and remaining manual verification steps. Nothing here is a known failure of the automated suite.

## 1. Deployment items not executed (no Vercel credentials / hosted database)

The code, scripts, and deployment runbook are implemented, but the following plan items require real external credentials and were intentionally left unchecked in `docs/implementation-plan.md`:

- **S0.5 / S1.3 deployment verification:** `vercel.json` is configured with the single catch-all function `api/index.ts`, `buildCommand: "npm run build:vercel"`, `outputDirectory: "frontend/dist"`, `maxDuration: 60`, `includeFiles: "backend/drizzle/**"`, `/api/*` rewrite and SPA fallback. A live Vercel preview deployment was **not** run here, so runtime bundling of `backend/src` TypeScript, the workspace `@meeting-summary/shared` package, NestJS decorators, and the `backend/drizzle/**` migration files from the Vercel function bundle still needs to be confirmed with a real preview deployment. Follow README section 6 and verify `/api/health`, deep-link reloads, cookies, and that the first request logs `migration_complete`.
- **S6.5 fresh-clone dry run + Vercel preview/production + acceptance item 22:** Local install, Docker Compose Postgres, automatic migrations, dev servers, browser smoke flow, typecheck, builds, and tests were verified locally, but a clean-machine clone/deploy from only the README and deployment-only acceptance checks were not executed. README section 6.9 states this honestly.
- Core implementation files are committed in the repository history; follow-up changes include the upload-hint removal, documentation updates, and the Russian example transcript corpus under `examples/`.

## 2. Real AI provider calls not executed

- No real OpenCode API calls were made; tests use injected fake SDK clients and the queue-driven stub adapter. The app uses only OpenCode's OpenAI-compatible Chat Completions API (because the author cannot use the other OpenAI/Anthropic/DeepSeek subscriptions) with the official `openai` SDK pointed at `OPENCODE_BASE_URL` (Go endpoint `https://opencode.ai/inference/go/openai/v1` by default), explicit `maxRetries: 0`, abort/timeout handling, `User-Agent: meeting-summary/1.0` plus per-call `x-opencode-session` headers, response extraction, and sanitized error mapping, verified by unit tests with fake clients and the generic stub adapter.
- **Request-option assumption (documented in README section 7.13):** the OpenCode adapter sends standard OpenAI-compatible chat options — `model: OPENCODE_MODEL`, `temperature: 0.1`, `max_tokens: 4096`, `response_format: { type: "json_object" }`. Operators must set `OPENCODE_MODEL` to a model available to their OpenCode key/plan and compatible with these options (the default `deepseek-v4.1-flash` and Go base URL are placeholders matching the author's Go subscription; override `OPENCODE_MODEL`/`OPENCODE_BASE_URL` for another endpoint).

## 3. Manual accessibility / responsive checks

- A browser walkthrough against the real local dev servers in mock mode covered: unauthenticated `/` -> `/login` redirect, registration, workspace summarize of the base fixture, result rendering with owners and no deadlines, repeat request served from cache with no cached badge, UI language switch EN -> RU with `<html lang="ru">` update, Settings rendering, own-key add + masked last-4 display, and logout back to `/login` with logged-out language reset. No console errors other than the expected initial `/api/auth/me` 401 before login.
- Automated frontend tests verify labels, `aria-invalid`/`aria-describedby`, `role=alert`, `role=status`/`aria-live`, Retry behavior, loading/finally cleanup, textarea/result preservation, upload errors, quotas, fixed OpenCode provider status (no provider/model selectors), and both locale dictionaries.
- **Not fully performed:** a physical 360 px mobile viewport visual pass and a keyboard-only focus-order pass in a real browser. The available desktop browser tool did not expose viewport resizing or Lighthouse; plan item **S6.2** is therefore left unchecked with a note. Tailwind layout uses wrapping flex/grid, `px-4` page padding, `max-w` containers, and responsive `sm:`/`md:` breakpoints intended to fit 360 px, but a quick manual check is recommended.

## 4. Optional SHOULD items omitted

- **Playwright E2E and CI workflow (S6.4):** intentionally omitted as optional/non-blocking SHOULD items. The README documents this under section 11.7 and explains what a Playwright happy-path/redirect/error-retry flow would cover and how to add it later. All MUST-level unit, integration, and component tests are present and pass offline (except local Postgres for integration tests).

## 5. Test environment notes

- Backend integration/migration tests require the Docker Compose PostgreSQL service: `docker compose up -d`. The compose init script creates both `meeting_summary` and `meeting_summary_test` on first volume initialization. If you reuse an older `postgres_data` volume, create `meeting_summary_test` manually as documented in README section 5.1/5.7.
- Tests refuse to run against any `TEST_DATABASE_URL` whose database name does not end in `_test`; migration-runner tests create disposable `ms_mig_<random>_test` databases and drop them afterwards.
- The mock adapter is deterministic and heuristic (base example returns the expected Friday summary + Anya/Boris tasks; generic English/Russian transcripts return generic deterministic summaries with no tasks; Russian detected by Cyrillic script for mock output only). It is not a real summarizer and is banned when `NODE_ENV=production`.

## 5.1 Independent review follow-ups addressed

An independent spec review was run after implementation; all must-fix and should-fix findings were addressed and covered by tests:

- Root `npm run dev` now runs `predev` to build `shared` first, and root `npm run typecheck` builds `shared` before checking workspaces (clean `shared/dist` predev check verified).
- Sanitized ConfigError/MigrationError startup reasons are emitted by `main.ts`, `api/index.ts`, and the migration runner; `safeStartupFailureReason` unit-tested so variable names appear without secret values.
- Provider/model preference controls and their pending-PATCH regression were later removed by the single-provider amendment; Workspace and Settings read the fixed OpenCode status/model from `AuthContext`/`MeResponse`, and regression tests assert no provider/model selectors exist.
- Parser array-wrapper rejection now skips objects only inside parseable JSON array ranges, preserving prose-wrapped objects with unmatched `[` or prose quotes; tests added for both wrapper rejection and tolerant prose.
- Removed the undocumented `MIGRATIONS_FOLDER` env read from the migration runner (tests use the explicit option) and updated README.
- A 401 during a logged-in language switch no longer rolls back to the old profile language after the unauthorized handler resets to logged-out language; test added.
- Unexpected-500 stack logging now keeps only stack-frame lines (`at ...`), preventing multi-line error messages from leaking into logs.
- Cache unit tests now cover injectable-clock lookup, expiry boundary, TTL store math, and the conditional-delete SQL guard.
- AGENTS.md, README test attribution, plan evidence notes, and this file were updated to match the final state.

## 5.2 Follow-up review fixes

- Passwords are now SHA-256 pre-hashed before bcrypt so the full 8–72 character password is bound to the hash and bcrypt's 72-byte truncation cannot accept suffixes or shortened multibyte passwords; unit and integration regressions added.
- Frontend profile/key mutation responses merge only the fields they own and are ignored across session epochs; API client 401 notifications are epoch-guarded, and a new `express` dependency was declared explicitly in `backend/package.json`/lockfile.
- Language switch, OpenCode key, and transcript upload errors are linked via `aria-describedby` (and `aria-invalid` where applicable).
- The log-privacy integration test now spies before register/duplicate-register/key PUT+DELETE/login/summarize/logout and asserts passwords, API keys, session tokens, and transcript sentinels never appear.
- README password/bcrypt notes updated.

## 6. Choices worth reviewing

- **Vercel rewrite syntax:** `vercel.json` uses `/api/(.*)` -> `/api` per the plan; verify on the first real Vercel preview that Express receives the original `/api/...` URL for Nest routing, as expected by the plan's deployment model. If the platform strips the path, switch to a catch-all API route file or adjust the rewrite destination while keeping the single-function model.
- **Dev `.env` loading:** `backend/src/main.ts` loads `.env` from the repository root and backend directory using module-relative paths (no parent-of-repo lookup); real environment variables still win.
- **Parser tolerance:** balanced `{...}` scanning accepts plain/fenced/prose-wrapped JSON and rejects top-level array wrappers (`[...]`), per plan decision 3. A candidate object located inside an unclosed `[` bracket is skipped.
- **Error details shape:** `VALIDATION_ERROR` includes `details: { fields: [...] }`; quota and provider-key codes include the required `details` objects. The spec only mandates field names be present, not a specific key, so this shape is a documented choice.
- **Logout:** bodyless `POST /api/auth/logout` still requires `Content-Type: application/json` (returns 204 even without a session cookie); the frontend always sends it.
- **OpenCode adapter request options:** the adapter sends standard OpenAI-compatible chat options (`temperature: 0.1`, `max_tokens: 4096`, `response_format: { type: "json_object" }`) plus `User-Agent`/`x-opencode-session` headers; verify against the live OpenCode endpoint/model if you change `OPENCODE_MODEL`/`OPENCODE_BASE_URL`.
- **Provisional quota:** the default of 20 remains provisional; README flags recalibration after measuring real token costs and documents direct SQL for adjusting existing users (no admin UI, by design).

# Project instructions — Meeting Summary

This repository implements the Meeting Summary web app described in `spec/meeting-summary.spec.md`.

## Sources of truth

1. `spec/meeting-summary.spec.md` is binding. Read the relevant sections before changing behavior. Do not edit files under `spec/` unless the user/spec owner explicitly requests an amendment (as was done for the single fixed OpenCode provider).
2. `docs/implementation-plan.md` is the ordered delivery plan and records resolved implementation choices. Follow its slices in order.
3. If the spec and plan conflict, or you need to deviate from either, stop and report the conflict/decision instead of silently changing behavior.

Current repository state: implementation of plan slices S0–S6 is complete in the working tree (with tests, documentation, and `.env.example`), except deployment-only and manual verification items tracked by the open checkboxes/notes in `docs/implementation-plan.md` (S0.5, S1.3, S6.2, S6.5 — real Vercel preview/production deployment and the physical 360 px/keyboard-only visual pass) and documented in `docs/developer-guide.md` §6.9/§11.8; those plan checkboxes remain open. The AI provider was later reduced to a single fixed OpenCode OpenAI-compatible provider (no provider/model selection) because the author cannot use other provider subscriptions; `spec/`, this file, the plan, docs, and `.env.example` were updated to match. The quota readout and exhaustion guidance are hidden while the user has stored an own OpenCode key (`provider.keySource === "user"`), because own-key usage is unlimited and uncounted; `spec/`, this file, the plan, and docs were updated to match. Root `npm run dev` (via `predev`), `typecheck`, `test`, `build`, and `build:vercel` build `shared` before using it; workspace-focused dev/test commands require `npm run build -w shared` once after a fresh clone.

## OpenCode workflow

- Use `/implement-slice <slice-id>` (for example `/implement-slice S2`) to implement a plan slice end-to-end. With no argument it picks the first incomplete slice whose dependencies are done.
- Use `/verify-slice <slice-id>` or load the `verify-meeting-summary` skill before declaring a slice complete or committing.
- Load `summary-pipeline-guardrails` before changing summaries, provider adapters, prompt/parser, caching, quota, or provider-key resolution.
- Load `add-ai-provider` when adding or materially changing a provider adapter/registry integration.
- Use `/spec-review` (or the `spec-reviewer` subagent) for a read-only review of substantial changes. Address must-fix findings yourself.
- When a task is done, tick its checkbox in `docs/implementation-plan.md` only after code and tests pass; add a short evidence note for non-obvious checks. Leave unchecked work unchecked and report remaining items.

## Root commands

These names are the contract for scripts created in S0/S1. If a script name must change, update the plan and this file in the same change.

- `npm run dev` — backend + frontend dev servers (Postgres started separately with `docker compose up -d`).
- `npm run build` — build `shared`, type-check/build backend, build frontend (full local/CI verification).
- `npm run build:vercel` — build `shared`, build the frontend, then emit the Vercel Build Output API tree in `.vercel/output` (bundled ESM function, copied migrations, static SPA, routes) via `scripts/build-vercel-output.mjs`; this is the Vercel project build command.
- `npm run typecheck` — strict TypeScript check in all workspaces.
- `npm test` — all backend unit, backend integration, and frontend tests; must pass offline with mocked AI and no real provider keys.
- `npm run test:unit -w backend`
- `npm run test:integration -w backend`
- `npm run test -w frontend`
- `npm run db:generate -w backend -- --name <migration-name>` — generate Drizzle SQL migrations.

Integration tests require the dedicated test PostgreSQL database from `docker-compose.yml` (`TEST_DATABASE_URL`, name must end in `_test`). Never point integration tests at a dev/prod database. Run the relevant package tests and `npm run typecheck` after changes; run `npm run build` for cross-package or deployment changes, and `npm run build:vercel` when Vercel build inputs/config change.

## Architecture guardrails

- npm workspaces: `shared`, `backend`, `frontend`; single Vercel project from repo root (`api/index.ts` + `frontend/dist`).
- `shared/` holds API types, error codes, and constants only — no Node/React/Nest/Drizzle/DOM imports. Build it before backend/frontend dev, tests, and builds.
- Backend: NestJS + Express under `/api`, PostgreSQL via Drizzle + `pg`, DB sessions, provider adapters separated from summary business logic.
- Do not add a validation library or DTO layer for our own API. Use shared TypeScript types plus minimal manual runtime guards for auth, empty/over-limit text, output-language allowlist, body size, profile enums, and credentials. Zod is for AI provider output only (optional inside provider HTTP glue).
- The only AI provider is OpenCode via its OpenAI-compatible Chat Completions API (Go endpoint by default). The provider id (`opencode`), model (`OPENCODE_MODEL`), and base URL (`OPENCODE_BASE_URL`) are fixed server-side; users cannot select a provider or model.
- Frontend: React + TypeScript + Vite + Tailwind SPA, `react-i18next` with local `en`/`ru` resources, relative `/api` calls only. No API base URL, no CORS, no `Origin` check.
- State that matters (sessions, quota, cache, preferences) lives in PostgreSQL. Never rely on process memory for correctness; serverless instances are reused and concurrent.
- No transcript history, streaming, password reset/OAuth, teams, billing, dark mode, or other non-goals unless the user explicitly expands scope.

## Non-negotiable behavior

- **Auth:** at registration, usernames are trimmed/lowercased and must match `^\S{3,254}$` (email-shaped usernames allowed, no email flow), and passwords are 8–72 characters. The registration form requires a matching confirm-password field (client-side only; not part of the API payload). Login requires only non-empty username/password strings (username trimmed/lowercased) and does not apply the registration format/length rules; any non-match returns generic `INVALID_CREDENTIALS`. Passwords use bcrypt cost ≥ 10 and are never logged/returned. Sessions use an opaque random token in `ms_session` (`HttpOnly`, `Path=/`, `SameSite=Lax`, `Secure` in production, 30 days); only its SHA-256 hash is stored. Logout revokes server-side. Expired sessions are rejected and lazily deleted.
- **Mutations:** all `POST`/`PUT`/`PATCH`/`DELETE` under `/api` require `Content-Type: application/json`; otherwise `415 UNSUPPORTED_MEDIA_TYPE`. The frontend sends it even for bodyless calls. JSON body limit is 1 MB → clean `413 PAYLOAD_TOO_LARGE` envelope; never enable form parsing.
- **Errors:** every API error is `{ "error": { "code", "message", "details"? } }`. Use the shared codes and statuses in the plan. Frontend localizes by code; unknown codes use generic localized copy. Never expose provider bodies, keys, passwords, tokens, or transcript text.
- **Summary pipeline order:** validate (`text`, `outputLanguage` only; legacy provider/model fields ignored) → cache lookup → key resolution → quota reserve (server/synthetic key only) → exactly one OpenCode OpenAI-compatible provider call using fixed `opencode` + configured model → parse/validate/normalize → cache write → response. Cache hits require no key/quota/provider call and work at quota 0. Cache lookup precedes key resolution and quota reservation.
- **Quota:** only successful, non-cached generations using a server default key (including the mock synthetic server key) consume 1 unit. Own-key requests, cache hits, and all failures consume nothing. Reserve/refund must be atomic SQL (`UPDATE ... WHERE requests_used < request_limit`); parallel requests cannot exceed the limit. Own-key users are unlimited/uncounted; the header quota readout and quota-exhaustion guidance are hidden while `provider.keySource === "user"`.
- **Cache:** per-user, DB-persisted, key = SHA-256 of canonical `[userId, trimmed/LF-normalized transcript, outputLanguage, provider, model, PROMPT_VERSION]`. TTL from `CACHE_TTL_HOURS` (default 720 h); expired rows are lazily deleted only when expired. Store only validated successes. Writes are insert-or-ignore on `(userId, cacheKey)`; first write wins. Do not cache errors. Bump `PROMPT_VERSION` when the prompt changes.
- **AI calls:** at most one OpenCode call per summary request, always through the configured OpenAI-compatible endpoint. Explicitly disable SDK retries (`maxRetries: 0`), send the required `User-Agent` and `x-opencode-session` headers, and enforce `AI_TIMEOUT_MS`. No automatic retry and no repair prompt on error, timeout, rate limit, or invalid output. Manual UI Retry is a new normal request. Provider errors map to sanitized shared codes.
- **Prompt/parser:** one English system prompt with the spec's `auto`/`en`/`ru` output-language instruction, transcript data delimiters + injection guard, grounding rules (no invented tasks/owners/deadlines), and `detectedLanguage` reporting. Neutralize `</transcript` in input. Parse with the tolerant single-JSON-object extractor and Zod schema; trim strings; empty/missing owner/deadline → `null`; cap tasks at 50; normalize `detectedLanguage` (2–3 letters after primary-subtag split) with `und` fallback. No local language detection.
- **Provider keys:** OpenCode is the single fixed provider. `OPENCODE_API_KEY` is the optional server key; the user can store one own OpenCode API key via `PUT`/`DELETE /api/users/me/provider-key`. User keys are AES-256-GCM encrypted at rest with `ENCRYPTION_KEY` (base64 32 bytes), fresh IV/tag stored separately. Never return or log plaintext/ciphertext. `MeResponse.provider` exposes only `available`, `keySource`, `userKeyLast4`, and the read-only fixed `model`. Key resolution: user key (decrypt; failure is an error, no fallback) → server env key → mock synthetic server key → `PROVIDER_KEY_MISSING` with `{ provider: "opencode" }`. Format-only validation (non-empty trimmed, ≤ 512). `PUT`/`DELETE` return the full updated `MeResponse`. `AI_MOCK_MODE=true` fails startup in production and reports OpenCode available via a synthetic server key.
- **`MeResponse`:** single builder; there are no `preferredProvider`/`preferredModel`/`providers` fields. `provider.model` is always the configured `OPENCODE_MODEL`; provider id is always `opencode`. Summary requests contain only `{ text, outputLanguage }`; legacy provider/model body fields are ignored.
- **Migrations:** edit Drizzle schema, generate SQL with `drizzle-kit generate`, commit SQL + meta. Never hand-edit applied migrations. The startup runner uses `DIRECT_URL ?? DATABASE_URL`, a dedicated connection with a PostgreSQL advisory lock, and Drizzle's migrator; it runs on every local/serverless start and is idempotent. Migration failures abort init with a clear, secret-free log. `backend/drizzle/**` must be bundled for Vercel.

## Frontend guardrails

- Routes: `/login`, `/register`, `/` (protected), `/settings` (protected). Route guards redirect unauthenticated users to `/login` and authenticated users away from auth pages; return to the originally requested internal path after login. Do not redirect before the boot `/auth/me` call resolves.
- Logout clears local auth, resets the logged-out language state, and navigates to `/login` only after the logout API succeeds (`204`); on failure keep the authenticated user on the current page and show a localized alert with retry. Pending state resets in `finally`.
- UI language is `en` or `ru` and persisted on `users.ui_language`. Initial logged-out language: explicit pre-auth `localStorage` choice, else first supported primary subtag in `navigator.languages` (fallback `navigator.language`, then `en`). Only an explicit logged-out switch writes `localStorage`; profile language always wins after login/register/me. Update `<html lang>`; switch immediately; logged-in switches PATCH and revert with an alert on failure. Registration sends the page's current language.
- Every visible string exists in both dictionaries; do not hard-code UI copy. Keep both locale resources typed and complete. Result-panel content uses the result display language while panel chrome uses the UI language.
- Workspace: raw `text.length` counter against `maxInputChars`; ≥90% gets a non-color-only near-limit cue; over-limit disables submit and sends nothing; empty/whitespace shows a message and sends nothing. Send trimmed snapshot text but never trim/mutate the textarea. Preserve textarea and previous result across errors, retries, loading edits, and language switches; success keeps text too.
- Loading disables Summarize, shows an inline spinner in the button plus visually hidden `role="status"`/`aria-live="polite"` text (no separate visible label), and prevents double submit. Editing during loading is allowed; the in-flight request uses its snapshot.
- After a previous success, a new request marks the old result "Previous result" while loading and after failure; success replaces it and clears the marker. Errors render in `role="alert"` with localized copy and a Retry button only for retryable codes; Retry calls the normal submit handler using **current** form values. Quota exhaustion shows Settings guidance without blocking submit; cached hits still work.
- Result: separate Summary and Tasks sections. Result headings, empty-task message, task owner/deadline labels, and copied text use the result display language: explicit `outputLanguage` when `en`/`ru` (response `outputLanguage` is always `auto`/`en`/`ru`, so any non-`auto` value is an explicit override), else `detectedLanguage` when `en`/`ru`, else `en` (overriding the selected UI language); surrounding panel chrome (detected-language label, "Previous result" marker, copy control label/status) stays in the UI language. Summary is plain text with preserved line breaks. Tasks show owner only when non-null (`Owner — Title` or localized equivalent) and deadline only when non-null; never show placeholders like "Unknown owner". Empty tasks shows an explicit message in the result display language. An always-visible copy control copies the formatted result and announces success/failure via status. Show the previous marker and detected source language from metadata (localized when known, `und` → Unknown); do not show a "From cache" badge.
- File upload is client-side only: `.txt`/`.md` extension case-insensitive, ≤ 256 KB raw, reject NUL bytes/binary and invalid UTF-8, strip leading BOM, reject decoded text over the character limit without replacing existing text; on success replace textarea unconditionally and reset the file input. All errors localized.
- There are no provider or model selectors. The server always uses OpenCode with the configured `OPENCODE_MODEL`. Output language select is exactly Auto / English (en) / Russian (ru), defaults to Auto, shows override state/hints, and never auto-submits. Settings shows the single OpenCode key card with status and read-only model; Summarize is never blocked because OpenCode lacks a key (a cache hit may render, otherwise `PROVIDER_KEY_MISSING` is shown with Settings guidance).
- Accessibility is required: real labels, keyboard operation, visible focus, sufficient contrast, `aria-invalid`/`aria-describedby` for field errors, `aria-live`/status for loading, alerts for errors, accessible button names, and status conveyed by text as well as color. Responsive from 360 px. Light theme only.
- Security: React text nodes only; never use `dangerouslySetInnerHTML`. The API client uses `credentials: "include"`, relative `/api`, and JSON content type on mutations.

## Code and documentation conventions

- Strict TypeScript; avoid `any` across boundaries. Use shared types for API payloads and Drizzle-inferred types only inside backend persistence code.
- Keep business rules in services/hooks, not controllers, guards, or presentational components. Provider-specific code stays in adapters; adding a provider must not require changes to summary business logic.
- Comments/JSDoc for non-obvious logic: prompt construction and versioning, quota reservation/refund, cache key/expiry, encryption, key resolution, provider error mapping, and the Vercel bootstrap.
- Logging is structured and allowlisted: request id, route, outcome/error code, provider/model, latency, cache hit/miss, usage counts where useful. Never log bodies, headers/cookies, passwords, tokens, API keys, transcripts, prompts, or raw AI responses.
- No secrets committed; `.env*` except `.env.example` is ignored. Do not add unrelated dependencies or infrastructure (admin UI, message queues, etc.).
- Update `README.md` (short overview), `docs/developer-guide.md` (detailed guide), and `.env.example` when behavior, env variables, commands, or setup steps change. The developer guide must retain and fill every section required by DOC-2 in the spec, including local setup, the complete Vercel runbook, decisions, prompt design, limitations, next steps, and testing.
- Do not commit or push unless the user asks. Keep diffs focused; do not reformat unrelated files.

## Definition of done for a change

- The relevant spec MUST/SHOULD requirements are met, with non-goals untouched.
- Tests cover the behavior at the appropriate level (backend unit, backend integration with real Postgres + stub adapter, frontend component) and pass offline; typecheck/build pass.
- No new secrets/transcript content in logs, errors, or responses; new UI strings exist in both `en` and `ru`.
- Plan checkboxes/progress are updated with evidence, `AGENTS.md` command names remain accurate, and any unresolved risk or deviation is reported explicitly.

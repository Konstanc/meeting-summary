# Meeting Summary — Implementation Plan

Status: Implemented baseline (amended: single fixed OpenCode provider)
Revision note (2026-12-22): Provider and model selection was removed. The app uses only OpenCode's OpenAI-compatible API because the author cannot use the OpenAI/Anthropic/DeepSeek subscriptions required by the original three-provider plan; this plan now describes the single-provider implementation.
Specification: [`spec/meeting-summary.spec.md`](../spec/meeting-summary.spec.md)
Date: 2026-12-21

This plan turns the consolidated specification into an ordered, testable implementation. The specification is binding; this plan records implementation choices that the specification leaves open. If the two disagree, stop and report the conflict. Only the user/spec owner may amend `spec/` explicitly; if they do, update this plan to match.

## How to use this plan

1. Read `AGENTS.md`, then the relevant spec sections, then the slices below.
2. Implement slices in order. A slice starts only when its dependencies are complete.
3. Use the OpenCode commands `/implement-slice <slice-id>` and `/verify-slice <slice-id>` (or load the `summary-pipeline-guardrails` skill directly for summary-pipeline work).
4. Tick a task checkbox only when its code, tests, and verification are complete. Add a short evidence note (test file or command) next to anything non-obvious.
5. Do not expand scope into the spec's non-goals. Put newly discovered work in "Follow-ups" instead of silently implementing it.

---

## 1. Delivery strategy

Build the application as thin vertical slices on production-shaped foundations, in this order:

| Slice | Outcome | Why here |
|---|---|---|
| **S0** | Workspace scaffold, health endpoint, SPA + NestJS Vercel function skeleton, verified preview deployment | Serverless bundling of NestJS, a workspace package, and SPA rewrites is the highest-uncertainty infrastructure risk. Prove it before feature work. |
| **S1** | Config, Drizzle schema, automatic migration runner, shared contracts, error envelope, JSON-only mutation guard, logging, test harness | Every feature depends on these cross-cutting behaviors. |
| **S2** | Register/login/logout/me, session cookie, route guards, auth pages, i18n foundation | First end-to-end user flow; unblocks every protected feature. |
| **S3** | Profile updates, fixed OpenCode provider status, encrypted user key, `MeResponse`, Settings page, quota/language header controls | Establishes provider availability and key management before summarization. |
| **S4** | Prompt/parser/adapters, mock adapter, cache, quota, summary orchestration, `POST /api/summaries` | Core backend engine; testable without real AI keys. |
| **S5** | Workspace UI: input, upload, counter, output-language selector, results, errors, retry, previous result | Completes the user-facing product against the tested API. |
| **S6** | Security/a11y/responsive audit, docs (`README.md` + `docs/developer-guide.md`), Vercel runbook, optional Playwright E2E/CI, acceptance audit | Makes the app releasable and maintainable. |

**Working rules**

- Mock AI and injected stub adapters are used from S4 onward. No test or local setup requires real provider keys or network access.
- Real provider adapters are implemented in S4, but all automated assertions use fake SDK clients or stub adapters.
- Each slice leaves the repository buildable and its tests passing.
- Keep backend business rules in services, not controllers, guards, or React components.
- Prefer small files with one responsibility; do not create generic abstraction layers before the second real use.

---

## 2. Target architecture

### 2.1 Repository layout

```text
/
  AGENTS.md
  README.md
  README.ru.md
  docs/
    developer-guide.md
    implementation-plan.md
  spec/                              # binding spec, never edited during implementation
  shared/
    package.json
    tsconfig.json
    src/
      index.ts                       # re-exports only
      constants.ts                   # provider constants, output languages, UI languages
      errors.ts                      # error codes + envelope types
      api.ts                         # request/response/MeResponse/SummaryResponse types
  backend/
    package.json
    drizzle.config.ts
    drizzle/                         # generated SQL + meta journal (committed)
    src/
      main.ts                        # local process: create app, listen
      bootstrap.ts                   # create/configure Nest app shared by main.ts and api/index.ts
      app.module.ts
      common/
        config/                      # env parsing, validation, typed config token
        errors/                      # AppError, error codes mapping
        filters/                     # global exception filter -> JSON envelope
        logging/                     # request id, sanitized logging helpers
        guards/                      # JSON content-type guard, session guard
        decorators/                  # current user, etc.
      db/
        schema.ts
        db.module.ts                 # pg Pool + Drizzle instance, lifecycle
        migration-runner.ts          # advisory-lock migration startup check
      auth/
        auth.controller.ts
        auth.service.ts
        session.service.ts
        session.guard.ts
        password.ts
        cookies.ts
      users/
        users.controller.ts
        users.service.ts
        me-response.service.ts       # single MeResponse builder
      providers/
        registry.service.ts          # fixed provider/model/base URL, availability, adapter selection
        credentials.service.ts       # user key CRUD + last4
        key-resolver.service.ts      # user -> server -> synthetic mock -> missing
        crypto.service.ts            # AES-256-GCM encrypt/decrypt
        adapter.interface.ts
        provider.errors.ts
        adapters/
          opencode.adapter.ts
          mock.adapter.ts
      summaries/
        summaries.controller.ts
        summaries.service.ts
        prompt.ts                    # PROMPT_VERSION, system/user prompt builder
        parser.ts                    # JSON extraction, Zod validation, normalization
        language.ts                  # detectedLanguage normalization
        cache.service.ts             # key, lookup, lazy expiry, insert-or-ignore
        quota.service.ts             # atomic reserve/refund/usage
    test/
      unit/                          # or colocated *.spec.ts; integration in test/integration
      integration/
      helpers/                       # test DB, Nest app, stub adapter, fixtures
  frontend/
    package.json
    vite.config.ts
    src/
      main.tsx
      App.tsx
      routes.tsx
      api/                           # fetch client + endpoint wrappers
      auth/                          # AuthContext, guards
      i18n/                          # en/ru resources, initializer, typed keys
      pages/                         # Login, Register, Workspace, Settings
      components/                    # shared UI primitives and header
      features/workspace/            # form, input, upload, counters, result, hook
      features/settings/             # OpenCode key management
      lib/                           # browser language, file reading, language names, formatting
  api/
    index.ts                         # Vercel serverless handler; initializes Nest once per instance
  docker-compose.yml
  docker/init/01-test-database.sql   # creates the test database in local Postgres
  vercel.json
  package.json                       # npm workspaces: shared, backend, frontend
  tsconfig.base.json
  .gitignore
```

### 2.2 Package boundaries

- **`shared`** contains only browser/Node-neutral TypeScript types, constants, and error codes. No Nest, React, Drizzle, Node, or DOM imports. It is built with `tsc` to `dist/` and imported by backend and frontend as `@meeting-summary/shared`.
- **`backend`** owns all database, auth, provider, quota, cache, and prompt logic. Controllers translate HTTP to service calls. Guards handle authentication and request media type. A single global exception filter owns the error envelope.
- **`frontend`** owns only UI state and presentation. It never computes quota, cache, provider availability, or effective models; it uses fields from `MeResponse` and `SummaryResponse`.
- **`api/index.ts`** only bootstraps the backend app and adapts it to Vercel's `(req, res)` handler. It contains no feature logic.
- **`shared` must be built before backend/frontend dev, tests, and production build.** Root scripts enforce that order.

### 2.3 Request lifecycle

1. Request enters Express (local Nest process or Vercel function).
2. Request-id middleware assigns an id; security/redaction rules apply to all logs.
3. JSON-only mutation check rejects non-JSON `POST`/`PUT`/`PATCH`/`DELETE` with `415`. The JSON parser enforces the 1 MB body limit.
4. Nest routing selects a controller. The session guard runs for protected routes and attaches the authenticated user.
5. Controller calls the service. Services throw typed `AppError`s; the global exception filter serializes them into the error envelope.
6. For summaries, the service runs the fixed pipeline in §6.6: validate → cache → key → quota → one provider call → parse/validate → normalize → cache write → response.
7. The frontend API client normalizes success or error envelopes into typed values and localized UI state.

### 2.4 Bootstrap and Vercel model

- `backend/src/bootstrap.ts` exposes one function that creates the Nest application with the Express adapter and applies all app-level configuration (body parser settings, global filters/guards/interceptors, cookie handling). `main.ts` calls it and listens on `PORT`. `api/index.ts` calls the same function and never calls `listen`.
- `api/index.ts` stores a module-level `Promise` for the initialized app. Every invocation awaits the same promise, so the Nest app is initialized once per function instance. If initialization rejects (for example a database outage or failed migration), clear the promise so a later invocation can retry, and return a clean JSON `INTERNAL_ERROR` response rather than crashing the process.
- The database migration check runs during Nest application initialization, awaited before the first request is handled. It uses a dedicated PostgreSQL advisory lock and a direct connection (`DIRECT_URL ?? DATABASE_URL`). Details are in §4.4.
- The Vercel build command is `npm run build:vercel`, which builds the `shared` workspace package, builds the frontend SPA, then runs `scripts/build-vercel-output.mjs` to emit a Vercel Build Output API tree under `.vercel/output`: it compiles `api/index.ts` + `backend/src` with `tsconfig.vercel.json` (preserving decorator metadata), bundles one self-contained ESM function (`index.mjs`, `maxDuration` 60 s) with esbuild, copies `backend/drizzle` into the function, copies `frontend/dist` to `static/`, and writes version-3 routes (`/api/*` → `/api`, filesystem, SPA fallback to `/index.html`). This avoids Vercel's default native TS function build, whose runtime disables `require(esm)` while NestJS 12 is ESM-only. Local/CI `npm run build` still builds `shared`, type-checks/builds the backend, and builds the frontend.
- Local development uses the same bootstrap. Vite proxies `/api` to `http://localhost:3000`. There is no CORS configuration, no API-base environment variable, and no origin check.
- Disable Nest's default urlencoded parser; register only the JSON body parser with the 1 MB limit so form bodies are never parsed.

---

## 3. Cross-cutting contracts

### 3.1 Configuration

One typed config provider parses `process.env` at startup, validates it, and exposes typed values. Services never read `process.env` directly. Invalid values fail startup with a message naming the variable, never a secret value.

| Variable | Rules / default | Startup behavior |
|---|---|---|
| `DATABASE_URL` | Required PostgreSQL URL | Fail if missing/unparseable |
| `DIRECT_URL` | Optional; defaults to `DATABASE_URL` | Used only for migrations |
| `NODE_ENV` | String; production when exactly `production` | Controls cookie default and prod safeguards |
| `SESSION_COOKIE_SECURE` | Optional boolean (`true`/`false`); default `true` in production, otherwise `false` | Invalid boolean fails startup |
| `ENCRYPTION_KEY` | Base64 of exactly 32 bytes | Required valid in production. Outside production it may be absent; if present but invalid, fail startup. Absent in dev disables saving user keys with a clear `503 KEY_STORAGE_UNAVAILABLE`. |
| `OPENCODE_API_KEY` | Optional string; trim; empty means absent | Server OpenCode key; never logged |
| `OPENCODE_MODEL` | Default `deepseek-v4.1-flash` (placeholder example) | Fixed model sent to OpenCode; trimmed; non-empty or startup fails |
| `OPENCODE_BASE_URL` | Default `https://opencode.ai/inference/go/openai/v1` | Fixed OpenAI-compatible base URL; must be http(s) or startup fails |
| `DEFAULT_REQUEST_LIMIT` | Default `20`; integer ≥ 0 | Fail if not an integer in range |
| `MAX_INPUT_CHARS` | Default `20000`; integer > 0 | Fail if not a positive integer |
| `CACHE_TTL_HOURS` | Default `720`; positive number | Fail if not positive |
| `AI_TIMEOUT_MS` | Default `30000`; positive integer | Fail if not positive; the developer guide warns to keep it below function `maxDuration` with headroom |
| `AI_MOCK_MODE` | Default `false`; boolean | Fail if `true` and `NODE_ENV=production` |
| `PORT` | Default `3000`; integer 1–65535 | Local backend only |

Boolean parsing accepts only `true`/`false` (case-insensitive) and fails on everything else. Integer parsing accepts base-10 digit strings only (no partial parse).

The frontend has no required environment variables. Limits and quotas reach the UI through `MeResponse`; result metadata reaches it through `SummaryResponse.meta`.

### 3.2 Shared API types and constants

`shared/src/constants.ts` defines:

- `AI_PROVIDER = "opencode"` and `ProviderId = "opencode"` (single fixed provider).
- `OUTPUT_LANGUAGES = ["auto", "en", "ru"]` and `OutputLanguage`.
- `UI_LANGUAGES = ["en", "ru"]` and `UiLanguage`.
- Provider display names if needed by multiple packages (UI can localize them itself).

`shared/src/errors.ts` defines the error code union, `ApiErrorEnvelope`, and details types. `shared/src/api.ts` defines all endpoint request/response body types, including the binding `MeResponse`, `SummaryResponse`, `SummaryTask`, `SummaryMeta`, register/login payloads, and profile/provider-key payloads.

The server does not install a validation library or build DTO classes for its own requests. Runtime guards are hand-written at boundaries:

- Body must be a JSON object where an object is expected.
- Required strings, enums, and the output-language allowlist for auth, profile, provider key, and summaries.
- Input non-empty/raw length limit.
- State-changing media type.
- Body size limit.

Zod is used only for unpredictable AI output (and optionally provider HTTP payloads inside adapters).

### 3.3 Error envelope and codes

Every API error response has exactly this top-level shape:

```json
{ "error": { "code": "STRING_CODE", "message": "English fallback", "details": {} } }
```

`details` may be omitted or empty when there is nothing useful to add. The frontend maps known codes to localized copy; unknown codes use a generic localized error and never render raw provider text.

| Code | HTTP | When / required details |
|---|---:|---|
| `VALIDATION_ERROR` | 400 | Basic field validation; include offending field name(s) in `details` |
| `EMPTY_INPUT` | 400 | Transcript empty/whitespace-only |
| `INPUT_TOO_LONG` | 400 | Raw request text exceeds `MAX_INPUT_CHARS`; include `max` if helpful |
| `INVALID_OUTPUT_LANGUAGE` | 400 | Value not `auto`/`en`/`ru` |
| `UNSUPPORTED_MEDIA_TYPE` | 415 | Non-JSON mutation request |
| `PAYLOAD_TOO_LARGE` | 413 | JSON body over 1 MB, including malformed/truncated oversized bodies |
| `UNAUTHENTICATED` | 401 | Missing, invalid, expired, or revoked session |
| `INVALID_CREDENTIALS` | 401 | Login failed; same response whether username exists or not |
| `USERNAME_TAKEN` | 409 | Case-insensitive username conflict |
| `QUOTA_EXCEEDED` | 429 | No server-key quota left; `details: { limit, used, remaining: 0 }` |
| `AI_RATE_LIMITED` | 429 | Provider returned a rate-limit error |
| `PROVIDER_KEY_MISSING` | 503 | No user key, no server key, no mock synthetic key; `details: { provider }` |
| `AI_TIMEOUT` | 504 | Single provider call exceeded `AI_TIMEOUT_MS` |
| `AI_PROVIDER_ERROR` | 502 | Sanitized provider/network failure |
| `AI_INVALID_RESPONSE` | 502 | Single provider response could not be parsed/validated |
| `INTERNAL_ERROR` | 500 | Unexpected server failure; sanitized |
| `KEY_STORAGE_UNAVAILABLE` | 503 | Plan extension: dev server has no valid `ENCRYPTION_KEY`, so saving a user key is refused with a clear fix |
| `PROVIDER_KEY_UNREADABLE` | 500 | Plan extension: stored user key exists but decrypts/authenticates incorrectly; user should delete and re-add it. No silent fallback to server key. |
| `NOT_FOUND` | 404 | Plan extension: unknown `/api` route |

Client-only synthetic codes (never sent by the server): `NETWORK_ERROR` for fetch rejection and `UNKNOWN_ERROR` for non-envelope/unexpected responses. Both use localized generic retry guidance.

Required details:

- Quota exceeded: `{ limit, used, remaining: 0 }`.
- Provider key missing: `{ provider: "opencode" }`.
- Validation errors: the offending field name(s).
- Do not include API keys, passwords, tokens, transcript content, or raw provider error bodies in `message` or `details`.

### 3.4 Logging and privacy

- Add a request-id middleware (per request) and expose it only in logs/response headers if useful. Do not trust a client-supplied id as the sole id.
- Never log request bodies, cookies, authorization headers, passwords, session tokens, API keys, transcripts, prompts, or raw AI responses. Sanitized provider logs may include provider, model, HTTP status, provider request id, token counts, and latency.
- Summary logs include request id, user id (internal), provider, model, cache hit/miss, latency, outcome/error code; no transcript text.
- The global exception filter logs code, request id, route/method, and stack only for unexpected 500s, keeping only `at ...` stack-frame lines (arbitrary multi-line error messages are dropped). Nest's default body/error logging must not dump payloads.
- Startup failure logs (`server_start_failed`, `vercel_bootstrap_failed`) include `errorName` and, only for `ConfigError`/`MigrationError`, a sanitized `reason` (variable names without values or the fixed migration message); arbitrary error messages are never logged (`safeStartupFailureReason`).
- Full prompt/response debug logging is out of v1 scope; do not add it implicitly.

### 3.5 JSON-only mutations

- `POST`, `PUT`, `PATCH`, and `DELETE` under `/api` require `Content-Type: application/json` (parameters such as `charset=utf-8` are allowed). Missing or other media types, including form-urlencoded and `text/plain`, return `415 UNSUPPORTED_MEDIA_TYPE`.
- The frontend sends the header on every mutation, including bodyless logout and provider-key delete.
- No `Origin` check and no CORS. Cookies rely on `SameSite=Lax`, `HttpOnly`, `Path=/`, and `Secure` in production.
- Bodyless mutation requests with a JSON content type are valid. Endpoints that do not expect a body ignore any empty body.
- JSON body limit is 1 MB. Oversized bodies produce a clean `413 PAYLOAD_TOO_LARGE` envelope. Malformed JSON produces `400 VALIDATION_ERROR` rather than a framework error page.

---

## 4. Data and persistence

### 4.1 Drizzle schema

Create the four tables from spec §6 exactly in semantics; keep the spec's column names and constraints:

- `users`: UUID id; unique lowercase username; bcrypt hash; `ui_language` default `en`; `request_limit`; `requests_used` default 0; timestamps. (Migration `0001_single_opencode_provider` drops the removed `preferred_provider` / `preferred_model` columns.)
- `sessions`: UUID id; unique `token_hash` (SHA-256 hex); cascading user FK; `expires_at`; `created_at`; user index.
- `provider_credentials`: UUID id; cascading user FK; `provider`; base64 ciphertext/IV/auth tag; nullable `key_last4`; timestamps; unique `(user_id, provider)`.
- `summary_cache`: UUID id; cascading user FK; `cache_key`; `summary`; `tasks_json` jsonb; `provider`; `model`; `output_language`; `detected_language` default `und`; timestamps; unique `(user_id, cache_key)`; expiry index.

No transcript table, no plaintext user keys, and no separate usage/audit table are added in v1. `users.requests_used` is the only quota counter.

Use Drizzle's inferred row types only inside the backend; API boundaries use types from `shared`.

### 4.2 Connection and pooling

- Runtime queries use one `pg.Pool` built from `DATABASE_URL`, created once per backend process/function instance and reused. The application relies only on PostgreSQL for state, never on pool/process memory.
- Migrations use a separate direct connection/pool built from `DIRECT_URL ?? DATABASE_URL` as required for pooled providers such as Neon/pgbouncer.
- Pool errors are logged sanitized; pool size stays small for serverless use. Tests and services use a shared `Db` provider.

### 4.3 Quota SQL operations

Reserve atomically in one statement/transaction:

```sql
UPDATE users
SET requests_used = requests_used + 1, updated_at = now()
WHERE id = $1 AND requests_used < request_limit
RETURNING request_limit, requests_used;
```

- No row returned means quota exhausted: read current limit/used and throw `QUOTA_EXCEEDED` with `remaining: 0`. (A zero limit behaves the same.)
- Refund atomically after a failed reserved generation:

```sql
UPDATE users
SET requests_used = requests_used - 1, updated_at = now()
WHERE id = $1 AND requests_used > 0;
```

- Never use read-modify-write in application code. Parallel requests must not exceed `request_limit`.
- Usage reads clamp `remaining` to `max(limit - used, 0)`.

### 4.4 Migrations and startup runner

- Author schema changes in `backend/src/db/schema.ts`; generate SQL with `drizzle-kit generate` into `backend/drizzle/`. Commit generated SQL, metadata journal, and schema together. Never hand-edit an already-applied migration; create a follow-up migration instead.
- The startup runner:
  1. Opens a dedicated `pg.Client` using `DIRECT_URL ?? DATABASE_URL` and acquires a session-level PostgreSQL advisory lock with a fixed application key (`pg_advisory_lock(key)`).
  2. Runs Drizzle's migrator (`migrate(db, { migrationsFolder })`) against the direct URL.
  3. Releases the lock in `finally` and closes the dedicated client.
  4. Is idempotent when current, applies all pending migrations in order, and aborts application initialization with a clear, secret-free error if migration fails.
- Run this during application initialization before the server listens or the Vercel handler serves a request, so every local start and serverless cold start is covered.
- Resolve the migrations folder robustly for both local runs and the Vercel bundle (for example `process.cwd()/backend/drizzle` with a module-relative fallback). `vercel.json` must include `backend/drizzle/**`; verify at runtime in a preview deployment.
- Document that the database role needs DDL privileges for the migration schema/tables and that schema changes can lengthen a cold start.

### 4.5 Cache operations

- Lookup by `(user_id, cache_key)`. If found and unexpired, return it.
- If found and expired, delete it using a conditional delete (`... AND expires_at <= now()`) so a concurrently inserted fresh row is never deleted, then treat as a miss.
- Store with `INSERT ... ON CONFLICT (user_id, cache_key) DO NOTHING`. The first committed entry wins; a conflict is not an error.
- Only successful, schema-validated generations are stored. Errors are never stored.
- Cache writes after a valid generation are best-effort: if the insert fails unexpectedly, log a sanitized error and still return the valid result with quota kept (the provider cost was already incurred). Normal conflicts are silent and expected.

---

## 5. Backend feature design

### 5.1 Authentication and sessions

- **Register** `POST /api/auth/register`:
  - Body guards: `username` string, trimmed, matches `^\S{3,254}$`; normalize to lowercase. `password` string with length 8–72 (characters; no complexity rules). Optional `uiLanguage` must be `en`/`ru`; when omitted store `en` (the frontend always sends its current detected/explicit choice).
  - SHA-256 pre-hash the full password, then hash with bcrypt at cost 10 (named constant; must stay ≥ 10) so bcrypt's 72-byte truncation cannot accept shortened or suffix-extended multibyte passwords. Store only the bcrypt hash.
  - In one transaction create the user with `request_limit = DEFAULT_REQUEST_LIMIT`, `requests_used = 0`, and a session.
  - Unique violation on username (case-insensitive because stored lowercase) → `USERNAME_TAKEN`; do not reveal details.
  - Set session cookie and return `201 MeResponse`.
- **Login** `POST /api/auth/login`:
  - Require non-empty string username/password; normalize username to lowercase and compare bcrypt hash. Any non-matching user/password combination → the same `INVALID_CREDENTIALS` (no username-existence hint). A valid login creates a new session row/cookie and returns `200 MeResponse`.
  - Do not apply registration regex as a distinct login error; a non-matching stored username is simply invalid credentials.
- **Session tokens and cookies**:
  - Token: at least 32 random bytes from a CSPRNG, URL-safe base64url. Store only SHA-256 hex in `sessions.token_hash`.
  - Cookie `ms_session`: `HttpOnly`, `Path=/`, `SameSite=Lax`, `Secure` per config, `maxAge` 30 days. `expires_at` is absolute (30 days), not sliding.
  - Session guard reads the cookie, hashes it, joins the user, rejects missing/expired/revoked sessions. Expired rows are deleted lazily when looked up. Missing/invalid session → `UNAUTHENTICATED` (401).
  - Logout clears the cookie with matching attributes. If a session cookie is present, delete its row; always return `204` even if already logged out/expired. Logout does not require a valid session.
- **`GET /api/auth/me`**: requires a session; returns `MeResponse` built from current DB/config state.
- Keep password/token material out of logs and error objects. Use `cookie`-style parsing helpers; no client-accessible token storage.

### 5.2 `MeResponse` and profile updates

`MeResponseService` is the only place that builds `MeResponse`; register, login, `/auth/me`, profile PATCH, and provider-key PUT/DELETE all call it. It returns:

- `id`, `username`, `uiLanguage`.
- `provider` (single fixed OpenCode status) with `available`, `keySource` (`"user" | "server" | null`), `userKeyLast4`, and read-only configured `model`.
- `usage` with `limit`, `used`, `remaining = max(limit - used, 0)`.
- `limits` with `maxInputChars` and `outputLanguages: ["auto", "en", "ru"]`.

Availability and fixed model:

- Provider is always `opencode`; model is always the server-configured `OPENCODE_MODEL`. Neither is user-selectable.
- Key source precedence for status: user credential exists → `"user"`; otherwise configured server key → `"server"`; otherwise mock mode → `"server"` (synthetic); otherwise `null`. `available = keySource !== null`. `userKeyLast4` comes only from the stored credential row.

`PATCH /api/users/me` accepts optional `{ uiLanguage }`:

- Invalid `uiLanguage` → `400 VALIDATION_ERROR` naming the field. Removed/unrelated fields are ignored.
- Return `200 MeResponse` built after the update.

### 5.3 Fixed OpenCode provider, keys, and encryption

- `ProviderRegistryService` exposes the fixed OpenCode provider id, configured model/base URL, server-key presence, adapter selection, and mock mode. Summary business logic never imports a provider SDK.
- `CryptoService` uses AES-256-GCM with a fresh random 12-byte IV per encryption, the configured 32-byte key, and the auth tag. Store base64 ciphertext, IV, and tag separately. Decryption failures throw an internal error without exposing key material or ciphertext.
- If `ENCRYPTION_KEY` is absent outside production, key saving returns `KEY_STORAGE_UNAVAILABLE`; deleting a key still works. In production a missing/invalid key fails startup.
- Provider-key endpoints:
  - `PUT /api/users/me/provider-key`: `apiKey` must be a string, trimmed, non-empty, length ≤ 512. Check only that encryption/saving is available (`KEY_STORAGE_UNAVAILABLE` if not); do **not** decrypt the existing credential on PUT. Encrypt the trimmed key, compute `keyLast4 = trimmed.length >= 8 ? trimmed.slice(-4) : null`, upsert the user's single credential row with provider `opencode` (so replacing an existing undecryptable key still works), and return full updated `MeResponse`.
  - `DELETE /api/users/me/provider-key`: delete the user's credential row if present; return full updated `MeResponse`.
  - Never return plaintext, ciphertext, IV, or tag. Never log the key. Format-only validation (no provider API call).
- Key resolution used by summaries is specified in §6.6 step 3; it is separate from the availability metadata but uses the same registry/credential data.

### 5.4 Health

`GET /api/health` is unauthenticated, does not require JSON, and returns `200 { "status": "ok" }` once the app has initialized (migrations complete). It performs no AI call.

### 5.5 OpenCode key error precedence

Validate body key fields, then storage availability. Errors follow the envelope and statuses in §3.3. No endpoint returns a partial key-status shape; PUT and DELETE always return `MeResponse`.

---

## 6. Summarization engine (backend)

### 6.1 Endpoint and input guards

`POST /api/summaries`, authenticated, body `{ text, outputLanguage }`:

1. `text` must be a string. Check `text.length` (UTF-16 code units) on the received raw string against `MAX_INPUT_CHARS`; over-limit → `INPUT_TOO_LONG`. Then require `text.trim().length > 0`; otherwise `EMPTY_INPUT`. Do not use trimmed length for the upper bound.
2. `outputLanguage` must be exactly `auto`, `en`, or `ru`; otherwise `INVALID_OUTPUT_LANGUAGE`.
3. The provider is fixed (`opencode`) and the model is the server-configured `OPENCODE_MODEL`; legacy `provider`/`model` body fields are ignored.

After validation, define `transcript = text.trim().replace(/\r\n?/g, "\n")` for both the prompt and cache key. The raw request string is never logged or stored.

### 6.2 Prompt builder (`prompt.ts`)

- `PROMPT_VERSION = "v1"` — any prompt change must bump this constant so cache keys change.
- Use the exact English system prompt from spec §7.2 with the appropriate `OUTPUT_LANGUAGE_INSTRUCTION` for `auto`, `en`, or `ru`. The instruction always requires the model to report the transcript's source language in `detectedLanguage`; only the writing language changes for explicit overrides.
- Build the user message as `<transcript>\n{neutralizedTranscript}\n</transcript>`. Before wrapping, replace every case-insensitive occurrence of `</transcript` in the transcript with `&lt;/transcript` so transcript content cannot close the data block. Document this in the prompt module comment and test it.
- The system prompt includes the injection guard, exact JSON shape, grounding rules for owners/deadlines, the rule never to infer a task deadline from another date (the release-date example), the 50-task limit, and proper-name preservation.
- No local language detection runs before or after the AI call.

### 6.3 Provider adapter layer

Uniform interface:

```ts
type GenerateSummaryInput = {
  systemPrompt: string;
  userPrompt: string;
  model: string;
  maxTokens: number;
  timeoutMs: number;
  apiKey: string;
};

interface SummaryProviderAdapter {
  generateSummary(input: GenerateSummaryInput): Promise<{ text: string; usage?: TokenUsage }>;
}
```

- Adapters own all provider-specific message formats, generation parameters, SDK calls, response text extraction, and error classification. `SummariesService`, prompt, parser, cache, and quota services are provider-agnostic.
- Generation settings: low temperature (0.1), output budget 4096 tokens, JSON mode via `response_format: { type: "json_object" }` on the OpenCode OpenAI-compatible Chat Completions endpoint. Request includes the configured model, `User-Agent: meeting-summary/1.0`, and a per-call `x-opencode-session` header.
- **Exactly one provider HTTP attempt:** every official SDK client is created with automatic retries disabled (`maxRetries: 0`) and a per-call timeout/abort signal derived from `timeoutMs`. Do not wrap the call in an application retry loop or a repair call.
- Text extraction reads chat completion `choices[0].message.content` and returns empty/missing content as empty text so parsing maps it to `AI_INVALID_RESPONSE`.
- Errors map inside adapters to typed provider errors: timeout/abort → `AI_TIMEOUT`; upstream rate limit (HTTP 429) → `AI_RATE_LIMITED`; auth, other HTTP, network, malformed SDK envelope → `AI_PROVIDER_ERROR`. Raw provider messages are sanitized and not returned to clients.
- OpenCode is accessed through the official `openai` SDK configured with `OPENCODE_BASE_URL`, `maxRetries: 0`, and custom headers (`OpenCodeAdapter`). Client construction is injectable/factory-based so unit tests use fake clients and never hit the network.
- In `AI_MOCK_MODE`, the registry returns the deterministic mock adapter instead of the OpenCode adapter. The mock adapter produces valid JSON derived deterministically from the prompt/transcript, includes `detectedLanguage`, and never performs network I/O. It is not a provider in UI or constants. Startup validation rejects mock mode in production.

### 6.4 Response parsing, validation, and normalization

`parser.ts` takes raw model text and returns `{ summary, tasks, detectedLanguage }` or throws an invalid-output error. It must never execute code or call another model.

1. **Extract a JSON object tolerantly:** accept plain JSON, JSON inside a Markdown code fence, and JSON surrounded by extra prose. Scan for balanced `{...}` candidates while respecting JSON strings/escapes, attempt `JSON.parse` on candidates from left to right, and use the first parsed plain object that passes the schema. If none does, the output is invalid.
2. **Validate shape with Zod** (unknown keys ignored/stripped):
   - Top-level: required `summary` string, required `tasks` array, optional `detectedLanguage` of any unknown type handled in step 4.
   - Task: required `title` string; `owner` and `deadline` may be missing/null/string; any other type is invalid. Missing owner/deadline become `null`.
3. **Normalize and re-check:**
   - Trim `summary`; whitespace-only is invalid.
   - For each task, trim `title`; whitespace-only is invalid. Trim owner/deadline; empty/whitespace becomes `null`. Wrong types are already rejected.
   - Missing/non-array `tasks`, null top-level, and wrong types are invalid output.
   - Cap accepted tasks to the first 50 after validation/normalization (defensive bound matching the prompt).
4. **Normalize `detectedLanguage`:** if it is a string, trim/lowercase and take the primary subtag before `-` or `_`; accept exactly 2–3 ASCII letters. Anything else (missing, number, empty, unsupported shape) becomes `und` without failing the request.

Malformed JSON, missing `tasks`, empty `summary`, or schema failures throw a parser error that the service maps to `AI_INVALID_RESPONSE`. Parser tests cover fenced JSON, prose-wrapped JSON, invalid JSON, missing tasks, wrong types, unknown extra keys, owner/deadline/empty normalization, 50-task cap, and language fallback.

### 6.5 Cache key and service

`CacheService` computes the key as SHA-256 hex over the UTF-8 bytes of:

```ts
JSON.stringify([userId, transcript, outputLanguage, provider, model, PROMPT_VERSION])
```

where `transcript` is the trimmed, `\n`-normalized text from §6.1. JSON array encoding makes field boundaries unambiguous. Changing any element, including the prompt version, misses. TTL is `now + CACHE_TTL_HOURS`; the service accepts an injectable clock for expiry tests. Stored rows include summary, tasks, provider, model, requested `outputLanguage`, and `detectedLanguage`; hits return the stored `detectedLanguage`.

### 6.6 Orchestration and quota state machine

`SummariesService.summarize(user, input)` executes in this exact order:

1. Run input guards (§6.1).
2. Compute key and look up cache. **Hit:** return stored summary/tasks with `meta.cached = true`, `meta.usedOwnKey = false`, fixed provider `opencode`/configured model/requested output language, stored `detectedLanguage`, and current usage snapshot. No key resolution, reservation, or provider call. This works even at quota 0 or with no usable provider key.
3. **Miss:** resolve key source:
   - A stored user credential for this provider → decrypt it. Decryption failure throws `PROVIDER_KEY_UNREADABLE`; do not fall back or reserve quota. Mark `usedOwnKey = true`.
   - Otherwise configured server key → `usedOwnKey = false`.
   - Otherwise mock mode → synthetic server key, `usedOwnKey = false`.
   - Otherwise throw `PROVIDER_KEY_MISSING` with `{ provider }`.
4. If `usedOwnKey` is false, atomically reserve one quota unit. If reservation fails, throw `QUOTA_EXCEEDED` with current limit/used and `remaining: 0`; make no provider call. Own-key requests reserve nothing.
5. Make exactly one provider call with the prompt, selected model, timeout, key, and max tokens. No automatic retry on any failure, including timeout, rate limit, invalid output, or parse failure.
6. On provider failure/timeout: if quota was reserved, refund it atomically; map the error; do not cache. If refund itself fails, log a sanitized critical error but preserve the original error.
7. Parse/validate/normalize. On invalid output: refund a reserved unit, do not cache, throw `AI_INVALID_RESPONSE`.
8. On valid output: attempt insert-or-ignore cache write (best-effort per §4.5) while keeping quota reserved. Read current usage snapshot.
9. Return `SummaryResponse` with `meta`: requested provider, model, `outputLanguage`; normalized `detectedLanguage`; `cached: false`; `usedOwnKey`; current `requestsRemaining = max(limit - used, 0)` and `requestLimit`.

Quota consumption matrix:

| Outcome | Server/synthetic key | User key |
|---|---|---|
| Cache hit | No change | No change |
| Valid new generation | Consumes 1 | No change (billed to user's key) |
| Provider error/timeout/rate limit | Refunded | No change |
| Invalid/malformed output | Refunded | No change |
| Validation/auth failure before reserve | No change | No change |
| Quota exhausted | 429, no call | Not applicable |

The response shape is exactly spec §4.5 FR-SUM-2 (plus no extra conflicting fields). `meta.usedOwnKey` is always `false` on cache hits.

### 6.7 Error mapping summary

- Validation and auth failures are thrown before side effects.
- Provider timeout → `AI_TIMEOUT`; provider rate limit → `AI_RATE_LIMITED`; other provider/network failures → `AI_PROVIDER_ERROR`; unparseable/schema-invalid output → `AI_INVALID_RESPONSE`.
- Never automatically retry or issue a repair prompt. A manual Retry is simply another authenticated request through the same endpoint, subject to cache/quota rules.
- Log outcome fields without prompt/transcript/provider bodies.

---

## 7. Frontend design

### 7.1 Libraries and shell

- React + TypeScript + Vite + Tailwind CSS; React Router for the four routes (`/login`, `/register`, `/`, `/settings`); `react-i18next` with local `en`/`ru` resources and typed keys (do not add a browser-language-detector plugin; detection is custom per §7.3). No global state library: Auth/Me context plus local workspace state is sufficient.
- `main.tsx` initializes i18n synchronously before first render, then renders the router. `AuthProvider` calls `GET /api/auth/me` on boot. While that request is unresolved, protected/guest guards render a localized full-page loading status rather than redirecting prematurely.
- Light theme: white/neutral surfaces, one accent color, clear type and spacing, visible focus rings, no dark mode or decorative gradients. Layout works from 360 px mobile upward.

### 7.2 Typed API client

- `api/client.ts` uses relative `/api` paths with `credentials: "include"`. GETs omit Content-Type; all mutations set `Content-Type: application/json` even with no body. Use the shared request/response types.
- Parse success JSON; treat 204 as no content. On non-2xx, parse the error envelope and throw an `ApiError` carrying `status`, `code`, `details`. Fetch rejection → synthetic `NETWORK_ERROR`; non-envelope error payload → `UNKNOWN_ERROR`.
- 401 `UNAUTHENTICATED` on protected calls notifies AuthContext to clear the user and redirect to `/login` preserving the current location. Login's `INVALID_CREDENTIALS` does not trigger that path.
- Each request captures the current auth session epoch; 401 notifications and profile/key/summary/quota responses from a previous epoch are ignored, so late responses cannot overwrite a newer session or logged-out state. Profile/key mutation responses merge only the fields they own (`uiLanguage` for language updates, `provider` for key changes); summary metadata and quota errors update only usage.
- Endpoint wrappers cover auth, profile, provider keys, and summaries; components do not call `fetch` directly.

### 7.3 i18n, browser detection, and stored language

- Dictionaries `en` and `ru` are flat/nested typed resources; every user-facing string—labels, helper text, validation, errors, loading, result headings, task labels, copy feedback, task empty state, quota, settings, auth, upload errors, language names in selects—exists in both. No hard-coded visible copy in components. A missing-key/type check fails the frontend build/tests. Result headings, task labels, empty-task message, and copied text select the dictionary using the result display language (FR-LANG-8), while panel chrome and copy-control feedback use the UI language.
- Initial logged-out language: read the explicit pre-auth choice from `localStorage` (try/catch; key e.g. `ms.preauth.uiLanguage`). Only an explicit language switch on a logged-out page writes it. If absent, inspect `navigator.languages` in order, falling back to `[navigator.language]` when empty; use the first entry whose primary subtag (`-`/`_`, case-insensitive) is `en` or `ru`; otherwise `en`. Browser detection alone never writes to `localStorage`.
- On app boot, after `GET /api/auth/me` succeeds, apply `MeResponse.uiLanguage` and replace the current i18n language; the profile always wins. Login and register responses also apply their returned profile language immediately. After a successful logout, clear the authenticated user and return to the logged-out initial language (explicit pre-auth choice if still present, else browser detection). Never let `localStorage` override a logged-in profile.
- Switching language while logged out: apply immediately, update `<html lang>`, write the explicit pre-auth choice. While logged in: apply immediately, update `<html lang>`, disable the switch while `PATCH /api/users/me { uiLanguage }` is pending, merge the returned `MeResponse`; on failure revert to the previous language and show a localized alert, except on 401 or after a session change, where the unauthorized handler's logged-out reset stands and stale responses are ignored. Update `<html lang>` on every language change and initial boot.
- Register submits the language currently selected on the page (explicit pre-auth choice overrides browser default) as `uiLanguage`.
- `displayLanguage(code, uiLanguage)`: `und` → localized "Unknown"; otherwise try `Intl.DisplayNames([uiLanguage], { type: "language" }).of(code)`; fall back to the code when unavailable/unknown.

### 7.4 Routing and auth pages

- Guards: unauthenticated `/` and `/settings` → `/login`, preserving the requested internal path in router state; authenticated `/login` and `/register` → `/`. After login or registration, navigate to the preserved internal path if it begins with `/` and not `//`, otherwise `/`. Unknown routes fall back to `/`.
- **Login page:** username, password, submit; inline/general localized error for invalid credentials; link to register; logged-out LanguageSwitcher. Disable submit while pending. Client validation checks only that username and password are present; registration username/password format and length rules are not applied on login, so submitted values reach the server and invalid credentials render the generic error.
- **Register page:** username, password, required confirm password, helper text stating 3–254 non-whitespace characters; link to login; LanguageSwitcher. Client validation: trimmed username regex, password 8–72, confirm required and matches. Server errors (including `USERNAME_TAKEN`) render inline/localized. Send `username`, `password`, current `uiLanguage`; on success AuthContext takes `MeResponse` and navigates.
- Auth forms use real `<label>`s, `aria-invalid`, `aria-describedby` for field errors, `role="alert"` for general errors, and visible focus states.

### 7.5 Workspace state machine

A `useSummarizer` hook (or equivalent reducer) owns:

- Form draft: raw textarea text and output language (default `auto`). There is no provider or model control.
- `result: SummaryResponse | null`, `resultIsPrevious: boolean`, `loading: boolean`, `error: ApiError | null`.
- Usage is synchronized to the auth context's `MeResponse` whenever a response/meta or quota-exceeded error provides updated limit/remaining; current text and results are never cleared by errors or language changes.

Submit behavior (`submitCurrentForm`, shared by Summarize and Retry):

1. Client guards: if loading or text is whitespace-only or raw text exceeds `limits.maxInputChars`, show/prevent appropriately and send no request. Client and server limits come from `MeResponse.limits.maxInputChars`.
2. Capture an immutable snapshot `{ text: draft.trim(), outputLanguage }`; the request uses the snapshot even if the user edits while loading. Trimming for the request never edits the textarea.
3. If a previous result exists, mark it `resultIsPrevious = true` and keep it visible. Set `loading = true`, clear the prior error. Do not block editing, output-language changes after submission, or textarea input.
4. On success: replace `result`, clear the previous marker and error, update usage from `meta`, set loading false in `finally`. Keep the textarea text.
5. On error: store the normalized error, keep any existing result marked previous, keep textarea text and form values, set loading false in `finally`. For `QUOTA_EXCEEDED`, apply `details` so usage shows 0 remaining. For `UNAUTHENTICATED`, hand off to AuthContext.
6. Retry is rendered only for retryable UI error codes and calls `submitCurrentForm` with the **current** form values, not a cached snapshot. Error classification: retryable → `AI_TIMEOUT`, `AI_PROVIDER_ERROR`, `AI_INVALID_RESPONSE`, `AI_RATE_LIMITED`, `PROVIDER_KEY_MISSING`, `PROVIDER_KEY_UNREADABLE`, `INTERNAL_ERROR`, `NETWORK_ERROR`, `UNKNOWN_ERROR`; guidance without Retry → `QUOTA_EXCEEDED` (Settings link; submit stays enabled); edit-required → client/server validation/input codes and `PAYLOAD_TOO_LARGE`; auth → redirect. Summarize remains available whenever not loading and client input is valid, regardless of prior errors or quota 0.

A request in progress shows a spinner in the disabled Summarize button (with no visible "Summarizing…" label next to it) and a visually hidden `role="status"` / `aria-live="polite"` "Summarizing…" status for assistive technology. The disabled/loading guard prevents double submission. Results from an earlier request stay visible while a new request loads and after it fails, marked with a subtle localized "Previous result" text marker; a success clears the marker and replaces the content.

### 7.6 Input card and upload

- **Textarea:** labelled multiline control with an optional short helper placeholder (never auto-filled). Controlled raw string. Counter text `used / max characters` uses `text.length` and `Intl.NumberFormat(uiLanguage)`, updates every change, and includes an accessible status. At ≥ 90% of max, highlight **and** show a textual "near limit" indicator (not color alone). Over max: show excess count and localized limit message, mark invalid via `aria-invalid`/`aria-describedby`, disable Summarize, send no request. Empty/whitespace-only: inline localized required message and no request.
- **File upload:** visible keyboard-accessible upload button/label backed by `<input type="file" accept=".txt,.md,text/plain,text/markdown">`. On selection:
  1. Check filename extension case-insensitively ends with `.txt` or `.md`; otherwise localized error, preserve text.
  2. Check `File.size <= 256 * 1024` bytes; otherwise localized error, preserve text.
  3. Read bytes; reject if any byte is NUL (binary). Decode UTF-8 with fatal decoding; reject invalid UTF-8. Strip a leading U+FEFF BOM if present.
  4. If decoded string `.length > maxInputChars`, show localized too-long upload error and preserve existing text.
  5. On success replace the textarea content unconditionally, update counter immediately, clear any prior input error. Reset the file input value so selecting the same file again fires `change`.
  Errors are localized and do not alter existing text. Reading is entirely client-side.
- Textarea content persists across validation/API errors, retries, loading edits, and UI language switches until the user edits it or a successful upload replaces it. Success also keeps the text. No automatic clearing.

### 7.7 Output language control and quota guidance

- Output-language `<select>` has exactly three values in this order: `auto`, `en`, `ru`. Labels are localized: Auto / English (en) / Russian (ru) (and Russian equivalents). Default is `auto`. When `en` or `ru` is selected, show localized text that an override is active and output will be in that language regardless of transcript language. A helper states that changing the language does not re-run automatically and the next summary uses the new selection; emphasize it when a result exists and differs from `result.meta.outputLanguage`. Changing it never auto-submits.
- There are no provider or model controls in the workspace or Settings. The server always uses `opencode` and the configured `OPENCODE_MODEL`.
- If OpenCode has no usable key, uncached summary requests show the localized `PROVIDER_KEY_MISSING` error with Settings guidance and Retry; cached results still render. Summarize is never blocked by key availability.
- Quota: header/workspace/settings shows localized "Requests left: remaining of limit" (or equivalent), hidden when the user has stored an own OpenCode key (`provider.keySource === "user"`). At `remaining = 0` and when OpenCode has `keySource !== "user"`, show a persistent guidance alert explaining the limit and linking to Settings to add an own OpenCode key. Do not disable Summarize. With an own key, do not show the blocked-quota guidance or quota readout; own-key usage is unlimited and uncounted. `QUOTA_EXCEEDED` updates usage to 0 and shows the localized error/guidance without clearing text/results.

### 7.8 Result presentation

- `ResultPanel` has two clearly separated sections with headings **Meeting Summary** and **Tasks** rendered in the result display language: explicit `meta.outputLanguage` when it is `en`/`ru` (the API validates it to `auto`/`en`/`ru`, so any non-`auto` response value is an explicit override), otherwise `meta.detectedLanguage` when it is `en`/`ru`, otherwise `en`. This intentionally overrides the detected transcript language when an output override is selected and overrides the selected UI language for result content and labels. If a result exists, show the detected source language from `meta.detectedLanguage` via `displayLanguage` in the UI language (localized name/code; `und` → Unknown). Cached results (`meta.cached === true`) render identically to fresh results with no "From cache" badge. Show a subtle "Previous result" marker when `resultIsPrevious` is true. Markers are text, not color-only.
- Summary: render as plain text in the requested output language; preserve line breaks (`whitespace-pre-wrap`, wrap long words). React text nodes only—never `dangerouslySetInnerHTML` or HTML injection.
- Tasks: `<ul>` list. Each item always shows the title. When `owner` is non-null, show it as `Owner — Title` (or the equivalent prefix in the result display language); when null show title only, with no "Unknown" placeholder. When `deadline` is non-null, show it as a secondary `Deadline: value` label in the result display language; omit it entirely when null. If `tasks.length === 0`, show an explicit empty message in the result display language instead of an empty list.
- Copy control: an always-visible icon button in the result panel header, with an accessible name in the UI language. Clicking copies the formatted result—summary heading, summary, blank line, tasks heading, and task lines using the same result-display-language labels shown on screen—to the clipboard. Success and failure are announced through a visually hidden `role="status"`/`aria-live="polite"` message in the UI language; feedback resets after a short timeout.
- Loading/error/result areas do not overlap confusingly: loading status sits with the form/result region; errors render in `role="alert"` with localized message, guidance, and Retry where allowed; clicking Retry invokes the same submit path described in §7.5.

### 7.9 Header and Settings

- App header on `/` and `/settings`: logo + app name link to `/`, username link to `/settings`, quota display unless OpenCode uses the user's own key, flag-only language menu, Logout button. There are no separate navigation links or settings-page language control. While `POST /api/auth/logout` is pending, disable the Logout button. Only a successful `204` clears local auth, switches to the logged-out language state, and navigates to `/login`. If logout fails (network/server error), keep the authenticated user on the current page, show a localized `role="alert"` error, and let the user retry; always reset the pending state in `finally`. Never clear local auth before the server confirms revocation, because the `HttpOnly` session cookie would remain valid.
- Settings page sections:
  1. **Username:** show `Username` and the user's username as a label/value pair, with no "Profile" heading. UI language is switched from the header (same persisted switch behavior). No provider/model controls.
  2. **OpenCode API key:** one card showing the read-only configured model and status: own key with masked `••••last4` (or "own key set" when last4 is null), server key, or unavailable. Add/replace uses a password-type input, trims/validates non-empty ≤ 512, calls `PUT /api/users/me/provider-key`, never displays the key again, clears the input on success, and updates status from the returned `MeResponse`. Delete calls `DELETE /api/users/me/provider-key` and updates from the returned `MeResponse`. Buttons disable while pending; errors localize by code; status is conveyed by text, not color alone. Show a localized note that an own OpenCode key overrides the server key and makes requests uncounted/unlimited; keys are format-validated only.
- Quota display and guidance on Settings follow §7.7. All sections work at 360 px and with keyboard-only navigation.

---

## 8. Testing and quality strategy

### 8.1 Commands and test database

Root scripts (implemented in S0/S1; keep AGENTS.md in sync if names change):

- `npm run build` — build shared, type-check/build backend, build frontend (local/CI full verification).
- `npm run build:vercel` - build shared, build frontend, then emit the Vercel Build Output API tree in `.vercel/output` (bundled ESM function, copied migrations, static SPA, routes); the Vercel project's build command.
- `npm run typecheck` — strict TypeScript checks for all workspaces.
- `npm run dev` — local backend + Vite frontend; Postgres started separately with `docker compose up -d`.
- `npm test` — `shared` checks (if any), backend unit tests, backend integration tests, frontend tests. All must pass offline with no real AI keys/network.
- `npm run test:unit -w backend`, `npm run test:integration -w backend`, `npm run test -w frontend` for focused runs.
- `npm run db:generate -w backend -- --name <name>` — generate a Drizzle migration.

Integration database:

- `docker-compose.yml` starts PostgreSQL and mounts `docker/init/01-test-database.sql` to create a separate `meeting_summary_test` database. `.env.example` documents local URLs; real `.env*` files are ignored.
- Integration tests use `TEST_DATABASE_URL` (default matching the compose test DB) and refuse to run unless the database name ends with `_test`, preventing accidental dev/prod truncation. The test harness applies migrations, truncates tables between tests, and runs Jest integration suites serially (`maxWorkers: 1`) to avoid cross-suite interference.
- Migration-runner tests use disposable fresh databases created through the test admin connection (or an equivalent isolated schema/database helper), so pending-migration, idempotency, and concurrent advisory-lock starts are exercised against real PostgreSQL. Missing/unreachable test DB fails with a clear setup message pointing to Docker and `TEST_DATABASE_URL`.
- Deterministic clocks/fake timers are used for session/cache TTL tests. No test makes external network calls; provider adapters are tested through injected fake SDK clients, and service/integration tests replace the adapter registry with a queue-driven stub.

### 8.2 Required test coverage by area

| Area | Must-have tests |
|---|---|
| Config/startup | Defaults, env parsing, invalid values fail, prod requires valid encryption key, mock+production rejected, `OPENCODE_MODEL`/`OPENCODE_BASE_URL` validation, required URL. |
| Migration runner | Fresh DB applies all migrations; second start is no-op; pending migration applies; two concurrent runners serialize under advisory lock; sanitized failure. |
| Error/HTTP plumbing | Envelope for all codes, 413 over 1 MB, malformed JSON 400, non-JSON POST/PUT/PATCH/DELETE 415, JSON mutation without Origin succeeds, 404 envelope. |
| Auth | Register/login/logout/me, bcrypt hash not returned, username regex/normalization/case-insensitive uniqueness/login (including email-shaped), duplicate conflict, invalid password lengths, generic login errors, cookie flags/max-age, session stored hashed, expiry rejection/lazy delete, logout revocation, unauthorized protected calls 401, expired/missing cookies. |
| Profile / MeResponse | Partial updates, invalid `uiLanguage` → `VALIDATION_ERROR`, removed provider/model preference fields ignored, fixed `provider.model`/availability/usage/limits metadata, singular OpenCode key endpoint limited to keySource/available/last4. |
| Crypto/keys | AES-GCM round trip/random IV, malformed ciphertext/IV/tag failure handled, last4 rules (<8 → null), keys absent from responses/logs, dev missing-key refusal, PUT replaces an undecryptable existing key without decrypting the old row, delete fallback to server. |
| Prompt/parser | Auto/en/ru instruction text, version, delimiters + injected closing tag neutralized, grounding/schema rules; fenced/prose JSON, invalid JSON, missing tasks, wrong types, unknown keys, empty owner/deadline, owner/deadline missing, 50-task cap, detectedLanguage normalization/`und`. |
| Adapters/registry | Adapter interface, response text extraction, option mapping, timeout/rate-limit/general error mapping, `maxRetries: 0`, exact one call per summary; key resolution user → server → mock synthetic → missing; mock availability/quota; own key bypass; `usedOwnKey`; no real HTTP. |
| Cache | Key stability and sensitivity to every field (user, normalized text incl. CRLF, requested language, provider, model, prompt version); TTL expiry and lazy conditional delete; insert-or-ignore conflict retains first entry without error; cached hit avoids provider/quota and works at quota 0/missing key/own key; hit returns stored detectedLanguage and `usedOwnKey:false`; cached result survives app restart. |
| Quota | Reserve/refund atomicity; parallel server-key requests never exceed limit; exact usage; failures refund; own key/cache no decrement; quota-exceeded details and zero limit; 429 makes no provider call; concurrent cache hit while quota 0. |
| Summaries orchestration/HTTP | Base transcript fixture summary mentions Friday release, Anya/Boris tasks with null deadlines; no-tasks fixture; own key/server key/mock flows; malformed output → 502, refunded, not cached, exactly one adapter invocation; provider error/timeout/rate limit mapped and refunded; retry after failure succeeds; cache hit while unavailable; concurrent identical misses both succeed with one cache row and first write retained; uniqueRequest logs do not contain transcript/keys. |
| Frontend unit/components | Empty/whitespace no request; counter/near-limit/over-limit states; upload valid `.txt`/`.md`, uppercase/BOM, wrong extension/oversize/NUL/binary-too-long/invalid UTF-8 preserve text; output options exactly Auto/English/Russian, default auto, override sent; no provider/model selectors; loading status (inline button spinner + hidden status) + disabled button + no double submit; result summary/tasks conditional owner/deadline/empty tasks/cached hit without badge/previous marker/detected language; result headings/labels and copied text follow result display language (explicit output language over detected language over UI language); copy control success and failure feedback; error localization + Retry with current form values + preserved text + previous result; quota update/zero guidance/cache hit/429; language switch immediate + PATCH + rollback + `<html lang>`; browser detection order/fallback; explicit pre-auth choice used at registration; auth forms/validation/redirects; successful logout clears local auth and navigates, failed logout keeps auth/current page and shows a localized alert; settings OpenCode key add/replace/delete/status. |
| Security/privacy audit | No `dangerouslySetInnerHTML`; no secrets/transcript/password/token logging; sanitized provider errors; encrypted-at-rest keys; cookie flags; no raw provider text in API errors; no transcript in DB. |
| E2E (optional SHOULD) | Playwright happy path register → summarize with mock → result → cache hit → quota decrement → logout; auth redirect; error/retry. Add only after S5 is stable and run against local Docker DB with mock mode. |

Coverage target: ≥ 80% statements for backend services/controllers excluding provider HTTP glue, and for key frontend logic/components/hooks. Coverage is a floor, not a substitute for the behavioral cases above.

### 8.3 Test doubles

- A queue-driven `StubProviderAdapter` implements the adapter interface and returns scripted successes/errors and counts calls. Integration/e2e tests override the registry/adapter and assert call count (especially exactly one).
- Provider unit tests inject fake SDK client factories; never instantiate real network clients with real keys.
- Frontend tests mock `fetch` through a small typed helper that returns envelopes/statuses and records requests, or mock the API module; use React Testing Library queries by role/label and `user-event`, jsdom, and deterministic browser-language stubs.

---

## 9. Phased task breakdown

Each task is complete only with its tests and a passing verification of the slice.

### S0 — Workspace and deployment skeleton (de-risk first)

- [x] **S0.1** Create root npm workspaces (`shared`, `backend`, `frontend`), root scripts, strict base TypeScript config, `.gitignore` for `dist`, `coverage`, `node_modules`, `.env*` except `.env.example`, and package configs. — Evidence: root npm workspaces, root scripts, tsconfig.base.json, .gitignore, package configs created.
- [x] **S0.2** Create the minimal `shared` package with build output, constants, and a smoke import from backend/frontend. Verify workspace module resolution in local builds. — Evidence: @meeting-summary/shared builds to dist and is imported by backend/frontend; typecheck/build pass.
- [x] **S0.3** Scaffold NestJS with Express adapter, shared `bootstrap.ts`, `main.ts`, `/api/health`, and a Vercel `api/index.ts` lazy singleton handler. No CORS. — Evidence: NestJS Express bootstrap/main/health + api/index.ts lazy singleton handler; HTTP integration + local dev smoke pass.
- [x] **S0.4** Scaffold React + Vite + Tailwind + router shell with placeholder route, `/api` dev proxy, and `frontend/dist` production build. — Evidence: Vite + React + Tailwind + router shell, /api proxy, frontend/dist production build.
- [ ] **S0.5** Add root `build:vercel` (shared + frontend + `.vercel/output` bundle), `vercel.json` (build command `npm run build:vercel`), and `docker-compose.yml` plus test-DB init script. Deploy a preview from a branch and verify `/api/health`, static assets, and deep-link reload. Record the working config in the developer guide/Vercel notes. — Note: Partial: build:vercel script, vercel.json, `scripts/build-vercel-output.mjs` + `tsconfig.vercel.json` emitting the Build Output API tree (bundled ESM `api.func/index.mjs`, copied `frontend/dist` static files, copied `backend/drizzle`, version-3 routes), docker-compose.yml and test-DB init script are implemented. The bundler was verified locally (bundle imports, starts Nest with decorator metadata, resolves copied migrations, and serves `/api/health` → 200), including migration from an earlier native-build attempt that failed under Vercel's `require(esm)`-disabled runtime. A real Vercel preview deployment/branch verification still requires Vercel credentials and was not performed here; first preview must confirm `.vercel/output` deployment, `/api/health`, static assets, deep-link reloads, cookies, a first-request `migration_complete` log, and that the Build Output route preserves the original `/api/...` pathname for Nest routing.
- [x] **S0.6** Add placeholder `typecheck`, `test`, `build`, and `build:vercel` root scripts wired to all workspaces so later slices fill rather than invent command names. — Evidence: root typecheck/test/build/build:vercel scripts wired to workspaces and verified.

**Slice DoD:** local build/typecheck succeeds; a Vercel preview serves the SPA (including deep links) and `/api/health` through the single function; root command names are established; the preview deployment is documented.

### S1 — Backend foundation, schema, migrations, errors, test harness

- [x] **S1.1** Implement config parsing/validation and tests per §3.1. Fail startup with clear messages and never print secret values. — Evidence: config.ts parsing/validation + test/unit/config.spec.ts (defaults, strict bool/int, key/provider/mock guards); sanitized ConfigError/MigrationError startup reasons emitted by main/api via safeStartupFailureReason with test/unit/startup-error.spec.ts.
- [x] **S1.2** Implement Drizzle schema for all four tables and generate/commit the initial migration with `drizzle-kit generate`. Add runtime pool/Drizzle module and direct-URL migration connection. — Evidence: Drizzle schema for all 4 tables + generated drizzle/0000_init.sql & meta + pooled runtime DB/direct URL wiring.
- [ ] **S1.3** Implement and wire the advisory-lock startup migration runner (§4.4). Add migration tests (fresh, no-op, pending, concurrent) and confirm the migration SQL runs from the Vercel bundle on a preview. — Note: Partial: advisory-lock migration runner, robust folder resolver and disposable-DB fresh/no-op/pending/concurrent/sanitized tests pass; the Vercel bundle copies `backend/drizzle` to `api.func/drizzle/` and the bundled function was verified locally to resolve the copied migrations, but runtime verification on a real Vercel preview remains pending deployment credentials.
- [x] **S1.4** Add shared error codes/envelope and shared constants plus core API types for auth/profile/keys/summaries (`MeResponse` fields that don't depend on later features can be finalized as those features land; keep one source of truth). — Evidence: shared constants/errors/API types built and consumed across workspaces.
- [x] **S1.5** Add request-id logging foundation, global exception filter, JSON-only guard, 1 MB JSON parser/413 mapping, malformed-JSON mapping, API 404 handling, and sanitized error logging. Ensure Nest's default urlencoded parser is disabled. — Evidence: request-id middleware, allowlisted logger, global exception filter, JSON-only guard, 1MB parser/413/400/404; http-plumbing.spec.ts + auth.spec.ts.
- [x] **S1.6** Build the test harness: Jest unit/integration configs, `TEST_DATABASE_URL` safety guard, migrate/truncate helpers, disposable-database helper for migration tests, root test orchestration, Nest/supertest helpers. Ensure integration tests require no AI network. — Evidence: Jest unit/integration configs, _test DB guard, migrate/truncate helpers, disposable migration DB helper, root test orchestration.

**Slice DoD:** fresh and existing test DBs migrate idempotently; concurrent starts serialize; all plumbing error cases return envelopes; config/error tests pass offline; Vercel preview initializes against a real Postgres instance (Neon/Vercel Postgres or a reachable test DB) and serves health after migration.

### S2 — Authentication vertical slice

- [x] **S2.1** Implement auth domain guards/normalization, password hashing, session/cookie service, register/login/logout/me, and session guard. Register is transactional; duplicate usernames map to `USERNAME_TAKEN`; login errors are generic; expiry is lazy-deleted. — Evidence: auth.service/controller/session/cookies/password/guard implemented; auth.spec.ts + profile-keys.spec.ts.
- [x] **S2.2** Add backend unit + HTTP integration tests for all auth cases in §8.2 (cookies through supertest agent, 415 vs JSON, 401 protection, email-shaped usernames, expiry). — Evidence: test/integration/auth.spec.ts + test/unit/auth-cookies.spec.ts cover auth/session/cookie/expiry/415 cases.
- [x] **S2.3** Implement frontend i18n initializer/dictionaries (auth strings first), browser-language detection, explicit pre-auth `localStorage` behavior, document `lang`, and logged-out language switch. — Evidence: i18n en/ru dictionaries, synchronous initializer, browser detection, explicit pre-auth localStorage, html lang, logged-out switch; browserLanguage/dictionaries tests.
- [x] **S2.4** Implement typed API client/auth wrappers, `AuthContext` boot via `/auth/me`, route guards with return-to, Login/Register pages with validation/errors/loading, and a minimal authenticated workspace shell with Logout. Logout clears local auth and navigates only after a successful API response; on failure keep the authenticated state and show a localized error. — Evidence: typed API client/endpoints, AuthContext boot /auth/me, guards/return-to, Login/Register, Header logout semantics; authFlow/client tests.
- [x] **S2.5** Add frontend tests for auth forms/errors, redirects/return-to, successful and failed logout, language detection examples (`de-DE`, `ru-RU` → `ru`; empty/unsupported → `en`), pre-auth explicit choice, profile language applied after login, and `<html lang>`. — Evidence: authFlow, browserLanguage, languageSwitch tests cover redirects/return-to/logout success+failure/language detection/pre-auth/profile lang/html lang.

**Slice DoD:** register → workspace → reload session persists → logout revokes works in local mock run; protected API calls return 401; auth pages and switching work in both languages; backend and frontend tests pass offline.

### S3 — Profile, OpenCode provider, user keys, Settings

- [x] **S3.1** Implement single-provider registry from config (fixed `opencode` id, configured model/base URL, key presence, mock synthetic availability, adapter lookup) and shared provider status helpers. Amendment evidence: ProviderRegistryService now exposes only the fixed OpenCode provider/model/base URL + provider-registry.spec.ts.
- [x] **S3.2** Implement AES-256-GCM crypto service (dev-disabled behavior, production requirement, decryption failure) and credential storage/service. Add unit tests for crypto and last4 rules. — Evidence: CryptoService AES-256-GCM + CredentialsService + crypto.spec.ts + profile-keys/summaries integration.
- [x] **S3.3** Implement `MeResponseService` and wire register/login/me to it. Implement `PATCH /api/users/me` semantics and tests (invalid uiLanguage, usage/limits, fixed provider status/model). Amendment evidence: MeResponseService/UsersService + profile-keys integration tests (removed preferences ignored, fixed model, uiLanguage validation).
- [x] **S3.4** Implement `PUT`/`DELETE /api/users/me/provider-key` returning full `MeResponse`; validate key/storage (PUT checks encryption availability only and does not decrypt the existing row); tests for metadata-only responses, upsert/delete including replacing an undecryptable key, fallback to server key, plaintext never returned. Amendment evidence: singular provider-key endpoints + profile-keys.spec.ts.
- [x] **S3.5** Frontend: Settings page (profile username, single OpenCode key card with add/replace/delete/masked status and read-only model), header with logo link, username link to Settings, quota, flag language menu, and Logout on workspace and settings. Amendment evidence: provider/model preference controls removed; SettingsPage/ProviderKeyCard single OpenCode key update; deliberate UI redesign removed separate nav links and settings-page language control.
- [x] **S3.6** Implement logged-in language switch via `PATCH` (optimistic apply, pending disable, merge response, revert on failure) and settings/header quota displays. Extend both dictionaries fully. — Evidence: AuthContext optimistic language PATCH with disable/revert/alert, Header/Settings quota displays, complete en/ru dictionaries; languageSwitch.test + settings.test. Language control lives in the header on both protected pages.
- [x] **S3.7** Frontend tests for Settings/profile/key flows, quota display, language PATCH/revert, `<html lang>`, and absence of provider/model selection. Amendment evidence: settings.test.tsx + languageSwitch.test.tsx + workspace.test.tsx updated.

**Slice DoD:** Settings works against local backend; keys are encrypted in DB and shown only masked; `MeResponse` metadata is complete; preference/language changes persist across reload; tests pass.

### S4 — Summarization engine backend

#### S4A — Pure domain and adapters

- [x] **S4.1** Implement `prompt.ts` with exact v1 prompt, language instruction map, transcript boundary neutralization, and tests per §8.2. — Evidence: prompt.ts exact v1 system prompt/language instructions + transcript neutralization; prompt-parser-language.spec.ts + summaries.spec prompt assertions.
- [x] **S4.2** Implement `parser.ts` and `language.ts`: tolerant single-object extraction, Zod schema, normalization/truncation, detectedLanguage fallback, invalid-output error. Add exhaustive parser tests. — Evidence: parser.ts tolerant single-object extractor/Zod/normalization/array-wrapper rejection + language.ts normalization; exhaustive prompt-parser-language.spec.ts.
- [x] **S4.3** Implement adapter interface, provider error types, timeout/error mapping helpers, and fake-client-testable OpenCode OpenAI-compatible adapter with SDK retries disabled and required OpenCode headers. Unit test option mapping, text extraction, timeout/rate-limit/general errors, no retries. Amendment evidence: OpenCodeAdapter + opencode.adapter.spec.ts + provider-error specs.
- [x] **S4.4** Implement the deterministic mock adapter and registry mode switch (mock OpenCode calls; production guard already in config). Test determinism, valid output, no network, and synthetic availability behavior. Amendment evidence: deterministic MockProviderAdapter + registry mock switch + config prod guard; mock-adapter.spec + provider-registry.spec + summaries mock-mode integration.

#### S4B — Cache, quota, orchestration, HTTP

- [x] **S4.5** Implement `CacheService` (canonical key, lookup, lazy expiry conditional delete, TTL, insert-or-ignore, injectable clock) and tests for stability/sensitivity, expiry, and conflict retention. — Evidence: CacheService canonical key/TTL/clock/lazy conditional delete/insert-or-ignore; cache.service.spec (key sensitivity incl. prompt version, injectable clock lookup, expiry boundary, conditional-delete SQL guard, TTL store) + summaries.spec expiry/concurrency/restart tests.
- [x] **S4.6** Implement `QuotaService` (atomic reserve/refund/usage) and tests including parallel HTTP-level reservations and refunds. — Evidence: QuotaService atomic reserve/refund/usage SQL; summaries.spec quota concurrency/refund/zero-limit tests + summaries.service.spec.
- [x] **S4.7** Implement `KeyResolver` (user decrypt → server → mock synthetic → missing; `usedOwnKey`; no fallback on decrypt failure) and tests for all sources and env/mock combinations. — Evidence: KeyResolverService user->server->mock->missing, no decrypt fallback; key-resolver.spec + summaries.spec unreadable/mock/own-key tests.
- [x] **S4.8** Implement `SummariesService` exact pipeline and metadata, one-call/no-retry guarantees, refund paths, insert-or-ignore handling, cache-before-key/quota, cache hit metadata, usage snapshot, and sanitized outcome logging. Add unit tests with fakes/stub adapter. — Evidence: SummariesService exact pipeline/order/meta/one-call/refund/best-effort cache write/allowlisted logs; summaries.service.spec + summaries.spec.
- [x] **S4.9** Add authenticated `POST /api/summaries` controller and integration tests: full flow with real test DB and stub adapter, base/no-tasks fixtures, own/server/mock keys, cache persistence/hits at quota 0/unavailable, concurrency (quota and cache races), validation codes, all provider failure mappings, exact call counts, no retry, no secret/transcript logs. — Evidence: POST /api/summaries controller + full HTTP integration suite (base/no-tasks/own/server/mock/cache/quota concurrency/failures/validation/log privacy).

**Slice DoD:** all TEST-1 summary/pipeline items and TEST-2 backend flow pass through HTTP with no network; acceptance 5–6 (server side), 8–10 (backend), 12–16 (backend) are demonstrated by tests.

### S5 — Workspace UI

- [x] **S5.1** Extend API wrappers for summaries, error normalization, and usage synchronization. Build `useSummarizer` with snapshot submission, loading/previous/error state machine, Retry rules, quota updates, and client guards. — Evidence: endpoints/client error normalization, AuthContext usage sync, useSummarizer snapshot/loading/previous/retry/quota state machine; client.test + workspace.test.
- [x] **S5.2** Build input card: textarea, raw-length counter/near-limit/over-limit states, localized empty/limit messages, disabled submit conditions, and client-side `.txt`/`.md` file reader with all error/preservation rules. — Evidence: TranscriptInput textarea/raw counter/near+over+empty states + client-side .txt/.md reader; workspace.test + readTranscriptFile.test.
- [x] **S5.3** Wire output-language select (exact options/default/override/hints, no auto-submit), remove provider/model selectors, and integrate quota-zero guidance and Settings navigation. Amendment evidence: output-language select exact options/override/hints/mismatch, no provider/model controls, quota guidance; workspace/settings tests.
- [x] **S5.4** Build result panel: inline button spinner plus visually hidden loading status, summary plain-text section, tasks list with conditional owner/deadline, explicit empty tasks message, detected language, previous marker (no cached badge), result-display-language headings/labels, copy control with success/failure status, localized error alert with Retry, and previous-result-preservation behavior. — Evidence: ResultPanel summary/tasks conditional owner/deadline/empty/previous/detected language + result display language + copy control + SummaryErrorAlert retryable/Settings guidance; workspace tests.
- [x] **S5.5** Finish Workspace layout/header responsiveness and accessibility (labels, describedby/invalid, live regions, keyboard order, focus rings, contrast, non-color status cues) for 360 px → desktop. — Evidence: responsive Tailwind layout/header/labels/describedby/live/status text focus styles; browser walkthrough + component tests. — Note: physical 360 px viewport and keyboard-only visual confirmation are tracked as partial under S6.2.
- [x] **S5.6** Add complete frontend component tests per §8.2/TEST-3 (input/upload, output language, loading, results, errors/retry/previous, quota, unavailable key/cache, language, settings) and keep both locale dictionaries complete. Amendment evidence: complete frontend test suites (10 files, 86 tests) incl dictionaries key parity/error localization, scoped concurrent MeResponse merge, stale quota/401 regressions, aria-describedby error associations, result-display-language labels/copied text, and copy success/failure feedback.

**Slice DoD:** a user can complete the full summarize flow in mock mode; all TEST-3 scenarios pass; errors never leave loading stuck, clear the textarea, or hide an existing result without the previous marker; UI is usable at 360 px and by keyboard.

### S6 — Hardening, documentation, and release verification

- [x] **S6.1** Security/privacy audit against SEC-1…8 and acceptance 21: grep for prohibited sinks (`dangerouslySetInnerHTML`), inspect logging paths, error envelopes, cookie attributes, body guards, upload validation, encryption storage, SDK retry settings, and DB contents. Fix and add regression tests for any gap. — Evidence: security audit greps (no dangerouslySetInnerHTML/console.log/any; maxRetries:0; fetch only in api client) + log/crypto/key/error regression tests + SHA-256 password pre-hash truncation regression + pre-spy log-privacy coverage across auth/key/summary/logout; browser walkthrough.
- [ ] **S6.2** Accessibility and responsive manual pass on all four routes; fix focus order, labels/errors, live announcements, status text beyond color, and 360 px overflow. — Note: Partial: authenticated browser walkthrough in mock mode covered `/login`, `/register`, `/` (register, base-fixture summarize, cache hit with no badge, language switch EN → RU with `<html lang="ru">` update), `/settings` (username, own-key add with masked last-4 display), and logout back to `/login` with logged-out language reset (only console error was the expected pre-login `/api/auth/me` 401). Labels/describedby/live/status text, Tailwind responsive layout (`flex`/`grid` wrap, `px-4` padding, `max-w` containers, `sm:`/`md:` classes), and component tests were reviewed; a physical 360 px viewport, keyboard-only focus-order pass, and Lighthouse could not be measured with the available desktop browser tooling, so a quick manual check at 360 px and by keyboard is still recommended.
- [x] **S6.3** Write the documentation covering every DOC-2 item (full content now lives in `docs/developer-guide.md`, moved from the original root `README.md`; root `README.md` is a short overview linking to it): overview/features, architecture/request flow, prerequisites, full environment table + `.env.example` + key generation, local setup/run/mock/test instructions, detailed single-project Vercel runbook (Neon pooled/direct URLs, envs, Build Output API bundling/function/maxDuration/copied migrations/routes, automatic migrations/DDL/cold-start caveat, smoke-test checklist), technical decisions, prompt design/versioning/investigation conclusions, limitations, prioritized next steps, testing structure, links to `spec/`. Ensure `.env.example` matches all backend variables and test-only notes. — Evidence: `docs/developer-guide.md` covers DOC-2 §12 overview/architecture/env table/local setup/single-project Vercel runbook/decisions/prompt design/limitations/next steps/testing/links and .env.example matches config; implementation details cross-checked against source/scripts.
- [x] **S6.4** Add optional Playwright happy-path/redirect/error-retry E2E and optional CI workflow if time permits; keep them non-blocking for core acceptance if omitted, and document how to run them. Run tests with no real keys/network (except local Postgres). — Evidence: optional Playwright E2E/CI intentionally omitted (non-blocking SHOULD) and documented in `docs/developer-guide.md` §11.7/§10.
- [ ] **S6.5** Execute a fresh-clone dry run of the documentation, deploy a fresh Vercel preview/production following only the documentation, and run all 22 acceptance checks in spec §13 (link each to test output/manual evidence in the final verification note). — Note: Blocked/not fully executed: local install, docker compose DB, automatic migrations, dev servers, browser smoke flow, typecheck/build/tests and acceptance checks represented by automated tests were verified locally; a fresh-clone dry run plus fresh Vercel preview/production deployment (and deployment-only acceptance items 22) require external Vercel credentials/Neon Postgres and were not performed.
- [x] **S6.6** Final audit: no spec contradictions, all checkboxes evidenced, AGENTS commands still accurate, no secrets committed, git diff reviewed. — Evidence: final audit: tests/typecheck/build/build:vercel pass, checkboxes/evidence updated. Spec was later amended by the owner (single fixed OpenCode provider/model; result panel without cached badge, inline spinner + visually hidden loading status, result-display-language headings/labels, copy control) with this plan and docs updated to match.

**Slice DoD:** acceptance criteria 1–22 have recorded evidence; the documentation is self-sufficient; deployment preview/production behavior matches the documented runbook; all tests pass offline with mocked AI.

---

## 10. Acceptance traceability

| Spec §13 criterion | Primary slices | Main verification |
|---|---|---|
| 1 Fresh local setup works | S0, S1, S6 | Fresh-clone docs dry run; `npm run build`, compose DB, `npm test`, dev servers |
| 2 Redirect + 401 protection | S2, S5 | Auth integration tests, route guard tests, manual E2E |
| 3 Registration rules, email-shaped username, duplicate, invalid inputs | S2 | Auth unit/integration + Register form tests |
| 4 Login/logout, persistence, revocation, 415/JSON/no Origin | S1, S2 | Auth integration tests (cookie agent, form vs JSON) |
| 5 Empty/whitespace: no client request, server 400 | S4, S5 | Summary service integration + Workspace form tests |
| 6 Counter, over-limit disable/message, server 400 | S4, S5 | Input/counter tests + summary validation tests |
| 7 Upload rules and text preservation | S5 | File reader unit + TranscriptInput component tests |
| 8 Output language options/results/detected language | S4, S5 | Language/prompt/parser tests, result component tests, mock manual check |
| 9 Fixed OpenCode provider/model, no selectors, key missing/cache behavior | S3, S4, S5 | Registry/profile tests, summary integration, workspace/settings tests |
| 10 Own key encryption/status/quota/PUT-DELETE/full MeResponse | S3, S4 | Crypto/key endpoint/service integration + Settings tests |
| 11 Loading, disabled submit, no double submit | S5 | Workspace loading tests (inline spinner + visually hidden status) |
| 12 Grounded summary example, no invented deadlines | S4, S5 | Base fixture parser/service/integration + result rendering/copy tests |
| 13 No-tasks message | S4, S5 | No-tasks fixture + ResultPanel test |
| 14 Cache hit/miss/fields/detected language/TTL/concurrency | S4, S5 | Cache unit/integration, concurrent HTTP test, cache-hit UI test without badge |
| 15 Quota decrement/failure/own-key/cache/0 guidance | S3, S4, S5 | Quota concurrency/integration, usage/guidance UI tests |
| 16 Failure one-call, refund, no cache, error/Retry/previous/edited values | S4, S5 | Adapter/service/integration call-count tests + Workspace error/retry tests |
| 17 UI language switch/persistence/default/pre-auth registration choice | S2, S3, S5 | i18n detection tests, PATCH/revert tests, browser/manual check |
| 18 Mobile 360 px + keyboard accessibility | S5, S6 | Component/layout review and manual keyboard/viewport pass |
| 19 All tests offline with mocked AI | S0–S5 | Root `npm test`, no-network test doubles |
| 20 Documentation covers DOC-2 | S6 | docs review checklist |
| 21 No secrets/logs/errors; keys encrypted only | S1, S3, S4, S6 | Crypto/log/error/static audits + acceptance audit |
| 22 Vercel single-project deploy, rewrites, cookies, bundled migrations, locks | S0, S1, S6 | Preview/production deployment using docs; migration/deep-link/cookie smoke checks |

---

## 11. Risks, decisions, and follow-ups

### 11.1 Main risks and mitigations

| Risk | Mitigation |
|---|---|
| Vercel does not bundle workspace packages, Nest, or migration SQL as expected; migrations folder missing at runtime | `scripts/build-vercel-output.mjs` emits the Build Output API tree (esbuild-bundled ESM function, copied `drizzle/`, copied static SPA, version-3 routes); robust folder resolver; verify `/api/health` after migration; document failure signature. |
| SDKs silently retry provider calls | Explicit `maxRetries: 0` in every client, abort timeout, stub adapter call-count tests asserting exactly one invocation. |
| Concurrent quota/cache races | Atomic SQL reserve/refund, conditional expired delete, insert-or-ignore, real Postgres concurrency integration tests. |
| Configured `OPENCODE_MODEL` is incompatible with the OpenAI-compatible options | Operator selects a compatible model for the OpenCode endpoint; adapter request options tested; provider errors remain sanitized. |
| AI returns prose/fences/malformed JSON or missing fields | Tolerant single-object extractor + Zod normalization; invalid output is a clean `AI_INVALID_RESPONSE`, no retry, no cache, refund; manual Retry UX tested. |
| Password/secret/transcript leakage | Central logger helpers with allowlisted fields, no request-body logging, sanitized provider errors, static audit, security tests. |
| Dev/prod encryption-key mismatch or decryption corruption | Config validation; explicit `KEY_STORAGE_UNAVAILABLE` / `PROVIDER_KEY_UNREADABLE`; no silent fallback; tests. |
| Language flash or localStorage overriding profile | Synchronous initial language, profile wins after `/auth/me`/login, localStorage written only by logged-out explicit choice, tested detection order and registration payload. |
| Content-Type/body parsing differences on Vercel | Shared bootstrap, JSON-only parser configuration, integration tests for 415/413, preview smoke of form-encoded rejection and JSON POST. |
| Integration tests flaky or dangerous against wrong DB | Separate test DB, `_test` name guard, serial integration suites, disposable migration DBs, documented compose setup. |
| Scope creep (history, streaming, password reset, extra validation layer) | Non-goals list in AGENTS/spec; changes require explicit user approval and plan update. |

### 11.2 Implementation decisions recorded by this plan

These are compatible choices where the spec leaves room. If a decision changes, update this plan; do not edit `spec/`—report any needed spec change to the user/spec owner:

1. Single OpenCode provider via the official `openai` SDK pointed at the configured OpenCode OpenAI-compatible base URL (`OPENCODE_BASE_URL`, Go endpoint by default), with retries disabled, injectable client factory, and required OpenCode headers. OpenCode is used because the author cannot use other provider subscriptions.
2. `react-i18next` with local resources/custom detection, React Router, native controlled forms; no i18next browser-detector plugin.
3. Parser tolerance: scan balanced JSON objects (including inside fences/prose) and accept the first object that parses and passes the schema; objects only inside a parseable JSON array range (valid top-level `[...]` wrapper) are skipped, while unmatched `[` or bracket-like prose is left alone so prose-wrapped objects still parse; no array wrapper or multiple-object merging.
4. Transcript boundary neutralization by escaping case-insensitive `</transcript` to `&lt;/transcript` before wrapping.
5. Canonical cache key as a JSON array string hashed with SHA-256, and using the trimmed, LF-normalized transcript for both prompt and key.
6. Strict JSON `Content-Type` on every mutation, including bodyless logout/delete (the client always sends it).
7. Extra codes `KEY_STORAGE_UNAVAILABLE`, `PROVIDER_KEY_UNREADABLE`, `NOT_FOUND`, plus client-only `NETWORK_ERROR`/`UNKNOWN_ERROR`, as listed in §3.3.
8. Dev mode may start without `ENCRYPTION_KEY` and refuses key saving; any present-but-invalid key fails startup in every environment; production requires a valid key.
9. Cache write after a valid generation is best-effort; a cache-store failure does not discard the valid result or refund already-incurred provider usage. Provider/invalid-output failures always refund.
10. Decryption failure of a stored user key is surfaced (no silent fallback to server key), so the user can delete/re-add it.
11. Integration tests use a dedicated `_test` database and disposable databases for migration tests; real Postgres is required by `npm test` but no external network is needed.
12. The quota default of 20 remains provisional; the developer guide flags recalibration after measuring real token costs. No admin UI is added.

### 11.3 Follow-ups (not v1 scope)

Track separately; do not implement opportunistically: login/registration rate limiting and brute-force protection; password reset/email verification/OAuth; saved history/search; streaming; teams/sharing; prompt options (length/detail, summary-only/tasks-only, tone, glossary/templates); billing/quota tiers and calibrated default quota; audio transcription and more file formats; admin dashboard; analytics/observability; privacy-preserving cross-user cache; more output/UI languages; Markdown/PDF export; refresh/regenerate; public API validation library; accessibility audit; model-cost telemetry.

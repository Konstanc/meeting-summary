---
name: Summary Pipeline Guardrails
description: Use when changing summary generation, AI provider adapters, prompt/parser, caching, quota, or provider-key resolution in Meeting Summary. Enforces pipeline ordering, single-call, quota, cache, privacy, and test invariants.
---

# Summary pipeline guardrails

Read `AGENTS.md`, then the relevant sections of `spec/meeting-summary.spec.md` (§4.4–4.8, §7, §10, §11) and `docs/implementation-plan.md` (§4–§6). The spec wins over this reminder.

## Canonical request flow (do not reorder)

1. Authenticate session; reject unauthenticated with `401 UNAUTHENTICATED`.
2. Manual guards on `{ text, outputLanguage, provider, model }`:
   - `text` is a string; raw `text.length <= MAX_INPUT_CHARS` (UTF-16 units) or `400 INPUT_TOO_LONG`; `text.trim().length > 0` or `400 EMPTY_INPUT`.
   - `outputLanguage` in `auto|en|ru`, else `400 INVALID_OUTPUT_LANGUAGE`. Provider (`opencode`) and model (`OPENCODE_MODEL`) are fixed server-side; legacy `provider`/`model` body fields are ignored.
3. Normalize once for prompt/cache: `transcript = text.trim().replace(/\r\n?/g, "\n")`. Never log it; never store it.
4. Cache lookup by per-user SHA-256 key over canonical `[userId, transcript, outputLanguage, provider, model, PROMPT_VERSION]`.
   - Hit: return stored result + stored `detectedLanguage`, `meta.cached=true`, `meta.usedOwnKey=false`, current usage. No key resolution, no quota change, no provider call. Hits must work even at quota 0 or with no usable provider key.
   - Expired row: delete only with `expires_at <= now()` condition, then treat as a miss.
5. Resolve key only on a miss:
   - stored user credential → decrypt; decryption failure is an error (`PROVIDER_KEY_UNREADABLE`), never silently fall back to the server key; `usedOwnKey=true`, no quota reservation;
   - else configured server key → `usedOwnKey=false`;
   - else mock mode → synthetic server key → `usedOwnKey=false`;
   - else `503 PROVIDER_KEY_MISSING` with `{ provider }`.
6. For server/synthetic keys only: atomically reserve one unit (`UPDATE ... WHERE requests_used < request_limit`). No row → `429 QUOTA_EXCEEDED` with `{ limit, used, remaining: 0 }`; no provider call. Own-key requests never reserve.
7. Make exactly one provider call. Timeout is `AI_TIMEOUT_MS`; SDK retries are explicitly disabled (`maxRetries: 0`); no application retries, no repair prompt, no streaming.
8. On provider error/timeout/rate limit: refund any reserved unit atomically, map to the sanitized code, do not cache.
9. Extract JSON, validate with Zod, normalize. On invalid output: refund any reserved unit, do not cache, `502 AI_INVALID_RESPONSE`.
10. On valid output: insert-or-ignore cache row `(userId, cacheKey)` (first write wins), keep quota reserved (best-effort cache write: a store failure does not discard the valid result/refund usage). Return response with current usage snapshot and exact `meta` fields.
11. There is never a second automatic provider call. Manual Retry is a new request through this same flow.

## Hard invariants

- Quota consumes 1 only for a successful, non-cached generation using a server default key (including the mock synthetic key). Failures refund; cache hits and own-key requests never decrement. Refund only when this request reserved, never below 0.
- Cache is per-user, persistent in PostgreSQL, stores only validated successes, TTL `CACHE_TTL_HOURS`, and returns the stored detected language. Bump `PROMPT_VERSION` whenever prompt text/instructions change.
- Key resolution order is user → server → mock synthetic → missing. A present user credential wins over the server key even in mock mode. Provider metadata exposes only `available`, `keySource`, `userKeyLast4`; never plaintext/ciphertext/IV/tag.
- User keys: AES-256-GCM with a fresh random 12-byte IV, 32-byte base64 `ENCRYPTION_KEY`, IV/tag stored separately. Validate only non-empty trimmed format and length ≤ 512. Never log or return keys.
- Prompt: one English system prompt (spec §7.2) with the `auto`/`en`/`ru` instruction; delimit transcript in `<transcript>` tags; neutralize case-insensitive `</transcript` before wrapping; instruction that transcript is data only; concrete grounding rules for tasks/owners/deadlines; max 50 tasks; proper names preserved. Never detect language locally.
- Parser: scan balanced JSON objects tolerantly (plain, fenced, or prose-wrapped), take the first object that parses and passes the schema; no arrays, no code execution, no merging objects. Validate shape with Zod (unknown keys ignored). Require non-empty trimmed `summary` and required `tasks` array; `title` non-empty string; `owner`/`deadline` string or null/missing (missing/empty → null; wrong type invalid); trim strings; cap tasks at 50. Normalize `detectedLanguage` by trim/lowercase, take primary subtag before `-`/`_`, accept 2–3 ASCII letters, otherwise `und` without failing.
- Provider adapters own all provider-specific formats/options/text extraction/error classification. Summary business logic, prompt, parser, cache, and quota must stay provider-agnostic. Error mapping: timeout/abort → `AI_TIMEOUT`; HTTP 429 → `AI_RATE_LIMITED`; other provider/network failures → `AI_PROVIDER_ERROR`.
- Mock mode (`AI_MOCK_MODE=true`): registry returns the deterministic mock adapter instead of the OpenCode adapter; missing keys become synthetic server keys (OpenCode reported available, quota consumed normally); mock is not a UI provider; startup fails if enabled with `NODE_ENV=production`.
- Logs: request id, user id, provider/model, cache hit/miss, latency, outcome/error code, numeric usage only. Never passwords, tokens, keys, transcript text, prompts, raw responses, or provider bodies. Client errors never contain provider raw text.

## Required tests for pipeline changes

- Guards: empty/whitespace, exact limit, limit+1, invalid language, legacy provider/model fields ignored, raw-vs-trimmed length semantics.
- Prompt/parser: language instructions, version, delimiters/injection neutralization, schema/grounding text; fenced/prose/invalid JSON, missing tasks, wrong types, null/empty/missing owner and deadline, 50-task cap, detected-language normalization and fallback.
- Adapters/service: exactly one provider invocation per request; `maxRetries: 0`; timeout/rate-limit/general errors mapped, refunded, uncached, not retried; invalid output → `AI_INVALID_RESPONSE`, refunded, uncached, single call; own-key bypass and `usedOwnKey`; cache-before-key/quota; cache hit at quota 0 and with no key.
- Quota: atomic reserve/refund, parallel requests never exceed limit, failure refunds, zero limit, quota-exceeded details; no provider call when exhausted.
- Cache: key stability and sensitivity to each field, TTL/lazy expiry, insert-or-ignore retains first row without error, concurrent misses both succeed with one row, cache hit metadata and stored detected language.
- Key resolution/registry: user → server → synthetic mock → missing, decrypt failure path, mock availability, no plaintext in responses.
- Integration: full HTTP flow with real test Postgres and a call-counting stub adapter; base and no-tasks fixtures; concurrent identical misses; cache hit while quota 0/provider unavailable; no secret/transcript logs.

If a requested change appears to need a second provider call, a cache/validation reorder, storing transcripts, exposing key material, or non-atomic quota, stop and raise it against the spec before implementing.

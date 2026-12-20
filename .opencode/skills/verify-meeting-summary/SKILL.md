---
name: Verify Meeting Summary Slice
description: Use when finishing or reviewing a Meeting Summary implementation slice, before claiming work is complete or committing. Runs the verification workflow and checks spec/acceptance evidence.
---

# Verify a Meeting Summary slice

Use this before marking plan tasks complete or reporting a slice done. You verify; do not silently fix unrelated issues. Do not commit or push unless the user asks.

## 1. Establish scope

- Identify the slice IDs/tasks from `docs/implementation-plan.md` and the changed files (`git status`, `git diff`, `git diff --stat`).
- Read the matching MUST/SHOULD requirements in `spec/meeting-summary.spec.md` and the slice DoD/tests in the plan. Note the acceptance criteria in spec §13 that the slice claims to satisfy.
- If the app is not scaffolded yet, report that implementation commands cannot run rather than inventing results.

## 2. Run automated checks

Run commands that exist in the repository, in this order (root unless noted):

1. `npm run typecheck`
2. Backend unit tests: `npm run test:unit -w backend`
3. Backend integration tests when backend/DB/shared contracts changed: `npm run test:integration -w backend`. Requires the dedicated `_test` PostgreSQL database; if the DB is unavailable, record the verification as blocked, not passed.
4. Frontend tests when frontend/shared UI changed: `npm run test -w frontend`
5. Full `npm test` before calling a slice complete.
6. `npm run build` for cross-package, build config, shared package, or deployment changes; also run `npm run build:vercel` when Vercel build inputs/config change and confirm it produces `frontend/dist`.
7. For migrations: demonstrate a fresh database applies them and a second run is a no-op. Never accept hand-edited applied SQL as evidence.

Record exact commands and pass/fail counts. Do not claim tests passed if they were skipped, filtered, or blocked. Tests must not need real AI keys or external network.

## 3. Inspect the change against the hard rules

Review the diff, focusing on the files actually changed:

- **Error/envelope:** every new API failure uses the shared code + `{ error: { code, message, details? } }`; no raw provider messages, keys, passwords, tokens, or transcript in responses or logs.
- **Own-API validation:** no validation library/DTO layer added. Manual guards exist at new boundaries (auth, allowlists, limits, enums, credentials, JSON content type, body size). Zod only for AI output/provider glue.
- **Auth/session:** username/password/session rules unchanged unless spec says otherwise; cookie flags; token hashed in DB; logout revokes; 401 envelope. Frontend logout clears auth and navigates only on success; a failed logout keeps the user authenticated and shows a localized alert.
- **JSON mutations:** all `POST`/`PUT`/`PATCH`/`DELETE` paths reject non-JSON with 415 and the frontend sends JSON content type even for bodyless calls.
- **Summary invariants (if touched):** load `summary-pipeline-guardrails`; verify pipeline order, single call/no SDK retries, quota reserve/refund matrix, cache key/TTL/insert-or-ignore, key resolution/encryption, prompt version, parser normalization, and required tests.
- **Frontend:** no `dangerouslySetInnerHTML`; no direct `fetch` outside the API client; new visible strings exist in both `en` and `ru`; profile language wins over localStorage; textarea/previous result preserved across errors/retries/loading; Retry uses current form values; loading always ends in `finally`; new controls have labels/error associations/keyboard access/status text beyond color; 360 px layout considered.
- **Spec boundaries:** no non-goal implemented, no spec file modified, no real secret committed, `.env.example` updated for new env vars, README/AGENTS commands kept accurate.
- **Migrations:** generated SQL + meta committed; startup runner and advisory lock unchanged or tested; Vercel `includeFiles` still covers migrations SQL.

Useful searches (adapt paths to what exists): `dangerouslySetInnerHTML`, `console.log`, `maxRetries`, `API_KEY`, `password`, `transcript`, `token`, `any`, plus a diff review of new log statements and error constructors. Treat hits as prompts to inspect, not automatic failures.

## 4. Verify behavior and evidence

- For each task in the slice, locate a test or manual evidence that exercises the requirement; fix or explicitly report gaps.
- For claimed acceptance criteria, run the real user path where feasible (mock mode with local DB): register/login, key settings, summarize, cache hit, quota change, error/Retry, language switch, upload error, deep-link reload.
- Check `/api/health` and startup logs: no secrets, migration status clear.
- If Playwright/E2E exists, run the affected flow; if optional E2E is absent, say so rather than treating it as passed.
- For UI changes, do a keyboard and 360 px visual check when tooling/browser is available; report if not performed.

## 5. Report and update the plan

- Update `docs/implementation-plan.md` checkboxes only for tasks fully evidenced; add a short evidence note (test file name/command/manual check) beside non-obvious items. Do not tick partial tasks.
- Report: slice/tasks, commands run with results, acceptance evidence, issues fixed, remaining gaps/blockers, and any spec/plan conflict. Explicitly list anything not verified.
- If a MUST is unmet or a test failed, leave the slice incomplete and state the blocker. If an unrelated pre-existing issue is found, report it separately; do not fold it into the slice.

---
name: Add AI Provider
description: Use when adding a new AI provider or materially changing provider adapters/registry integration in Meeting Summary. Keeps provider-specific code isolated and updates config, status, adapters, and tests consistently.
---

# Add or change an AI provider

> Current spec revision: the app has a single fixed OpenCode OpenAI-compatible provider (`opencode`, no provider/model selection) because the author cannot use other subscriptions. Re-adding a provider requires an explicit spec/plan amendment first.

Read `AGENTS.md`, `docs/implementation-plan.md` §5.3/§6.3, `spec/meeting-summary.spec.md` §4.4 and §7, and load `summary-pipeline-guardrails`. The spec's uniform adapter rule is binding: adding a provider must not require changes to summary business logic.

## Checklist

1. **Shared identity and allowlist**
   - Add the provider ID to `PROVIDERS`/`ProviderId` in `shared/` and its display name where UI/shared labels need it.
   - Add its env allowlist (`<PROVIDER>_MODELS`) and server key variable (`<PROVIDER>_API_KEY`) to backend config validation, `.env.example`, README, and tests. First allowlisted model is the provider default; parse/dedupe like the others.
   - Decide mock behavior through the registry (mock mode maps every provider to the deterministic mock adapter), never by adding a mock provider to UI.

2. **Registry and `MeResponse`**
   - Extend the provider registry/catalog and adapter factory under `backend/src/providers/`.
   - Verify `MeResponse.providers` includes the new provider with `models`, `available`, `keySource`, `userKeyLast4`; model lists/defaults come from config.
   - Provider keys are stored/encrypted through the existing credential and crypto services; key resolution order stays user → server → mock synthetic → missing.

3. **Adapter implementation**
   - Implement `SummaryProviderAdapter.generateSummary({ systemPrompt, userPrompt, model, maxTokens, timeoutMs, apiKey })` in its own adapter file. It owns request formatting, generation options, text extraction, usage extraction, and error classification.
   - Use the official SDK/client (or justified HTTP client) with automatic retries disabled (`maxRetries: 0`) and a timeout/abort bound from `timeoutMs`. No streaming, no extra calls, no repair call.
   - Use low temperature (0.1) and an output budget of at least 4000 tokens, with JSON mode where the provider/model supports it. Keep any model-capability mapping explicit and tested; providers/models without a JSON-mode option rely on prompt + strict parser.
   - Extract assistant text from provider response blocks/messages. Empty/missing content returns empty text so the parser maps it to `AI_INVALID_RESPONSE`.
   - Map timeout/abort → `AI_TIMEOUT`, HTTP 429 → `AI_RATE_LIMITED`, all other provider/network failures → `AI_PROVIDER_ERROR` through typed provider errors. Never include raw provider messages, API keys, prompts, or transcript text in errors or logs.
   - Make SDK client construction injectable/testable with a fake client factory; unit tests never touch the network.

4. **Untouched layers**
   - Do not modify `SummariesService` orchestration, quota, cache, prompt, or parser for a provider-specific reason. If the adapter interface is insufficient, evolve the interface and update all adapters/tests first.
   - Do not special-case providers in controllers, frontend components, or shared summary logic.

5. **Tests and docs**
   - Adapter unit tests with fake clients: request option mapping (JSON mode, max tokens, temperature, timeout), response text/usage extraction, error classification (timeout, 429, auth, 5xx, network), and `maxRetries: 0`.
   - Registry/config tests: allowlist parsing/default, key presence, availability, model validation, mock-mode mapping.
   - Integration/service test with the stub or fake adapter proving exactly one invocation and normal quota/cache behavior for the provider.
   - Update README model allowlist guidance and caveats (models must be available to the configured key and compatible with the adapter's JSON/sampling options), and note the provider in env/config docs.

If adding the provider appears to require changing cache key fields, prompt version, quota rules, or the response shape, stop and confirm against the spec first.

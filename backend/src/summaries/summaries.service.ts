import { Inject, Injectable } from "@nestjs/common";
import {
  isOutputLanguage,
  type OutputLanguage,
  type SummaryResponse,
} from "@meeting-summary/shared";
import { APP_CONFIG } from "../common/config/config.module";
import type { AppConfig } from "../common/config/config";
import { AppError } from "../common/errors/app-error";
import { logErrorEvent, logEvent } from "../common/logging/logger";
import { isPlainObject } from "../common/validation/guards";
import type { UserRow } from "../db/schema";
import { ProviderAdapterError } from "../providers/provider.errors";
import { ProviderRegistryService } from "../providers/registry.service";
import { KeyResolverService } from "../providers/key-resolver.service";
import { CacheService } from "./cache.service";
import { parseSummaryOutput } from "./parser";
import { buildSystemPrompt, buildUserPrompt } from "./prompt";
import { QuotaService } from "./quota.service";

export const SUMMARY_MAX_TOKENS = 4096;

interface ValidatedSummaryInput {
  transcript: string;
  outputLanguage: OutputLanguage;
}

export interface SummaryRequestContext {
  requestId?: string;
}

@Injectable()
export class SummariesService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(ProviderRegistryService) private readonly registry: ProviderRegistryService,
    @Inject(CacheService) private readonly cache: CacheService,
    @Inject(QuotaService) private readonly quota: QuotaService,
    @Inject(KeyResolverService) private readonly keyResolver: KeyResolverService,
  ) {}

  /** Manual input guards and transcript normalization (§6.1). */
  validateInput(body: unknown): ValidatedSummaryInput {
    if (!isPlainObject(body)) {
      throw AppError.validation(["body"], "Request body must be a JSON object");
    }
    if (typeof body.text !== "string") {
      throw AppError.validation(["text"], "Text must be a string");
    }
    const text = body.text;
    // Raw UTF-16 length check uses the received string, not trimmed length.
    if (text.length > this.config.maxInputChars) {
      throw new AppError("INPUT_TOO_LONG", undefined, { max: this.config.maxInputChars });
    }
    if (text.trim().length === 0) {
      throw new AppError("EMPTY_INPUT");
    }
    if (!isOutputLanguage(body.outputLanguage)) {
      throw new AppError("INVALID_OUTPUT_LANGUAGE");
    }
    const transcript = text.trim().replace(/\r\n?/g, "\n");
    return {
      transcript,
      outputLanguage: body.outputLanguage,
    };
  }

  /**
   * Executes the fixed pipeline: validate -> cache lookup -> key resolution ->
   * atomic quota reserve (server/synthetic key only) -> exactly one OpenCode
   * provider call -> parse/validate/normalize -> best-effort cache write ->
   * response. Provider ("opencode") and model are server-configured and never
   * chosen by the client. Cache hits require no key, quota, or provider call
   * and work at quota 0.
   */
  async summarize(
    user: UserRow,
    body: unknown,
    context: SummaryRequestContext = {},
  ): Promise<SummaryResponse> {
    const startedAt = Date.now();
    const provider = this.registry.getProviderId();
    const model = this.registry.getModel();
    let providerForLog: string | undefined;
    let modelForLog: string | undefined;
    let cacheForLog: "hit" | "miss" | undefined;

    const logOutcome = (outcome: string, extra: Record<string, string | number | boolean> = {}): void => {
      logEvent({
        event: "summary_outcome",
        requestId: context.requestId,
        userId: user.id,
        provider: providerForLog,
        model: modelForLog,
        cache: cacheForLog,
        outcome,
        latencyMs: Date.now() - startedAt,
        ...extra,
      });
    };

    try {
      const input = this.validateInput(body);
      providerForLog = provider;
      modelForLog = model;

      // Step 2: canonical cache lookup precedes key resolution and quota.
      const cacheKey = this.cache.buildKey(
        user.id,
        input.transcript,
        input.outputLanguage,
        provider,
        model,
      );
      const cached = await this.cache.lookup(user.id, cacheKey);
      if (cached) {
        cacheForLog = "hit";
        const usage = await this.quota.getUsage(user.id);
        const response: SummaryResponse = {
          summary: cached.summary,
          tasks: cached.tasksJson,
          meta: {
            provider,
            model,
            outputLanguage: input.outputLanguage,
            detectedLanguage: cached.detectedLanguage,
            cached: true,
            usedOwnKey: false,
            requestsRemaining: usage.remaining,
            requestLimit: usage.limit,
          },
        };
        logOutcome("success", { usedOwnKey: false });
        return response;
      }
      cacheForLog = "miss";

      // Step 3: resolve key (user -> server -> mock synthetic -> missing).
      const resolvedKey = await this.keyResolver.resolve(user.id);

      // Step 4: server/synthetic keys atomically reserve one quota unit; own keys bypass.
      let quotaReserved = false;
      if (!resolvedKey.usedOwnKey) {
        await this.quota.reserve(user.id);
        quotaReserved = true;
      }

      // Steps 5-7: exactly one provider call, parse/validate/normalize; failures refund.
      let parsedOutput;
      try {
        const adapter = this.registry.getAdapter();
        const providerResult = await adapter.generateSummary({
          systemPrompt: buildSystemPrompt(input.outputLanguage),
          userPrompt: buildUserPrompt(input.transcript),
          model,
          maxTokens: SUMMARY_MAX_TOKENS,
          timeoutMs: this.config.aiTimeoutMs,
          apiKey: resolvedKey.apiKey,
        });
        try {
          parsedOutput = parseSummaryOutput(providerResult.text);
        } catch {
          throw new AppError("AI_INVALID_RESPONSE");
        }
      } catch (error) {
        if (quotaReserved) {
          try {
            await this.quota.refund(user.id);
          } catch (refundError) {
            logErrorEvent({
              event: "quota_refund_failed",
              requestId: context.requestId,
              userId: user.id,
              errorName: refundError instanceof Error ? refundError.name : "UnknownError",
            });
          }
        }
        if (error instanceof AppError) throw error;
        if (error instanceof ProviderAdapterError) {
          // Log only the sanitized error code and upstream HTTP status, never
          // provider bodies/messages or credentials.
          logEvent({
            event: "provider_outcome",
            requestId: context.requestId,
            userId: user.id,
            provider,
            model,
            code: error.code,
            upstreamStatus: error.upstreamStatus,
          });
          throw new AppError(error.code);
        }
        // Sanitized catch-all for any unexpected adapter failure (still one call, refunded).
        throw new AppError("AI_PROVIDER_ERROR");
      }

      // Step 8: best-effort insert-or-ignore cache write; quota stays reserved.
      try {
        await this.cache.store({
          userId: user.id,
          cacheKey,
          summary: parsedOutput.summary,
          tasks: parsedOutput.tasks,
          provider,
          model,
          outputLanguage: input.outputLanguage,
          detectedLanguage: parsedOutput.detectedLanguage,
        });
      } catch (storeError) {
        logErrorEvent({
          event: "cache_store_failed",
          requestId: context.requestId,
          userId: user.id,
          provider,
          model,
          errorName: storeError instanceof Error ? storeError.name : "UnknownError",
        });
      }

      // Step 9: response with current usage snapshot.
      const usage = await this.quota.getUsage(user.id);
      const response: SummaryResponse = {
        summary: parsedOutput.summary,
        tasks: parsedOutput.tasks,
        meta: {
          provider,
          model,
          outputLanguage: input.outputLanguage,
          detectedLanguage: parsedOutput.detectedLanguage,
          cached: false,
          usedOwnKey: resolvedKey.usedOwnKey,
          requestsRemaining: usage.remaining,
          requestLimit: usage.limit,
        },
      };
      logOutcome("success", { usedOwnKey: resolvedKey.usedOwnKey });
      return response;
    } catch (error) {
      const code = error instanceof AppError ? error.code : "INTERNAL_ERROR";
      logOutcome(code);
      throw error;
    }
  }
}

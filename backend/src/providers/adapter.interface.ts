export interface TokenUsage {
  inputTokens?: number;
  outputTokens?: number;
}

export interface GenerateSummaryInput {
  systemPrompt: string;
  userPrompt: string;
  model: string;
  maxTokens: number;
  timeoutMs: number;
  apiKey: string;
}

export interface GenerateSummaryResult {
  text: string;
  usage?: TokenUsage;
}

/** Provider-agnostic boundary; all provider-specific behavior lives in adapters. */
export interface SummaryProviderAdapter {
  generateSummary(input: GenerateSummaryInput): Promise<GenerateSummaryResult>;
}

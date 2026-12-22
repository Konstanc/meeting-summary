import type { OutputLanguage, ProviderId, UiLanguage } from "./constants";
import type { ErrorDetails } from "./errors";

export type KeySource = "user" | "server" | null;

export interface ProviderStatus {
  available: boolean;
  keySource: KeySource;
  userKeyLast4: string | null;
  /** Fixed server-configured model sent to the OpenCode OpenAI-compatible endpoint. */
  model: string;
}

export interface UsageInfo {
  limit: number;
  used: number;
  remaining: number;
}

export interface LimitsInfo {
  maxInputChars: number;
  outputLanguages: OutputLanguage[];
}

export interface MeResponse {
  id: string;
  username: string;
  uiLanguage: UiLanguage;
  provider: ProviderStatus;
  usage: UsageInfo;
  limits: LimitsInfo;
}

export interface RegisterRequest {
  username: string;
  password: string;
  uiLanguage?: UiLanguage;
}

export interface LoginRequest {
  username: string;
  password: string;
}

export interface UpdateProfileRequest {
  uiLanguage?: UiLanguage;
}

export interface PutProviderKeyRequest {
  apiKey: string;
}

export interface SummarizeRequest {
  text: string;
  outputLanguage: OutputLanguage;
}

export interface SummaryTask {
  title: string;
  owner: string | null;
  deadline: string | null;
}

export interface SummaryMeta {
  provider: ProviderId;
  model: string;
  outputLanguage: OutputLanguage;
  detectedLanguage: string;
  cached: boolean;
  usedOwnKey: boolean;
  requestsRemaining: number;
  requestLimit: number;
}

export interface SummaryResponse {
  summary: string;
  tasks: SummaryTask[];
  meta: SummaryMeta;
}

export interface HealthResponse {
  status: "ok";
}

export type ErrorEnvelope = {
  error: {
    code: string;
    message: string;
    details?: ErrorDetails;
  };
};

import type {
  LoginRequest,
  MeResponse,
  ProviderId,
  PutProviderKeyRequest,
  RegisterRequest,
  SummarizeRequest,
  SummaryResponse,
  UpdateProfileRequest,
} from "@meeting-summary/shared";
import { apiRequest } from "./client";

export function getMe(): Promise<MeResponse> {
  // Boot handles 401 itself (unauthenticated state) so it must not trigger the global handler.
  return apiRequest<MeResponse>("/auth/me", { notifyUnauthorized: false });
}

export function register(body: RegisterRequest): Promise<MeResponse> {
  return apiRequest<MeResponse>("/auth/register", { method: "POST", body });
}

export function login(body: LoginRequest): Promise<MeResponse> {
  return apiRequest<MeResponse>("/auth/login", { method: "POST", body });
}

/** POST /auth/logout is bodyless but still sends Content-Type: application/json. */
export function logout(): Promise<void> {
  return apiRequest<void>("/auth/logout", { method: "POST" });
}

export function updateProfile(body: UpdateProfileRequest): Promise<MeResponse> {
  return apiRequest<MeResponse>("/users/me", { method: "PATCH", body });
}

export function putProviderKey(provider: ProviderId, apiKey: string): Promise<MeResponse> {
  const body: PutProviderKeyRequest = { apiKey };
  return apiRequest<MeResponse>(`/users/me/provider-keys/${encodeURIComponent(provider)}`, {
    method: "PUT",
    body,
  });
}

export function deleteProviderKey(provider: ProviderId): Promise<MeResponse> {
  return apiRequest<MeResponse>(`/users/me/provider-keys/${encodeURIComponent(provider)}`, {
    method: "DELETE",
  });
}

export function summarize(body: SummarizeRequest): Promise<SummaryResponse> {
  return apiRequest<SummaryResponse>("/summaries", { method: "POST", body });
}

import { useCallback, useState } from "react";
import {
  isProviderId,
  type FrontendErrorCode,
  type ProviderId,
  type ProviderStatus,
  type UpdateProfileRequest,
} from "@meeting-summary/shared";
import { ApiError } from "../../api/client";
import { updateProfile } from "../../api/endpoints";
import { useAuth } from "../../auth/AuthContext";
import { usePending } from "../../lib/usePending";

interface PendingSelection {
  provider: ProviderId;
  model: string;
}

export interface ProviderPreferencesState {
  provider: ProviderId;
  model: string;
  models: string[];
  providers: Record<ProviderId, ProviderStatus> | null;
  providerStatus: ProviderStatus | undefined;
  pending: boolean;
  error: FrontendErrorCode | null;
  clearError: () => void;
  changeProvider: (value: string) => Promise<void>;
  changeModel: (value: string) => Promise<void>;
}

/**
 * Shared provider/model preference logic for Workspace and Settings.
 * Provider changes optimistically select the new provider's default model and PATCH
 * only preferredProvider (so the server resets the stored model preference to unset).
 */
export function useProviderPreferences(): ProviderPreferencesState {
  const { me, applyScopedMe, getAuthEpoch } = useAuth();
  const [pendingSelection, setPendingSelection] = useState<PendingSelection | null>(null);
  const [error, setError] = useState<FrontendErrorCode | null>(null);
  const { pending, run } = usePending();

  const provider: ProviderId = pendingSelection?.provider ?? me?.preferredProvider ?? "openai";
  const providerStatus = me?.providers[provider];
  const models = providerStatus?.models ?? [];
  const effectiveModel = me
    ? models.includes(me.preferredModel)
      ? me.preferredModel
      : models[0] ?? me.preferredModel
    : "";
  const model = pendingSelection?.model ?? effectiveModel;

  const clearError = useCallback(() => setError(null), []);

  const persistSelection = useCallback(
    async (selection: PendingSelection, patch: UpdateProfileRequest): Promise<void> => {
      const epoch = getAuthEpoch();
      setError(null);
      setPendingSelection(selection);
      try {
        const updated = await updateProfile(patch);
        applyScopedMe(updated, { kind: "preferences" }, epoch);
      } catch (caught) {
        setError(caught instanceof ApiError ? caught.code : "UNKNOWN_ERROR");
      } finally {
        setPendingSelection(null);
      }
    },
    [applyScopedMe, getAuthEpoch],
  );

  const changeProvider = useCallback(
    async (value: string): Promise<void> => {
      await run(true, async () => {
        if (!me || !isProviderId(value)) return;
        if (value === provider) return;

        const firstModel = me.providers[value]?.models[0] ?? "";
        await persistSelection(
          { provider: value, model: firstModel },
          { preferredProvider: value },
        );
      });
    },
    [me, persistSelection, provider, run],
  );

  const changeModel = useCallback(
    async (value: string): Promise<void> => {
      await run(true, async () => {
        if (!me) return;
        if (!models.includes(value) || value === model) return;

        await persistSelection({ provider, model: value }, { preferredModel: value });
      });
    },
    [me, model, models, persistSelection, provider, run],
  );

  return {
    provider,
    model,
    models,
    providers: me?.providers ?? null,
    providerStatus,
    pending,
    error,
    clearError,
    changeProvider,
    changeModel,
  };
}

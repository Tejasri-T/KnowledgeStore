import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';

import {
  AppButton,
  AppInput,
  AppText,
  Chip,
  ConfirmDialog,
} from '@/components';
import type {
  EmbeddingProviderConfig,
  EmbeddingProviderId,
  SearchMode,
} from '@/data/repositories/types';
import { useTheme } from '@/hooks/use-theme';
import { useToast } from '@/hooks/use-toast';
import {
  acceptVectorSearchConsent,
  createEmbeddingApiAdapter,
  deleteAllLocalEmbeddings,
  EMBEDDING_PROVIDER_PRESETS,
  estimateDeltaCostUsd,
  getEmbeddingApiKey,
  isPersistentSecretStorageSupported,
  listEmbeddingApiKeys,
  rebuildAllEmbeddings,
  refreshEmbeddingStatusCounts,
  removeEmbeddingApiKey,
  retryFailedEmbeddings,
  saveEmbeddingApiKey,
  setDefaultSearchMode,
  setVectorSearchEnabled,
  syncNow,
  updateEmbeddingProviderConfig,
  validateCustomBaseUrl,
  type StoredApiKeyMeta,
} from '@/services/embedding';
import { useSearchStore } from '@/store/search-store';
import { formatDisplayDateTime } from '@/utils/date';
import { buildEmbeddingModelKey } from '@/utils/hash';
import type { CustomThresholdPreset } from '@/utils/vector';

const PROVIDER_ORDER: readonly EmbeddingProviderId[] = [
  'gemini',
  'openai',
  'custom',
];

const THRESHOLD_OPTIONS: readonly {
  value: CustomThresholdPreset;
  label: string;
}[] = [
  { value: 'strict', label: 'Strict' },
  { value: 'balanced', label: 'Balanced' },
  { value: 'broad', label: 'Broad' },
];

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

function formatCostEstimate(usd: number | null): string {
  if (usd === null) {
    return 'Cost depends on your custom endpoint';
  }
  if (usd === 0) {
    return 'Est. $0.0000';
  }
  if (usd < 0.001) {
    return 'Est. < $0.001';
  }
  return `Est. $${usd.toFixed(4)}`;
}

export function VectorSearchSettingsSection() {
  const { borderWidth, colors, radius, shadows, spacing } = useTheme();
  const toast = useToast();

  const vectorSearchEnabled = useSearchStore((s) => s.vectorSearchEnabled);
  const consentAccepted = useSearchStore((s) => s.consentAccepted);
  const searchMode = useSearchStore((s) => s.searchMode);
  const providerConfig = useSearchStore((s) => s.providerConfig);
  const hasApiKey = useSearchStore((s) => s.hasApiKey);
  const syncStatus = useSearchStore((s) => s.syncStatus);
  const pausedReason = useSearchStore((s) => s.pausedReason);
  const lastSyncError = useSearchStore((s) => s.lastSyncError);
  const statusCounts = useSearchStore((s) => s.statusCounts);

  const [modelIdDraft, setModelIdDraft] = useState(providerConfig.modelId);
  const [customUrlDraft, setCustomUrlDraft] = useState(
    providerConfig.customBaseUrl
  );
  const [customDimsDraft, setCustomDimsDraft] = useState(
    providerConfig.dimensions !== null ? String(providerConfig.dimensions) : ''
  );
  const [keyNameDraft, setKeyNameDraft] = useState('');
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [savedKeys, setSavedKeys] = useState<StoredApiKeyMeta[]>([]);
  const [keyToRemove, setKeyToRemove] = useState<StoredApiKeyMeta | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);
  const [savingKey, setSavingKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const [consentDialogVisible, setConsentDialogVisible] = useState(false);
  const [rebuildDialogVisible, setRebuildDialogVisible] = useState(false);
  const [deleteAllDialogVisible, setDeleteAllDialogVisible] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  useEffect(() => {
    setModelIdDraft(providerConfig.modelId);
    setCustomUrlDraft(providerConfig.customBaseUrl);
    setCustomDimsDraft(
      providerConfig.dimensions !== null ? String(providerConfig.dimensions) : ''
    );
  }, [
    providerConfig.provider,
    providerConfig.modelId,
    providerConfig.customBaseUrl,
    providerConfig.dimensions,
  ]);

  useEffect(() => {
    let cancelled = false;
    void listEmbeddingApiKeys(providerConfig.provider)
      .then((keys) => {
        if (!cancelled) {
          setSavedKeys(keys);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSavedKeys([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [providerConfig.provider]);

  useEffect(() => {
    void refreshEmbeddingStatusCounts();
  }, [providerConfig.provider, providerConfig.modelId, providerConfig.dimensions]);

  const activePreset = EMBEDDING_PROVIDER_PRESETS[providerConfig.provider];
  const deltaItemCount =
    statusCounts.unindexed +
    statusCounts.contentChanged +
    statusCounts.modelChanged +
    statusCounts.pendingActive;
  const estCostUsd = estimateDeltaCostUsd(
    providerConfig.provider,
    providerConfig.modelId,
    statusCounts.estimatedDeltaTokens
  );

  const handleToggleEnabled = useCallback(
    async (next: boolean) => {
      if (next && !consentAccepted) {
        setConsentDialogVisible(true);
        return;
      }
      try {
        await setVectorSearchEnabled(next);
        toast.show({
          message: next
            ? 'Vector Search enabled.'
            : 'Vector Search paused. Local embeddings were kept.',
          variant: 'success',
        });
      } catch (error) {
        toast.show({
          message: getErrorMessage(error, 'Could not update setting.'),
          variant: 'error',
        });
      }
    },
    [consentAccepted, toast]
  );

  const handleAcceptConsent = useCallback(async () => {
    setConsentDialogVisible(false);
    try {
      await acceptVectorSearchConsent();
      await setVectorSearchEnabled(true);
      toast.show({ message: 'Vector Search enabled.', variant: 'success' });
    } catch (error) {
      toast.show({
        message: getErrorMessage(error, 'Could not save consent.'),
        variant: 'error',
      });
    }
  }, [toast]);

  const handleSelectProvider = useCallback(
    async (nextProvider: EmbeddingProviderId) => {
      if (nextProvider === providerConfig.provider) {
        return;
      }
      const preset = EMBEDDING_PROVIDER_PRESETS[nextProvider];
      const nextConfig: EmbeddingProviderConfig = {
        provider: nextProvider,
        modelId: preset.defaultModelId,
        dimensions: preset.defaultDimensions,
        customBaseUrl:
          nextProvider === 'custom' ? providerConfig.customBaseUrl : '',
        customThresholdPreset: providerConfig.customThresholdPreset,
      };
      setTestResult(null);
      setKeyNameDraft('');
      setApiKeyDraft('');
      try {
        const { modelChanged } = await updateEmbeddingProviderConfig(nextConfig);
        if (modelChanged) {
          toast.show({
            message: `Switched to ${preset.label}. Re-index to search with this model.`,
            variant: 'info',
          });
        }
      } catch (error) {
        toast.show({
          message: getErrorMessage(error, 'Could not switch provider.'),
          variant: 'error',
        });
      }
    },
    [providerConfig, toast]
  );

  const handleSelectDimensions = useCallback(
    async (dims: number) => {
      if (dims === providerConfig.dimensions) {
        return;
      }
      setTestResult(null);
      try {
        await updateEmbeddingProviderConfig({
          ...providerConfig,
          dimensions: dims,
        });
        toast.show({
          message: `Output dimensions set to ${dims}. Re-index required.`,
          variant: 'info',
        });
      } catch (error) {
        toast.show({
          message: getErrorMessage(error, 'Could not update dimensions.'),
          variant: 'error',
        });
      }
    },
    [providerConfig, toast]
  );

  const handleSelectCustomThreshold = useCallback(
    async (preset: CustomThresholdPreset) => {
      if (preset === providerConfig.customThresholdPreset) {
        return;
      }
      try {
        await updateEmbeddingProviderConfig({
          ...providerConfig,
          customThresholdPreset: preset,
        });
      } catch (error) {
        toast.show({
          message: getErrorMessage(error, 'Could not update sensitivity.'),
          variant: 'error',
        });
      }
    },
    [providerConfig, toast]
  );

  const handleSaveProviderFields = useCallback(async () => {
    const nextModel = modelIdDraft.trim();
    if (nextModel.length === 0) {
      toast.show({ message: 'Model ID cannot be empty.', variant: 'error' });
      return;
    }

    let nextUrl = providerConfig.customBaseUrl;
    let nextDims = providerConfig.dimensions;

    if (providerConfig.provider === 'custom') {
      const urlCheck = validateCustomBaseUrl(customUrlDraft);
      if (!urlCheck.valid) {
        toast.show({ message: urlCheck.error, variant: 'error' });
        return;
      }
      nextUrl = urlCheck.normalizedUrl;

      const trimmedDims = customDimsDraft.trim();
      if (trimmedDims.length === 0) {
        nextDims = null;
      } else if (/^\d+$/.test(trimmedDims) && Number.parseInt(trimmedDims, 10) > 0) {
        nextDims = Number.parseInt(trimmedDims, 10);
      } else {
        toast.show({
          message: 'Dimensions must be a positive integer or blank for auto.',
          variant: 'error',
        });
        return;
      }
    }

    const prevKey = buildEmbeddingModelKey({
      provider: providerConfig.provider,
      modelId: providerConfig.modelId,
      dimensions: providerConfig.dimensions,
      customBaseUrl: providerConfig.customBaseUrl,
    });
    const nextKey = buildEmbeddingModelKey({
      provider: providerConfig.provider,
      modelId: nextModel,
      dimensions: nextDims,
      customBaseUrl: nextUrl,
    });

    setSavingConfig(true);
    setTestResult(null);
    try {
      await updateEmbeddingProviderConfig({
        ...providerConfig,
        modelId: nextModel,
        customBaseUrl: nextUrl,
        dimensions: nextDims,
      });
      toast.show({
        message:
          prevKey !== nextKey
            ? 'Model configuration saved. Re-index is required for the new vector space.'
            : 'Configuration saved.',
        variant: prevKey !== nextKey ? 'info' : 'success',
      });
    } catch (error) {
      toast.show({
        message: getErrorMessage(error, 'Could not save model configuration.'),
        variant: 'error',
      });
    } finally {
      setSavingConfig(false);
    }
  }, [
    modelIdDraft,
    customUrlDraft,
    customDimsDraft,
    providerConfig,
    toast,
  ]);

  const handleSaveApiKey = useCallback(async () => {
    const trimmedName = keyNameDraft.trim();
    const trimmedKey = apiKeyDraft.trim();
    if (trimmedName.length === 0) {
      toast.show({ message: 'Enter a name for this API key.', variant: 'error' });
      return;
    }
    if (trimmedKey.length === 0) {
      toast.show({ message: 'Enter an API key.', variant: 'error' });
      return;
    }

    setSavingKey(true);
    setTestResult(null);
    try {
      const updatedKeys = await saveEmbeddingApiKey(providerConfig.provider, {
        name: trimmedName,
        apiKey: trimmedKey,
      });
      setSavedKeys(updatedKeys);
      setKeyNameDraft('');
      setApiKeyDraft('');
      toast.show({
        message: `Added "${trimmedName}" as the active key. Previous keys were kept.`,
        variant: 'success',
      });
    } catch (error) {
      toast.show({
        message: getErrorMessage(error, 'Could not save API key.'),
        variant: 'error',
      });
    } finally {
      setSavingKey(false);
    }
  }, [keyNameDraft, apiKeyDraft, providerConfig.provider, toast]);

  const handleConfirmRemoveKey = useCallback(async () => {
    const target = keyToRemove;
    setKeyToRemove(null);
    if (!target) {
      return;
    }
    setTestResult(null);
    try {
      const remaining = await removeEmbeddingApiKey(
        providerConfig.provider,
        target.id
      );
      setSavedKeys(remaining);
      toast.show({
        message:
          remaining.length > 0
            ? `Removed "${target.name}". Using "${remaining[0].name}" as active.`
            : `Removed "${target.name}". Sync paused; your library and embeddings were kept.`,
        variant: 'info',
      });
    } catch (error) {
      toast.show({
        message: getErrorMessage(error, 'Could not remove API key.'),
        variant: 'error',
      });
    }
  }, [keyToRemove, providerConfig.provider, toast]);

  const handleTestConnection = useCallback(async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const pendingKey = apiKeyDraft.trim();
      const storedKey =
        pendingKey.length > 0
          ? pendingKey
          : await getEmbeddingApiKey(providerConfig.provider);

      const testConfig: EmbeddingProviderConfig = {
        ...providerConfig,
        modelId: modelIdDraft.trim() || providerConfig.modelId,
        customBaseUrl:
          providerConfig.provider === 'custom'
            ? customUrlDraft.trim()
            : providerConfig.customBaseUrl,
      };

      const adapter = createEmbeddingApiAdapter(testConfig, storedKey);
      const result = await adapter.testConnection();
      setTestResult({
        ok: true,
        message: `Connected successfully (${result.dimensions} dimensions).`,
      });
    } catch (error) {
      setTestResult({
        ok: false,
        message: getErrorMessage(error, 'Connection test failed.'),
      });
    } finally {
      setTesting(false);
    }
  }, [apiKeyDraft, providerConfig, modelIdDraft, customUrlDraft]);

  const handleSelectSearchMode = useCallback(
    async (mode: SearchMode) => {
      if (mode === searchMode) {
        return;
      }
      try {
        await setDefaultSearchMode(mode);
      } catch (error) {
        toast.show({
          message: getErrorMessage(error, 'Could not save default search mode.'),
          variant: 'error',
        });
      }
    },
    [searchMode, toast]
  );

  const handleRetryFailed = useCallback(async () => {
    setBusyAction('retry');
    try {
      const count = await retryFailedEmbeddings();
      toast.show({
        message:
          count > 0
            ? `Queued ${count} failed ${count === 1 ? 'item' : 'items'} for retry.`
            : 'No failed items to retry.',
        variant: 'info',
      });
    } catch (error) {
      toast.show({
        message: getErrorMessage(error, 'Could not retry failed embeddings.'),
        variant: 'error',
      });
    } finally {
      setBusyAction(null);
    }
  }, [toast]);

  const handleConfirmRebuild = useCallback(async () => {
    setRebuildDialogVisible(false);
    setBusyAction('rebuild');
    try {
      await rebuildAllEmbeddings();
      toast.show({
        message: 'Rebuild started from scratch.',
        variant: 'info',
      });
    } catch (error) {
      toast.show({
        message: getErrorMessage(error, 'Could not rebuild index.'),
        variant: 'error',
      });
    } finally {
      setBusyAction(null);
    }
  }, [toast]);

  const handleConfirmDeleteAll = useCallback(async () => {
    setDeleteAllDialogVisible(false);
    setBusyAction('delete');
    try {
      const removed = await deleteAllLocalEmbeddings();
      toast.show({
        message: `Deleted ${removed} local ${removed === 1 ? 'embedding' : 'embeddings'}.`,
        variant: 'success',
      });
    } catch (error) {
      toast.show({
        message: getErrorMessage(error, 'Could not delete local embeddings.'),
        variant: 'error',
      });
    } finally {
      setBusyAction(null);
    }
  }, [toast]);

  const customUrlValidation =
    providerConfig.provider === 'custom'
      ? validateCustomBaseUrl(customUrlDraft)
      : null;

  const statusBannerText = (() => {
    if (!vectorSearchEnabled) return null;
    if (pausedReason === 'auth') {
      return {
        tone: 'danger' as const,
        text:
          lastSyncError ??
          'Authentication failed. Check your API key to resume syncing.',
      };
    }
    if (pausedReason === 'offline') {
      return {
        tone: 'warning' as const,
        text: 'Offline — sync is paused and will resume automatically when you reconnect.',
      };
    }
    if (pausedReason === 'rate_limited') {
      return {
        tone: 'warning' as const,
        text: lastSyncError ?? 'Rate limit reached. Sync will retry automatically.',
      };
    }
    if (pausedReason === 'missing_key') {
      return {
        tone: 'warning' as const,
        text: `Add your ${activePreset.label} API key below to start indexing.`,
      };
    }
    if (pausedReason === 'no_consent') {
      return {
        tone: 'warning' as const,
        text: 'Accept privacy & billing consent to start indexing.',
      };
    }
    if (syncStatus === 'syncing') {
      return {
        tone: 'info' as const,
        text: 'Syncing embeddings in the foreground...',
      };
    }
    return null;
  })();

  const hasUnsavedConfigDraft =
    modelIdDraft.trim() !== providerConfig.modelId ||
    (providerConfig.provider === 'custom' &&
      (customUrlDraft.trim() !== providerConfig.customBaseUrl ||
        customDimsDraft.trim() !==
          (providerConfig.dimensions !== null
            ? String(providerConfig.dimensions)
            : '')));

  return (
    <View style={{ gap: spacing.xs }}>
      <AppText
        variant="micro"
        color="textMuted"
        style={{ paddingHorizontal: spacing.xs, textTransform: 'uppercase' }}
      >
        Vector Search (BYOK API)
      </AppText>

      <View
        style={{
          backgroundColor: colors.surface,
          borderRadius: radius.lg,
          borderCurve: 'continuous',
          borderWidth: borderWidth.crisp,
          borderColor: colors.borderStrong,
          padding: spacing.lg,
          gap: spacing.md,
          boxShadow: shadows.card,
        }}
      >
        <View style={styles.toggleRow}>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="bodyMedium">Enable Vector Search</AppText>
            <AppText variant="caption" color="textMuted">
              Find conceptually similar items using your own embedding API key.
              Disabling pauses sync and keeps local embeddings.
            </AppText>
          </View>
          <Switch
            value={vectorSearchEnabled}
            onValueChange={(next) => void handleToggleEnabled(next)}
            trackColor={{ false: colors.borderStrong, true: colors.accent }}
            thumbColor={colors.surface}
            accessibilityLabel="Enable Vector Search"
          />
        </View>

        {!isPersistentSecretStorageSupported() ? (
          <AppText variant="caption" color="warning">
            Web note: API keys are kept in session memory only and cleared on reload.
          </AppText>
        ) : null}

        {statusBannerText ? (
          <View
            style={[
              styles.banner,
              {
                backgroundColor:
                  statusBannerText.tone === 'danger'
                    ? colors.dangerSoft
                    : statusBannerText.tone === 'warning'
                      ? colors.warningSoft
                      : colors.accentSoft,
                borderColor:
                  statusBannerText.tone === 'danger'
                    ? colors.danger
                    : statusBannerText.tone === 'warning'
                      ? colors.warning
                      : colors.accent,
                borderWidth: borderWidth.hairline,
                borderRadius: radius.md,
                borderCurve: 'continuous',
                padding: spacing.md,
                gap: spacing.sm,
              },
            ]}
          >
            <Ionicons
              name={
                statusBannerText.tone === 'danger'
                  ? 'alert-circle-outline'
                  : statusBannerText.tone === 'warning'
                    ? 'warning-outline'
                    : 'sync-outline'
              }
              size={18}
              color={
                statusBannerText.tone === 'danger'
                  ? colors.dangerText
                  : statusBannerText.tone === 'warning'
                    ? colors.text
                    : colors.accentText
              }
              accessible={false}
            />
            <AppText
              variant="caption"
              color={
                statusBannerText.tone === 'danger' ? 'dangerText' : 'text'
              }
              style={{ flex: 1 }}
            >
              {statusBannerText.text}
            </AppText>
          </View>
        ) : null}

        <View style={[styles.divider, { backgroundColor: colors.border }]} />

        <View style={{ gap: spacing.xs }}>
          <AppText variant="label">Provider Preset</AppText>
          <View style={[styles.chipRow, { gap: spacing.xs }]}>
            {PROVIDER_ORDER.map((id) => (
              <Chip
                key={id}
                label={EMBEDDING_PROVIDER_PRESETS[id].label}
                variant="filter"
                size="sm"
                selected={providerConfig.provider === id}
                onPress={() => void handleSelectProvider(id)}
              />
            ))}
          </View>
          <AppText variant="micro" color="textMuted">
            Changing provider, model, or dimensions requires re-indexing and may incur API costs. Replacing only the API key keeps existing embeddings.
          </AppText>
        </View>

        <View style={{ gap: spacing.sm }}>
          {providerConfig.provider === 'custom' ? (
            <AppInput
              label="Base URL (OpenAI-compatible)"
              value={customUrlDraft}
              onChangeText={setCustomUrlDraft}
              placeholder="https://api.example.com/v1"
              autoCapitalize="none"
              autoCorrect={false}
              helperText={
                customUrlValidation &&
                customUrlValidation.valid &&
                customUrlValidation.usesInsecureHttp
                  ? 'Warning: HTTP is unencrypted — use only for local/LAN testing.'
                  : 'HTTPS is recommended. Endpoint appends /embeddings.'
              }
              error={
                customUrlDraft.trim().length > 0 &&
                customUrlValidation &&
                !customUrlValidation.valid
                  ? customUrlValidation.error
                  : undefined
              }
            />
          ) : null}

          <AppInput
            label="Model ID"
            value={modelIdDraft}
            onChangeText={setModelIdDraft}
            placeholder={
              providerConfig.provider === 'gemini'
                ? 'gemini-embedding-2'
                : providerConfig.provider === 'openai'
                  ? 'text-embedding-3-small'
                  : 'e.g. nomic-embed-text'
            }
            autoCapitalize="none"
            autoCorrect={false}
          />

          {activePreset.selectableDimensions.length > 0 ? (
            <View style={{ gap: spacing.xs }}>
              <AppText variant="label">Output Dimensions</AppText>
              <View style={[styles.chipRow, { gap: spacing.xs }]}>
                {activePreset.selectableDimensions.map((dims) => (
                  <Chip
                    key={dims}
                    label={String(dims)}
                    variant="filter"
                    size="sm"
                    selected={providerConfig.dimensions === dims}
                    onPress={() => void handleSelectDimensions(dims)}
                  />
                ))}
              </View>
            </View>
          ) : (
            <AppInput
              label="Output Dimensions (optional)"
              value={customDimsDraft}
              onChangeText={setCustomDimsDraft}
              placeholder="Blank = model default (auto)"
              keyboardType="number-pad"
            />
          )}

          {providerConfig.provider === 'custom' ? (
            <View style={{ gap: spacing.xs }}>
              <AppText variant="label">Match Sensitivity</AppText>
              <View style={[styles.chipRow, { gap: spacing.xs }]}>
                {THRESHOLD_OPTIONS.map((opt) => (
                  <Chip
                    key={opt.value}
                    label={opt.label}
                    variant="filter"
                    size="sm"
                    selected={providerConfig.customThresholdPreset === opt.value}
                    onPress={() => void handleSelectCustomThreshold(opt.value)}
                  />
                ))}
              </View>
            </View>
          ) : null}

          {hasUnsavedConfigDraft ? (
            <AppButton
              title={savingConfig ? 'Saving...' : 'Save Model Settings'}
              variant="secondary"
              size="sm"
              loading={savingConfig}
              onPress={() => void handleSaveProviderFields()}
            />
          ) : null}
        </View>

        <View style={[styles.divider, { backgroundColor: colors.border }]} />

        <View style={{ gap: spacing.sm }}>
          <View style={styles.keyHeaderRow}>
            <AppText variant="label">
              {activePreset.label} API Keys
              {!activePreset.requiresApiKey ? ' (optional)' : ''}
            </AppText>
            <AppText
              variant="micro"
              color={hasApiKey ? 'success' : 'textMuted'}
            >
              {savedKeys.length > 0
                ? `${savedKeys.length} saved · using latest`
                : 'None saved'}
            </AppText>
          </View>

          {savedKeys.length > 0 ? (
            <View style={{ gap: spacing.xs }}>
              {savedKeys.map((entry, index) => {
                const isActive = index === 0;
                return (
                  <View
                    key={entry.id}
                    style={[
                      styles.savedKeyRow,
                      {
                        paddingHorizontal: spacing.md,
                        paddingVertical: spacing.sm,
                        gap: spacing.sm,
                        borderRadius: radius.md,
                        borderCurve: 'continuous',
                        borderWidth: borderWidth.hairline,
                        borderColor: isActive ? colors.accent : colors.border,
                        backgroundColor: isActive
                          ? colors.accentSoft
                          : colors.surfaceSubtle,
                      },
                    ]}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <View style={[styles.savedKeyTitleRow, { gap: spacing.xs }]}>
                        <AppText
                          variant="bodyMedium"
                          numberOfLines={1}
                          style={{ flexShrink: 1 }}
                        >
                          {entry.name}
                        </AppText>
                        {isActive ? (
                          <AppText variant="micro" color="accentText">
                            Active
                          </AppText>
                        ) : null}
                      </View>
                      <AppText variant="micro" color="textMuted">
                        Added {formatDisplayDateTime(entry.createdAt)}
                      </AppText>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove API key ${entry.name}`}
                      hitSlop={10}
                      onPress={() => setKeyToRemove(entry)}
                      style={({ pressed }) => [
                        styles.removeKeyIcon,
                        { opacity: pressed ? 0.55 : 1 },
                      ]}
                    >
                      <Ionicons
                        name="trash-outline"
                        size={18}
                        color={colors.dangerText}
                        accessible={false}
                      />
                    </Pressable>
                  </View>
                );
              })}
            </View>
          ) : null}

          <AppInput
            label="Key Name"
            value={keyNameDraft}
            onChangeText={setKeyNameDraft}
            placeholder={`e.g. Personal ${activePreset.label}`}
            autoCapitalize="words"
            autoCorrect={false}
          />

          <AppInput
            label="API Key"
            value={apiKeyDraft}
            onChangeText={setApiKeyDraft}
            placeholder={`Paste your ${activePreset.label} API key`}
            helperText="Adding a new key keeps existing keys saved and switches active usage to the latest key."
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
          />

          <View style={[styles.actionRow, { gap: spacing.sm }]}>
            <AppButton
              title={savingKey ? 'Adding...' : 'Add Key'}
              variant="primary"
              size="sm"
              loading={savingKey}
              disabled={
                keyNameDraft.trim().length === 0 ||
                apiKeyDraft.trim().length === 0
              }
              style={{ flex: 1 }}
              onPress={() => void handleSaveApiKey()}
            />
            <AppButton
              title={testing ? 'Testing...' : 'Test'}
              variant="secondary"
              size="sm"
              loading={testing}
              style={{ flex: 1 }}
              onPress={() => void handleTestConnection()}
            />
          </View>

          {testResult ? (
            <AppText
              variant="caption"
              color={testResult.ok ? 'success' : 'dangerText'}
            >
              {testResult.message}
            </AppText>
          ) : null}
        </View>

        <View style={[styles.divider, { backgroundColor: colors.border }]} />

        <View style={{ gap: spacing.xs }}>
          <AppText variant="label">Default Search Mode</AppText>
          <View style={[styles.chipRow, { gap: spacing.xs }]}>
            <Chip
              label="Normal (Keyword)"
              variant="filter"
              size="sm"
              selected={searchMode === 'normal'}
              onPress={() => void handleSelectSearchMode('normal')}
            />
            <Chip
              label="Vector (Semantic)"
              variant="filter"
              size="sm"
              selected={searchMode === 'vector'}
              disabled={!vectorSearchEnabled}
              onPress={() => void handleSelectSearchMode('vector')}
            />
          </View>
        </View>

        <View style={[styles.divider, { backgroundColor: colors.border }]} />

        <View style={{ gap: spacing.sm }}>
          <AppText variant="label">Local Embedding Index</AppText>
          <AppText variant="caption" color="textSecondary">
            {statusCounts.indexedActive} indexed · {statusCounts.unindexed} new ·{' '}
            {statusCounts.contentChanged} updated · {statusCounts.modelChanged}{' '}
            model-changed · {statusCounts.failedActive} failed
          </AppText>
          {deltaItemCount > 0 ? (
            <AppText variant="micro" color="textMuted">
              Pending delta: ~{statusCounts.estimatedDeltaTokens.toLocaleString()}{' '}
              tokens ({formatCostEstimate(estCostUsd)})
            </AppText>
          ) : (
            <AppText variant="micro" color="textMuted">
              All items are up to date for the active model.
            </AppText>
          )}

          <View style={[styles.actionRow, { gap: spacing.sm }]}>
            <AppButton
              title={syncStatus === 'syncing' ? 'Syncing...' : 'Sync Now'}
              variant="secondary"
              size="sm"
              disabled={!vectorSearchEnabled || syncStatus === 'syncing'}
              style={{ flex: 1 }}
              onPress={() => {
                syncNow();
                toast.show({ message: 'Checking for items to index...', variant: 'info' });
              }}
            />
            {statusCounts.failedActive > 0 ? (
              <AppButton
                title="Retry Failed"
                variant="secondary"
                size="sm"
                loading={busyAction === 'retry'}
                style={{ flex: 1 }}
                onPress={() => void handleRetryFailed()}
              />
            ) : null}
          </View>

          <View style={[styles.actionRow, { gap: spacing.sm }]}>
            <AppButton
              title="Rebuild Index"
              variant="ghost"
              size="sm"
              loading={busyAction === 'rebuild'}
              style={{ flex: 1 }}
              onPress={() => setRebuildDialogVisible(true)}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Delete all local embeddings"
              onPress={() => setDeleteAllDialogVisible(true)}
              style={({ pressed }) => [
                styles.deleteLink,
                { opacity: pressed ? 0.6 : 1, paddingHorizontal: spacing.sm },
              ]}
            >
              <AppText variant="caption" color="dangerText">
                Delete Local Embeddings
              </AppText>
            </Pressable>
          </View>
        </View>
      </View>

      <ConfirmDialog
        visible={consentDialogVisible}
        title="Enable Vector Search?"
        message={`Item name, description, and keywords are sent to ${activePreset.label} to generate embeddings. URLs and API keys are never sent or exported. Usage is billed to your ${activePreset.label} account.`}
        confirmLabel="I Agree & Enable"
        cancelLabel="Cancel"
        onConfirm={() => void handleAcceptConsent()}
        onCancel={() => setConsentDialogVisible(false)}
      />

      <ConfirmDialog
        visible={rebuildDialogVisible}
        title="Rebuild Embedding Index?"
        message="This deletes all local embeddings and re-indexes your entire library with the active model. This may incur API charges."
        confirmLabel="Rebuild"
        cancelLabel="Cancel"
        destructive
        onConfirm={() => void handleConfirmRebuild()}
        onCancel={() => setRebuildDialogVisible(false)}
      />

      <ConfirmDialog
        visible={deleteAllDialogVisible}
        title="Delete All Local Embeddings?"
        message="Removes all cached vectors from this device and clears pending sync jobs. Your saved items, categories, types, and collections are untouched."
        confirmLabel="Delete Embeddings"
        cancelLabel="Cancel"
        destructive
        onConfirm={() => void handleConfirmDeleteAll()}
        onCancel={() => setDeleteAllDialogVisible(false)}
      />

      <ConfirmDialog
        visible={keyToRemove !== null}
        title={`Remove "${keyToRemove?.name ?? 'API Key'}"?`}
        message={
          savedKeys.length > 1
            ? 'Only this key will be removed. Your other saved keys stay stored, and the next latest key will be used automatically.'
            : 'Pauses embedding sync immediately. Your saved items and existing local embeddings will be kept.'
        }
        confirmLabel="Remove Key"
        cancelLabel="Cancel"
        destructive
        onConfirm={() => void handleConfirmRemoveKey()}
        onCancel={() => setKeyToRemove(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  divider: {
    height: 1,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  keyHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  savedKeyRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  savedKeyTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  removeKeyIcon: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  deleteLink: {
    minHeight: 36,
    justifyContent: 'center',
    alignItems: 'center',
  },
});

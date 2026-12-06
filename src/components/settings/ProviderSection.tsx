import React, { useState, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import {
  Check,
  AlertCircle,
  RefreshCw,
  ChevronDown,
  Eye,
  EyeOff,
  Plus,
  Pencil,
  Trash2,
  X,
  Shield,
  KeyRound,
} from "lucide-react";
import { ProviderMark } from "../ui/ProviderMark";
import { ModelCombobox } from "../ui/ModelCombobox";
import { AppSettings } from "../../types/settings";
import { ApiKeyMetadata } from "../../types/keyring";
import { PROVIDERS, getProvider, inferProviderId } from "../../data/providers";
import { SectionHeader, CountBadge, IconButton } from "./primitives";

export interface ProviderProfile {
  id: string;
  providerId: string;
  maskedKey: string;
  primaryModel: string;
  fallbackModel: string | null;
  models?: string[];
  customUrl?: string;
  isActive: boolean;
  keyId?: string;
}

function getKeyringScopeId(providerId: string, profileId?: string | null): string {
  if (providerId.toLowerCase() === "custom" && profileId) {
    return `custom:${profileId}`;
  }
  return providerId;
}

function findProfileKeys<T extends { id: string; provider_id: string; masked: string }>(
  keys: T[],
  providerId: string,
  profileId: string | null | undefined,
  customCount: number,
  keyId?: string
): T[] {
  const normalizedProvider = providerId.toLowerCase();
  const scopeId = getKeyringScopeId(providerId, profileId).toLowerCase();

  if (keyId) {
    const exactById = keys.filter(
      (k) =>
        k.id === keyId &&
        (k.provider_id.toLowerCase() === scopeId ||
          (normalizedProvider === "custom" && k.provider_id.toLowerCase() === "custom"))
    );
    if (exactById.length > 0) {
      return exactById;
    }
  }

  if (normalizedProvider === "custom") {
    if (profileId) {
      const scoped = keys.filter((k) => k.provider_id.toLowerCase() === scopeId);
      if (scoped.length > 0) {
        return scoped;
      }
      if (customCount <= 1) {
        return keys.filter((k) => k.provider_id.toLowerCase() === "custom");
      }
      return [];
    }
    return customCount === 0
      ? keys.filter((k) => k.provider_id.toLowerCase() === "custom")
      : [];
  }

  return keys.filter((k) => k.provider_id.toLowerCase() === scopeId);
}

interface ProviderSectionProps {
  settings: AppSettings;
  onChange: (updated: Partial<AppSettings>) => void;
  onSave?: (committedSettings?: AppSettings) => void;
  onDiscard?: () => void;
  onProfilesCountChange?: (count: number) => void;
  quickStartRequest?: { providerId: string; nonce: number } | null;
  onQuickStartHandled?: () => void;
  modalOnly?: boolean;
}

function dedupeModels(list: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const trimmed = item?.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

function getProfileModels(profile: ProviderProfile): string[] {
  return dedupeModels([
    ...(profile.models || []),
    profile.primaryModel,
    profile.fallbackModel,
  ]);
}

const STORAGE_KEY = "exord_provider_profiles_v1";

export const ProviderSection: React.FC<ProviderSectionProps> = ({
  settings,
  onChange,
  onSave,
  onProfilesCountChange,
  quickStartRequest,
  onQuickStartHandled,
  modalOnly = false,
}) => {
  const { t } = useTranslation();

  const [profiles, setProfiles] = useState<ProviderProfile[]>([]);
  const [profilesLoaded, setProfilesLoaded] = useState<boolean>(false);
  const [modalOnlyError, setModalOnlyError] = useState<string | null>(null);
  const lastQuickStartNonceRef = useRef<number>(0);
  const [keyringKeys, setKeyringKeys] = useState<ApiKeyMetadata[]>([]);
  const savedProfilesRef = useRef<ProviderProfile[]>([]);
  const [tier, setTier] = useState<string>("free");
  const settingsRef = useRef<AppSettings>(settings);
  settingsRef.current = settings;

  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [modalProviderId, setModalProviderId] = useState<string>("openrouter");
  const [modalCustomUrl, setModalCustomUrl] = useState<string>("");
  const [modalKey, setModalKey] = useState<string>("");
  const [modalShowKey, setModalShowKey] = useState<boolean>(false);
  const [modalPrimaryModel, setModalPrimaryModel] = useState<string>("");
  const [modalFallbackModel, setModalFallbackModel] = useState<string>("");
  const [modalTesting, setModalTesting] = useState<boolean>(false);
  const [modalTestResult, setModalTestResult] = useState<{ success: boolean; msg: string } | null>(null);
  const [providerDropdownOpen, setProviderDropdownOpen] = useState<boolean>(false);
  const [modelRefreshTrigger, setModelRefreshTrigger] = useState<number>(0);

  const providerDropdownRef = useRef<HTMLDivElement>(null);
  const modalContentRef = useRef<HTMLDivElement>(null);

  const refreshKeyringKeys = async () => {
    try {
      const list = await invoke<ApiKeyMetadata[]>("list_api_keys");
      setKeyringKeys(list);
      return list;
    } catch {
      return [];
    }
  };

  useEffect(() => {
    invoke<string>("get_license_tier")
      .then(setTier)
      .catch(() => setTier("free"));
  }, []);

  const isFreeTier = tier === "free";
  const isLimitReached = isFreeTier && profiles.length >= 3;

  useEffect(() => {
    let isMounted = true;
    const initProfiles = async () => {
      const currentSettings = settingsRef.current;
      const keys = await refreshKeyringKeys();

      const enrichWithKeyMask = (list: ProviderProfile[]) => {
        const customCount = list.filter(
          (p) => p.providerId.toLowerCase() === "custom"
        ).length;
        return list.map((p) => {
          const matchingKeys = findProfileKeys(
            keys,
            p.providerId,
            p.id,
            customCount,
            p.keyId
          );
          const maskedKey =
            matchingKeys.length > 0
              ? matchingKeys[0].masked
              : p.maskedKey;
          const resolvedKeyId =
            matchingKeys.length > 0 ? matchingKeys[0].id : p.keyId;
          return {
            ...p,
            keyId: resolvedKeyId,
            maskedKey,
            models: dedupeModels([
              ...(p.models || []),
              p.primaryModel,
              p.fallbackModel,
            ]),
          };
        });
      };

      try {
        const backendProfiles = await invoke<ProviderProfile[]>("get_providers");
        if (Array.isArray(backendProfiles) && backendProfiles.length > 0) {
          if (!isMounted) return;
          const normalized = enrichWithKeyMask(backendProfiles);
          setProfiles(normalized);
          savedProfilesRef.current = JSON.parse(JSON.stringify(normalized));
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
          } catch {
            // Ignore storage quota errors
          }
          return;
        }
      } catch (err) {
        console.warn("get_providers invocation failed, falling back to localStorage:", err);
      }

      try {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (stored) {
          const parsed: ProviderProfile[] = JSON.parse(stored);
          if (Array.isArray(parsed) && parsed.length > 0) {
            const valid = parsed.filter((p) => {
              const def = getProvider(p.providerId);
              const isLocal = def && !def.requiresKey;
              const hasCustomScopedKeys = keys.some((k) =>
                k.provider_id.toLowerCase().startsWith("custom:")
              );
              const hasRealKey =
                isLocal ||
                findProfileKeys(
                  keys,
                  p.providerId,
                  p.id,
                  hasCustomScopedKeys ? 2 : 1,
                  p.keyId
                ).length > 0 ||
                (p.maskedKey &&
                  !p.maskedKey.toLowerCase().includes("no key") &&
                  p.maskedKey !== t("settings.keyring.not_configured") &&
                  p.maskedKey !== t("settings.provider.none_configured"));
              const hasModel = Boolean(p.primaryModel && p.primaryModel.trim());
              return hasRealKey && hasModel;
            });

            if (valid.length > 0) {
              if (!isMounted) return;
              const normalized = enrichWithKeyMask(valid);
              setProfiles(normalized);
              savedProfilesRef.current = JSON.parse(JSON.stringify(normalized));
              try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
              } catch {
                // Ignore storage quota errors
              }
              invoke("save_providers", { profiles: normalized }).catch(console.warn);
              return;
            }
          }
        }
      } catch {
        // Continue to settings fallback
      }

      let hasLegacyKey = false;
      try {
        hasLegacyKey = await invoke<boolean>("has_api_key");
      } catch {
        hasLegacyKey = false;
      }

      const activeId = inferProviderId(currentSettings.provider, currentSettings.custom_url);
      const activeDef = getProvider(activeId) ?? PROVIDERS[0];
      const providerPoolKeys = keys.filter((k) => {
        const kp = k.provider_id.toLowerCase();
        const activeLower = activeDef.id.toLowerCase();
        if (activeLower === "custom") {
          return kp === "custom" || kp.startsWith("custom:");
        }
        return kp === activeLower;
      });
      const hasConfiguredKey =
        !activeDef.requiresKey || providerPoolKeys.length > 0 || hasLegacyKey;

      if (hasConfiguredKey && currentSettings.model_id && currentSettings.model_id.trim()) {
        const masked = !activeDef.requiresKey
          ? t("settings.provider.local_no_key")
          : providerPoolKeys[0]?.masked || "sk-••••••••";
        const initialModels = dedupeModels([
          currentSettings.model_id,
          currentSettings.fallback_model_id,
        ]);

        const initialProfile: ProviderProfile = {
          id: `profile_${activeDef.id}_initial`,
          providerId: activeDef.id,
          maskedKey: masked,
          primaryModel: currentSettings.model_id,
          fallbackModel: currentSettings.fallback_model_id || null,
          models: initialModels,
          customUrl: currentSettings.custom_url || activeDef.baseUrl,
          isActive: true,
        };

        if (!isMounted) return;
        setProfiles([initialProfile]);
        savedProfilesRef.current = [initialProfile];
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify([initialProfile]));
        } catch {
          // Ignore storage quota errors
        }
        invoke("save_providers", { profiles: [initialProfile] }).catch(console.warn);
      } else {
        if (!isMounted) return;
        setProfiles([]);
        savedProfilesRef.current = [];
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify([]));
        } catch {
          // Ignore storage quota errors
        }
      }
    };

    initProfiles().finally(() => {
      if (isMounted) setProfilesLoaded(true);
    });
    return () => {
      isMounted = false;
    };
  }, [t]);

  useEffect(() => {
    if (profilesLoaded) {
      onProfilesCountChange?.(profiles.length);
    }
  }, [profilesLoaded, profiles.length, onProfilesCountChange]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        providerDropdownRef.current &&
        !providerDropdownRef.current.contains(e.target as Node)
      ) {
        setProviderDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isModalOpen) {
        handleCloseModal();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isModalOpen]);

  const availableProviders = PROVIDERS.filter((p) => !p.disabled);
  const modalDef = getProvider(modalProviderId) ?? PROVIDERS[0];

  const isEditing = Boolean(editingProfileId);
  const existingProfile = isEditing ? profiles.find((p) => p.id === editingProfileId) : null;
  const existingCustomCount = profiles.filter(
    (p) => p.providerId.toLowerCase() === "custom"
  ).length;
  const existingProviderHasKey =
    findProfileKeys(
      keyringKeys,
      modalProviderId,
      editingProfileId || undefined,
      existingCustomCount,
      existingProfile?.keyId
    ).length > 0 ||
    Boolean(
      existingProfile &&
      existingProfile.maskedKey &&
      !existingProfile.maskedKey.toLowerCase().includes("no key") &&
      existingProfile.maskedKey !== t("settings.keyring.not_configured") &&
      existingProfile.maskedKey !== t("settings.provider.none_configured")
    );
  const existingHasKey = existingProviderHasKey;

  const isKeyMissing = modalDef.requiresKey && !modalKey.trim() && (!isEditing || !existingHasKey);
  const isModelMissing = !modalPrimaryModel.trim();
  const isSaveDisabled = isKeyMissing || isModelMissing;
  const isTestDisabled = isKeyMissing || modalTesting;

  const openAddModalWithProvider = (providerId: string) => {
    if (isLimitReached) return;

    setEditingProfileId(null);
    setModalProviderId(providerId);
    setModalCustomUrl("");
    setModalKey("");
    setModalShowKey(false);
    setModalPrimaryModel("");
    setModalFallbackModel("");
    setModalTesting(false);
    setModalTestResult(null);
    setProviderDropdownOpen(false);
    const selectedDef = getProvider(providerId);
    if (selectedDef && !selectedDef.requiresKey) {
      setModelRefreshTrigger(Date.now());
    } else {
      setModelRefreshTrigger(0);
    }
    setIsModalOpen(true);
  };

  useEffect(() => {
    if (!quickStartRequest || !profilesLoaded) return;
    if (quickStartRequest.nonce === lastQuickStartNonceRef.current) return;
    lastQuickStartNonceRef.current = quickStartRequest.nonce;
    if (!isLimitReached) {
      setModalOnlyError(null);
      openAddModalWithProvider(quickStartRequest.providerId);
    } else if (modalOnly) {
      setModalOnlyError(t("settings.provider.limit_reached"));
    }
    onQuickStartHandled?.();
  }, [quickStartRequest, profilesLoaded, isLimitReached, modalOnly, onQuickStartHandled, t]);

  const handleOpenAddModal = () => {
    openAddModalWithProvider("openrouter");
  };

  const handleOpenEditModal = (profile: ProviderProfile) => {
    setEditingProfileId(profile.id);
    setModalProviderId(profile.providerId);
    setModalCustomUrl(profile.customUrl || "");
    setModalKey("");
    setModalShowKey(false);
    setModalPrimaryModel(profile.primaryModel);
    setModalFallbackModel(profile.fallbackModel || "");
    setModalTesting(false);
    setModalTestResult(null);
    setProviderDropdownOpen(false);
    setModelRefreshTrigger(Date.now());
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setEditingProfileId(null);
    setModalKey("");
    setModalShowKey(false);
    setModalPrimaryModel("");
    setModalFallbackModel("");
    setModalTesting(false);
    setModalTestResult(null);
    setProviderDropdownOpen(false);
    setModelRefreshTrigger(0);
  };

  const handleSelectModalProvider = (pId: string) => {
    setModalProviderId(pId);
    setProviderDropdownOpen(false);
    setModalPrimaryModel("");
    setModalFallbackModel("");
    const selectedDef = getProvider(pId);
    if (selectedDef && !selectedDef.requiresKey) {
      setModelRefreshTrigger(Date.now());
    } else {
      setModelRefreshTrigger(0);
    }
  };

  const handleTestModalConnection = async () => {
    if (isTestDisabled) return;

    setModalTesting(true);
    setModalTestResult(null);

    try {
      await invoke("test_provider_connection", {
        providerId: modalProviderId,
        apiKey: modalKey.trim() || undefined,
        customUrl: modalProviderId === "custom" ? modalCustomUrl.trim() : undefined,
        profileId: editingProfileId || undefined,
      });
      setModalTestResult({
        success: true,
        msg: t("settings.keyring.test_success"),
      });
      setModelRefreshTrigger(Date.now());
    } catch (err: unknown) {
      setModalTestResult({
        success: false,
        msg: String(err),
      });
    } finally {
      setModalTesting(false);
      setTimeout(() => setModalTestResult(null), 5000);
    }
  };

  const handleSaveModal = async () => {
    if (isSaveDisabled) return;
    if (!editingProfileId && isLimitReached) return;

    const def = getProvider(modalProviderId) ?? PROVIDERS[0];
    const targetProfileId = editingProfileId || `profile_${modalProviderId}_${Date.now()}`;
    const targetKeyScope = getKeyringScopeId(modalProviderId, targetProfileId);
    let masked = def.requiresKey ? (existingProfile?.maskedKey || "sk-••••••••") : t("settings.provider.local_no_key");
    let savedKeyId: string | undefined =
      isEditing && existingProfile && existingProfile.providerId.toLowerCase() === modalProviderId.toLowerCase()
        ? existingProfile.keyId
        : undefined;

    if (def.requiresKey && modalKey.trim()) {
      try {
        const otherProfiles = isEditing && editingProfileId
          ? profiles.filter((p) => p.id !== editingProfileId)
          : profiles;
        const oldScope = existingProfile
          ? getKeyringScopeId(existingProfile.providerId, existingProfile.id).toLowerCase()
          : "";
        const targetScopeLower = targetKeyScope.toLowerCase();
        const otherSharesOldScope = Boolean(
          existingProfile &&
          otherProfiles.some(
            (o) => getKeyringScopeId(o.providerId, o.id).toLowerCase() === oldScope
          )
        );
        const otherSharesTargetScope = otherProfiles.some(
          (o) => getKeyringScopeId(o.providerId, o.id).toLowerCase() === targetScopeLower
        );
        const otherHasCustom = otherProfiles.some(
          (o) => o.providerId.toLowerCase() === "custom"
        );

        const supersededKeys = isEditing && existingProfile
          ? keyringKeys.filter((k) => {
              const kp = k.provider_id.toLowerCase();
              if (
                existingProfile.keyId &&
                k.id === existingProfile.keyId &&
                !otherProfiles.some((o) => o.keyId === k.id)
              ) {
                return true;
              }
              if (!otherSharesOldScope && kp === oldScope) {
                return true;
              }
              if (!otherSharesTargetScope && kp === targetScopeLower) {
                return true;
              }
              if (
                existingProfile.providerId.toLowerCase() === "custom" &&
                !otherHasCustom &&
                kp === "custom"
              ) {
                return true;
              }
              return false;
            })
          : [];

        const targetScopeKeys = keyringKeys.filter(
          (k) => k.provider_id.toLowerCase() === targetScopeLower
        );
        const preDeletedIds = new Set<string>();
        if (targetScopeKeys.length >= 3) {
          const supersededInTarget = supersededKeys.filter(
            (k) => k.provider_id.toLowerCase() === targetScopeLower
          );
          const toFree = Math.min(supersededInTarget.length, targetScopeKeys.length - 2);
          for (let i = 0; i < toFree; i++) {
            await invoke("delete_api_key_by_id", { id: supersededInTarget[i].id }).catch(() => {});
            preDeletedIds.add(supersededInTarget[i].id);
          }
        }

        const added = await invoke<ApiKeyMetadata>("add_api_key", {
          providerId: targetKeyScope,
          key: modalKey.trim(),
          label: null,
        });
        masked = added.masked;
        savedKeyId = added.id;

        for (const k of supersededKeys) {
          if (k.id !== added.id && !preDeletedIds.has(k.id)) {
            await invoke("delete_api_key_by_id", { id: k.id }).catch(() => {});
          }
        }
        await refreshKeyringKeys();
      } catch (err: unknown) {
        setModalTestResult({
          success: false,
          msg: String(err),
        });
        return;
      }
    }

    const models = dedupeModels([
      modalPrimaryModel,
      modalFallbackModel,
    ]);

    let updatedProfiles: ProviderProfile[];

    if (isEditing && editingProfileId) {
      updatedProfiles = profiles.map((p) => {
        if (p.id !== editingProfileId) return p;
        return {
          ...p,
          providerId: modalProviderId,
          customUrl: modalProviderId === "custom" ? modalCustomUrl.trim() : def.baseUrl,
          maskedKey: modalKey.trim() ? masked : p.maskedKey,
          keyId: savedKeyId,
          primaryModel: modalPrimaryModel.trim(),
          fallbackModel: modalFallbackModel.trim() ? modalFallbackModel.trim() : null,
          models,
        };
      });
    } else {
      const newId = targetProfileId;
      const newProfile: ProviderProfile = {
        id: newId,
        providerId: modalProviderId,
        customUrl: modalProviderId === "custom" ? modalCustomUrl.trim() : def.baseUrl,
        maskedKey: masked,
        keyId: savedKeyId,
        primaryModel: modalPrimaryModel.trim(),
        fallbackModel: modalFallbackModel.trim() ? modalFallbackModel.trim() : null,
        models,
        isActive: true,
      };

      updatedProfiles = [
        newProfile,
        ...profiles.map((p) => ({ ...p, isActive: false })),
      ];
    }

    setProfiles(updatedProfiles);
    savedProfilesRef.current = JSON.parse(JSON.stringify(updatedProfiles));
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updatedProfiles));
    } catch {
      // Ignore storage quota errors
    }
    invoke("save_providers", { profiles: updatedProfiles }).catch(console.warn);

    const isTargetActive = isEditing ? Boolean(existingProfile?.isActive) : true;
    let committedSettings: AppSettings | undefined;
    if (isTargetActive) {
      const nextSettings: AppSettings = {
        ...settings,
        provider: def.backendProvider,
        custom_url: modalProviderId === "custom" ? modalCustomUrl.trim() : def.baseUrl,
        model_id: modalPrimaryModel.trim(),
        fallback_model_id: modalFallbackModel.trim() ? modalFallbackModel.trim() : null,
      };

      onChange(nextSettings);
      try {
        await invoke("save_settings", { settings: nextSettings });
        committedSettings = nextSettings;
      } catch (err) {
        console.warn("Failed to persist settings via Tauri IPC:", err);
      }
    }

    onSave?.(committedSettings);
    handleCloseModal();
  };

  const handleSetActiveProfile = async (id: string) => {
    const target = profiles.find((p) => p.id === id);
    if (!target) return;

    const updatedProfiles = profiles.map((p) => ({
      ...p,
      isActive: p.id === id,
    }));

    setProfiles(updatedProfiles);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updatedProfiles));
    } catch {
      // Ignore storage quota errors
    }
    invoke("save_providers", { profiles: updatedProfiles }).catch(console.warn);

    const targetDef = getProvider(target.providerId) ?? PROVIDERS[0];
    const nextSettings: AppSettings = {
      ...settings,
      provider: targetDef.backendProvider,
      custom_url: target.providerId === "custom" ? (target.customUrl || "") : targetDef.baseUrl,
      model_id: target.primaryModel,
      fallback_model_id: target.fallbackModel || null,
    };

    onChange(nextSettings);
    try {
      await invoke("save_settings", { settings: nextSettings });
      onSave?.(nextSettings);
    } catch (err) {
      console.warn("Failed to persist settings via Tauri IPC:", err);
    }
  };

  const handleRemoveProfile = async (id: string) => {
    const remaining = profiles.filter((p) => p.id !== id);
    const removed = profiles.find((p) => p.id === id);

    let nextActiveProfile: ProviderProfile | null = null;
    if (removed?.isActive && remaining.length > 0) {
      remaining[0].isActive = true;
      nextActiveProfile = remaining[0];
    }

    setProfiles(remaining);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(remaining));
    } catch {
      // Ignore storage quota errors
    }
    invoke("save_providers", { profiles: remaining }).catch(console.warn);

    if (removed) {
      const removedScope = getKeyringScopeId(removed.providerId, removed.id).toLowerCase();
      const scopeUnused = !remaining.some(
        (p) => getKeyringScopeId(p.providerId, p.id).toLowerCase() === removedScope
      );
      const isLastCustom =
        removed.providerId.toLowerCase() === "custom" &&
        !remaining.some((p) => p.providerId.toLowerCase() === "custom");

      const keysToDelete = keyringKeys.filter((k) => {
        const kp = k.provider_id.toLowerCase();
        if (
          removed.keyId &&
          k.id === removed.keyId &&
          !remaining.some((p) => p.keyId === k.id)
        ) {
          return true;
        }
        if (scopeUnused && kp === removedScope) {
          return true;
        }
        if (isLastCustom && kp === "custom") {
          return true;
        }
        return false;
      });
      if (keysToDelete.length > 0) {
        for (const k of keysToDelete) {
          await invoke("delete_api_key_by_id", { id: k.id }).catch(() => {});
        }
        await refreshKeyringKeys();
      }
    }

    if (nextActiveProfile) {
      const nextDef = getProvider(nextActiveProfile.providerId) ?? PROVIDERS[0];
      const nextSettings: AppSettings = {
        ...settings,
        provider: nextDef.backendProvider,
        custom_url: nextActiveProfile.customUrl || nextDef.baseUrl,
        model_id: nextActiveProfile.primaryModel,
        fallback_model_id: nextActiveProfile.fallbackModel,
      };
      onChange(nextSettings);
      try {
        await invoke("save_settings", { settings: nextSettings });
        onSave?.(nextSettings);
      } catch (err) {
        console.warn("Failed to persist settings via Tauri IPC:", err);
      }
    } else if (remaining.length === 0) {
      invoke("delete_api_key").catch(() => {});
    }
  };

  const handleSelectModel = async (profileId: string, modelId: string) => {
    const updatedProfiles = profiles.map((p) => {
      if (p.id !== profileId) return p;
      return {
        ...p,
        primaryModel: modelId,
      };
    });
    setProfiles(updatedProfiles);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updatedProfiles));
    } catch {
      // Ignore storage quota errors
    }
    invoke("save_providers", { profiles: updatedProfiles }).catch(console.warn);

    const target = updatedProfiles.find((p) => p.id === profileId);
    if (target?.isActive) {
      const nextSettings: AppSettings = {
        ...settings,
        model_id: modelId,
      };
      onChange(nextSettings);
      try {
        await invoke("save_settings", { settings: nextSettings });
        onSave?.(nextSettings);
      } catch (err) {
        console.warn("Failed to persist model change:", err);
      }
    }
  };

  if (modalOnly && !isModalOpen && !modalOnlyError) {
    return null;
  }

  return (
    <>
      {modalOnly && modalOnlyError && (
        <div
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[60] liquid-glass flex items-center gap-2 px-4 py-2 rounded-full bg-[var(--card-surface)] border border-[var(--card-border-strong)] text-[12px] text-[var(--danger)] shadow-lg max-w-[90vw]"
          role="alert"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span className="truncate">{modalOnlyError}</span>
          <button
            type="button"
            onClick={() => setModalOnlyError(null)}
            className="p-0.5 rounded-full hover:bg-[var(--nav-hover-bg)] text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
            aria-label={t("common.close")}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {!modalOnly && (
        <div className="flex flex-col gap-5 settings-stagger">
          <SectionHeader
            title={t("settings.provider.title")}
        description={t("settings.provider.subtitle_slot_limit")}
        actions={
          <>
            <CountBadge count={profiles.length} max={3} />
            <IconButton
              variant="primary"
              onClick={handleOpenAddModal}
              disabled={isLimitReached}
              title={
                isLimitReached
                  ? t("settings.provider.limit_reached")
                  : t("settings.provider.add_provider_title")
              }
              aria-label={t("settings.provider.add_provider_title")}
            >
              <Plus className="w-4 h-4 stroke-[2.2]" />
            </IconButton>
          </>
        }
      />

      <div className="flex flex-col gap-3">
        {profiles.map((profile) => {
          const profileModels = getProfileModels(profile);

          return (
            <div
              key={profile.id}
              className={`liquid-glass rounded-3xl border bg-[var(--card-surface)] overflow-hidden transition-[border-color,background-color] duration-200 ${
                profile.isActive
                  ? "border-[var(--provider-active-border)]"
                  : "border-[var(--card-border)] hover:border-[var(--card-border-strong)] hover:bg-[var(--card-surface-hover)]"
              }`}
            >
              {/* Upper info zone */}
              <div className="p-4 flex items-start justify-between gap-4">
                <div
                  role="button"
                  tabIndex={0}
                  aria-pressed={profile.isActive}
                  onClick={() => !profile.isActive && handleSetActiveProfile(profile.id)}
                  onKeyDown={(e) => {
                    if ((e.key === "Enter" || e.key === " ") && !profile.isActive) {
                      e.preventDefault();
                      handleSetActiveProfile(profile.id);
                    }
                  }}
                  className={`flex items-center gap-3.5 min-w-0 flex-1 select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] rounded-[var(--radius-input)] px-1 -mx-1 ${
                    !profile.isActive ? "cursor-pointer" : ""
                  }`}
                >
                  <ProviderMark providerId={profile.providerId} size="md" />

                  <div className="flex flex-col min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[14px] text-[var(--text)] truncate">
                        {t(`settings.provider.${profile.providerId}`)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 mt-1">
                      <span className="text-[11px] font-mono text-[var(--text-muted)] truncate tabular-nums">
                        {profile.maskedKey}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0 pt-0.5" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    onClick={() => handleOpenEditModal(profile)}
                    className="liquid-glass p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--nav-hover-bg)] transition-[color,background-color] duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)]"
                    title={t("settings.provider.edit_button")}
                    aria-label={t("settings.provider.edit_button")}
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleRemoveProfile(profile.id)}
                    className="liquid-glass p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--danger)]/10 transition-[color,background-color] duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)]"
                    title={t("settings.provider.remove_action")}
                    aria-label={t("settings.provider.remove_action")}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Lower details / models zone: rounded sheet flush to card sides and bottom */}
              <div className="liquid-glass rounded-2xl bg-[var(--subpanel-surface)] border border-[var(--subpanel-border)] px-4 py-3 space-y-2">
                <span className="text-[11px] font-medium text-[var(--text-muted)] block select-none">
                  {t("settings.provider.models_label", "Models")}
                </span>

                <div className="space-y-0.5 select-none">
                  {profileModels.map((modelId) => {
                    const isSelectedModel = profile.primaryModel === modelId;
                    return (
                      <div
                        key={modelId}
                        onClick={() => handleSelectModel(profile.id, modelId)}
                        className="flex items-center gap-2.5 py-1 text-[11px] font-mono transition-[color] duration-[var(--dur-ui)] cursor-pointer group rounded-[var(--radius-chip)] px-1.5 -mx-1.5"
                      >
                        <span
                          className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center shrink-0 transition-colors duration-[var(--dur-ui)] ${
                            isSelectedModel
                              ? "border-[var(--butter)]"
                              : "border-[var(--card-border-strong)] group-hover:border-[var(--butter)]"
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full transition-[background-color] duration-[var(--dur-ui)] ${
                              isSelectedModel
                                ? "bg-[var(--butter)]"
                                : "bg-transparent group-hover:bg-[var(--butter)]/40"
                            }`}
                          />
                        </span>
                        <span
                          className={`truncate tabular-nums ${
                            isSelectedModel
                              ? "text-[var(--text)] font-medium"
                              : "text-[var(--text-muted)] group-hover:text-[var(--text)]"
                          }`}
                        >
                          {modelId}
                        </span>
                      </div>
                    );
                  })}

                  {profileModels.length === 0 && (
                    <div className="py-1 text-[11px] italic text-[var(--text-muted)]">
                      {t("settings.provider.no_model_selected")}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {profiles.length === 0 && (
          <div
            className="liquid-glass py-12 px-6 flex flex-col items-center justify-center text-center gap-3 rounded-3xl bg-[var(--card-surface)] border border-[var(--card-border)]"
          >
            <div className="p-3 rounded-2xl bg-[var(--card-surface-recess)] text-[var(--text-muted)]">
              <KeyRound className="w-7 h-7 stroke-[1.5]" />
            </div>
            <div className="max-w-xs">
              <h3 className="text-[13px] font-semibold text-[var(--text)]">
                {t("settings.provider.empty_title")}
              </h3>
              <p className="text-[12px] text-[var(--text-muted)] mt-1 leading-relaxed">
                {t("settings.provider.empty_description")}
              </p>
            </div>
            <button
              type="button"
              onClick={handleOpenAddModal}
              className="mt-1 text-[12px] font-medium text-[var(--link)] hover:underline flex items-center gap-1.5 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] rounded"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t("settings.provider.add_first_provider")}</span>
            </button>
          </div>
        )}
      </div>
        </div>
      )}

      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div
            ref={modalContentRef}
            className="liquid-glass w-full max-w-lg rounded-3xl bg-[var(--card-surface)] border border-[var(--card-border)] p-6 flex flex-col gap-5 max-h-[92vh] overflow-y-auto custom-scrollbar"
            role="dialog"
            aria-modal="true"
            aria-labelledby="provider-modal-title"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[var(--hairline)]">
              <div>
                <h3 id="provider-modal-title" className="text-[15px] font-semibold text-[var(--text)] tracking-tight">
                  {editingProfileId
                    ? t("settings.provider.edit_provider_title")
                    : t("settings.provider.add_provider_title")}
                </h3>
                <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
                  {t("settings.provider.modal_subtitle")}
                </p>
              </div>

              <button
                type="button"
                onClick={handleCloseModal}
                className="liquid-glass w-7 h-7 rounded-full text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--nav-hover-bg)] flex items-center justify-center transition-[color,background-color] duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)]"
                aria-label={t("settings.provider.cancel")}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label className="text-[11px] font-medium text-[var(--text-muted)] select-none">
                  {t("settings.provider.select_label")}
                </label>

                <div ref={providerDropdownRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setProviderDropdownOpen(!providerDropdownOpen)}
                    className="liquid-glass w-full h-10 px-4 py-2 text-xs font-medium rounded-full bg-[var(--card-surface-recess)] text-[var(--text)] border border-[var(--card-border)] flex items-center justify-between gap-2 transition-[border-color,background-color] duration-[var(--dur-ui)] focus:outline-none focus:border-[var(--butter)] focus:ring-2 focus:ring-[var(--input-focus-ring)] cursor-pointer select-none hover:border-[var(--card-border-strong)]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <ProviderMark providerId={modalDef.id} size="sm" />
                      <span className="font-medium truncate">
                        {t(`settings.provider.${modalDef.id}`)}
                      </span>
                    </div>
                    <ChevronDown
                      className={`w-4 h-4 text-[var(--text-muted)] shrink-0 transition-transform duration-[var(--dur-ui)] ${
                        providerDropdownOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>

                  {providerDropdownOpen && (
                    <ul
                      className="liquid-glass glass-popover absolute z-50 mt-1.5 w-full max-h-56 overflow-y-auto rounded-2xl bg-[var(--card-surface)] border border-[var(--card-border-strong)] py-1 custom-scrollbar settings-enter"
                      role="listbox"
                    >
                      {availableProviders.map((p) => {
                        const isSelected = modalProviderId === p.id;
                        return (
                          <li
                            key={p.id}
                            role="option"
                            aria-selected={isSelected}
                            onClick={() => handleSelectModalProvider(p.id)}
                            className={`flex items-center gap-3 px-3 py-2 cursor-pointer select-none text-xs transition-[background-color] duration-[var(--dur-ui)] hover:bg-[var(--card-surface-hover)] ${
                              isSelected ? "bg-[var(--card-surface-recess)] font-semibold text-[var(--text)]" : ""
                            }`}
                          >
                            <ProviderMark providerId={p.id} size="sm" />
                            <div className="flex-1 min-w-0">
                              <span className="text-xs text-[var(--text)] font-medium block truncate">
                                {t(`settings.provider.${p.id}`)}
                              </span>
                              <span className="text-[11px] text-[var(--text-muted)] block truncate">
                                {t(`settings.provider.${p.id}_desc`)}
                              </span>
                            </div>
                            {isSelected && (
                              <Check className="w-3.5 h-3.5 text-[var(--gold-accent)] shrink-0" />
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>

              {modalDef.id === "custom" && (
                <div className="flex flex-col gap-1.5">
                  <label className="text-[11px] font-medium text-[var(--text-muted)] select-none">
                    {t("settings.provider.url_label")}
                  </label>
                  <input
                    type="text"
                    value={modalCustomUrl}
                    onChange={(e) => setModalCustomUrl(e.target.value)}
                    placeholder={t("settings.provider.url_placeholder")}
                    spellCheck={false}
                    autoCorrect="off"
                    autoCapitalize="off"
                    className="liquid-glass w-full h-10 px-4 py-2 font-mono text-xs rounded-full bg-[var(--card-surface-recess)] text-[var(--text)] border border-[var(--card-border)] placeholder:text-[var(--text-muted)] transition-[border-color,background-color] duration-[var(--dur-ui)] focus:outline-none focus:border-[var(--butter)] focus:ring-2 focus:ring-[var(--input-focus-ring)]"
                  />
                </div>
              )}

              {modalDef.requiresKey && (
                <div className="flex flex-col gap-1.5">
                  <label className="text-[11px] font-medium text-[var(--text-muted)] select-none">
                    {t("settings.keyring.input_label")}
                  </label>

                  <div className="relative">
                    <input
                      type={modalShowKey ? "text" : "password"}
                      value={modalKey}
                      onChange={(e) => setModalKey(e.target.value)}
                      placeholder={
                        isEditing && existingHasKey
                          ? t("settings.provider.leave_blank_keep_key")
                          : t("settings.provider.paste_key_placeholder")
                      }
                      spellCheck={false}
                      autoCorrect="off"
                      autoCapitalize="off"
                      className="liquid-glass w-full h-10 pl-4 pr-10 py-2 font-mono text-xs rounded-full bg-[var(--card-surface-recess)] text-[var(--text)] border border-[var(--card-border)] placeholder:text-[var(--text-muted)] transition-[border-color,background-color] duration-[var(--dur-ui)] focus:outline-none focus:border-[var(--butter)] focus:ring-2 focus:ring-[var(--input-focus-ring)]"
                    />
                    <button
                      type="button"
                      onClick={() => setModalShowKey(!modalShowKey)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer p-1 rounded transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)]"
                      aria-label={modalShowKey ? t("settings.provider.hide_key") : t("settings.provider.show_key")}
                    >
                      {modalShowKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  <p className="text-[11px] text-[var(--text-muted)] flex items-center gap-1 select-none">
                    <Shield className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
                    <span>{t("settings.provider.credential_store_helper")}</span>
                  </p>
                </div>
              )}

              <ModelCombobox
                id="modal-primary-model"
                label={t("settings.provider.primary_model")}
                providerId={modalProviderId}
                customUrl={modalCustomUrl}
                profileId={editingProfileId || undefined}
                apiKey={modalKey.trim() || undefined}
                value={modalPrimaryModel}
                refreshTrigger={modelRefreshTrigger}
                onChange={(val) => setModalPrimaryModel(val)}
                placeholder={t("settings.provider.select_model_placeholder")}
              />

              <ModelCombobox
                id="modal-fallback-model"
                label={t("settings.provider.fallback_model")}
                hint={t("settings.model.fallback_hint")}
                providerId={modalProviderId}
                customUrl={modalCustomUrl}
                profileId={editingProfileId || undefined}
                apiKey={modalKey.trim() || undefined}
                value={modalFallbackModel}
                refreshTrigger={modelRefreshTrigger}
                onChange={(val) => setModalFallbackModel(val)}
                placeholder={t("settings.provider.none_option")}
              />
            </div>

            <div className="flex flex-col gap-2 pt-3 border-t border-[var(--hairline)] mt-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  {modalDef.requiresKey && (
                    <button
                      type="button"
                      onClick={handleTestModalConnection}
                      disabled={isTestDisabled}
                      className="text-xs font-medium text-[var(--link)] hover:underline cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:no-underline flex items-center gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] rounded"
                    >
                      {modalTesting && <RefreshCw className="w-3 h-3 animate-spin" />}
                      <span>{t("settings.provider.test_connection")}</span>
                    </button>
                  )}

                  {modalTestResult && (
                    <span
                      className={`text-xs flex items-center gap-1 ${
                        modalTestResult.success ? "text-[var(--success)]" : "text-[var(--danger)]"
                      }`}
                    >
                      {modalTestResult.success ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <AlertCircle className="w-3.5 h-3.5" />
                      )}
                      <span>{modalTestResult.msg}</span>
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleCloseModal}
                    className="liquid-glass text-xs text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer px-3 py-2 rounded-full transition-colors duration-[var(--dur-ui)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)]"
                  >
                    {t("settings.provider.cancel")}
                  </button>

                  <button
                    type="button"
                    onClick={handleSaveModal}
                    disabled={isSaveDisabled}
                    className="liquid-glass-primary bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)] font-bold text-xs px-4 py-2 rounded-full hover:bg-[var(--butter-press)] transition-[background-color,transform] duration-[var(--dur-ui)] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] active:scale-[0.98] flex items-center gap-1.5"
                        >
                    {isEditing ? t("settings.provider.save_profile") : t("settings.provider.add_provider")}
                  </button>
                </div>
              </div>

              {isSaveDisabled && (
                <div className="flex items-center justify-end">
                  <span className="text-[11px] text-[var(--warning)] font-medium select-none">
                    {isKeyMissing && isModelMissing
                      ? t("settings.provider.validation_key_and_model_required")
                      : isKeyMissing
                      ? t("settings.provider.validation_key_required")
                      : t("settings.provider.validation_model_required")}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};

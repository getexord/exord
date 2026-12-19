import React, { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { Check } from "lucide-react";
import { ProviderMark } from "../ui/ProviderMark";
import type { ProviderProfile } from "../settings/ProviderSection";
import { AppSettings } from "../../types/settings";
import { PROVIDERS, getProvider } from "../../data/providers";

interface ProfilePopoverProps {
  onChanged: () => void;
  onOpenSettings: () => void;
}

function uniqueModels(profile: ProviderProfile): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of [
    ...(profile.models || []),
    profile.primaryModel,
    profile.fallbackModel,
  ]) {
    const trimmed = m?.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

/** Compact switcher for the active provider profile and its primary model. */
export const ProfilePopover: React.FC<ProfilePopoverProps> = ({
  onChanged,
  onOpenSettings,
}) => {
  const { t } = useTranslation();
  const [profiles, setProfiles] = useState<ProviderProfile[] | null>(null);
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    invoke<ProviderProfile[]>("get_providers")
      .then((list) => setProfiles(Array.isArray(list) ? list : []))
      .catch(() => setProfiles([]));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const persist = async (
    updated: ProviderProfile[],
    target: ProviderProfile
  ) => {
    setBusy(true);
    setError(null);
    try {
      await invoke("save_providers", { profiles: updated });
      const def = getProvider(target.providerId) ?? PROVIDERS[0];
      const current = await invoke<AppSettings>("get_settings");
      const next: AppSettings = {
        ...current,
        provider: def.backendProvider,
        custom_url:
          target.providerId === "custom"
            ? target.customUrl || ""
            : def.baseUrl,
        model_id: target.primaryModel,
        fallback_model_id: target.fallbackModel || null,
      };
      await invoke("save_settings", { settings: next });
      setProfiles(updated);
      onChanged();
    } catch (err) {
      setError(typeof err === "string" ? err : t("popup.rail_profile_error"));
      load();
    } finally {
      setBusy(false);
    }
  };

  const handleSelectProfile = (id: string) => {
    if (busy || !profiles) return;
    const target = profiles.find((p) => p.id === id);
    if (!target || target.isActive) return;
    const updated = profiles.map((p) => ({ ...p, isActive: p.id === id }));
    void persist(updated, { ...target, isActive: true });
  };

  const handleSelectModel = (profileId: string, modelId: string) => {
    if (busy || !profiles) return;
    const current = profiles.find((p) => p.id === profileId);
    if (!current || current.primaryModel === modelId) return;
    const updated = profiles.map((p) =>
      p.id === profileId ? { ...p, primaryModel: modelId } : p
    );
    const target = updated.find((p) => p.id === profileId);
    if (target) void persist(updated, target);
  };

  return (
    <>
      <div className="px-2 py-1 text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
        {t("popup.rail_profile_title")}
      </div>

      {profiles === null && (
        <div className="px-2.5 py-2 text-[11px] text-[var(--text-muted)]">
          {t("common.loading")}
        </div>
      )}

      {profiles !== null && profiles.length === 0 && (
        <div className="px-2.5 py-2 flex flex-col gap-2">
          <span className="text-[11px] text-[var(--text-muted)] leading-relaxed">
            {t("popup.rail_profile_empty")}
          </span>
          <button
            type="button"
            onClick={onOpenSettings}
            className="liquid-glass rounded-full px-3 py-1.5 text-[11px] font-medium text-[var(--text)] bg-[var(--card-surface-recess)] border border-[var(--card-border)] hover:bg-[var(--card-surface-hover)] hover:border-[var(--card-border-strong)] transition-colors cursor-pointer w-fit focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--input-focus-ring)]"
          >
            {t("popup.rail_open_settings")}
          </button>
        </div>
      )}

      {profiles?.map((profile) => {
        const models = uniqueModels(profile);
        return (
          <div key={profile.id} className="flex flex-col">
            <button
              type="button"
              onClick={() => handleSelectProfile(profile.id)}
              disabled={busy}
              className={`w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2.5 text-left transition-colors cursor-pointer disabled:cursor-wait ${
                profile.isActive
                  ? "bg-[var(--surface-2)] text-[var(--text)]"
                  : "text-[var(--text-muted)] hover:bg-[var(--nav-hover-bg)] hover:text-[var(--text)]"
              }`}
            >
              <ProviderMark providerId={profile.providerId} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium truncate text-[var(--text)]">
                  {t(`settings.provider.${profile.providerId}`)}
                </div>
                <div className="flex items-center gap-1.5 text-[10px] font-mono text-[var(--text-muted)]">
                  {profile.primaryModel && (
                    <ProviderMark
                      providerId={profile.providerId}
                      modelId={profile.primaryModel}
                      size="xs"
                    />
                  )}
                  <span className="truncate">{profile.primaryModel}</span>
                </div>
              </div>
              {profile.isActive && (
                <Check className="w-3.5 h-3.5 text-[var(--mark)] shrink-0" />
              )}
            </button>

            {profile.isActive && models.length > 1 && (
              <div className="flex flex-col gap-0.5 pl-9 pr-1 pt-0.5 pb-1.5">
                {models.map((modelId) => {
                  const selected = profile.primaryModel === modelId;
                  return (
                    <button
                      key={modelId}
                      type="button"
                      onClick={() => handleSelectModel(profile.id, modelId)}
                      disabled={busy}
                      className="flex items-center gap-2 py-0.5 text-left cursor-pointer disabled:cursor-wait group focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--input-focus-ring)] rounded"
                    >
                      <span
                        className={`w-3 h-3 rounded-full border flex items-center justify-center shrink-0 ${
                          selected
                            ? "border-[var(--mark)]"
                            : "border-[var(--border-strong)] group-hover:border-[var(--mark)]"
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            selected ? "bg-[var(--mark)]" : "bg-transparent"
                          }`}
                        />
                      </span>
                      <ProviderMark
                        providerId={profile.providerId}
                        modelId={modelId}
                        size="xs"
                      />
                      <span
                        className={`font-mono text-[10.5px] truncate ${
                          selected
                            ? "text-[var(--text)] font-medium"
                            : "text-[var(--text-muted)] group-hover:text-[var(--text)]"
                        }`}
                      >
                        {modelId}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}

      {error && (
        <div className="px-2.5 py-1.5 text-[11px] text-[var(--danger)] leading-snug">
          {error}
        </div>
      )}
    </>
  );
};

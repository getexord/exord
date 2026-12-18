import React from "react";
import { useTranslation } from "react-i18next";
import { AppSettings } from "../../types/settings";
import { broadcastThemeChange } from "../../utils/theme";
import { useCapabilities } from "../../utils/capabilities";
import {
  SectionHeader,
  SettingsGroup,
  Switch,
  Eyebrow,
} from "./primitives";

interface AppearanceSectionProps {
  settings: AppSettings;
  onChange: (updated: Partial<AppSettings>) => void;
}

export const AppearanceSection: React.FC<AppearanceSectionProps> = ({
  settings,
  onChange,
}) => {
  const { t } = useTranslation();
  const capabilities = useCapabilities();

  const handleThemeChange = (newTheme: "system" | "light" | "dark") => {
    onChange({ theme: newTheme });
    broadcastThemeChange(newTheme);
  };

  const themes: Array<{
    id: "system" | "light" | "dark";
    label: string;
  }> = [
    { id: "system", label: t("settings.appearance.system") },
    { id: "light", label: t("settings.appearance.light") },
    { id: "dark", label: t("settings.appearance.dark") },
  ];

  return (
    <section className="flex flex-col gap-5 settings-stagger">
      <SectionHeader
        title={t("settings.appearance.title")}
        description={t("settings.appearance.description")}
      />

      <div className="flex flex-col gap-2.5">
        <Eyebrow>{t("settings.appearance.theme_label")}</Eyebrow>
        <div
          className="grid grid-cols-1 sm:grid-cols-3 gap-3 select-none"
          role="radiogroup"
          aria-label={t("settings.appearance.theme_label")}
        >
          {themes.map((theme) => {
            const isActive = settings.theme === theme.id;
            return (
              <button
                key={theme.id}
                type="button"
                role="radio"
                aria-checked={isActive}
                onClick={() => handleThemeChange(theme.id)}
                className={`liquid-glass p-3 rounded-3xl border transition-[background-color,border-color,transform] duration-[var(--dur-ui)] cursor-pointer flex flex-col gap-2.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] active:scale-[0.99] select-none bg-[var(--card-surface)] ${
                  isActive
                    ? "border-[var(--butter-border-subtle)]"
                    : "border-[var(--card-border)] hover:border-[var(--card-border-strong)] hover:bg-[var(--card-surface-hover)]"
                }`}
              >
                <div className="w-full h-20 rounded-2xl border border-[var(--card-border)] overflow-hidden relative">
                  {theme.id === "system" && (
                    <div className="w-full h-full grid grid-cols-2">
                      <div className="bg-[var(--preview-cream-surface)] p-2 flex flex-col justify-between border-r border-[var(--border)]">
                        <div className="flex flex-col gap-1.5">
                          <div className="w-10 h-1.5 rounded-full bg-[var(--preview-cream-line)]/40" />
                          <div className="w-6 h-1 rounded-full bg-[var(--preview-cream-line)]/25" />
                        </div>
                      </div>
                      <div className="bg-[var(--preview-dark-surface)] p-2 flex flex-col justify-between items-end">
                        <div className="flex flex-col items-end gap-1.5 w-full">
                          <div className="w-10 h-1.5 rounded-full bg-[var(--preview-dark-line)]/40" />
                          <div className="w-6 h-1 rounded-full bg-[var(--preview-dark-line)]/25" />
                        </div>
                        <div className="w-5 h-2 rounded-sm bg-[var(--butter)]" />
                      </div>
                    </div>
                  )}

                  {theme.id === "light" && (
                    <div className="w-full h-full bg-[var(--preview-cream-surface)] p-2.5 flex flex-col justify-between">
                      <div className="flex flex-col gap-1.5">
                        <div className="w-12 h-1.5 rounded-full bg-[var(--preview-cream-line)]/40" />
                        <div className="w-8 h-1 rounded-full bg-[var(--preview-cream-line)]/25" />
                      </div>
                      <div className="w-6 h-2.5 rounded-sm bg-[var(--butter)] self-end" />
                    </div>
                  )}

                  {theme.id === "dark" && (
                    <div className="w-full h-full bg-[var(--preview-dark-surface)] p-2.5 flex flex-col justify-between">
                      <div className="flex flex-col gap-1.5">
                        <div className="w-12 h-1.5 rounded-full bg-[var(--preview-dark-line)]/40" />
                        <div className="w-8 h-1 rounded-full bg-[var(--preview-dark-line)]/25" />
                      </div>
                      <div className="w-6 h-2.5 rounded-sm bg-[var(--butter)] self-end" />
                    </div>
                  )}
                </div>

                <span className="text-[13px] font-medium text-[var(--text)] text-center w-full">
                  {theme.label}
                </span>
              </button>
            );
          })}
        </div>
        <p className="text-[12px] text-[var(--text-muted)] select-none">
          {t("settings.appearance.theme_hint")}
        </p>
      </div>

      <SettingsGroup pill eyebrow={t("settings.appearance.character_eyebrow")}>
        <div className="flex items-center justify-between gap-4 px-4 py-3.5">
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="text-[13.5px] font-medium text-[var(--text)] leading-tight">
              {t("settings.appearance.hide_mascot_title")}
            </span>
            <span className="text-[12px] text-[var(--text-muted)] leading-relaxed">
              {t("settings.appearance.hide_mascot_desc")}
            </span>
          </div>
          <Switch
            checked={Boolean(settings.hide_mascot)}
            onChange={(v) => onChange({ hide_mascot: v })}
            aria-label={t("settings.appearance.hide_mascot_title")}
          />
        </div>
      </SettingsGroup>

      <SettingsGroup pill>
        <div className="flex items-center justify-between gap-4 px-4 py-3.5">
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="text-[13.5px] font-medium text-[var(--text)] leading-tight">
              {t("settings.appearance.glass_surfaces_title")}
            </span>
            <span className="text-[12px] text-[var(--text-muted)] leading-relaxed">
              {t("settings.appearance.glass_surfaces_desc")}
            </span>
          </div>
          <Switch
            checked={settings.glass_surfaces === true}
            onChange={(v) => onChange({ glass_surfaces: v })}
            aria-label={t("settings.appearance.glass_surfaces_title")}
          />
        </div>
      </SettingsGroup>
      {capabilities?.platform === "linux" && (
        <p className="px-4 -mt-2 text-[12px] text-[var(--warning)] leading-relaxed">
          {t("settings.appearance.glass_surfaces_linux_warning")}
        </p>
      )}
    </section>
  );
};

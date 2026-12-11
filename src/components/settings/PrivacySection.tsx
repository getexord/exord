import React from "react";
import { useTranslation } from "react-i18next";
import { AppSettings } from "../../types/settings";
import { SectionHeader, SettingsGroup, Switch } from "./primitives";

interface PrivacySectionProps {
  settings: AppSettings;
  onChange: (updated: Partial<AppSettings>) => void;
}

export const PrivacySection: React.FC<PrivacySectionProps> = ({
  settings,
  onChange,
}) => {
  const { t } = useTranslation();

  return (
    <section className="flex flex-col gap-5 settings-stagger">
      <SectionHeader
        title={t("settings.privacy.title")}
        description={t("settings.privacy.description")}
      />

      <SettingsGroup eyebrow={t("settings.privacy.pasting_eyebrow")}>
        <div className="flex items-center justify-between gap-4 px-4 py-3.5">
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="text-[13.5px] font-medium text-[var(--text)] tracking-tight leading-tight">
              {t("settings.privacy.keep_placeholders_title")}
            </span>
            <p className="text-[12px] text-[var(--text-muted)] leading-relaxed max-w-md">
              {t("settings.privacy.keep_placeholders_desc")}
            </p>
          </div>
          <Switch
            checked={settings.keep_placeholders_on_paste === true}
            onChange={(v) => onChange({ keep_placeholders_on_paste: v })}
            aria-label={t("settings.privacy.keep_placeholders_title")}
          />
        </div>
      </SettingsGroup>

      <p className="text-[12px] text-[var(--text-muted)] select-none">
        {t("settings.privacy.keep_placeholders_hint")}
      </p>
    </section>
  );
};

import React from "react";
import { useTranslation } from "react-i18next";
import { Check } from "lucide-react";
import { AppSettings } from "../../types/settings";
import {
  SectionHeader,
  SettingsGroup,
  Switch,
  Eyebrow,
} from "./primitives";

interface LanguageSectionProps {
  settings: AppSettings;
  onChange: (updated: Partial<AppSettings>) => void;
}

const UsFlagCircle: React.FC<{ className?: string }> = ({ className = "w-9 h-9" }) => {
  const clipId = React.useId();
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <clipPath id={clipId}>
        <circle cx="16" cy="16" r="16" />
      </clipPath>
      <g clipPath={`url(#${clipId})`}>
        <rect width="32" height="32" fill="var(--flag-light, #F4EDE3)" />
        <rect y="0" width="32" height="4" fill="var(--flag-dark, #594736)" />
        <rect y="8" width="32" height="4" fill="var(--flag-dark, #594736)" />
        <rect y="16" width="32" height="4" fill="var(--flag-dark, #594736)" />
        <rect y="24" width="32" height="4" fill="var(--flag-dark, #594736)" />
        <rect x="0" y="0" width="16" height="16" fill="var(--flag-dark, #594736)" />
        <circle cx="6.5" cy="6" r="1.1" fill="var(--flag-light, #F4EDE3)" />
        <circle cx="12" cy="6" r="1.1" fill="var(--flag-light, #F4EDE3)" />
        <circle cx="9" cy="9" r="1.1" fill="var(--flag-light, #F4EDE3)" />
        <circle cx="6.5" cy="12" r="1.1" fill="var(--flag-light, #F4EDE3)" />
        <circle cx="12" cy="12" r="1.1" fill="var(--flag-light, #F4EDE3)" />
      </g>
    </svg>
  );
};

const PlFlagCircle: React.FC<{ className?: string }> = ({ className = "w-9 h-9" }) => {
  const clipId = React.useId();
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <clipPath id={clipId}>
        <circle cx="16" cy="16" r="16" />
      </clipPath>
      <g clipPath={`url(#${clipId})`}>
        <rect x="0" y="0" width="32" height="16" fill="var(--flag-light, #F4EDE3)" />
        <rect x="0" y="16" width="32" height="16" fill="var(--flag-dark, #594736)" />
      </g>
    </svg>
  );
};

export const LanguageSection: React.FC<LanguageSectionProps> = ({
  settings,
  onChange,
}) => {
  const { t, i18n } = useTranslation();

  const handleLanguageChange = (lang: "en" | "pl") => {
    onChange({ language: lang });
    i18n.changeLanguage(lang);
  };

  const languages: Array<{
    id: "en" | "pl";
    label: string;
    desc: string;
    FlagIcon: React.FC<{ className?: string }>;
  }> = [
    {
      id: "en",
      label: t("settings.language.en"),
      desc: t("settings.language.en_desc"),
      FlagIcon: UsFlagCircle,
    },
    {
      id: "pl",
      label: t("settings.language.pl"),
      desc: t("settings.language.pl_desc"),
      FlagIcon: PlFlagCircle,
    },
  ];

  return (
    <section className="flex flex-col gap-5 settings-stagger">
      <SectionHeader
        title={t("settings.language.title")}
        description={t("settings.language.description")}
      />

      <div className="flex flex-col gap-2.5">
        <Eyebrow>{t("settings.language.interface_eyebrow")}</Eyebrow>
        <div
          className="grid grid-cols-1 sm:grid-cols-2 gap-3 select-none"
          role="radiogroup"
          aria-label={t("settings.language.label")}
        >
          {languages.map((lang) => {
            const isActive = settings.language === lang.id;
            const Flag = lang.FlagIcon;
            return (
              <button
                key={lang.id}
                type="button"
                role="radio"
                aria-checked={isActive}
                onClick={() => handleLanguageChange(lang.id)}
                className={`liquid-glass p-3.5 rounded-3xl border transition-[background-color,border-color,transform] duration-[var(--dur-ui)] cursor-pointer flex items-center justify-between text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] active:scale-[0.99] select-none bg-[var(--card-surface)] ${
                  isActive
                    ? "border-[var(--butter-border-subtle)]"
                    : "border-[var(--card-border)] hover:border-[var(--card-border-strong)] hover:bg-[var(--card-surface-hover)]"
                }`}
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-9 h-9 rounded-full shrink-0 overflow-hidden flex items-center justify-center border border-[var(--card-border)]">
                    <Flag className="w-full h-full" />
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="font-semibold text-[13.5px] text-[var(--text)]">
                      {lang.label}
                    </span>
                    <span className="text-[12px] text-[var(--text-muted)] mt-0.5">
                      {lang.desc}
                    </span>
                  </div>
                </div>

                <div className="shrink-0 ml-3">
                  {isActive ? (
                    <div className="w-5 h-5 rounded-full bg-[var(--butter)] text-[var(--on-butter)] flex items-center justify-center">
                      <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                    </div>
                  ) : (
                    <div className="w-5 h-5 rounded-full border border-[var(--card-border-strong)]" />
                  )}
                </div>
              </button>
            );
          })}
        </div>
        <p className="text-[12px] text-[var(--text-muted)] select-none">
          {t("settings.language.hint")}
        </p>
      </div>

      <SettingsGroup eyebrow={t("settings.language.prompt_output_eyebrow")}>
        <div className="flex items-center justify-between gap-4 px-4 py-3.5">
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="text-[13.5px] font-medium text-[var(--text)] tracking-tight leading-tight">
              {t("settings.language.always_output_english_title")}
            </span>
            <p className="text-[12px] text-[var(--text-muted)] leading-relaxed max-w-md">
              {t("settings.language.always_output_english_desc")}
            </p>
          </div>
          <Switch
            checked={Boolean(settings.always_output_english)}
            onChange={(v) => onChange({ always_output_english: v })}
            aria-label={t("settings.language.always_output_english_title")}
          />
        </div>
      </SettingsGroup>
    </section>
  );
};

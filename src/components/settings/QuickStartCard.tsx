import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Check,
  KeyRound,
  Cpu,
  FolderGit2,
  Sparkles,
  ArrowRight,
  Globe,
} from "lucide-react";
import { Mascot } from "../common/Mascot";
import { ProviderMark } from "../ui/ProviderMark";
import { PROVIDERS } from "../../data/providers";

interface QuickStartCardProps {
  hasProvider: boolean;
  hasProject: boolean;
  hasTestedShortcut: boolean;
  hideMascot?: boolean;
  shortcut: string;
  language: "en" | "pl";
  onChangeLanguage: (lang: "en" | "pl") => void;
  onChooseProvider: (providerId: string) => void;
  onAddProject: () => void;
  onTestShortcut: () => void;
  onDismiss: () => void;
}

function formatShortcutLabel(shortcut: string): string {
  const raw = shortcut.trim() || "Ctrl+Shift+Space";
  return raw
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" + ");
}

export const QuickStartCard: React.FC<QuickStartCardProps> = ({
  hasProvider,
  hasProject,
  hasTestedShortcut,
  hideMascot = false,
  shortcut,
  language,
  onChangeLanguage,
  onChooseProvider,
  onAddProject,
  onTestShortcut,
  onDismiss,
}) => {
  const { t } = useTranslation();
  const [engineMode, setEngineMode] = useState<"api" | "local">("api");

  const availableProviders = PROVIDERS.filter((p) => !p.disabled);
  const apiOptions = availableProviders
    .filter((p) => p.requiresKey)
    .map((p) => ({ id: p.id, label: t(`settings.provider.${p.id}`) }));
  const localOptions = availableProviders
    .filter((p) => !p.requiresKey)
    .map((p) => ({ id: p.id, label: t(`settings.provider.${p.id}`) }));

  const renderStepBadge = (stepNumber: number, done: boolean) => {
    if (done) {
      return (
        <span
          aria-hidden="true"
          className="w-6 h-6 rounded-full shrink-0 flex items-center justify-center bg-[var(--success)]/15 border border-[var(--success)] text-[var(--success)] mt-0.5"
        >
          <Check className="w-3.5 h-3.5 stroke-[2.5]" />
        </span>
      );
    }
    return (
      <span
        aria-hidden="true"
        className="w-6 h-6 rounded-full shrink-0 flex items-center justify-center font-mono text-[11px] font-semibold bg-[var(--card-surface-recess)] border border-[var(--card-border-strong)] text-[var(--text-muted)] tabular-nums mt-0.5"
      >
        {stepNumber}
      </span>
    );
  };

  return (
    <div className="w-full flex-1 min-h-0 flex flex-col items-center justify-center px-8 py-8 bg-[var(--bg)]">
      <div className="w-full max-w-[560px] flex flex-col items-center gap-6 settings-enter">
        {/* Header: subtle brand mark + title + short 2-sentence intro */}
        <div className="flex flex-col items-center text-center gap-3">
          {hideMascot ? (
            <div className="w-16 h-16 rounded-2xl bg-[var(--card-surface)] border border-[var(--card-border)] flex items-center justify-center text-[var(--keycap-trigger-text)] shadow-sm">
              <Sparkles className="w-7 h-7" />
            </div>
          ) : (
            <Mascot state="idle" size={64} />
          )}

          <div className="flex flex-col gap-1.5">
            <h1 className="text-[22px] font-semibold text-[var(--text)] tracking-tight leading-tight">
              {t("onboarding.title")}
            </h1>
            <p className="text-[13px] text-[var(--text-muted)] leading-relaxed max-w-[460px]">
              {t("onboarding.subtitle")}
            </p>
          </div>
        </div>

        {/* Minimalist 3-step glass card */}
        <section
          aria-label={t("onboarding.title")}
          className="liquid-glass w-full rounded-3xl bg-[var(--card-surface)] border border-[var(--card-border)] divide-y divide-[var(--hairline)] overflow-hidden"
        >
          {/* Compact card top bar with inline EN / PL language switcher */}
          <div className="px-5 py-2.5 flex items-center justify-between gap-3 bg-[var(--subpanel-surface)]">
            <div className="flex items-center gap-2 text-[11.5px] font-medium text-[var(--text-muted)] select-none">
              <Globe className="w-3.5 h-3.5 shrink-0 opacity-75" />
              <span>{t("settings.language.title")}</span>
            </div>

            <div
              role="group"
              aria-label={t("settings.language.title")}
              className="inline-flex items-center gap-0.5 p-0.5 rounded-full bg-[var(--card-surface-recess)] border border-[var(--card-border)] select-none shrink-0"
            >
              {(["en", "pl"] as const).map((lang) => {
                const isActive = language === lang;
                return (
                  <button
                    key={lang}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => onChangeLanguage(lang)}
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold uppercase tracking-wide transition-colors duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] ${
                      isActive
                        ? "bg-[var(--butter)] text-[var(--on-butter)]"
                        : "text-[var(--text-muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    {lang}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 1 */}
          <div className="px-5 py-4 flex items-start gap-3.5">
            {renderStepBadge(1, hasProvider)}
            <div className="flex-1 min-w-0 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-[13.5px] font-semibold text-[var(--text)] leading-tight">
                    {t("onboarding.step1_title")}
                  </span>
                  <p className="text-[12px] text-[var(--text-muted)] leading-snug">
                    {t("onboarding.step1_desc")}
                  </p>
                </div>

                <div
                  role="tablist"
                  aria-label={t("onboarding.step1_title")}
                  className="inline-flex items-center gap-0.5 p-0.5 rounded-full bg-[var(--card-surface-recess)] border border-[var(--card-border)] select-none shrink-0"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={engineMode === "api"}
                    onClick={() => setEngineMode("api")}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] ${
                      engineMode === "api"
                        ? "bg-[var(--butter)] text-[var(--on-butter)] font-semibold"
                        : "text-[var(--text-muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    <KeyRound className="w-3 h-3" />
                    <span>{t("onboarding.mode_api")}</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={engineMode === "local"}
                    onClick={() => setEngineMode("local")}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] ${
                      engineMode === "local"
                        ? "bg-[var(--butter)] text-[var(--on-butter)] font-semibold"
                        : "text-[var(--text-muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    <Cpu className="w-3 h-3" />
                    <span>{t("onboarding.mode_local")}</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {(engineMode === "api" ? apiOptions : localOptions).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChooseProvider(opt.id)}
                    className="liquid-glass inline-flex items-center gap-1.5 pl-1.5 pr-3 py-1 rounded-full text-[11px] font-medium bg-[var(--card-surface-recess)] border border-[var(--card-border)] text-[var(--text)] hover:bg-[var(--card-surface-hover)] hover:border-[var(--card-border-strong)] active:scale-[0.98] transition-[background-color,border-color,transform] duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)]"
                  >
                    <ProviderMark
                      providerId={opt.id}
                      size="sm"
                      className="!w-5 !h-5"
                    />
                    <span>{opt.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Step 2 */}
          <div className="px-5 py-4 flex items-center justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0">
              {renderStepBadge(2, hasProject)}
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="text-[13.5px] font-semibold text-[var(--text)] leading-tight">
                  {t("onboarding.step2_title")}
                </span>
                <p className="text-[12px] text-[var(--text-muted)] leading-snug">
                  {t("onboarding.step2_desc")}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onAddProject}
              className="liquid-glass rounded-full px-3.5 py-1.5 text-[11px] font-medium text-[var(--text)] bg-[var(--card-surface-recess)] border border-[var(--card-border)] hover:bg-[var(--card-surface-hover)] hover:border-[var(--card-border-strong)] active:scale-[0.98] transition-[background-color,border-color,transform] duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap"
            >
              <FolderGit2 className="w-3.5 h-3.5" />
              <span>{t("onboarding.step2_action")}</span>
            </button>
          </div>

          {/* Step 3 */}
          <div className="px-5 py-4 flex items-center justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0">
              {renderStepBadge(3, hasTestedShortcut)}
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="text-[13.5px] font-semibold text-[var(--text)] leading-tight">
                  {t("onboarding.step3_title", {
                    shortcut: formatShortcutLabel(shortcut),
                  })}
                </span>
                <p className="text-[12px] text-[var(--text-muted)] leading-snug">
                  {t("onboarding.step3_desc")}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onTestShortcut}
              className="liquid-glass rounded-full px-3.5 py-1.5 text-[11px] font-medium text-[var(--text)] bg-[var(--card-surface-recess)] border border-[var(--card-border)] hover:bg-[var(--card-surface-hover)] hover:border-[var(--card-border-strong)] active:scale-[0.98] transition-[background-color,border-color,transform] duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{t("onboarding.step3_action")}</span>
            </button>
          </div>
        </section>

        {/* Subtle bottom skip / continue action */}
        <button
          type="button"
          onClick={onDismiss}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-[12px] font-medium text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--nav-hover-bg)] transition-[color,background-color] duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] select-none"
        >
          <span>{t("onboarding.continue_to_settings")}</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

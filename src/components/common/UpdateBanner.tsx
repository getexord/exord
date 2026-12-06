import React from "react";
import { useTranslation } from "react-i18next";
import { ArrowDownToLine, FileText, RefreshCw, X } from "lucide-react";
import { extractFirstNoteSummary } from "../../utils/releaseNotes";

interface UpdateBannerProps {
  version: string;
  body?: string;
  hasBottomActionBar?: boolean;
  isInstalling: boolean;
  progressPercent: number | null;
  statusNotice?: string | null;
  error?: string | null;
  onInstall: () => void;
  onOpenNotes: () => void;
  onDismiss: () => void;
}

export const UpdateBanner: React.FC<UpdateBannerProps> = ({
  version,
  body,
  hasBottomActionBar = false,
  isInstalling,
  progressPercent,
  statusNotice,
  error,
  onInstall,
  onOpenNotes,
  onDismiss,
}) => {
  const { t } = useTranslation();
  const oneLineSummary = extractFirstNoteSummary(body) || t("updater.default_notes");

  const progressLabel = isInstalling
    ? progressPercent !== null
      ? progressPercent >= 100
        ? t("updater.installing")
        : t("updater.downloading", { percent: progressPercent })
      : t("updater.downloading_unknown")
    : statusNotice || null;

  return (
    <aside
      role="status"
      aria-label={t("updater.toast_title", { version })}
      className={`fixed right-5 z-40 w-[360px] max-w-[calc(100vw-2.5rem)] glass-popover rounded-2xl bg-[var(--card-surface)] border border-[var(--card-border-strong)] shadow-[var(--shadow-popup)] p-4 flex flex-col gap-3 settings-enter ${
        hasBottomActionBar ? "bottom-[88px]" : "bottom-5"
      }`}
    >
      <div className="flex flex-col gap-1 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[13.5px] font-semibold text-[var(--text)] leading-tight truncate">
            {t("updater.toast_title", { version })}
          </h2>

          <button
            type="button"
            onClick={onDismiss}
            disabled={isInstalling}
            aria-label={t("updater.dismiss")}
            title={t("updater.dismiss")}
            className="p-1 -mr-1 rounded-full text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--nav-hover-bg)] transition-colors duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <p className="text-[12px] text-[var(--text-muted)] leading-snug truncate">
          {oneLineSummary}
        </p>
      </div>

      {(progressLabel || isInstalling) && (
        <div className="flex flex-col gap-1.5">
          {isInstalling && (
            <div className="w-full h-1.5 rounded-full bg-[var(--card-surface-recess)] border border-[var(--card-border)] overflow-hidden">
              <div
                className={`h-full bg-[var(--butter)] transition-[width] duration-150 ${
                  progressPercent === null ? "w-1/2 animate-pulse" : ""
                }`}
                style={
                  progressPercent !== null
                    ? { width: `${Math.max(4, Math.min(100, progressPercent))}%` }
                    : undefined
                }
              />
            </div>
          )}
          {progressLabel && (
            <span className="text-[11px] font-medium text-[var(--text-muted)] tabular-nums">
              {progressLabel}
            </span>
          )}
        </div>
      )}

      {error && (
        <p className="text-[11px] text-[var(--danger)] font-medium leading-snug">
          {error}
        </p>
      )}

      <div className="flex items-center gap-2 pt-0.5">
        <button
          type="button"
          onClick={onInstall}
          disabled={isInstalling}
          className="flex-1 justify-center bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)] border border-[var(--btn-primary-border)] font-bold text-[12px] px-3.5 py-1.5 rounded-full hover:bg-[var(--butter-press)] active:scale-[0.98] transition-[background-color,transform] duration-[var(--dur-ui)] cursor-pointer inline-flex items-center gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] disabled:opacity-75 disabled:cursor-not-allowed whitespace-nowrap"
        >
          {isInstalling ? (
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <ArrowDownToLine className="w-3.5 h-3.5" />
          )}
          <span>{t("updater.update_cta")}</span>
        </button>

        <button
          type="button"
          onClick={onOpenNotes}
          className="flex-1 justify-center liquid-glass rounded-full px-3.5 py-1.5 text-[12px] font-medium text-[var(--text)] bg-[var(--card-surface-recess)] border border-[var(--card-border)] hover:bg-[var(--card-surface-hover)] hover:border-[var(--card-border-strong)] active:scale-[0.98] transition-[background-color,border-color,transform] duration-[var(--dur-ui)] cursor-pointer inline-flex items-center gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] whitespace-nowrap"
        >
          <FileText className="w-3.5 h-3.5 text-[var(--text-muted)]" />
          <span>{t("updater.whats_new")}</span>
        </button>
      </div>
    </aside>
  );
};

import React, { useEffect } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowDownToLine,
  CheckCircle2,
  PlusCircle,
  RefreshCw,
  Sparkles,
  X,
} from "lucide-react";
import { parseReleaseNotes, ReleaseSectionKind } from "../../utils/releaseNotes";

interface ReleaseNotesModalProps {
  version: string;
  body?: string;
  hasInstallableUpdate: boolean;
  isInstalling: boolean;
  progressPercent: number | null;
  statusNotice?: string | null;
  error?: string | null;
  onInstall: () => void;
  onClose: () => void;
}

function renderFormattedText(text: string): React.ReactNode {
  const parts = text.split(/(`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="font-mono text-[11px] px-1.5 py-0.5 rounded-md bg-[var(--card-surface)] border border-[var(--card-border)] text-[var(--text)]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function SectionIcon({ kind }: { kind: ReleaseSectionKind }) {
  if (kind === "added") {
    return <PlusCircle className="w-3.5 h-3.5 text-[var(--success)] shrink-0" />;
  }
  if (kind === "fixed") {
    return (
      <CheckCircle2 className="w-3.5 h-3.5 text-[var(--keycap-trigger-text)] shrink-0" />
    );
  }
  return <Sparkles className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />;
}

export const ReleaseNotesModal: React.FC<ReleaseNotesModalProps> = ({
  version,
  body,
  hasInstallableUpdate,
  isInstalling,
  progressPercent,
  statusNotice,
  error,
  onInstall,
  onClose,
}) => {
  const { t } = useTranslation();
  const sections = parseReleaseNotes(body);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isInstalling) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isInstalling, onClose]);

  const progressLabel = isInstalling
    ? progressPercent !== null
      ? progressPercent >= 100
        ? t("updater.installing")
        : t("updater.downloading", { percent: progressPercent })
      : t("updater.downloading_unknown")
    : statusNotice || null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="release-notes-modal-title"
      onClick={() => {
        if (!isInstalling) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="glass-popover w-full max-w-[500px] max-h-[82vh] rounded-3xl bg-[var(--card-surface)] border border-[var(--card-border-strong)] shadow-[var(--shadow-popup)] p-5 flex flex-col gap-3.5 settings-enter"
      >
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-[var(--hairline)]">
          <div className="flex items-baseline gap-2.5 min-w-0">
            <h2
              id="release-notes-modal-title"
              className="text-[15.5px] font-semibold text-[var(--text)] tracking-tight leading-snug truncate"
            >
              {t("updater.modal_title", { version: version.replace(/^v/i, "") })}
            </h2>
            <span className="font-mono text-[11px] text-[var(--text-muted)] opacity-75 tabular-nums shrink-0">
              v{version.replace(/^v/i, "")}
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isInstalling}
            aria-label={t("updater.close")}
            className="liquid-glass w-7 h-7 rounded-full text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--nav-hover-bg)] flex items-center justify-center transition-[color,background-color] duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] disabled:opacity-40 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar pr-1 space-y-2.5 select-text">
          {sections.length > 0 ? (
            sections.map((section, idx) => (
              <div
                key={`${section.heading || "plain"}-${idx}`}
                className="rounded-2xl bg-[var(--card-surface-recess)] border border-[var(--card-border)] p-3.5 flex flex-col gap-2"
              >
                {section.heading && (
                  <div className="flex items-center gap-2">
                    <SectionIcon kind={section.kind} />
                    <h3 className="text-[12px] font-semibold text-[var(--text)] tracking-tight">
                      {section.heading}
                    </h3>
                  </div>
                )}

                {section.items.length > 0 && (
                  <ul className="space-y-1">
                    {section.items.map((item, itemIdx) => (
                      <li
                        key={itemIdx}
                        className="flex items-start gap-2 text-[12px] text-[var(--text)] leading-relaxed"
                      >
                        <span
                          aria-hidden="true"
                          className={`w-1.5 h-1.5 rounded-full mt-[7px] shrink-0 ${
                            section.kind === "added"
                              ? "bg-[var(--success)]"
                              : section.kind === "fixed"
                              ? "bg-[var(--butter)]"
                              : "bg-[var(--text-muted)]"
                          }`}
                        />
                        <span>{renderFormattedText(item)}</span>
                      </li>
                    ))}
                  </ul>
                )}

                {section.paragraphs.map((p, pIdx) => (
                  <p
                    key={pIdx}
                    className="text-[12px] text-[var(--text-muted)] leading-relaxed"
                  >
                    {renderFormattedText(p)}
                  </p>
                ))}
              </div>
            ))
          ) : (
            <div className="rounded-2xl bg-[var(--card-surface-recess)] border border-[var(--card-border)] p-3.5">
              <p className="text-[12px] text-[var(--text-muted)] leading-relaxed">
                {t("updater.default_notes")}
              </p>
            </div>
          )}
        </div>

        {(progressLabel || isInstalling || error) && (
          <div className="flex flex-col gap-1.5 pt-1">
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
            {error && (
              <p className="text-[11px] text-[var(--danger)] font-medium">
                {error}
              </p>
            )}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--hairline)]">
          <button
            type="button"
            onClick={onClose}
            disabled={isInstalling}
            className="liquid-glass text-xs text-[var(--text-muted)] hover:text-[var(--text)] px-4 py-2 rounded-full transition-colors duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] disabled:opacity-40"
          >
            {t("updater.close")}
          </button>

          {hasInstallableUpdate && (
            <button
              type="button"
              onClick={onInstall}
              disabled={isInstalling}
              className="bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)] border border-[var(--btn-primary-border)] font-bold text-xs px-4 py-2 rounded-full hover:bg-[var(--butter-press)] active:scale-[0.98] transition-[background-color,transform] duration-[var(--dur-ui)] cursor-pointer inline-flex items-center gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] disabled:opacity-75 disabled:cursor-not-allowed"
            >
              {isInstalling ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ArrowDownToLine className="w-3.5 h-3.5" />
              )}
              <span>{t("updater.update_now")}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

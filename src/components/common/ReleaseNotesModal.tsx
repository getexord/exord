import React, { useEffect } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowDownToLine,
  CheckCircle2,
  PlusCircle,
  RefreshCw,
  RotateCw,
  Sparkles,
  X,
} from "lucide-react";
import { parseReleaseNotes, ReleaseSectionKind } from "../../utils/releaseNotes";
import { UpdateProgressState } from "../../utils/updateProgress";
import { UpdateProgress } from "./UpdateProgress";

interface ReleaseNotesModalProps {
  version: string;
  body?: string;
  hasInstallableUpdate: boolean;
  isInstalling: boolean;
  progress: UpdateProgressState;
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
          className="font-mono text-[11px] px-1.5 py-0.5 rounded-md bg-[var(--card-surface)] text-[var(--text)]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

const BADGE_TONE: Record<ReleaseSectionKind, string> = {
  added: "bg-[var(--tint-success)] text-[var(--success)]",
  fixed: "bg-[var(--tint-gold)] text-[var(--keycap-trigger-text)]",
  other: "bg-[var(--nav-hover-bg)] text-[var(--text-muted)]",
};

function SectionBadge({ kind }: { kind: ReleaseSectionKind }) {
  const Icon =
    kind === "added" ? PlusCircle : kind === "fixed" ? CheckCircle2 : Sparkles;
  return (
    <span
      aria-hidden="true"
      className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${BADGE_TONE[kind]}`}
    >
      <Icon className="w-3.5 h-3.5" />
    </span>
  );
}

export const ReleaseNotesModal: React.FC<ReleaseNotesModalProps> = ({
  version,
  body,
  hasInstallableUpdate,
  isInstalling,
  progress,
  statusNotice,
  error,
  onInstall,
  onClose,
}) => {
  const { t } = useTranslation();
  const sections = parseReleaseNotes(body);
  const isReady = progress.phase === "ready";

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isInstalling) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isInstalling, onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="release-notes-modal-title"
      onClick={() => {
        if (!isInstalling) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[var(--overlay)] select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="glass-popover w-full max-w-[500px] max-h-[82vh] rounded-2xl bg-[var(--card-surface)] border border-[var(--card-border-strong)] shadow-[var(--shadow-popup)] p-6 flex flex-col gap-4 settings-enter"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <h2
              id="release-notes-modal-title"
              className="text-[18px] font-semibold text-[var(--text)] tracking-tight leading-tight truncate"
            >
              {t("updater.modal_heading")}
            </h2>
            <span className="font-mono text-[11.5px] font-medium px-2.5 py-0.5 rounded-full bg-[var(--tint-gold)] border border-[var(--butter-border-subtle)] text-[var(--keycap-trigger-text)] tabular-nums shrink-0">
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

        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar pr-1 space-y-2 select-text">
          {sections.length > 0 ? (
            sections.map((section, idx) => (
              <div
                key={`${section.heading || "plain"}-${idx}`}
                className="rounded-xl bg-[var(--card-surface-recess)] px-3.5 py-3 flex flex-col gap-2"
              >
                {section.heading && (
                  <div className="flex items-center gap-2">
                    <SectionBadge kind={section.kind} />
                    <h3 className="text-[13px] font-semibold text-[var(--text)] tracking-tight">
                      {section.heading}
                    </h3>
                  </div>
                )}

                {section.items.length > 0 && (
                  <ul className="space-y-1">
                    {section.items.map((item, itemIdx) => (
                      <li
                        key={itemIdx}
                        className="flex items-start gap-2.5 text-[12.5px] text-[var(--text)] leading-5"
                      >
                        <span
                          aria-hidden="true"
                          className={`w-1.5 h-1.5 rounded-full mt-[7px] shrink-0 ${
                            section.kind === "added"
                              ? "bg-[var(--success)]"
                              : section.kind === "fixed"
                              ? "bg-[var(--mark)]"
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
                    className="text-[12.5px] text-[var(--text-muted)] leading-relaxed"
                  >
                    {renderFormattedText(p)}
                  </p>
                ))}
              </div>
            ))
          ) : (
            <div className="rounded-xl bg-[var(--card-surface-recess)] px-3.5 py-3">
              <p className="text-[12.5px] text-[var(--text-muted)] leading-relaxed">
                {t("updater.default_notes")}
              </p>
            </div>
          )}
        </div>

        {(progress.phase !== "idle" || statusNotice || error) && (
          <div className="flex flex-col gap-2">
            <UpdateProgress progress={progress} statusNotice={statusNotice} />
            {error && (
              <p className="text-[11.5px] text-[var(--danger)] font-medium">
                {error}
              </p>
            )}
          </div>
        )}

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isInstalling}
            className="liquid-glass inline-flex items-center justify-center h-9 text-xs text-[var(--text-muted)] hover:text-[var(--text)] px-5 rounded-full transition-colors duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] disabled:opacity-40"
          >
            {t("updater.close")}
          </button>

          {hasInstallableUpdate && (
            <button
              type="button"
              onClick={onInstall}
              disabled={isInstalling}
              className="liquid-glass-primary bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)] border border-[var(--btn-primary-border)] font-bold text-xs h-9 px-5 rounded-full hover:bg-[var(--btn-primary-hover-bg)] active:scale-[0.98] transition-[background-color,transform] duration-[var(--dur-ui)] cursor-pointer inline-flex items-center justify-center gap-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] disabled:opacity-75 disabled:cursor-not-allowed"
            >
              {isInstalling ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : isReady ? (
                <RotateCw className="w-3.5 h-3.5" />
              ) : (
                <ArrowDownToLine className="w-3.5 h-3.5" />
              )}
              <span>
                {isReady ? t("updater.restart_now") : t("updater.update_now")}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

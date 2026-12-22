import React, { useEffect } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowDownToLine,
  Plus,
  RefreshCw,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  Wrench,
  X,
} from "lucide-react";
import {
  parseReleaseNotes,
  ReleaseNoteSection,
  ReleaseSectionKind,
} from "../../utils/releaseNotes";
import { UpdateProgressState } from "../../utils/updateProgress";
import { Mascot } from "./Mascot";
import { UpdateProgress } from "./UpdateProgress";

interface ReleaseNotesModalProps {
  version: string;
  body?: string;
  hideMascot?: boolean;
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
          className="font-mono text-[11px] px-1.5 py-px rounded-[var(--radius-kbd)] bg-[var(--kbd-bg)] text-[var(--text)] break-words"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

const SECTION_STYLE: Record<
  ReleaseSectionKind,
  { icon: typeof Plus; badge: string; dot: string }
> = {
  added: {
    icon: Plus,
    badge: "bg-[var(--tint-success)] text-[var(--success)]",
    dot: "bg-[var(--success)]",
  },
  changed: {
    icon: SlidersHorizontal,
    badge: "bg-[var(--nav-hover-bg)] text-[var(--text)]",
    dot: "bg-[var(--text-muted)]",
  },
  fixed: {
    icon: Wrench,
    badge: "bg-[var(--tint-gold)] text-[var(--gold-accent)]",
    dot: "bg-[var(--mark)]",
  },
  other: {
    icon: Sparkles,
    badge: "bg-[var(--nav-hover-bg)] text-[var(--text-muted)]",
    dot: "bg-[var(--text-muted)]",
  },
};

const ReleaseSection: React.FC<{ section: ReleaseNoteSection }> = ({ section }) => {
  const { icon: Icon, badge, dot } = SECTION_STYLE[section.kind];
  return (
    <section className="py-4 flex flex-col gap-2.5">
      {section.heading && (
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${badge}`}
          >
            <Icon className="w-3.5 h-3.5" strokeWidth={2.2} />
          </span>
          <h3 className="text-[13.5px] font-semibold text-[var(--text)] tracking-tight">
            {section.heading}
          </h3>
        </div>
      )}

      {section.items.length > 0 && (
        <ul className={`flex flex-col gap-2 ${section.heading ? "pl-[34px]" : ""}`}>
          {section.items.map((item, idx) => (
            <li
              key={idx}
              className="relative pl-3.5 text-[13px] text-[var(--text)] leading-[1.55]"
            >
              <span
                aria-hidden="true"
                className={`absolute left-0 top-[8px] w-1 h-1 rounded-full ${dot}`}
              />
              {renderFormattedText(item)}
            </li>
          ))}
        </ul>
      )}

      {section.paragraphs.map((paragraph, idx) => (
        <p
          key={idx}
          className={`text-[12px] text-[var(--text-muted)] leading-relaxed ${
            section.heading ? "pl-[34px]" : ""
          }`}
        >
          {renderFormattedText(paragraph)}
        </p>
      ))}
    </section>
  );
};

export const ReleaseNotesModal: React.FC<ReleaseNotesModalProps> = ({
  version,
  body,
  hideMascot = false,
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
  const hasStatus = progress.phase !== "idle" || Boolean(statusNotice || error);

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
        className="glass-popover w-full max-w-[520px] max-h-[82vh] rounded-card bg-[var(--card-surface)] border border-[var(--card-border-strong)] shadow-[var(--shadow-popup)] flex flex-col overflow-hidden settings-enter"
      >
        <header className="glass-clear flex items-center gap-4 px-6 py-5 bg-[var(--card-surface-recess)] border-b border-[var(--hairline)]">
          {!hideMascot && (
            <div className="pointer-events-none shrink-0 w-[52px] h-[52px] flex items-center justify-center">
              <Mascot state="success" size={52} className="overflow-visible" />
            </div>
          )}
          <div className="flex-1 min-w-0 flex flex-col gap-1">
            <h2
              id="release-notes-modal-title"
              className="text-[20px] font-semibold text-[var(--text)] tracking-tight leading-tight truncate"
            >
              {t("updater.modal_heading")}
            </h2>
            <p className="text-[12.5px] text-[var(--text-muted)] leading-tight tabular-nums">
              {t("updater.modal_version", { version: version.replace(/^v/i, "") })}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isInstalling}
            aria-label={t("updater.close")}
            className="liquid-glass self-start w-8 h-8 -mr-2 -mt-1 rounded-full text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--nav-hover-bg)] flex items-center justify-center transition-[color,background-color] duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] disabled:opacity-40 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-6 py-1 divide-y divide-[var(--hairline)] select-text">
          {sections.length > 0 ? (
            sections.map((section, idx) => (
              <ReleaseSection key={`${section.heading || "plain"}-${idx}`} section={section} />
            ))
          ) : (
            <p className="py-4 text-[13px] text-[var(--text-muted)] leading-relaxed">
              {t("updater.default_notes")}
            </p>
          )}
        </div>

        {hasStatus && (
          <div className="px-6 pt-4 flex flex-col gap-2 border-t border-[var(--hairline)]">
            <UpdateProgress progress={progress} statusNotice={statusNotice} />
            {error && (
              <p className="text-[11.5px] text-[var(--danger)] font-medium">
                {error}
              </p>
            )}
          </div>
        )}

        <footer
          className={`flex items-center justify-end gap-2 px-6 py-4 ${
            hasStatus ? "" : "border-t border-[var(--hairline)]"
          }`}
        >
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
        </footer>
      </div>
    </div>
  );
};

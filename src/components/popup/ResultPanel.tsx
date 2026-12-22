import React, { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, ChevronRight, Lightbulb, ShieldCheck } from "lucide-react";
import type { PromptInsights, RedactionSummary } from "../../types/prompt";

interface ResultPanelProps {
  original: string;
  value: string;
  onChange: (value: string) => void;
  insights: PromptInsights;
  redaction: RedactionSummary | null;
  riskFlags: string[];
  /** Another row is shown below the panel, so the text gets a little less room. */
  compact: boolean;
}

/** Height of the text in px. The popup window has a fixed size, so open details take from it. */
const TEXT_MAX = 218;
const TEXT_MAX_WITH_DETAILS = 116;
const TEXT_MIN = 72;
const EXTRA_ROW = 32;

const CHIP =
  "liquid-glass flex items-center gap-1 h-6 px-2 rounded-full border text-[11px] font-medium select-none shrink-0";

/** The improved prompt (editable), the original folded above it, and what the model was unsure of. */
export const ResultPanel: React.FC<ResultPanelProps> = ({
  original,
  value,
  onChange,
  insights,
  redaction,
  riskFlags,
  compact,
}) => {
  const { t } = useTranslation();
  const [openDetail, setOpenDetail] = useState<"original" | "insights" | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  const sections = [
    { key: "unverified", title: t("popup.insights_unverified"), items: insights.unverified },
    { key: "assumptions", title: t("popup.insights_assumptions"), items: insights.assumptions },
    { key: "notes", title: t("popup.insights_notes"), items: insights.notes ? [insights.notes] : [] },
  ].filter((section) => section.items.length > 0);
  const insightCount = sections.reduce((sum, section) => sum + section.items.length, 0);

  const maxHeight =
    (openDetail ? TEXT_MAX_WITH_DETAILS : TEXT_MAX) - (compact ? EXTRA_ROW : 0);
  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(TEXT_MIN, Math.min(el.scrollHeight, maxHeight))}px`;
  }, [value, maxHeight]);

  const toggle = (detail: "original" | "insights") =>
    setOpenDetail((current) => (current === detail ? null : detail));

  return (
    <div className="flex flex-col gap-2.5">
      <div className="liquid-glass rounded-2xl border border-[var(--card-border)] bg-[var(--card-surface-recess)] overflow-hidden">
        <button
          type="button"
          onClick={() => toggle("original")}
          aria-expanded={openDetail === "original"}
          className="w-full h-8 px-3 flex items-center gap-1.5 text-left text-[11px] text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--nav-hover-bg)] transition-colors duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:bg-[var(--nav-hover-bg)]"
        >
          <ChevronRight
            className={`w-3.5 h-3.5 shrink-0 transition-transform duration-[var(--dur-ui)] ${
              openDetail === "original" ? "rotate-90" : ""
            }`}
          />
          <span className="font-medium shrink-0">{t("popup.original")}</span>
          {openDetail !== "original" && (
            <span className="truncate opacity-75">{original}</span>
          )}
        </button>
        {openDetail === "original" && (
          <p className="px-3 py-2 max-h-[96px] overflow-y-auto text-xs leading-relaxed whitespace-pre-wrap break-words select-text text-[var(--text-muted)]">
            {original}
          </p>
        )}
        <textarea
          ref={textRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-label={t("popup.result_label")}
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          className="block w-full px-3.5 py-3 border-0 border-t border-[var(--hairline)] bg-[var(--card-surface)] text-[12.5px] leading-[1.6] text-[var(--text)] font-sans resize-none select-text focus:outline-none focus-visible:shadow-[inset_2px_0_0_var(--mark)]"
        />
      </div>

      {(insightCount > 0 ||
        riskFlags.length > 0 ||
        Boolean(redaction && redaction.total_masked > 0)) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {insightCount > 0 && (
            <button
              type="button"
              onClick={() => toggle("insights")}
              aria-expanded={openDetail === "insights"}
              className={`${CHIP} border-[var(--card-border)] bg-[var(--subpanel-surface)] text-[var(--text)] hover:bg-[var(--nav-hover-bg)] transition-colors duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--input-focus-ring)]`}
            >
              <Lightbulb className="w-3.5 h-3.5 text-[var(--gold-accent)] shrink-0" />
              <span>{t("popup.insights", { count: insightCount })}</span>
              <ChevronRight
                className={`w-3 h-3 shrink-0 text-[var(--text-muted)] transition-transform duration-[var(--dur-ui)] ${
                  openDetail === "insights" ? "rotate-90" : ""
                }`}
              />
            </button>
          )}
          {redaction && redaction.total_masked > 0 && (
            <div
              className={`${CHIP} glass-tinted border-[var(--butter-border-subtle)] bg-[var(--tint-gold)] text-[var(--text)]`}
              title={t("popup.privacy_shield_tooltip", {
                categories: redaction.categories.join(", "),
              })}
            >
              <ShieldCheck className="w-3.5 h-3.5 text-[var(--gold-accent)] shrink-0" />
              <span>{t("popup.privacy_shield", { count: redaction.total_masked })}</span>
            </div>
          )}
          {riskFlags.length > 0 && (
            <div
              className={`${CHIP} glass-tinted border-[var(--warning-border)] bg-[var(--warning-bg)] text-[var(--warning)]`}
              title={t("popup.risk_flags_tooltip", { flags: riskFlags.join(", ") })}
            >
              <AlertTriangle className="w-3 h-3 shrink-0" />
              <span>{t("popup.risk_flags_warning")}</span>
            </div>
          )}
        </div>
      )}

      {openDetail === "insights" && insightCount > 0 && (
        <div className="max-h-[104px] overflow-y-auto rounded-2xl border border-[var(--card-border)] bg-[var(--subpanel-surface)] px-3 py-2.5 flex flex-col gap-2 select-text">
          {sections.map((section) => (
            <div key={section.key} className="flex flex-col gap-0.5">
              <span className="text-[11px] font-semibold text-[var(--text)]">
                {section.title}
              </span>
              {section.items.map((item, index) => (
                <p
                  key={index}
                  className="text-[11.5px] leading-relaxed text-[var(--text-muted)] break-words"
                >
                  {item}
                </p>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

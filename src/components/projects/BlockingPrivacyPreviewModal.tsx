import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ShieldAlert,
  ShieldCheck,
  FileCode2,
  ChevronDown,
  ChevronUp,
  Loader2,
  X,
} from "lucide-react";
import { ProjectScanPreview } from "../../types/project";

interface BlockingPrivacyPreviewModalProps {
  preview: ProjectScanPreview;
  providerName: string;
  isGenerating: boolean;
  onApprove: (consent: boolean) => void;
  onCancel: () => void;
}

export const BlockingPrivacyPreviewModal: React.FC<
  BlockingPrivacyPreviewModalProps
> = ({ preview, providerName, isGenerating, onApprove, onCancel }) => {
  const { t } = useTranslation();
  const [consent, setConsent] = useState<boolean>(false);
  const [showRawPayload, setShowRawPayload] = useState<boolean>(false);

  const payloadCharCount = preview.raw_payload.length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[var(--overlay)] select-none"
    >
      <div className="liquid-glass glass-popover relative w-full max-w-[620px] max-h-[90vh] flex flex-col rounded-card bg-[var(--card-surface)] border border-[var(--card-border)] p-6 text-xs font-sans overflow-hidden">
        <div className="flex items-start justify-between pb-4 shrink-0">
          <div>
            <h2
              id="privacy-modal-title"
              className="text-base font-bold text-[var(--text)] tracking-tight"
            >
              {t("projects.preview.title")}
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-1 font-mono truncate max-w-[480px]">
              {preview.root_path}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isGenerating}
            className="text-[var(--text-muted)] hover:text-[var(--text)] p-1 rounded-lg transition-colors cursor-pointer disabled:opacity-50 focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--ring)]"
            aria-label={t("common.close")}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto py-4 space-y-4 pr-1">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="liquid-glass rounded-2xl bg-[var(--card-surface-recess)] border border-[var(--card-border)] p-3 flex flex-col gap-0.5">
              <span className="text-[10px] text-[var(--text-muted)] uppercase tracking-wider font-semibold">
                {t("projects.preview.included_files")}
              </span>
              <span className="text-sm font-bold text-[var(--text)]">
                {preview.included_files.length}
              </span>
            </div>

            <div className="liquid-glass rounded-2xl bg-[var(--card-surface-recess)] border border-[var(--card-border)] p-3 flex flex-col gap-0.5">
              <span className="text-[10px] text-[var(--text-muted)] uppercase tracking-wider font-semibold">
                {t("projects.preview.payload_budget")}
              </span>
              <span className="text-sm font-bold text-[var(--text)]">
                {payloadCharCount} / 12,000 {t("projects.preview.chars")}
              </span>
            </div>

            <div
              className={`rounded-2xl border p-3 flex flex-col gap-0.5 ${
                preview.masked_secrets_count > 0
                  ? "bg-[var(--warning-bg)] border-[var(--warning-border)] text-[var(--warning)]"
                  : "liquid-glass bg-[var(--card-surface-recess)] border-[var(--card-border)] text-[var(--text)]"
              }`}
            >
              <span className="text-[10px] uppercase tracking-wider font-semibold flex items-center gap-1">
                {preview.masked_secrets_count > 0 ? (
                  <ShieldAlert className="w-3 h-3" />
                ) : (
                  <ShieldCheck className="w-3 h-3 text-[var(--success)]" />
                )}
                {t("projects.preview.masked_secrets")}
              </span>
              <span className="text-sm font-bold">
                {preview.masked_secrets_count > 0
                  ? `${preview.masked_secrets_count} ${t("projects.preview.masked_tokens")}`
                  : t("projects.preview.zero_secrets")}
              </span>
            </div>
          </div>

          <div className="liquid-glass rounded-2xl bg-[var(--card-surface-recess)] border border-[var(--card-border)] p-3 text-[11px] text-[var(--text-muted)] leading-relaxed">
            <span className="font-semibold text-[var(--text)]">
              {t("projects.preview.protection_notice_title")}:
            </span>{" "}
            {t("projects.preview.protection_notice_desc")}
          </div>

          <div>
            <h3 className="text-xs font-semibold text-[var(--text)] mb-2 flex items-center gap-1.5">
              <FileCode2 className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              {t("projects.preview.files_to_send")}
            </h3>
            <div className="liquid-glass rounded-2xl bg-[var(--card-surface-recess)] border border-[var(--card-border)] max-h-36 overflow-y-auto divide-y divide-[var(--hairline)]">
              {preview.included_files.map((file, idx) => (
                <div
                  key={idx}
                  className="px-3 py-1.5 flex items-center justify-between text-[11px] font-mono"
                >
                  <span className="truncate pr-3 text-[var(--text)]">
                    {file.path}
                  </span>
                  <span className="text-[10px] text-[var(--text-muted)] shrink-0">
                    {file.char_count} chars
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => setShowRawPayload(!showRawPayload)}
              className="liquid-glass w-full px-4 py-2 rounded-full bg-[var(--card-surface-recess)] border border-[var(--card-border)] hover:bg-[var(--card-surface-hover)] flex items-center justify-between text-xs font-medium text-[var(--text)] cursor-pointer transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--ring)]"
            >
              <span>{t("projects.preview.inspect_payload")}</span>
              {showRawPayload ? (
                <ChevronUp className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              )}
            </button>
            {showRawPayload && (
              <pre className="liquid-glass p-3 text-[10px] font-mono bg-[var(--card-surface)] text-[var(--text)] max-h-48 overflow-y-auto overflow-x-hidden whitespace-pre-wrap break-all rounded-2xl border border-[var(--card-border)] select-text">
                {preview.raw_payload}
              </pre>
            )}
          </div>

          <label className="liquid-glass flex items-start gap-2.5 p-3 rounded-2xl bg-[var(--card-surface-recess)] border border-[var(--card-border)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              disabled={isGenerating}
              className="mt-0.5 rounded border-[var(--border-strong)] accent-[var(--mark)] cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--ring)]"
            />
            <span className="text-xs text-[var(--text)] leading-snug">
              {t("projects.preview.consent_checkbox", { provider: providerName })}
            </span>
          </label>
        </div>

        <div className="pt-4 flex items-center justify-end gap-3 shrink-0">
          <button
            type="button"
            onClick={onCancel}
            disabled={isGenerating}
            className="liquid-glass px-4 py-2 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text)] rounded-full transition-colors cursor-pointer disabled:opacity-50 focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--ring)]"
          >
            {t("common.cancel")}
          </button>

          <button
            type="button"
            onClick={() => onApprove(consent)}
            disabled={!consent || isGenerating}
            className="px-5 py-2.5 text-xs font-bold bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)] border border-[var(--btn-primary-border)] hover:bg-[var(--btn-primary-hover-bg)] rounded-full transition-[background-color,transform] duration-[var(--dur-ui)] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] active:scale-[0.98]"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {t("projects.preview.generating")}
              </>
            ) : (
              t("projects.preview.approve_and_generate")
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

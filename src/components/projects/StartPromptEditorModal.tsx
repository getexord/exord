import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Copy, Check, Save, X } from "lucide-react";
import { RegisteredProject } from "../../types/project";
import { LineNumberedTextarea } from "../ui/LineNumberedTextarea";

interface StartPromptEditorModalProps {
  project: RegisteredProject;
  onSave: (updatedPrompt: string) => Promise<void>;
  onClose: () => void;
}

export const StartPromptEditorModal: React.FC<StartPromptEditorModalProps> = ({
  project,
  onSave,
  onClose,
}) => {
  const { t } = useTranslation();
  const [promptText, setPromptText] = useState<string>(project.start_prompt);
  const [copied, setCopied] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [saveSuccess, setSaveSuccess] = useState<boolean>(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(promptText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch (e) {
      console.error("Failed to copy start prompt:", e);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave(promptText);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 1500);
    } catch (e) {
      console.error("Failed to save start prompt:", e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="editor-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[var(--overlay)] select-none"
    >
      <div className="liquid-glass glass-popover relative w-full max-w-[720px] max-h-[92vh] flex flex-col rounded-card bg-[var(--surface)] border border-[var(--border)] p-6 text-xs font-sans overflow-hidden">
        <div className="flex items-start justify-between pb-4 shrink-0">
          <div>
            <h2
              id="editor-modal-title"
              className="text-[15px] font-semibold tracking-tight text-[var(--text)] flex items-center gap-2"
            >
              {project.name}
              <span className="text-[11px] font-normal text-[var(--text-muted)]">
                · {t("projects.editor.title")}
              </span>
            </h2>
            <p className="text-[11px] text-[var(--text-muted)] font-mono mt-0.5 truncate max-w-[520px]">
              {project.path}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-[var(--text-muted)] hover:text-[var(--text)] p-1 rounded-lg transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--input-focus-ring)]"
            aria-label={t("common.close")}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 py-4 flex flex-col min-h-[300px]">
          <LineNumberedTextarea
            aria-labelledby="editor-modal-title"
            value={promptText}
            onChange={(e) => setPromptText(e.target.value)}
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            className="liquid-glass flex-1 w-full rounded-2xl bg-[var(--bg)] border border-[var(--border-strong)] focus-within:ring-1 focus-within:ring-[var(--input-focus-ring)] focus-within:border-[var(--mark)]"
            placeholder={t("projects.editor.placeholder")}
          />
        </div>

        <div className="pt-4 flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={handleCopy}
            className="liquid-glass px-3.5 py-2 text-xs font-medium text-[var(--text)] bg-[var(--subpanel-surface)] hover:bg-[var(--nav-hover-bg)] border-0 rounded-full transition-colors cursor-pointer flex items-center gap-1.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--input-focus-ring)]"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-[var(--success)]" />
                {t("common.copied")}
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                {t("common.copy")}
              </>
            )}
          </button>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="liquid-glass px-4 py-2 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text)] rounded-full transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--input-focus-ring)]"
            >
              {t("common.close")}
            </button>

            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="liquid-glass-primary px-5 py-2.5 text-xs font-bold bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)] border border-[var(--btn-primary-border)] hover:bg-[var(--btn-primary-hover-bg)] rounded-full transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-50 focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--input-focus-ring)]"
            >
              {saveSuccess ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  {t("common.saved")}
                </>
              ) : (
                <>
                  <Save className="w-3.5 h-3.5" />
                  {saving ? t("common.saving") : t("common.save")}
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

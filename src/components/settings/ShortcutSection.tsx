import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppSettings } from "../../types/settings";
import { invoke } from "@tauri-apps/api/core";
import { SectionHeader } from "./primitives";
import { DailyUseGroup } from "./DailyUseGroup";
import { TRIGGER_COMMAND, useCapabilities } from "../../utils/capabilities";

interface ShortcutSectionProps {
  settings: AppSettings;
  onApplyShortcut: (shortcut: string) => Promise<void>;
  onChange: (updated: Partial<AppSettings>) => void;
}

const DEFAULT_SHORTCUT = "Ctrl+Shift+Space";

const ARROW_DISPLAY: Record<string, string> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
};

export const ShortcutSection: React.FC<ShortcutSectionProps> = ({
  settings,
  onApplyShortcut,
  onChange,
}) => {
  const { t } = useTranslation();
  const capabilities = useCapabilities();
  const [commandCopied, setCommandCopied] = useState<boolean>(false);
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [heldKeys, setHeldKeys] = useState<string[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const activeShortcut = settings.shortcut || DEFAULT_SHORTCUT;
  const isCustomized =
    activeShortcut.toLowerCase() !== DEFAULT_SHORTCUT.toLowerCase();

  const startRecording = () => {
    setErrorMessage(null);
    setHeldKeys([]);
    setIsRecording(true);
  };

  const formatShortcutError = (err: unknown): string => {
    const msg =
      typeof err === "string"
        ? err
        : (err as Error)?.message || String(err);
    if (/already in use|conflict|register/i.test(msg)) {
      return t("settings.shortcut.conflict_error");
    }
    return t("settings.shortcut.registration_failed", { error: msg });
  };

  const handleResetDefault = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsRecording(false);
    setHeldKeys([]);
    setErrorMessage(null);
    try {
      await onApplyShortcut(DEFAULT_SHORTCUT);
    } catch (err) {
      setErrorMessage(formatShortcutError(err));
    }
  };

  useEffect(() => {
    if (!isRecording) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === "Escape") {
        setIsRecording(false);
        setHeldKeys([]);
        setErrorMessage(null);
        return;
      }

      const isCtrl = e.ctrlKey || e.key === "Control";
      const isAlt = e.altKey || e.key === "Alt";
      const isShift = e.shiftKey || e.key === "Shift";
      const isMeta = e.metaKey || e.key === "Meta" || e.key === "OS";

      const isOnlyModifier =
        e.key === "Control" ||
        e.key === "Alt" ||
        e.key === "Shift" ||
        e.key === "Meta" ||
        e.key === "OS";

      const modifiers: string[] = [];
      if (isCtrl) modifiers.push("Ctrl");
      if (isAlt) modifiers.push("Alt");
      if (isShift) modifiers.push("Shift");
      if (isMeta) modifiers.push("Win");

      if (isOnlyModifier) {
        setHeldKeys([...modifiers, "…"]);
        setErrorMessage(null);
        return;
      }

      if (modifiers.length === 0) {
        setErrorMessage(t("settings.shortcut.invalid_combination"));
        return;
      }

      let triggerKey = "";
      if (e.code === "Space" || e.key === " ") {
        triggerKey = "Space";
      } else if (e.code === "Enter" || e.key === "Enter") {
        triggerKey = "Enter";
      } else if (e.code === "Tab" || e.key === "Tab") {
        triggerKey = "Tab";
      } else if (e.code === "Backspace" || e.key === "Backspace") {
        triggerKey = "Backspace";
      } else if (e.code === "Delete" || e.key === "Delete") {
        triggerKey = "Delete";
      } else if (e.code.startsWith("Key")) {
        triggerKey = e.code.replace("Key", "").toUpperCase();
      } else if (e.code.startsWith("Digit")) {
        triggerKey = e.code.replace("Digit", "");
      } else if (/^F\d{1,2}$/i.test(e.code)) {
        triggerKey = e.code.toUpperCase();
      } else if (e.code === "ArrowUp") {
        triggerKey = "ArrowUp";
      } else if (e.code === "ArrowDown") {
        triggerKey = "ArrowDown";
      } else if (e.code === "ArrowLeft") {
        triggerKey = "ArrowLeft";
      } else if (e.code === "ArrowRight") {
        triggerKey = "ArrowRight";
      } else if (e.key && e.key.length === 1) {
        triggerKey = e.key.toUpperCase();
      } else {
        triggerKey = e.key;
      }

      const combination = [...modifiers, triggerKey].join("+");
      setIsRecording(false);
      setHeldKeys([]);
      void onApplyShortcut(combination)
        .then(() => {
          setErrorMessage(null);
        })
        .catch((err) => {
          setErrorMessage(formatShortcutError(err));
        });
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      const modifiers: string[] = [];
      if (e.ctrlKey) modifiers.push("Ctrl");
      if (e.altKey) modifiers.push("Alt");
      if (e.shiftKey) modifiers.push("Shift");
      if (e.metaKey) modifiers.push("Win");

      if (modifiers.length > 0) {
        setHeldKeys([...modifiers, "…"]);
      } else {
        setHeldKeys([]);
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("keyup", handleKeyUp, true);

    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("keyup", handleKeyUp, true);
    };
  }, [isRecording, onApplyShortcut, t]);

  const handleOpenPortal = async () => {
    setErrorMessage(null);
    try {
      await invoke("configure_global_shortcut_portal");
    } catch {
      setErrorMessage(t("settings.shortcut.portal_failed"));
    }
  };

  const handleCopyCommand = async () => {
    try {
      await navigator.clipboard.writeText(TRIGGER_COMMAND);
      setCommandCopied(true);
      window.setTimeout(() => setCommandCopied(false), 2000);
    } catch {
      // The command is selectable in the card; nothing else to do.
    }
  };

  const actionButtonClass =
    "liquid-glass self-center rounded-full bg-[var(--keycap-surface)] border border-[var(--keycap-border)] px-6 py-2 text-[13px] text-[var(--text)] hover:bg-[var(--card-surface-hover)] active:scale-[0.98] transition-[background-color,transform] duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)]";

  // No native shortcut API (Wayland): the desktop owns the key, not Exord.
  if (
    capabilities &&
    (capabilities.global_hotkey === "portal" ||
      capabilities.global_hotkey === "cli_only")
  ) {
    const isPortal = capabilities.global_hotkey === "portal";
    return (
      <section className="flex flex-col gap-5 settings-stagger">
        <SectionHeader
          title={t("settings.shortcut.title")}
          description={t("settings.shortcut.description")}
        />
        <div className="liquid-glass rounded-card bg-[var(--card-surface)] border border-[var(--card-border)] px-6 py-6 flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <span className="text-[14px] font-semibold text-[var(--text)]">
              {isPortal
                ? t("settings.shortcut.portal_title")
                : t("settings.shortcut.cli_title")}
            </span>
            <span className="text-[13px] text-[var(--text-muted)] leading-relaxed">
              {isPortal
                ? t("settings.shortcut.portal_description")
                : t("settings.shortcut.cli_description")}
            </span>
          </div>

          {isPortal ? (
            <button
              type="button"
              onClick={() => void handleOpenPortal()}
              className={actionButtonClass}
            >
              {t("settings.shortcut.portal_open")}
            </button>
          ) : (
            <>
              <code className="rounded-2xl bg-[var(--keycap-surface)] border border-[var(--keycap-border)] px-4 py-3 text-[14px] font-mono text-[var(--keycap-text)] select-text text-center">
                {TRIGGER_COMMAND}
              </code>
              <button
                type="button"
                onClick={() => void handleCopyCommand()}
                className={actionButtonClass}
              >
                {commandCopied ? t("common.copied") : t("settings.shortcut.cli_copy")}
              </button>
              <span className="text-[12px] text-[var(--text-muted)] leading-relaxed">
                {t("settings.shortcut.cli_note")}
              </span>
            </>
          )}

          {errorMessage && (
            <span className="text-[12px] text-[var(--danger)] font-medium">
              {errorMessage}
            </span>
          )}
        </div>
        <DailyUseGroup settings={settings} onChange={onChange} />
      </section>
    );
  }

  const displayKeys =
    isRecording && heldKeys.length > 0
      ? heldKeys
      : activeShortcut.split("+").map((s) => s.trim());

  return (
    <section className="flex flex-col gap-5 settings-stagger">
      <SectionHeader
        title={t("settings.shortcut.title")}
        description={t("settings.shortcut.description")}
      />

      <div className="liquid-glass rounded-card bg-[var(--card-surface)] border border-[var(--card-border)] px-6 py-5 flex flex-col">
        <span className="text-[13px] text-[var(--eyebrow)] select-none">
          {t("settings.shortcut.label")}
        </span>

        <div
          role="button"
          tabIndex={0}
          aria-label={t("settings.shortcut.label")}
          aria-pressed={isRecording}
          onClick={startRecording}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              startRecording();
            }
          }}
          className={`w-full py-8 px-4 rounded-card flex flex-col items-center justify-center gap-5 select-none cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] transition-[background-color] duration-[var(--dur-ui)] ${
            isRecording ? "bg-[var(--tint-gold)]" : ""
          }`}
        >
          <div className="flex items-center justify-center gap-2.5 flex-wrap">
            {displayKeys.map((key, idx) => (
              <React.Fragment key={idx}>
                {idx > 0 && (
                  <span className="text-[15px] text-[var(--eyebrow)] font-mono font-bold select-none px-0.5">
                    +
                  </span>
                )}
                <span
                  className="liquid-glass h-14 px-6 rounded-2xl border flex items-center justify-center text-[15px] font-mono font-bold tabular-nums text-center select-none transition-colors duration-[var(--dur-ui)]"
                  style={{
                    minWidth: key === "Space" ? 136 : 88,
                    backgroundColor: "var(--keycap-surface)",
                    borderColor: isRecording
                      ? "var(--keycap-active-border)"
                      : "var(--keycap-border)",
                    color: isRecording
                      ? "var(--keycap-trigger-text)"
                      : "var(--keycap-text)",
                  }}
                >
                  {ARROW_DISPLAY[key] ?? key}
                </span>
              </React.Fragment>
            ))}
          </div>

          <div className="flex flex-col items-center gap-1 text-center">
            <span
              className={`text-[13px] transition-colors ${
                isRecording
                  ? "text-[var(--text)] font-semibold"
                  : "text-[var(--text-muted)]"
              }`}
            >
              {isRecording
                ? t("settings.shortcut.recording_prompt")
                : t("settings.shortcut.click_to_record")}
            </span>

            {errorMessage && (
              <span className="text-[12px] text-[var(--danger)] font-medium mt-1">
                {errorMessage}
              </span>
            )}
          </div>
        </div>

        {!isRecording && (
          <button
            type="button"
            onClick={handleResetDefault}
            disabled={!isCustomized}
            className="liquid-glass self-center rounded-full bg-[var(--keycap-surface)] border border-[var(--keycap-border)] px-6 py-2 text-[13px] text-[var(--text)] hover:bg-[var(--card-surface-hover)] active:scale-[0.98] transition-[background-color,transform] duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {t("settings.shortcut.reset_default")}
          </button>
        )}
      </div>

      <DailyUseGroup settings={settings} onChange={onChange} />
    </section>
  );
};

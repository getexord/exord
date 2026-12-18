import React, { useState, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import {
  Copy,
  Check,
  CheckCircle2,
  RotateCw,
  ShieldCheck,
  AlertTriangle,
  SlidersHorizontal,
} from "lucide-react";
import { Mascot } from "../components/common/Mascot";
import { PopupRail, RailPopover } from "../components/popup/PopupRail";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  SharpenResponse,
  RedactionSummary,
  PromptCandidate,
} from "../types/prompt";
import { AppSettings } from "../types/settings";
import { PopupContextInfo, RegisteredProject, SendPreview } from "../types/project";
import { needsManualPaste, useCapabilities } from "../utils/capabilities";
import {
  syncDocumentTheme,
  THEME_STORAGE_KEY,
  THEME_CHANGED_EVENT,
  ThemePreference,
} from "../utils/theme";
import { classifyProviderError } from "../utils/providerErrors";

/** Keyboard shortcuts of the error state (Ctrl on Windows and Linux). */
const RETRY_SHORTCUT = "Ctrl+R";
const PASTE_ORIGINAL_SHORTCUT = "Ctrl+Shift+O";

export type PopupState = "ready" | "thinking" | "changes" | "error";

interface ApplySharpenedResult {
  pasted: boolean;
  copiedToClipboard: boolean;
  status: "pasted" | "copied_to_clipboard";
}

interface ErrorDetails {
  raw: string;
  code: string;
  elapsed: string;
}

interface PopupViewProps {
  initialPrompt?: string;
  onClose?: () => void;
}

const PROVIDER_NAMES: Record<string, string> = {
  openrouter: "OpenRouter",
  openai: "OpenAI",
  gemini: "Google Gemini",
  groq: "Groq",
  mistral: "Mistral",
  deepseek: "DeepSeek",
  together: "Together",
  ollama: "Ollama",
  lmstudio: "LM Studio",
  custom: "Custom URL",
};

const parseErrorCode = (raw: string): string => {
  switch (classifyProviderError(raw)) {
    case "unauthorized":
      return "HTTP 401 · invalid_api_key";
    case "payment":
      return "HTTP 402 · insufficient_credits";
    case "forbidden":
      return "HTTP 403 · forbidden";
    case "rate_limited":
      return "HTTP 429 · rate_limited";
    case "timeout":
      return "Connection timeout";
    case "no_key":
      return "AUTH · no_api_key";
    case "network":
      return "Network error";
    default:
      return raw.length > 32 ? raw.slice(0, 30) + "..." : raw;
  }
};

const ERROR_DESC_KEYS: Record<string, string> = {
  unauthorized: "popup.error_desc_unauthorized",
  payment: "popup.error_desc_payment",
  forbidden: "popup.error_desc_forbidden",
  rate_limited: "popup.error_desc_rate_limited",
  timeout: "popup.error_desc_timeout",
  network: "popup.error_desc_network",
};

const pickCandidateText = (
  candidates: PromptCandidate[] | undefined,
  recommended: string | undefined
): string => {
  if (!candidates || candidates.length === 0) return "";
  const found = recommended
    ? candidates.find((c) => c.id === recommended)
    : undefined;
  return (found ?? candidates[0]).prompt || "";
};

const isMissingModelConfigError = (details: ErrorDetails | null): boolean =>
  Boolean(
    details &&
      (details.code === "AUTH · no_api_key" ||
        /no api key|credential store/i.test(details.raw))
  );

export const PopupView: React.FC<PopupViewProps> = ({
  initialPrompt,
  onClose,
}) => {
  const { t, i18n } = useTranslation();
  const [state, setState] = useState<PopupState>("ready");
  const [promptText, setPromptText] = useState<string>(initialPrompt || "");
  const [refinedPrompt, setRefinedPrompt] = useState<string>("");
  const [refinedMasked, setRefinedMasked] = useState<string>("");
  const [keepPlaceholders, setKeepPlaceholders] = useState<boolean>(false);
  const keepPlaceholdersDefaultRef = useRef<boolean>(false);
  const [pasteOriginalState, setPasteOriginalState] = useState<
    "idle" | "pasting" | "copied"
  >("idle");
  const [copied, setCopied] = useState<boolean>(false);
  const [copiedFallback, setCopiedFallback] = useState<boolean>(false);
  const [errorCopied, setErrorCopied] = useState<boolean>(false);
  const [applied, setApplied] = useState<boolean>(false);
  const [errorDetails, setErrorDetails] = useState<ErrorDetails | null>(null);
  const [activeProvider, setActiveProvider] = useState<string>("OpenRouter");
  const startTimeRef = useRef<number>(0);
  const isMountedRef = useRef<boolean>(true);
  const requestIdRef = useRef<number>(0);

  const [availableProjects, setAvailableProjects] = useState<
    RegisteredProject[]
  >([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    null
  );
  const [autoSelected, setAutoSelected] = useState<"path" | "last" | null>(
    null
  );
  const capabilities = useCapabilities();
  // Where the app cannot paste for the user (Linux), copying is the final action.
  const manualPaste = needsManualPaste(capabilities);
  const [previewOpen, setPreviewOpen] = useState<boolean>(false);
  const [preview, setPreview] = useState<SendPreview | null>(null);
  const [previewStatus, setPreviewStatus] = useState<
    "idle" | "loading" | "error"
  >("idle");
  const [openPopover, setOpenPopover] = useState<RailPopover>(null);
  const [attachedFiles, setAttachedFiles] = useState<string[]>([]);
  const [redactionSummary, setRedactionSummary] =
    useState<RedactionSummary | null>(null);
  const [riskFlags, setRiskFlags] = useState<string[]>([]);
  const [hideMascot, setHideMascot] = useState<boolean>(false);
  const [glassSurfaces, setGlassSurfaces] = useState<boolean>(false);

  useEffect(() => {
    document.body.classList.add("popup-window");
    return () => {
      document.body.classList.remove("popup-window");
    };
  }, []);

  const currentThemeRef = useRef<ThemePreference>("system");

  const refreshSettings = () => {
    invoke<AppSettings>("get_settings")
      .then((settings) => {
        if (!isMountedRef.current) return;
        if (settings.theme) {
          currentThemeRef.current = settings.theme;
          syncDocumentTheme(settings.theme);
        }
        if (settings.language) {
          i18n.changeLanguage(settings.language);
        }
        if (settings.provider) {
          setActiveProvider(
            PROVIDER_NAMES[settings.provider] || settings.provider
          );
        }
        setHideMascot(Boolean(settings.hide_mascot));
        setGlassSurfaces(settings.glass_surfaces === true);
        keepPlaceholdersDefaultRef.current =
          settings.keep_placeholders_on_paste === true;
      })
      .catch(() => {});
  };

  // Immediate cached theme application on mount & load settings
  useEffect(() => {
    try {
      const cached = localStorage.getItem(THEME_STORAGE_KEY) as ThemePreference | null;
      if (cached === "light" || cached === "dark" || cached === "system") {
        currentThemeRef.current = cached;
        syncDocumentTheme(cached);
      }
    } catch {
      // Ignore localStorage errors
    }
    refreshSettings();
  }, [i18n]);

  // Live theme synchronization across windows and OS color scheme changes
  useEffect(() => {
    let unlistenTheme: (() => void) | null = null;
    listen<ThemePreference>(THEME_CHANGED_EVENT, (event) => {
      if (event.payload && isMountedRef.current) {
        currentThemeRef.current = event.payload;
        syncDocumentTheme(event.payload);
      }
    })
      .then((unlisten) => {
        unlistenTheme = unlisten;
      })
      .catch(() => {});

    const handleStorage = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY && e.newValue && isMountedRef.current) {
        const theme = e.newValue as ThemePreference;
        if (theme === "light" || theme === "dark" || theme === "system") {
          currentThemeRef.current = theme;
          syncDocumentTheme(theme);
        }
      }
    };
    window.addEventListener("storage", handleStorage);

    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const handleMediaChange = () => {
      if (currentThemeRef.current === "system") {
        syncDocumentTheme("system");
      }
    };
    mediaQuery.addEventListener("change", handleMediaChange);

    return () => {
      if (unlistenTheme) unlistenTheme();
      window.removeEventListener("storage", handleStorage);
      mediaQuery.removeEventListener("change", handleMediaChange);
    };
  }, []);

  const lastProcessedTimestampRef = useRef<number | null>(null);

  const activeProject =
    selectedProjectId && selectedProjectId !== "none"
      ? availableProjects.find((p) => p.id === selectedProjectId) || null
      : null;

  const effectivePrompt = promptText.trim() || t("popup.idle_prompt");
  const cornerMascotVisible =
    !hideMascot && (state === "thinking" || state === "changes");
  const showAutoChip = autoSelected !== null && activeProject !== null;
  const hasHeaderBadges =
    showAutoChip ||
    Boolean(redactionSummary && redactionSummary.total_masked > 0) ||
    riskFlags.length > 0 ||
    state === "thinking" ||
    (state === "error" && !isMissingModelConfigError(errorDetails));
  const showHeader = hasHeaderBadges || cornerMascotVisible;
  const errorDescKey = errorDetails
    ? ERROR_DESC_KEYS[classifyProviderError(errorDetails.raw)]
    : undefined;
  const canKeepPlaceholders =
    Boolean(redactionSummary && redactionSummary.total_masked > 0) &&
    refinedMasked.trim().length > 0;
  const outputPrompt =
    canKeepPlaceholders && keepPlaceholders ? refinedMasked : refinedPrompt;

  const triggerSharpen = async (
    textToRun?: string,
    overrideProjectId?: string | null
  ) => {
    const rawText = textToRun !== undefined ? textToRun : promptText;
    const promptToSharpen = rawText.trim();
    if (!promptToSharpen) {
      return;
    }

    const reqId = ++requestIdRef.current;

    setState("thinking");
    setErrorDetails(null);
    setCopiedFallback(false);
    setPasteOriginalState("idle");
    startTimeRef.current = performance.now();

    const targetProjId =
      overrideProjectId !== undefined
        ? overrideProjectId === "none"
          ? "none"
          : overrideProjectId || undefined
        : selectedProjectId === "none" || !selectedProjectId
        ? "none"
        : selectedProjectId;

    try {
      const response = await invoke<SharpenResponse>("sharpen_prompt", {
        messages: [
          {
            role: "user",
            content: promptToSharpen,
          },
        ],
        projectId: targetProjId,
      });

      if (!isMountedRef.current || reqId !== requestIdRef.current) return;

      setAttachedFiles(response.context_files || []);

      const candidateText =
        pickCandidateText(response.candidates, response.recommended_variant) ||
        promptToSharpen;
      const maskedText = pickCandidateText(
        response.masked_candidates,
        response.recommended_variant
      );

      setRefinedPrompt(candidateText);
      setRefinedMasked(maskedText);
      setKeepPlaceholders(keepPlaceholdersDefaultRef.current);
      setRedactionSummary(response.redaction_summary || null);
      setRiskFlags(response.risk_flags || []);
      setState("changes");
    } catch (err) {
      if (!isMountedRef.current || reqId !== requestIdRef.current) return;
      const errMsg =
        typeof err === "string"
          ? err
          : (err as Error)?.message || "Sharpening failed";
      if (errMsg === "Cancelled") {
        return;
      }

      const elapsed = (
        (performance.now() - startTimeRef.current) /
        1000
      ).toFixed(1);

      setErrorDetails({
        raw: errMsg,
        code: parseErrorCode(errMsg),
        elapsed,
      });
      setRedactionSummary(null);
      setRiskFlags([]);
      setState("error");
    }
  };

  const handleIncomingCaptureState = (ctx: PopupContextInfo) => {
    const incomingTs = ctx.timestamp ?? 0;
    if (incomingTs === lastProcessedTimestampRef.current) {
      return;
    }
    const hadPreviousCapture = lastProcessedTimestampRef.current !== null;
    lastProcessedTimestampRef.current = incomingTs;
    if (hadPreviousCapture && incomingTs > 0) {
      requestIdRef.current += 1;
      invoke("cancel_sharpen").catch(() => {});
    }

    setRefinedPrompt("");
    setRefinedMasked("");
    setKeepPlaceholders(false);
    setPasteOriginalState("idle");
    setErrorDetails(null);
    setCopied(false);
    setCopiedFallback(false);
    setErrorCopied(false);
    setApplied(false);
    setAttachedFiles([]);
    setOpenPopover(null);
    setRedactionSummary(null);
    setRiskFlags([]);
    setPreviewOpen(false);
    setPreview(null);
    setPreviewStatus("idle");
    refreshSettings();

    const captured = ctx.captured_prompt || "";
    setPromptText(captured);
    setAvailableProjects(ctx.available_projects || []);
    if (ctx.selected_project_id !== undefined) {
      setSelectedProjectId(ctx.selected_project_id);
    }
    setAutoSelected(ctx.auto_selected ?? null);

    setState("ready");
  };

  useEffect(() => {
    isMountedRef.current = true;

    invoke<PopupContextInfo>("get_popup_capture_state")
      .then((ctx) => {
        if (!isMountedRef.current) return;
        if (initialPrompt) {
          setPromptText(initialPrompt);
          setAvailableProjects(ctx.available_projects || []);
          if (ctx.selected_project_id) {
            setSelectedProjectId(ctx.selected_project_id);
          }
          setAutoSelected(ctx.auto_selected ?? null);
        } else {
          handleIncomingCaptureState(ctx);
        }
      })
      .catch(() => {});

    let unlistenOpened: (() => void) | null = null;
    listen<PopupContextInfo>("popup-opened", (event) => {
      if (!isMountedRef.current) return;
      refreshSettings();
      handleIncomingCaptureState(event.payload);
    })
      .then((unlisten) => {
        unlistenOpened = unlisten;
      })
      .catch(() => {});

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        refreshSettings();
        invoke<PopupContextInfo>("get_popup_capture_state")
          .then((ctx) => {
            if (!isMountedRef.current) return;
            handleIncomingCaptureState(ctx);
          })
          .catch(() => {});
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", handleVisibilityChange);

    return () => {
      isMountedRef.current = false;
      if (unlistenOpened) unlistenOpened();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", handleVisibilityChange);
    };
  }, [initialPrompt]);

  const handleSelectProject = async (id: string | null) => {
    setSelectedProjectId(id || "none");
    setAutoSelected(null);
    setOpenPopover(null);
    try {
      await invoke("set_popup_active_project", { projectId: id });
    } catch (err) {
      console.error("Failed to set active project:", err);
    }
    if (state === "changes") {
      triggerSharpen(promptText, id);
    }
  };

  const handleStartSharpening = () => {
    triggerSharpen();
  };

  const handleCancelSharpening = () => {
    requestIdRef.current += 1;
    invoke("cancel_sharpen").catch(() => {});
    setState("ready");
    setErrorDetails(null);
    setRedactionSummary(null);
    setRiskFlags([]);
    setCopiedFallback(false);
    setOpenPopover(null);
    invoke("hide_popup").catch(() => {});
    if (onClose) onClose();
  };

  const handleRevert = () => {
    setState("ready");
    setErrorDetails(null);
    setRedactionSummary(null);
    setRiskFlags([]);
    setCopiedFallback(false);
    setOpenPopover(null);
  };

  // Writes to the clipboard through the backend; if the compositor refuses a background
  // write (GNOME on Wayland), falls back to the focused popup's own clipboard access.
  const copyText = async (text: string) => {
    try {
      await invoke("copy_sharpened_text", { text });
    } catch (err) {
      if (typeof navigator === "undefined" || !navigator.clipboard) throw err;
      await navigator.clipboard.writeText(text);
    }
  };

  // Linux: the text is on the clipboard, so say how to paste it and get out of the way.
  const finishManualCopy = () => {
    setCopied(true);
    setCopiedFallback(true);
    setTimeout(() => {
      if (!isMountedRef.current) return;
      setCopied(false);
      setCopiedFallback(false);
      setApplied(false);
      setPasteOriginalState("idle");
      setState("ready");
      invoke("hide_popup").catch(() => {});
      if (onClose) onClose();
    }, 1200);
  };

  const copiedNotice = manualPaste
    ? t("popup.copied_manual_paste")
    : t("popup.copied_fallback");

  const handleCopy = async () => {
    const textToCopy = outputPrompt || effectivePrompt;
    try {
      await copyText(textToCopy);
      setCopied(true);
      setTimeout(() => {
        if (isMountedRef.current) setCopied(false);
      }, 2000);
    } catch (err) {
      const errMsg =
        typeof err === "string"
          ? err
          : (err as Error)?.message || "Clipboard copy failed";
      setErrorDetails({
        raw: errMsg,
        code: parseErrorCode(errMsg),
        elapsed: "0.0",
      });
      setState("error");
    }
  };

  const handleCopyError = async () => {
    if (!errorDetails) return;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(errorDetails.raw);
      }
      setErrorCopied(true);
      setTimeout(() => {
        if (isMountedRef.current) setErrorCopied(false);
      }, 2000);
    } catch {
      // Ignore clipboard write failure
    }
  };

  const handlePasteOriginal = async () => {
    const original = promptText;
    if (!original.trim() || pasteOriginalState === "pasting") return;
    setPasteOriginalState("pasting");
    try {
      if (manualPaste) {
        await copyText(original);
        if (!isMountedRef.current) return;
        setPasteOriginalState("copied");
        finishManualCopy();
        return;
      }
      const result = await invoke<ApplySharpenedResult>("apply_sharpened_text", {
        text: original,
      });
      if (!isMountedRef.current) return;
      if (result && result.copiedToClipboard && !result.pasted) {
        setPasteOriginalState("copied");
        return;
      }
      setPasteOriginalState("idle");
      setState("ready");
      setErrorDetails(null);
      if (onClose) onClose();
    } catch (err) {
      if (!isMountedRef.current) return;
      const errMsg =
        typeof err === "string"
          ? err
          : (err as Error)?.message || "Clipboard apply failed";
      setPasteOriginalState("idle");
      setErrorDetails({
        raw: errMsg,
        code: parseErrorCode(errMsg),
        elapsed: "0.0",
      });
    }
  };

  const handleShowPreview = async () => {
    const text = promptText.trim();
    if (!text) return;
    setPreviewOpen(true);
    setPreviewStatus("loading");
    try {
      const result = await invoke<SendPreview>("preview_sharpen_payload", {
        prompt: text,
        projectId:
          selectedProjectId === "none" || !selectedProjectId
            ? "none"
            : selectedProjectId,
      });
      if (!isMountedRef.current) return;
      setPreview(result);
      setPreviewStatus("idle");
    } catch {
      if (!isMountedRef.current) return;
      setPreviewStatus("error");
    }
  };

  const closePreview = () => {
    setPreviewOpen(false);
    setPreview(null);
    setPreviewStatus("idle");
  };

  const renderPromptKeptRow = () => (
    <>
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] min-w-0">
          <CheckCircle2 className="w-4 h-4 text-[var(--success)] shrink-0" />
          <span>{t("popup.prompt_kept")}</span>
        </div>
        {promptText.trim().length > 0 && (
          <button
            type="button"
            onClick={() => void handlePasteOriginal()}
            disabled={pasteOriginalState === "pasting"}
            title={`${t("popup.paste_original_tooltip")} (${PASTE_ORIGINAL_SHORTCUT})`}
            className="text-xs text-[var(--link)] hover:underline cursor-pointer font-medium shrink-0 font-sans pr-1 disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--input-focus-ring)] rounded"
          >
            {manualPaste ? t("popup.copy_original") : t("popup.paste_original")}
          </button>
        )}
      </div>
      {pasteOriginalState === "copied" && (
        <div
          role="status"
          className="liquid-glass flex items-center gap-2 px-3 py-2 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-2)] text-[var(--text)] text-[11px] font-medium"
        >
          <CheckCircle2 className="w-3.5 h-3.5 text-[var(--success)] shrink-0" />
          <span>{copiedNotice}</span>
        </div>
      )}
    </>
  );

  const handleOpenSettings = async (targetTab?: string) => {
    try {
      if (targetTab) {
        setState("ready");
        setErrorDetails(null);
      }
      await invoke("open_settings", targetTab ? { tab: targetTab } : {});
    } catch (err) {
      console.error("Failed to open settings:", err);
    }
  };

  const handleApply = async () => {
    if (applied) return;
    const textToApply = outputPrompt || effectivePrompt;
    setApplied(true);
    try {
      if (manualPaste) {
        await copyText(textToApply);
        if (isMountedRef.current) finishManualCopy();
        return;
      }
      const result = await invoke<ApplySharpenedResult>("apply_sharpened_text", {
        text: textToApply,
      });
      if (result && result.copiedToClipboard && !result.pasted) {
        if (isMountedRef.current) {
          setApplied(false);
          setCopied(true);
          setCopiedFallback(true);
          setTimeout(() => {
            if (isMountedRef.current) {
              setCopied(false);
              setCopiedFallback(false);
            }
          }, 3000);
        }
        return;
      }
      setTimeout(() => {
        if (isMountedRef.current) {
          setApplied(false);
          setState("ready");
          if (onClose) onClose();
        }
      }, 300);
    } catch (err) {
      console.error("Failed to apply prompt:", err);
      if (isMountedRef.current) {
        const errMsg =
          typeof err === "string"
            ? err
            : (err as Error)?.message || "Clipboard apply failed";
        setApplied(false);
        setErrorDetails({
          raw: errMsg,
          code: parseErrorCode(errMsg),
          elapsed: "0.0",
        });
        setState("error");
      }
    }
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (
        state === "error" &&
        !isMissingModelConfigError(errorDetails) &&
        (e.ctrlKey || e.metaKey) &&
        !e.altKey
      ) {
        if (key === "r" && !e.shiftKey) {
          // Also stops the webview from reloading the page.
          e.preventDefault();
          if (promptText.trim()) handleStartSharpening();
          return;
        }
        if (key === "o" && e.shiftKey) {
          e.preventDefault();
          if (promptText.trim()) void handlePasteOriginal();
          return;
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        if (state === "ready" || state === "error") {
          if (promptText.trim()) {
            handleStartSharpening();
          }
        } else if (state === "changes") {
          handleApply();
        }
      } else if (e.key === "Escape") {
        e.preventDefault();
        if (openPopover) {
          setOpenPopover(null);
          return;
        }
        if (previewOpen) {
          closePreview();
          return;
        }
        if (state === "thinking") {
          handleCancelSharpening();
        } else if (state === "changes") {
          handleRevert();
        } else {
          if (state === "error" && isMissingModelConfigError(errorDetails)) {
            handleRevert();
          }
          invoke("hide_popup").catch(() => {});
          if (onClose) onClose();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [state, promptText, refinedPrompt, selectedProjectId, applied, errorDetails, openPopover, previewOpen, pasteOriginalState, manualPaste, onClose]);

  return (
    <div
      id="popup-root"
      data-tauri-drag-region
      data-glass={glassSurfaces ? "on" : "off"}
      className="w-full h-full min-h-screen flex items-center justify-center p-4 bg-transparent select-none overflow-hidden"
    >
      {/* Liquid Glass refraction filter for popup buttons (Settings-controlled).
          The popup shell itself stays solid; only buttons use the lens. */}
      <svg
        aria-hidden="true"
        focusable="false"
        className="absolute w-0 h-0 overflow-hidden"
      >
        <defs>
          <filter
            id="liquid-glass-refraction"
            x="-20%"
            y="-20%"
            width="140%"
            height="140%"
            colorInterpolationFilters="sRGB"
          >
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.008 0.012"
              numOctaves="2"
              seed="7"
              result="lensMap"
            />
            <feDisplacementMap
              in="SourceGraphic"
              in2="lensMap"
              scale="18"
              xChannelSelector="R"
              yChannelSelector="G"
              result="displaced"
            />
            <feGaussianBlur in="displaced" stdDeviation="0.35" result="softened" />
            <feSpecularLighting
              in="lensMap"
              surfaceScale="1.6"
              specularConstant="0.55"
              specularExponent="18"
              lightingColor="#ffffff"
              result="specular"
            >
              <feDistantLight azimuth="235" elevation="55" />
            </feSpecularLighting>
            <feComposite
              in="specular"
              in2="softened"
              operator="in"
              result="specularMasked"
            />
            <feComposite
              in="softened"
              in2="specularMasked"
              operator="arithmetic"
              k1="0"
              k2="1"
              k3="0.35"
              k4="0"
            />
          </filter>
        </defs>
      </svg>
      <div
        role="dialog"
        aria-label={t("popup.title")}
        className="relative w-[426px] rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-popup)] flex text-xs font-sans overflow-visible select-none animate-in fade-in duration-[var(--dur-ui)]"
      >
        <PopupRail
          openPopover={openPopover}
          onOpenPopover={setOpenPopover}
          availableProjects={availableProjects}
          activeProject={activeProject}
          attachedFiles={attachedFiles}
          onSelectProject={(id) => void handleSelectProject(id)}
          onOpenSettings={() => void handleOpenSettings()}
          onOpenProviderSettings={() => void handleOpenSettings("provider")}
          onProfileChanged={refreshSettings}
        />

        <div
          data-tauri-drag-region
          className="relative flex-1 min-w-0 p-5 flex flex-col gap-4"
        >
          {!hideMascot && state === "thinking" && (
            <div className="absolute top-2 left-3 z-20 pointer-events-none drop-shadow-md overflow-visible">
              <Mascot state="generating" size={50} className="overflow-visible" />
            </div>
          )}
          {!hideMascot && state === "changes" && (
            <div className="absolute top-2 left-3 z-20 pointer-events-none drop-shadow-md overflow-visible">
              <Mascot state="success" size={50} className="overflow-visible" />
            </div>
          )}

          {showHeader && (
            <div
              data-tauri-drag-region
              className="flex items-center justify-end gap-2 min-h-[28px] pb-1 select-none min-w-0"
            >
              <div className="flex items-center justify-end flex-wrap gap-1.5 min-w-0">
                {showAutoChip && (
                  <div
                    className="liquid-glass flex items-center gap-1 px-2 py-0.5 rounded-full border border-[var(--border)] bg-[var(--surface-2)]/60 text-[var(--text-muted)] text-[11px] font-medium select-none shrink-0 max-w-[160px]"
                    title={
                      autoSelected === "path"
                        ? t("popup.auto_chip_tooltip_path")
                        : t("popup.auto_chip_tooltip_last")
                    }
                  >
                    <span className="font-mono uppercase tracking-wide text-[10px]">
                      {t("popup.auto_chip")}
                    </span>
                    <span className="truncate text-[var(--text)]">
                      {activeProject?.name}
                    </span>
                  </div>
                )}
                {redactionSummary && redactionSummary.total_masked > 0 && (
                  <div
                    className="liquid-glass flex items-center gap-1 px-2 py-0.5 rounded-full border border-[var(--butter-press)]/40 bg-[var(--butter)]/15 text-[var(--text)] text-[11px] font-medium select-none animate-in fade-in duration-150 shrink-0"
                    title={t("popup.privacy_shield_tooltip", {
                      categories: redactionSummary.categories.join(", "),
                    })}
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-[var(--butter-press)] shrink-0" />
                    <span>
                      {t("popup.privacy_shield", {
                        count: redactionSummary.total_masked,
                      })}
                    </span>
                  </div>
                )}

              {riskFlags.length > 0 && (
                <div
                  className="liquid-glass flex items-center gap-1 px-2 py-0.5 rounded-full border border-[var(--warning-border)] bg-[var(--warning-bg)] text-[var(--warning)] text-[11px] font-medium select-none animate-in fade-in duration-150 shrink-0"
                  title={t("popup.risk_flags_tooltip", {
                    flags: riskFlags.join(", "),
                  })}
                >
                  <AlertTriangle className="w-3 h-3 text-[var(--warning)] shrink-0" />
                  <span>{t("popup.risk_flags_warning")}</span>
                </div>
              )}

              {state === "thinking" && (
                <div className="liquid-glass flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[var(--surface-2)]/60 border border-[var(--border)] shrink-0">
                  <span className="flex items-center gap-0.5">
                    <span className="w-1 h-1 rounded-full bg-[var(--text-muted)] animate-pulse" />
                    <span className="w-1 h-1 rounded-full bg-[var(--text-muted)] animate-pulse [animation-delay:150ms]" />
                    <span className="w-1 h-1 rounded-full bg-[var(--text-muted)] animate-pulse [animation-delay:300ms]" />
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)] font-medium">
                    {t("popup.state_thinking")}
                  </span>
                </div>
              )}

              {state === "error" && !isMissingModelConfigError(errorDetails) && (
                <div className="liquid-glass flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[var(--surface-2)]/60 border border-[var(--border)] shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--danger)] shrink-0" />
                  <span className="text-[11px] text-[var(--text-muted)] font-medium">
                    {t("popup.state_error")}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {state === "ready" && previewOpen && (
          <div className="flex flex-col gap-3 animate-in fade-in duration-[var(--dur-ui)]">
            <div className="flex flex-col gap-0.5">
              <h3 className="font-bold text-sm text-[var(--text)] tracking-tight">
                {t("popup.preview_title")}
              </h3>
              <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                {t("popup.preview_note")}
              </p>
            </div>

            <div className="liquid-glass rounded-xl bg-[var(--surface-2)]/40 border border-[var(--border)] p-3 max-h-[270px] overflow-auto">
              {previewStatus === "loading" && (
                <span className="text-xs text-[var(--text-muted)]">
                  {t("popup.preview_loading")}
                </span>
              )}
              {previewStatus === "error" && (
                <span className="text-xs text-[var(--danger)]">
                  {t("popup.preview_error")}
                </span>
              )}
              {previewStatus === "idle" && preview && (
                <pre className="text-[11px] leading-relaxed font-mono text-[var(--text)] whitespace-pre-wrap break-words select-text">
                  {preview.user_content}
                </pre>
              )}
            </div>

            {preview && (
              <div className="flex items-center gap-3 text-[11px] text-[var(--text-muted)]">
                {preview.redaction_summary.total_masked > 0 && (
                  <span>
                    {t("popup.privacy_shield", {
                      count: preview.redaction_summary.total_masked,
                    })}
                  </span>
                )}
                {preview.context_files.length > 0 && (
                  <span>
                    {t("popup.preview_files", {
                      count: preview.context_files.length,
                    })}
                  </span>
                )}
              </div>
            )}

            <div className="flex items-center justify-between pt-1">
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                Esc
              </span>
              <button
                type="button"
                onClick={closePreview}
                className="liquid-glass border border-[var(--border-strong)] rounded-xl px-4 py-1.5 bg-[var(--surface-2)]/40 text-xs text-[var(--text)] hover:bg-[var(--surface-2)] transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--input-focus-ring)]"
              >
                {t("popup.preview_back")}
              </button>
            </div>
          </div>
        )}

        {state === "ready" && !previewOpen && (
          <div className="flex flex-col gap-4">
            {!hideMascot && (
              <div
                data-tauri-drag-region
                className="flex flex-col items-center justify-center my-2 relative"
              >
                <div className="pointer-events-none flex flex-col items-center">
                  <Mascot state="idle" size={96} />
                  <div className="w-20 h-2 bg-black/40 rounded-full blur-[3px] -mt-1" />
                </div>
              </div>
            )}

            <div className="liquid-glass rounded-2xl bg-[var(--surface-2)]/40 dark:bg-white/[0.03] border border-black/[0.06] dark:border-white/[0.06] shadow-[0_2px_8px_-2px_rgba(0,0,0,0.06),0_1px_3px_rgba(0,0,0,0.04)] dark:shadow-[0_4px_16px_-4px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.04)] p-3.5 flex flex-col gap-1.5 max-h-[160px]">
              <div className="flex items-center justify-between">
                <span className="text-[9px] font-mono font-bold tracking-widest text-[var(--text-muted)] uppercase">
                  PROMPT
                </span>
              </div>
              <textarea
                value={promptText}
                onChange={(e) => setPromptText(e.target.value)}
                placeholder={t("popup.idle_prompt")}
                rows={3}
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="off"
                className="w-full bg-transparent border-0 outline-none text-xs text-[var(--text)] leading-relaxed font-sans resize-none focus:outline-none focus:ring-0 placeholder:text-[var(--text-muted)] select-text"
                autoFocus
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() => void handleShowPreview()}
                disabled={!promptText.trim()}
                className="text-xs text-[var(--link)] hover:underline cursor-pointer font-medium font-sans disabled:opacity-50 disabled:cursor-not-allowed disabled:no-underline focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--input-focus-ring)] rounded"
              >
                {t("popup.preview_masked")}
              </button>
              <button
                type="button"
                onClick={handleStartSharpening}
                className="liquid-glass-primary bg-[var(--butter)] text-[var(--on-butter)] font-bold text-xs px-4 py-2 rounded-xl hover:bg-[var(--butter-press)] transition-colors cursor-pointer shadow-sm flex items-center gap-1.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-[#F5D076]/40"
              >
                <span className="text-[13px] leading-none">✦</span>
                <span>{t("popup.sharpen")}</span>
              </button>
            </div>
          </div>
        )}

        {state === "thinking" && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col items-center justify-center my-6 py-2">
              <div className="w-6 h-6 border-2 border-[var(--surface-3)] border-t-[var(--butter)] rounded-full animate-spin" />
              <span className="font-bold text-sm text-[var(--text)] mt-3">
                {t("popup.sharpening")}
              </span>
            </div>

            <div className="liquid-glass rounded-xl bg-[var(--surface-2)]/20 border border-[var(--border)]/30 p-3.5 opacity-40 select-none max-h-[120px] overflow-hidden">
              <p className="text-xs text-[var(--text-muted)] leading-relaxed font-sans line-clamp-3">
                {effectivePrompt}
              </p>
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                Esc
              </span>

              <button
                type="button"
                onClick={handleCancelSharpening}
                className="liquid-glass border border-[var(--border-strong)] rounded-xl px-4 py-1.5 bg-[var(--surface-2)]/40 text-xs text-[var(--text)] hover:bg-[var(--surface-2)] transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-[#F5D076]/40"
              >
                {t("settings.provider.cancel")}
              </button>
            </div>
          </div>
        )}

        {state === "changes" && (
          <div className="flex flex-col gap-4">
            <div className="liquid-glass rounded-xl border border-[var(--border)] overflow-hidden divide-y divide-[var(--border)] font-mono text-xs shadow-sm max-h-[220px] overflow-y-auto">
              <div className="bg-[var(--diff-del-bg)] text-[var(--diff-del-fg)] border-l-2 border-l-[var(--diff-del-fg)] p-3 flex items-start gap-2.5">
                <span className="font-bold select-none text-[13px] leading-none shrink-0 mt-0.5">
                  -
                </span>
                <span className="leading-relaxed break-words whitespace-pre-wrap">
                  {effectivePrompt}
                </span>
              </div>

              <div className="bg-[var(--diff-add-bg)] text-[var(--diff-add-fg)] border-l-2 border-l-[var(--diff-add-fg)] p-3 flex flex-col gap-2">
                <div className="flex items-start gap-2.5">
                  <span className="font-bold select-none text-[13px] leading-none shrink-0 mt-0.5">
                    +
                  </span>
                  <span className="leading-relaxed font-medium break-words whitespace-pre-wrap">
                    {outputPrompt}
                  </span>
                </div>
              </div>
            </div>

            {canKeepPlaceholders && (
              <label
                className="flex items-center gap-2 px-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer select-none w-fit"
                title={t("popup.keep_placeholders_tooltip")}
              >
                <input
                  type="checkbox"
                  checked={keepPlaceholders}
                  onChange={(e) => setKeepPlaceholders(e.target.checked)}
                  className="w-3.5 h-3.5 rounded accent-[var(--butter)] cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--input-focus-ring)]"
                />
                <span>{t("popup.keep_placeholders")}</span>
              </label>
            )}

            {copiedFallback && (
              <div className="liquid-glass flex items-center gap-2 px-3 py-2 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-2)] text-[var(--text)] text-[11px] font-medium">
                <CheckCircle2 className="w-3.5 h-3.5 text-[var(--success)] shrink-0" />
                <span>{copiedNotice}</span>
              </div>
            )}

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={handleRevert}
                className="text-xs text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-[#F5D076]/40 rounded"
              >
                {t("popup.restore")}
              </button>

              <div className="flex items-center gap-2">
                {!manualPaste && (
                <button
                  type="button"
                  onClick={handleCopy}
                  className="liquid-glass border border-[var(--border-strong)] rounded-xl px-3.5 py-1.5 bg-[var(--surface-2)]/40 text-xs text-[var(--text)] flex items-center gap-1.5 hover:bg-[var(--surface-2)] transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-[#F5D076]/40"
                >
                  {copied ? (
                    <Check className="w-3.5 h-3.5 text-[var(--success)]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copied ? t("popup.copied") : t("popup.copy")}</span>
                </button>
                )}

                <button
                  type="button"
                  onClick={handleApply}
                  className="liquid-glass-primary bg-[var(--butter)] text-[var(--on-butter)] font-bold text-xs px-4 py-2 rounded-xl hover:bg-[var(--butter-press)] transition-colors cursor-pointer shadow-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-[#F5D076]/40"
                >
                  {applied ? (
                    <span className="flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" />
                      <span>{t("settings.saved")}</span>
                    </span>
                  ) : manualPaste ? (
                    t("popup.copy")
                  ) : (
                    t("popup.replace")
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {state === "error" && isMissingModelConfigError(errorDetails) && (
          <div className="flex flex-col gap-4 animate-in fade-in duration-[var(--dur-ui)]">
            <div className="liquid-glass rounded-2xl bg-[var(--surface-2)]/60 border border-[var(--border)] p-4 flex flex-col items-center text-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-[var(--card-surface-recess)] border border-[var(--butter-border-subtle)] text-[var(--keycap-trigger-text)] flex items-center justify-center shrink-0">
                <SlidersHorizontal className="w-5 h-5" />
              </div>
              <div className="flex flex-col gap-1">
                <h3 className="font-bold text-sm text-[var(--text)] tracking-tight">
                  {t("popup.no_model_title")}
                </h3>
                <p className="text-xs text-[var(--text-muted)] leading-relaxed max-w-[300px]">
                  {t("popup.no_model_desc")}
                </p>
              </div>
            </div>

            {renderPromptKeptRow()}

            <div className="flex items-center justify-between pt-1">
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                Esc
              </span>

              <button
                type="button"
                onClick={() => void handleOpenSettings("provider")}
                className="liquid-glass-primary bg-[var(--butter)] text-[var(--on-butter)] font-bold text-xs px-4 py-2 rounded-xl hover:bg-[var(--butter-press)] transition-colors cursor-pointer shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
              >
                {t("popup.complete_setup_cta")}
              </button>
            </div>
          </div>
        )}

        {state === "error" && !isMissingModelConfigError(errorDetails) && (
          <div className="flex flex-col gap-3.5 animate-in fade-in duration-[var(--dur-ui)]">
            {!hideMascot && (
              <div
                data-tauri-drag-region
                className="flex flex-col items-center justify-center my-1 relative"
              >
                <div className="pointer-events-none flex flex-col items-center">
                  <Mascot state="error" size={96} />
                  <div className="w-20 h-2 bg-black/40 rounded-full blur-[3px] -mt-1 dozy-ground-shadow" />
                </div>
              </div>
            )}

            <div className="flex flex-col items-center gap-1 text-center px-2">
              <h3 className="font-bold text-base text-[var(--text)] tracking-tight">
                {t("popup.error_title")}
              </h3>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed max-w-[290px]">
                {errorDescKey
                  ? t(errorDescKey)
                  : t("popup.error_subtitle", { provider: activeProvider })}
              </p>
            </div>

            <div className="liquid-glass rounded-xl bg-[var(--surface-2)]/70 border border-[var(--border)] p-3 flex items-center justify-between gap-2.5 text-xs shadow-xs">
              <span className="w-1 h-9 rounded-full bg-[var(--danger)] shrink-0" />
              <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                <span className="font-mono text-xs text-[var(--danger)] font-medium truncate">
                  {errorDetails?.code || "HTTP 401 · invalid_api_key"}
                </span>
                <span className="font-mono text-[11px] text-[var(--text-muted)] truncate">
                  {activeProvider} · {errorDetails?.elapsed || "2.1"}s
                </span>
              </div>
              <button
                type="button"
                onClick={handleCopyError}
                className="text-xs text-[var(--link)] hover:underline cursor-pointer font-medium shrink-0 font-sans pr-1 focus:outline-none focus-visible:ring-1 focus-visible:ring-[#F5D076]/40 rounded"
              >
                {errorCopied ? t("popup.copied") : t("popup.copy")}
              </button>
            </div>

            {renderPromptKeptRow()}

            <div className="flex items-center justify-between pt-1">
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                Esc
              </span>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleOpenSettings()}
                  className="liquid-glass border border-[var(--border-strong)] rounded-xl px-4 py-2 bg-[var(--surface-2)]/40 text-xs font-medium text-[var(--text)] hover:bg-[var(--surface-2)] transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-[#F5D076]/40"
                >
                  {t("settings.title")}
                </button>

                <button
                  type="button"
                  onClick={handleStartSharpening}
                  className="liquid-glass-primary bg-[var(--butter)] text-[var(--on-butter)] font-bold text-xs px-4 py-2 rounded-xl hover:bg-[var(--butter-press)] transition-colors cursor-pointer shadow-sm flex items-center gap-1.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-[#F5D076]/40"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>{t("popup.try_again")}</span>
                  <span className="font-mono text-[10px] font-normal opacity-70">
                    {RETRY_SHORTCUT}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}
        </div>
      </div>
    </div>
  );
};

export default PopupView;

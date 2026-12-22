import React, { useState, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowDownToLine,
  ArrowLeft,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Eye,
  RotateCw,
  SlidersHorizontal,
  Undo2,
  X,
} from "lucide-react";
import type { MascotState } from "../components/common/Mascot";
import { PopupHeader } from "../components/popup/PopupHeader";
import { PopupIconButton } from "../components/popup/PopupIconButton";
import { PopupPrimaryButton } from "../components/popup/PopupPrimaryButton";
import { PopupRail, RailPopover } from "../components/popup/PopupRail";
import { ResultPanel } from "../components/popup/ResultPanel";
import { ElapsedSeconds, ThinkingPanel } from "../components/popup/ThinkingPanel";
import { ProviderMark } from "../components/ui/ProviderMark";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  SharpenResponse,
  RedactionSummary,
  PromptCandidate,
  PromptInsights,
  RecentResult,
} from "../types/prompt";
import { AppSettings } from "../types/settings";
import { PopupContextInfo, RegisteredProject, SendPreview } from "../types/project";
import { needsManualPaste, useCapabilities } from "../utils/capabilities";
import { useLiquidGlass } from "../utils/liquidGlass";
import {
  syncDocumentTheme,
  THEME_STORAGE_KEY,
  THEME_CHANGED_EVENT,
  ThemePreference,
} from "../utils/theme";
import { classifyProviderError } from "../utils/providerErrors";

/** Shown in the tooltip of the error state (Ctrl on Windows and Linux). */
const PASTE_ORIGINAL_SHORTCUT = "Ctrl+Shift+O";

const MAX_RECENT_RESULTS = 5;
const NO_INSIGHTS: PromptInsights = { assumptions: [], unverified: [], notes: "" };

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
  anthropic: "Anthropic",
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

const HEADER_MASCOT: Record<PopupState, MascotState> = {
  ready: "idle",
  thinking: "generating",
  changes: "success",
  error: "error",
};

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
  const [activeModel, setActiveModel] = useState<{ provider: string; id: string } | null>(null);
  const [insights, setInsights] = useState<PromptInsights>(NO_INSIGHTS);
  const [alreadyGood, setAlreadyGood] = useState<boolean>(false);
  const [recentResults, setRecentResults] = useState<RecentResult[]>([]);
  const shownResultIdRef = useRef<number | null>(null);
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
  useLiquidGlass(glassSurfaces);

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
          setActiveModel(
            settings.model_id
              ? { provider: settings.provider, id: settings.model_id }
              : null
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

  const errorDescKey = errorDetails
    ? ERROR_DESC_KEYS[classifyProviderError(errorDetails.raw)]
    : undefined;
  const canKeepPlaceholders =
    Boolean(redactionSummary && redactionSummary.total_masked > 0) &&
    refinedMasked.trim().length > 0;
  const outputPrompt =
    canKeepPlaceholders && keepPlaceholders ? refinedMasked : refinedPrompt;
  const hasPrompt = promptText.trim().length > 0;
  const hasOutput = outputPrompt.trim().length > 0;

  const showResult = (result: RecentResult) => {
    shownResultIdRef.current = result.id;
    setRefinedPrompt(result.refined);
    setRefinedMasked(result.masked);
    setKeepPlaceholders(keepPlaceholdersDefaultRef.current);
    setAlreadyGood(result.alreadyGood);
    setInsights(result.insights);
    setRedactionSummary(result.redaction);
    setRiskFlags(result.riskFlags);
    setAttachedFiles(result.files);
    setState("changes");
  };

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

      const candidateText =
        pickCandidateText(response.candidates, response.recommended_variant) ||
        promptToSharpen;
      const maskedText = pickCandidateText(
        response.masked_candidates,
        response.recommended_variant
      );

      const result: RecentResult = {
        id: reqId,
        createdAt: Date.now(),
        original: promptToSharpen,
        refined: candidateText,
        masked: maskedText,
        alreadyGood: response.already_good === true,
        insights: {
          assumptions: response.assumptions || [],
          unverified: response.unverified || [],
          notes: (response.notes || "").trim(),
        },
        redaction: response.redaction_summary || null,
        riskFlags: response.risk_flags || [],
        files: response.context_files || [],
        projectName: response.active_project || null,
      };
      setRecentResults((prev) => [result, ...prev].slice(0, MAX_RECENT_RESULTS));
      showResult(result);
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
    if (ctx.auto_sharpen && captured.trim()) {
      void triggerSharpen(captured, ctx.selected_project_id ?? "none");
    }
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

  // Edits go to the variant on screen and are kept in the recent list too.
  const handleEditResult = (value: string) => {
    const masked = canKeepPlaceholders && keepPlaceholders;
    if (masked) setRefinedMasked(value);
    else setRefinedPrompt(value);
    setRecentResults((prev) =>
      prev.map((item) =>
        item.id === shownResultIdRef.current
          ? { ...item, [masked ? "masked" : "refined"]: value }
          : item
      )
    );
  };

  const handleSelectRecent = (result: RecentResult) => {
    if (state === "thinking") {
      requestIdRef.current += 1;
      invoke("cancel_sharpen").catch(() => {});
    }
    closePreview();
    setOpenPopover(null);
    setErrorDetails(null);
    setCopied(false);
    setCopiedFallback(false);
    setPromptText(result.original);
    showResult(result);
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
    if (!hasOutput) return;
    try {
      await copyText(outputPrompt);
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

  const renderPasteOriginalButton = (shortcut?: string) =>
    promptText.trim().length > 0 ? (
      <PopupIconButton
        label={`${t("popup.prompt_kept")} ${
          manualPaste ? t("popup.copy_original") : t("popup.paste_original")
        }`}
        shortcut={shortcut}
        motion={manualPaste ? "copy" : "paste"}
        onClick={() => void handlePasteOriginal()}
        disabled={pasteOriginalState === "pasting"}
      >
        {manualPaste ? (
          <Copy className="motion-icon w-4 h-4" />
        ) : (
          <ClipboardPaste className="motion-icon w-4 h-4" />
        )}
      </PopupIconButton>
    ) : (
      <span />
    );

  const renderOriginalCopiedNotice = () =>
    pasteOriginalState === "copied" && (
      <div
        role="status"
        className="liquid-glass flex items-center gap-2 px-3 py-2 rounded-2xl border border-[var(--card-border-strong)] bg-[var(--surface-2)] text-[var(--text)] text-[11px] font-medium"
      >
        <CheckCircle2 className="w-3.5 h-3.5 text-[var(--success)] shrink-0" />
        <span>{copiedNotice}</span>
      </div>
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
    if (applied || !hasOutput) return;
    const textToApply = outputPrompt;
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
  });

  const missingModel = state === "error" && isMissingModelConfigError(errorDetails);
  const headerTitle = {
    ready: t("popup.title_ready"),
    thinking: t("popup.sharpening"),
    changes: alreadyGood ? t("popup.title_already_good") : t("popup.title_result"),
    error: missingModel ? t("popup.no_model_title") : t("popup.error_title"),
  }[state];
  const headerSubtitle = missingModel ? null : (
    <>
      {state === "thinking" && (
        <>
          <ElapsedSeconds />
          <span aria-hidden="true">·</span>
        </>
      )}
      {activeModel && (
        <>
          <ProviderMark providerId={activeModel.provider} modelId={activeModel.id} size="xs" />
          <span className="truncate" title={activeModel.id}>
            {activeModel.id.split("/").pop()}
          </span>
        </>
      )}
      {activeProject && (
        <>
          {activeModel && <span aria-hidden="true">·</span>}
          <span
            className="truncate shrink-0 max-w-[45%]"
            title={
              autoSelected === "path"
                ? t("popup.auto_chip_tooltip_path")
                : autoSelected === "last"
                  ? t("popup.auto_chip_tooltip_last")
                  : undefined
            }
          >
            {activeProject.name}
            {autoSelected && ` (${t("popup.auto_chip")})`}
          </span>
        </>
      )}
    </>
  );

  return (
    <div
      id="popup-root"
      data-tauri-drag-region
      data-glass={glassSurfaces ? "on" : "off"}
      className="w-full h-full min-h-screen flex items-center justify-center p-4 bg-transparent select-none overflow-hidden"
    >
      <div
        role="dialog"
        aria-label={t("popup.title")}
        className="glass-backdrop relative w-[426px] rounded-popup bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-popup)] flex text-xs font-sans overflow-visible select-none animate-in fade-in duration-[var(--dur-ui)]"
      >
        <PopupRail
          openPopover={openPopover}
          onOpenPopover={setOpenPopover}
          availableProjects={availableProjects}
          activeProject={activeProject}
          attachedFiles={attachedFiles}
          recentResults={recentResults}
          onSelectRecent={handleSelectRecent}
          onClearRecent={() => setRecentResults([])}
          onSelectProject={(id) => void handleSelectProject(id)}
          onOpenSettings={() => void handleOpenSettings()}
          onOpenProviderSettings={() => void handleOpenSettings("provider")}
          onProfileChanged={refreshSettings}
        />

        <div
          data-tauri-drag-region
          className="relative flex-1 min-w-0 p-4 flex flex-col gap-3"
        >
          {!(state === "ready" && previewOpen) && (
            <PopupHeader
              title={headerTitle}
              subtitle={headerSubtitle}
              mascot={hideMascot ? null : HEADER_MASCOT[state]}
            />
          )}

        {state === "ready" && previewOpen && (
          <div className="flex flex-col gap-3 animate-in fade-in duration-[var(--dur-ui)]">
            <div className="flex items-center gap-3">
              <PopupIconButton
                label={t("popup.preview_back")}
                shortcut="Esc"
                motion="back"
                onClick={closePreview}
              >
                <ArrowLeft className="motion-icon w-4 h-4" />
              </PopupIconButton>
              <div className="flex flex-col gap-0.5 min-w-0">
                <h3 className="font-bold text-sm text-[var(--text)] tracking-tight">
                  {t("popup.preview_title")}
                </h3>
                <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                  {t("popup.preview_note")}
                </p>
              </div>
            </div>

            <div className="liquid-glass rounded-2xl bg-[var(--subpanel-surface)] border border-[var(--border)] p-3 max-h-[270px] overflow-auto">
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
          </div>
        )}

        {state === "ready" && !previewOpen && (
          <div className="flex flex-col gap-3 animate-in fade-in duration-[var(--dur-ui)]">
            <textarea
              value={promptText}
              onChange={(e) => setPromptText(e.target.value)}
              placeholder={t("popup.idle_prompt")}
              aria-label={t("popup.title_ready")}
              rows={7}
              spellCheck={false}
              autoCorrect="off"
              autoCapitalize="off"
              className="liquid-glass w-full rounded-2xl bg-[var(--card-surface-recess)] border border-[var(--card-border)] px-3.5 py-3 text-[12.5px] leading-[1.6] text-[var(--text)] font-sans resize-none select-text placeholder:text-[var(--text-muted)] transition-colors duration-[var(--dur-ui)] focus:outline-none focus:border-[var(--card-border-strong)]"
              autoFocus
            />

            <div className="flex items-center justify-between">
              <PopupIconButton
                label={t("popup.preview_masked")}
                motion="eye"
                onClick={() => void handleShowPreview()}
                disabled={!hasPrompt}
              >
                <Eye className="motion-icon w-4 h-4" />
              </PopupIconButton>
              <PopupPrimaryButton
                label={t("popup.sharpen")}
                motion="spark"
                onClick={handleStartSharpening}
                disabled={!hasPrompt}
                icon={
                  <span className="motion-icon inline-block text-[13px] leading-none">✦</span>
                }
              />
            </div>
          </div>
        )}

        {state === "thinking" && (
          <div className="flex flex-col gap-3 animate-in fade-in duration-[var(--dur-ui)]">
            <ThinkingPanel original={promptText.trim()} />
            <div className="flex items-center justify-end">
              <PopupIconButton
                label={t("settings.provider.cancel")}
                shortcut="Esc"
                motion="turn"
                align="right"
                onClick={handleCancelSharpening}
              >
                <X className="motion-icon w-4 h-4" />
              </PopupIconButton>
            </div>
          </div>
        )}

        {state === "changes" && (
          <div className="flex flex-col gap-3 animate-in fade-in duration-[var(--dur-ui)]">
            <ResultPanel
              key={shownResultIdRef.current}
              original={promptText.trim()}
              value={outputPrompt}
              onChange={handleEditResult}
              insights={insights}
              redaction={redactionSummary}
              riskFlags={riskFlags}
              compact={copiedFallback}
            />

            {canKeepPlaceholders && (
              <label
                className="flex items-center gap-2 px-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer select-none w-fit"
                title={t("popup.keep_placeholders_tooltip")}
              >
                <input
                  type="checkbox"
                  checked={keepPlaceholders}
                  onChange={(e) => setKeepPlaceholders(e.target.checked)}
                  className="w-3.5 h-3.5 rounded accent-[var(--mark)] cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--input-focus-ring)]"
                />
                <span>{t("popup.keep_placeholders")}</span>
              </label>
            )}

            {copiedFallback && (
              <div
                role="status"
                className="liquid-glass flex items-center gap-2 px-3 py-2 rounded-2xl border border-[var(--card-border-strong)] bg-[var(--surface-2)] text-[var(--text)] text-[11px] font-medium"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-[var(--success)] shrink-0" />
                <span>{copiedNotice}</span>
              </div>
            )}

            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <PopupIconButton
                  label={t("popup.restore")}
                  shortcut="Esc"
                  motion="back"
                  onClick={handleRevert}
                >
                  <Undo2 className="motion-icon w-4 h-4" />
                </PopupIconButton>
                {!manualPaste && (
                  <PopupIconButton
                    label={copied ? t("popup.copied") : t("popup.copy")}
                    motion="copy"
                    onClick={handleCopy}
                    disabled={!hasOutput}
                  >
                    {copied ? (
                      <Check className="w-4 h-4 text-[var(--success)]" />
                    ) : (
                      <Copy className="motion-icon w-4 h-4" />
                    )}
                  </PopupIconButton>
                )}
              </div>

              <PopupPrimaryButton
                label={
                  applied
                    ? t("settings.saved")
                    : manualPaste
                      ? t("popup.copy")
                      : t("popup.replace")
                }
                motion={manualPaste ? "copy" : "insert"}
                onClick={() => void handleApply()}
                disabled={!hasOutput}
                icon={
                  applied ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : manualPaste ? (
                    <Copy className="motion-icon w-3.5 h-3.5" />
                  ) : (
                    <ArrowDownToLine className="motion-icon w-3.5 h-3.5" />
                  )
                }
              />
            </div>
          </div>
        )}

        {state === "error" && isMissingModelConfigError(errorDetails) && (
          <div className="flex flex-col gap-3 animate-in fade-in duration-[var(--dur-ui)]">
            <p className="liquid-glass rounded-2xl bg-[var(--subpanel-surface)] border border-[var(--card-border)] px-3.5 py-3 text-[12.5px] text-[var(--text-muted)] leading-relaxed">
              {t("popup.no_model_desc")}
            </p>

            {renderOriginalCopiedNotice()}

            <div className="flex items-center justify-between">
              {renderPasteOriginalButton()}

              <PopupPrimaryButton
                label={t("popup.complete_setup_cta")}
                motion="sliders"
                onClick={() => void handleOpenSettings("provider")}
                icon={<SlidersHorizontal className="motion-icon w-3.5 h-3.5" />}
              />
            </div>
          </div>
        )}

        {state === "error" && !isMissingModelConfigError(errorDetails) && (
          <div className="flex flex-col gap-3 animate-in fade-in duration-[var(--dur-ui)]">
            <p className="text-[12.5px] text-[var(--text-muted)] leading-relaxed">
              {errorDescKey
                ? t(errorDescKey)
                : t("popup.error_subtitle", { provider: activeProvider })}
            </p>

            <div className="liquid-glass rounded-2xl bg-[var(--subpanel-surface)] border border-[var(--border)] p-3 flex items-center justify-between gap-2.5 text-xs shadow-xs">
              <span className="w-1 h-9 rounded-full bg-[var(--danger)] shrink-0" />
              <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                <span className="font-mono text-xs text-[var(--danger)] font-medium truncate">
                  {errorDetails?.code}
                </span>
                <span className="font-mono text-[11px] text-[var(--text-muted)] truncate">
                  {activeProvider} · {errorDetails?.elapsed}s
                </span>
              </div>
              <PopupIconButton
                label={errorCopied ? t("popup.copied") : t("popup.copy")}
                motion="copy"
                align="right"
                onClick={handleCopyError}
              >
                {errorCopied ? (
                  <Check className="w-4 h-4 text-[var(--success)]" />
                ) : (
                  <Copy className="motion-icon w-4 h-4" />
                )}
              </PopupIconButton>
            </div>

            {renderOriginalCopiedNotice()}

            <div className="flex items-center justify-between">
              {renderPasteOriginalButton(PASTE_ORIGINAL_SHORTCUT)}

              <PopupPrimaryButton
                label={t("popup.try_again")}
                motion="turn"
                onClick={handleStartSharpening}
                icon={<RotateCw className="motion-icon w-3.5 h-3.5" />}
              />
            </div>
          </div>
        )}
        </div>
      </div>
    </div>
  );
};

export default PopupView;

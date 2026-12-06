import React, { useState, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import {
  Copy,
  Check,
  CheckCircle2,
  RotateCw,
  FolderGit2,
  ChevronDown,
  FileCode2,
  ShieldCheck,
  AlertTriangle,
  SlidersHorizontal,
} from "lucide-react";
import { Mascot } from "../components/common/Mascot";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { SharpenResponse, RedactionSummary } from "../types/prompt";
import { AppSettings } from "../types/settings";
import { PopupContextInfo, RegisteredProject } from "../types/project";
import {
  syncDocumentTheme,
  THEME_STORAGE_KEY,
  THEME_CHANGED_EVENT,
  ThemePreference,
} from "../utils/theme";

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
  if (/401|unauthorized/i.test(raw)) {
    return "HTTP 401 · invalid_api_key";
  }
  if (/402|payment/i.test(raw)) {
    return "HTTP 402 · insufficient_credits";
  }
  if (/429|rate/i.test(raw)) {
    return "HTTP 429 · rate_limited";
  }
  if (/timeout|timed out/i.test(raw)) {
    return "Connection timeout";
  }
  if (/no api key/i.test(raw)) {
    return "AUTH · no_api_key";
  }
  if (/network/i.test(raw)) {
    return "Network error";
  }
  return raw.length > 32 ? raw.slice(0, 30) + "..." : raw;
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
  const [isProjectDropdownOpen, setIsProjectDropdownOpen] =
    useState<boolean>(false);
  const [attachedFiles, setAttachedFiles] = useState<string[]>([]);
  const [isFilesDrawerOpen, setIsFilesDrawerOpen] = useState<boolean>(false);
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

      let candidateText = "";
      if (response.recommended_variant) {
        const found = response.candidates.find(
          (c) => c.id === response.recommended_variant
        );
        if (found) {
          candidateText = found.prompt;
        }
      }

      if (!candidateText && response.candidates.length > 0) {
        candidateText = response.candidates[0].prompt;
      }

      if (!candidateText) {
        candidateText = promptToSharpen;
      }

      setRefinedPrompt(candidateText);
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
    setErrorDetails(null);
    setCopied(false);
    setCopiedFallback(false);
    setErrorCopied(false);
    setApplied(false);
    setAttachedFiles([]);
    setIsProjectDropdownOpen(false);
    setIsFilesDrawerOpen(false);
    setRedactionSummary(null);
    setRiskFlags([]);
    refreshSettings();

    const captured = ctx.captured_prompt || "";
    setPromptText(captured);
    setAvailableProjects(ctx.available_projects || []);
    if (ctx.selected_project_id !== undefined) {
      setSelectedProjectId(ctx.selected_project_id);
    }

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
    setIsProjectDropdownOpen(false);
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
    setIsFilesDrawerOpen(false);
    invoke("hide_popup").catch(() => {});
    if (onClose) onClose();
  };

  const handleRevert = () => {
    setState("ready");
    setErrorDetails(null);
    setRedactionSummary(null);
    setRiskFlags([]);
    setCopiedFallback(false);
    setIsFilesDrawerOpen(false);
  };

  const handleCopy = async () => {
    const textToCopy = refinedPrompt || effectivePrompt;
    try {
      await invoke("copy_sharpened_text", { text: textToCopy });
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
    const textToApply = refinedPrompt || effectivePrompt;
    setApplied(true);
    try {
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
  }, [state, promptText, refinedPrompt, selectedProjectId, applied, errorDetails, onClose]);

  return (
    <div
      id="popup-root"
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
        className="relative w-[380px] rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-popup)] p-5 flex flex-col gap-4 text-xs font-sans overflow-visible select-none animate-in fade-in duration-[var(--dur-ui)]"
      >
        {!hideMascot && state === "thinking" && (
          <div className="absolute -top-3.5 -left-3.5 z-20 pointer-events-none drop-shadow-md">
            <Mascot state="generating" size={50} />
          </div>
        )}
        {!hideMascot && state === "changes" && (
          <div className="absolute -top-3.5 -left-3.5 z-20 pointer-events-none drop-shadow-md">
            <Mascot state="success" size={50} />
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pb-1 select-none min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`font-bold text-sm tracking-tight text-[var(--text)] transition-all duration-[var(--dur-ui)] ${
                !hideMascot && (state === "thinking" || state === "changes")
                  ? "pl-9"
                  : ""
              }`}
            >
              {t("popup.title")}
            </span>
          </div>

          <div className="flex items-center justify-end flex-wrap gap-1.5 min-w-0">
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

            <div className="relative">
              <button
                type="button"
                onClick={() => setIsProjectDropdownOpen(!isProjectDropdownOpen)}
                className={`liquid-glass flex items-center gap-1.5 px-2.5 py-1 rounded-full border transition-colors cursor-pointer text-[11px] font-medium focus:outline-none focus-visible:ring-1 focus-visible:ring-[#F5D076]/40 ${
                  activeProject
                    ? "bg-[var(--surface-2)]/80 border-[var(--border-strong)] text-[var(--text)] hover:bg-[var(--surface-2)]"
                    : "bg-[var(--surface-2)]/40 border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"
                }`}
                title={
                  activeProject
                    ? `${activeProject.name} (${activeProject.path})`
                    : t("popup.global_mode")
                }
              >
                <FolderGit2 className="w-3 h-3 text-[var(--butter)] shrink-0" />
                <span className="truncate max-w-[120px]">
                  {activeProject ? activeProject.name : t("popup.no_project")}
                </span>
                <ChevronDown className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
              </button>

              {isProjectDropdownOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setIsProjectDropdownOpen(false)}
                  />
                  <div className="liquid-glass absolute right-0 top-full mt-1.5 w-60 z-40 rounded-xl bg-[var(--surface)] border border-[var(--border-strong)] shadow-xl p-1.5 flex flex-col gap-0.5 text-xs select-none animate-in fade-in zoom-in-95 duration-100">
                    <div className="px-2 py-1 text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                      {t("popup.project_context_title")}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleSelectProject(null)}
                      className={`w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between text-left transition-colors cursor-pointer ${
                        !activeProject
                          ? "bg-[var(--surface-2)] text-[var(--text)] font-semibold"
                          : "text-[var(--text-muted)] hover:bg-[var(--surface-2)]/60 hover:text-[var(--text)]"
                      }`}
                    >
                      <span className="text-xs">{t("popup.global_mode")}</span>
                      {!activeProject && (
                        <Check className="w-3.5 h-3.5 text-[var(--butter)] shrink-0" />
                      )}
                    </button>

                    {availableProjects.length > 0 && (
                      <div className="my-1 border-t border-[var(--border)]" />
                    )}

                    {availableProjects.map((p) => {
                      const isSelected = activeProject?.id === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => handleSelectProject(p.id)}
                          className={`w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between text-left transition-colors cursor-pointer ${
                            isSelected
                              ? "bg-[var(--surface-2)] text-[var(--text)] font-semibold"
                              : "text-[var(--text-muted)] hover:bg-[var(--surface-2)]/60 hover:text-[var(--text)]"
                          }`}
                        >
                          <div className="min-w-0 pr-2">
                            <div className="text-xs truncate font-medium text-[var(--text)]">
                              {p.name}
                            </div>
                            <div className="text-[10px] text-[var(--text-muted)] font-mono truncate">
                              {p.path}
                            </div>
                          </div>
                          {isSelected && (
                            <Check className="w-3.5 h-3.5 text-[var(--butter)] shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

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

        {activeProject && attachedFiles.length > 0 && (
          <div className="flex flex-col gap-1.5 -mt-2">
            <button
              type="button"
              onClick={() => setIsFilesDrawerOpen(!isFilesDrawerOpen)}
              className="liquid-glass flex items-center gap-1.5 text-[10px] text-[var(--text-muted)] bg-[var(--surface-2)]/60 hover:bg-[var(--surface-2)] border border-[var(--border)] px-2 py-0.5 rounded-lg w-fit transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-[#F5D076]/40"
              title={t("popup.files_attached_tooltip", {
                files: attachedFiles.join(", "),
              })}
            >
              <FileCode2 className="w-3 h-3 text-[var(--link)] shrink-0" />
              <span>
                {t("popup.files_attached", { count: attachedFiles.length })}
              </span>
              <ChevronDown
                className={`w-2.5 h-2.5 text-[var(--text-muted)] transition-transform duration-150 ${
                  isFilesDrawerOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {isFilesDrawerOpen && (
              <div className="liquid-glass rounded-lg bg-[var(--surface-2)]/90 border border-[var(--border)] px-3 py-2.5 flex flex-col gap-1.5 text-[11px] font-mono leading-normal text-[var(--text-muted)] max-h-32 overflow-y-auto animate-in fade-in slide-in-from-top-1 duration-100">
                {attachedFiles.map((file, idx) => (
                  <div key={idx} className="flex items-center gap-2 min-h-[20px]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--link)] shrink-0" />
                    <span className="truncate select-text leading-normal">{file}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {state === "ready" && (
          <div className="flex flex-col gap-4">
            {!hideMascot && (
              <div className="flex flex-col items-center justify-center my-2 relative">
                <Mascot state="idle" size={96} />
                <div className="w-20 h-2 bg-black/40 rounded-full blur-[3px] -mt-1" />
              </div>
            )}

            <div className="liquid-glass rounded-2xl bg-[var(--surface-2)]/40 dark:bg-white/[0.03] border border-black/[0.06] dark:border-white/[0.06] shadow-[0_2px_8px_-2px_rgba(0,0,0,0.06),0_1px_3px_rgba(0,0,0,0.04)] dark:shadow-[0_4px_16px_-4px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.04)] focus-within:border-[#F5D076]/65 dark:focus-within:border-[#F5D076]/65 focus-within:shadow-[0_2px_12px_-2px_rgba(245,208,118,0.18)] dark:focus-within:shadow-[0_2px_12px_-2px_rgba(245,208,118,0.18),inset_0_1px_0_rgba(255,255,255,0.04)] p-3.5 flex flex-col gap-1.5 max-h-[160px] transition-all duration-150">
              <div className="flex items-center justify-between">
                <span className="text-[9px] font-mono font-bold tracking-widest text-[var(--text-muted)] uppercase">
                  PROMPT
                </span>
                {promptText.trim().length > 0 && (
                  <span className="text-[10px] font-mono text-[var(--text-muted)]">
                    {promptText.length} chars
                  </span>
                )}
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
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                Ctrl + Enter
              </span>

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
                    {refinedPrompt}
                  </span>
                </div>
              </div>
            </div>

            {copiedFallback && (
              <div className="liquid-glass flex items-center gap-2 px-3 py-2 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-2)] text-[var(--text)] text-[11px] font-medium">
                <CheckCircle2 className="w-3.5 h-3.5 text-[var(--success)] shrink-0" />
                <span>{t("popup.copied_fallback")}</span>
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

            <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] px-1">
              <CheckCircle2 className="w-4 h-4 text-[var(--success)] shrink-0" />
              <span>{t("popup.prompt_kept")}</span>
            </div>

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
              <div className="flex flex-col items-center justify-center my-1 relative">
                <Mascot state="error" size={96} />
                <div className="w-20 h-2 bg-black/40 rounded-full blur-[3px] -mt-1 dozy-ground-shadow" />
              </div>
            )}

            <div className="flex flex-col items-center gap-1 text-center px-2">
              <h3 className="font-bold text-base text-[var(--text)] tracking-tight">
                {t("popup.error_title")}
              </h3>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed max-w-[290px]">
                {t("popup.error_subtitle", { provider: activeProvider })}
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

            <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] px-1">
              <CheckCircle2 className="w-4 h-4 text-[var(--success)] shrink-0" />
              <span>{t("popup.prompt_kept")}</span>
            </div>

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
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default PopupView;

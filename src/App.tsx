import React, { useState, useEffect, useRef, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import {
  Check,
  SlidersHorizontal,
  Keyboard,
  Contrast,
  Globe,
  FolderGit2,
  BarChart3,
  ShieldCheck,
  ExternalLink,
} from "lucide-react";
import { Mascot } from "./components/common/Mascot";
import { UpdateBanner } from "./components/common/UpdateBanner";
import { loadCapabilities } from "./utils/capabilities";
import { ReleaseNotesModal } from "./components/common/ReleaseNotesModal";
import {
  IDLE_UPDATE_PROGRESS,
  UpdateProgressState,
  isDevPreviewUpdate,
  startDevUpdateSimulation,
} from "./utils/updateProgress";
import { ProjectsSection } from "./components/settings/ProjectsSection";
import { ProviderSection } from "./components/settings/ProviderSection";
import { QuickStartCard } from "./components/settings/QuickStartCard";
import { ShortcutSection } from "./components/settings/ShortcutSection";
import { AppearanceSection } from "./components/settings/AppearanceSection";
import { LanguageSection } from "./components/settings/LanguageSection";
import { PrivacySection } from "./components/settings/PrivacySection";
import { StatsSection } from "./components/settings/StatsSection";
import { PopupView } from "./views/PopupView";
import { AppSettings } from "./types/settings";
import { RegisteredProject } from "./types/project";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { listen } from "@tauri-apps/api/event";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import {
  syncDocumentTheme,
  broadcastThemeChange,
  THEME_STORAGE_KEY,
  THEME_CHANGED_EVENT,
  ThemePreference,
} from "./utils/theme";

export { syncDocumentTheme, broadcastThemeChange };

const QUICKSTART_DISMISSED_KEY = "exord_quickstart_dismissed_v1";
const QUICKSTART_TESTED_KEY = "exord_quickstart_tested_v1";
const DISMISSED_UPDATE_VERSION_KEY = "exord_dismissed_update_version_v1";
const WEBSITE_URL = "https://getexord.xyz";

type SettingsNav =
  | "projects"
  | "provider"
  | "shortcut"
  | "appearance"
  | "language"
  | "privacy"
  | "stats";

const VALID_TABS: SettingsNav[] = [
  "projects",
  "provider",
  "shortcut",
  "appearance",
  "language",
  "privacy",
  "stats",
];

export default function App(): React.ReactElement {
  const { t, i18n } = useTranslation();
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saved" | "error">("idle");
  const initialSettingsRef = useRef<AppSettings | null>(null);
  const settingsRef = useRef<AppSettings | null>(null);
  settingsRef.current = settings;
  const pendingSettingsRef = useRef<AppSettings | null>(null);
  const saveInFlightRef = useRef<boolean>(false);
  const saveWaitersRef = useRef<
    Array<{ resolve: () => void; reject: (err: unknown) => void }>
  >([]);
  const saveStatusTimerRef = useRef<number | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [activeNav, setActiveNav] = useState<SettingsNav>("provider");
  const [mascotReaction, setMascotReaction] = useState<boolean>(false);
  const mascotCooldownRef = useRef<boolean>(false);

  const [providerCount, setProviderCount] = useState<number | null>(null);
  const [projectCount, setProjectCount] = useState<number | null>(null);
  const [quickStartDismissed, setQuickStartDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(QUICKSTART_DISMISSED_KEY) === "true";
    } catch {
      return false;
    }
  });
  const [isOnboardingOpen, setIsOnboardingOpen] = useState<boolean>(false);
  const onboardingInitializedRef = useRef<boolean>(false);
  const [hasTestedShortcut, setHasTestedShortcut] = useState<boolean>(() => {
    try {
      return localStorage.getItem(QUICKSTART_TESTED_KEY) === "true";
    } catch {
      return false;
    }
  });
  const [quickStartProviderRequest, setQuickStartProviderRequest] = useState<{
    providerId: string;
    nonce: number;
  } | null>(null);
  const [triggerAddProjectNonce, setTriggerAddProjectNonce] = useState<number>(0);
  const quickStartSeqRef = useRef<number>(0);
  const addProjectSeqRef = useRef<number>(0);

  // The installed version, read from the app itself so it can never go stale.
  const [appVersion, setAppVersion] = useState<string>("");
  const [availableUpdate, setAvailableUpdate] = useState<Update | null>(null);
  const [isUpdateToastVisible, setIsUpdateToastVisible] = useState<boolean>(false);
  const [isReleaseNotesOpen, setIsReleaseNotesOpen] = useState<boolean>(false);
  const [isInstallingUpdate, setIsInstallingUpdate] = useState<boolean>(false);
  const [updateProgress, setUpdateProgress] =
    useState<UpdateProgressState>(IDLE_UPDATE_PROGRESS);
  const devUpdateSimCancelRef = useRef<(() => void) | null>(null);
  const [updateInstallError, setUpdateInstallError] = useState<string | null>(null);
  const realUpdateRef = useRef<Update | null>(null);

  const handleMascotClick = () => {
    if (mascotCooldownRef.current) return;
    mascotCooldownRef.current = true;
    setMascotReaction(true);

    setTimeout(() => {
      setMascotReaction(false);
      mascotCooldownRef.current = false;
    }, 1000);
  };

  const [isPopup, setIsPopup] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      if (window.location.hash === "#popup") return true;
    }
    try {
      return getCurrentWebviewWindow().label === "popup";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const handleHash = () => {
      if (window.location.hash === "#popup") {
        setIsPopup(true);
      }
    };
    window.addEventListener("hashchange", handleHash);
    return () => window.removeEventListener("hashchange", handleHash);
  }, []);

  useEffect(() => {
    loadSettings();
    loadOnboardingCounts();
    getVersion()
      .then(setAppVersion)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (isPopup) return;
    let cancelled = false;

    const timerId = window.setTimeout(async () => {
      try {
        // Linux installs outside an AppImage are updated by the package manager.
        const caps = await loadCapabilities();
        if (caps && !caps.self_update) return;
        if (cancelled) return;
        const update = await check();
        if (!update) return;
        if (cancelled) {
          void update.close().catch(() => {});
          return;
        }

        let dismissedVersion: string | null = null;
        try {
          dismissedVersion = localStorage.getItem(DISMISSED_UPDATE_VERSION_KEY);
        } catch {
          dismissedVersion = null;
        }

        if (realUpdateRef.current) {
          void realUpdateRef.current.close().catch(() => {});
        }
        realUpdateRef.current = update;
        setAvailableUpdate(update);
        setIsUpdateToastVisible(dismissedVersion !== update.version);
      } catch {
        // Silently ignore offline errors or missing GitHub release manifests
      }
    }, 3000);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
      if (realUpdateRef.current) {
        void realUpdateRef.current.close().catch(() => {});
        realUpdateRef.current = null;
      }
    };
  }, [isPopup]);

  useEffect(() => {
    if (
      !onboardingInitializedRef.current &&
      providerCount !== null &&
      projectCount !== null
    ) {
      onboardingInitializedRef.current = true;
      if (!quickStartDismissed && providerCount === 0 && projectCount === 0) {
        setIsOnboardingOpen(true);
      }
    }
  }, [quickStartDismissed, providerCount, projectCount]);

  useEffect(() => {
    let unlistenNav: (() => void) | null = null;
    let unlistenPopupOpened: (() => void) | null = null;

    listen<string>("navigate-settings-tab", (event) => {
      const target = event.payload as SettingsNav;
      if (VALID_TABS.includes(target)) {
        setActiveNav(target);
      }
    })
      .then((unlisten) => {
        unlistenNav = unlisten;
      })
      .catch(() => {});

    listen("onboarding-popup-opened", () => {
      setHasTestedShortcut(true);
      try {
        localStorage.setItem(QUICKSTART_TESTED_KEY, "true");
      } catch {
        // Ignore storage quota errors
      }
    })
      .then((unlisten) => {
        unlistenPopupOpened = unlisten;
      })
      .catch(() => {});

    return () => {
      if (unlistenNav) unlistenNav();
      if (unlistenPopupOpened) unlistenPopupOpened();
    };
  }, []);

  const loadOnboardingCounts = async () => {
    try {
      const [providersList, projectsList] = await Promise.all([
        invoke<Array<{ id: string }>>("get_providers").catch(() => []),
        invoke<RegisteredProject[]>("get_projects").catch(() => []),
      ]);
      setProviderCount(Array.isArray(providersList) ? providersList.length : 0);
      setProjectCount(Array.isArray(projectsList) ? projectsList.length : 0);
    } catch {
      setProviderCount(0);
      setProjectCount(0);
    }
  };

  const handleProfilesCountChange = useCallback((count: number) => {
    setProviderCount(count);
  }, []);

  const handleProjectsCountChange = useCallback((count: number) => {
    setProjectCount(count);
  }, []);

  const handleQuickStartHandled = useCallback(() => {
    setQuickStartProviderRequest(null);
  }, []);

  const handleAddProjectTriggered = useCallback(() => {
    // Kept as a no-op callback so triggerAddProjectNonce remains monotonically increasing
  }, []);

  const handleChooseQuickStartProvider = (providerId: string) => {
    quickStartSeqRef.current += 1;
    setQuickStartProviderRequest({
      providerId,
      nonce: quickStartSeqRef.current,
    });
  };

  const handleQuickStartAddProject = () => {
    addProjectSeqRef.current += 1;
    setTriggerAddProjectNonce(addProjectSeqRef.current);
  };

  const handleQuickStartLanguageChange = (lang: "en" | "pl") => {
    handleUpdate({ language: lang });
    i18n.changeLanguage(lang);
  };

  const handleQuickStartTestShortcut = async () => {
    setHasTestedShortcut(true);
    try {
      localStorage.setItem(QUICKSTART_TESTED_KEY, "true");
    } catch {
      // Ignore storage quota errors
    }
    try {
      await invoke("show_popup", { prompt: t("onboarding.sample_prompt") });
    } catch (err) {
      console.error("Failed to open popup:", err);
    }
  };

  const handleDismissQuickStart = () => {
    setQuickStartDismissed(true);
    setIsOnboardingOpen(false);
    try {
      localStorage.setItem(QUICKSTART_DISMISSED_KEY, "true");
    } catch {
      // Ignore storage quota errors
    }
  };

  // Dev-only helpers. Only reachable when `import.meta.env.DEV` is true (tauri dev).
  const handleDevTestUpdate = () => {
    const fake = {
      version: "0.1.2",
      body: "### Added\n- Dev preview of the update notice\n- Sample `inline code` in a release note\n### Fixed\n- Sample fix shown in the release notes",
      devPreview: true,
      // Never called: handleInstallUpdate runs the dev simulation for preview updates.
      downloadAndInstall: async () => {},
      close: async () => {},
    } as unknown as Update;
    devUpdateSimCancelRef.current?.();
    devUpdateSimCancelRef.current = null;
    setUpdateInstallError(null);
    setIsInstallingUpdate(false);
    setUpdateProgress(IDLE_UPDATE_PROGRESS);
    setAvailableUpdate(fake);
    setIsUpdateToastVisible(true);
  };

  const handleDevResetOnboarding = () => {
    try {
      localStorage.removeItem(QUICKSTART_DISMISSED_KEY);
      localStorage.removeItem(QUICKSTART_TESTED_KEY);
    } catch {
      // Ignore storage errors
    }
    setQuickStartDismissed(false);
    setHasTestedShortcut(false);
    setIsOnboardingOpen(true);
  };

  const handleOpenWebsite = async () => {
    try {
      await invoke("open_external_url", { url: WEBSITE_URL });
    } catch (err) {
      console.error("Failed to open website:", err);
    }
  };

  const handleDismissUpdate = () => {
    if (!availableUpdate || isInstallingUpdate) return;
    try {
      localStorage.setItem(DISMISSED_UPDATE_VERSION_KEY, availableUpdate.version);
    } catch {
      // Ignore storage quota errors
    }
    setIsUpdateToastVisible(false);
  };

  useEffect(() => {
    return () => {
      devUpdateSimCancelRef.current?.();
      devUpdateSimCancelRef.current = null;
    };
  }, []);

  const handleInstallUpdate = async () => {
    if (!availableUpdate || isInstallingUpdate) return;

    // Dev preview (tauri dev only): simulate the whole flow, never touch the installed app.
    if (import.meta.env.DEV && isDevPreviewUpdate(availableUpdate)) {
      devUpdateSimCancelRef.current?.();
      devUpdateSimCancelRef.current = null;
      setUpdateInstallError(null);
      if (updateProgress.phase === "ready") {
        // "Restart now" in the preview just resets it so it can be replayed.
        setUpdateProgress(IDLE_UPDATE_PROGRESS);
        return;
      }
      setIsInstallingUpdate(true);
      devUpdateSimCancelRef.current = startDevUpdateSimulation(
        setUpdateProgress,
        () => setIsInstallingUpdate(false)
      );
      return;
    }

    setIsInstallingUpdate(true);
    setUpdateInstallError(null);
    setUpdateProgress({
      phase: "downloading",
      percent: 0,
      downloadedBytes: 0,
      totalBytes: 0,
    });

    try {
      let contentLength = 0;
      let downloaded = 0;
      await availableUpdate.downloadAndInstall((event) => {
        if (event.event === "Started") {
          contentLength = event.data.contentLength ?? 0;
          setUpdateProgress({
            phase: "downloading",
            percent: contentLength > 0 ? 0 : null,
            downloadedBytes: 0,
            totalBytes: contentLength,
          });
        } else if (event.event === "Progress") {
          downloaded += event.data.chunkLength;
          setUpdateProgress({
            phase: "downloading",
            percent:
              contentLength > 0
                ? Math.min(100, Math.round((downloaded / contentLength) * 100))
                : null,
            downloadedBytes: downloaded,
            totalBytes: contentLength,
          });
        } else if (event.event === "Finished") {
          setUpdateProgress({
            phase: "installing",
            percent: 100,
            downloadedBytes: downloaded,
            totalBytes: contentLength,
          });
        }
      });
      await relaunch();
    } catch (err) {
      setIsInstallingUpdate(false);
      setUpdateProgress(IDLE_UPDATE_PROGRESS);
      setUpdateInstallError(t("updater.install_error", { error: String(err) }));
    }
  };

  useEffect(() => {
    let unlistenTheme: (() => void) | null = null;
    listen<ThemePreference>(THEME_CHANGED_EVENT, (event) => {
      if (event.payload) {
        setSettings((prev) => (prev ? { ...prev, theme: event.payload } : prev));
        syncDocumentTheme(event.payload);
      }
    })
      .then((unlisten) => {
        unlistenTheme = unlisten;
      })
      .catch(() => {});

    const handleStorage = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY && e.newValue) {
        const theme = e.newValue as ThemePreference;
        if (theme === "light" || theme === "dark" || theme === "system") {
          setSettings((prev) => (prev ? { ...prev, theme } : prev));
          syncDocumentTheme(theme);
        }
      }
    };
    window.addEventListener("storage", handleStorage);

    return () => {
      if (unlistenTheme) unlistenTheme();
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const handleChange = () => {
      if (!settings || settings.theme === "system") {
        syncDocumentTheme("system");
      }
    };
    mediaQuery.addEventListener("change", handleChange);
    return () => mediaQuery.removeEventListener("change", handleChange);
  }, [settings?.theme]);

  const loadSettings = async () => {
    try {
      const loaded = await invoke<AppSettings>("get_settings");
      settingsRef.current = loaded;
      setSettings(loaded);
      initialSettingsRef.current = { ...loaded };
      syncDocumentTheme(loaded.theme);
      try {
        localStorage.setItem(THEME_STORAGE_KEY, loaded.theme);
      } catch {}
      i18n.changeLanguage(loaded.language);

      try {
        const warnings = await invoke<string[]>("get_config_recovery_warnings");
        if (warnings.length > 0) {
          console.warn("Config recovery warnings:", warnings);
        }
      } catch {}
    } catch (err) {
      console.error("Failed to load settings:", err);
      const defaults: AppSettings = {
        provider: "openrouter",
        custom_url: "https://openrouter.ai/api/v1",
        model_id: "anthropic/claude-sonnet-5.5",
        fallback_model_id: null,
        theme: "system",
        language: "en",
        always_output_english: false,
        hide_mascot: false,
        shortcut: "Ctrl+Shift+Space",
        glass_surfaces: false,
      };
      settingsRef.current = defaults;
      setSettings(defaults);
      initialSettingsRef.current = { ...defaults };
      syncDocumentTheme(defaults.theme);
      try {
        localStorage.setItem(THEME_STORAGE_KEY, defaults.theme);
      } catch {}
    } finally {
      setLoading(false);
    }
  };

  const showSaveStatus = (status: "idle" | "saved" | "error", durationMs = 0) => {
    if (saveStatusTimerRef.current !== null) {
      window.clearTimeout(saveStatusTimerRef.current);
      saveStatusTimerRef.current = null;
    }
    setSaveStatus(status);
    if (durationMs > 0) {
      saveStatusTimerRef.current = window.setTimeout(() => {
        setSaveStatus("idle");
        saveStatusTimerRef.current = null;
      }, durationMs);
    }
  };

  const flushPendingSettingsSaves = async () => {
    if (saveInFlightRef.current) return;
    saveInFlightRef.current = true;
    try {
      while (pendingSettingsRef.current) {
        const toSave = pendingSettingsRef.current;
        pendingSettingsRef.current = null;
        const waitersForBatch = saveWaitersRef.current;
        saveWaitersRef.current = [];
        try {
          await invoke("save_settings", { settings: toSave });
          for (const w of waitersForBatch) w.resolve();
        } catch (err) {
          // Ignore stale intermediate errors when a newer state was queued while saving.
          if (pendingSettingsRef.current) {
            for (const w of waitersForBatch) w.resolve();
          } else {
            for (const w of waitersForBatch) w.reject(err);
          }
        }
      }
    } finally {
      saveInFlightRef.current = false;
      if (pendingSettingsRef.current) {
        void flushPendingSettingsSaves();
      }
    }
  };

  const enqueueSettingsSave = (next: AppSettings): Promise<void> => {
    pendingSettingsRef.current = next;
    return new Promise<void>((resolve, reject) => {
      saveWaitersRef.current.push({ resolve, reject });
      if (!saveInFlightRef.current) {
        void flushPendingSettingsSaves();
      }
    });
  };

  const handleUpdate = (updated: Partial<AppSettings>) => {
    const current = settingsRef.current;
    if (!current) return;
    const next: AppSettings = { ...current, ...updated };
    settingsRef.current = next;
    setSettings(next);
    if (updated.theme) {
      broadcastThemeChange(updated.theme);
    }
    void enqueueSettingsSave(next)
      .then(() => {
        if (!pendingSettingsRef.current) {
          if (saveStatusTimerRef.current !== null) {
            window.clearTimeout(saveStatusTimerRef.current);
            saveStatusTimerRef.current = null;
          }
          setSaveStatus((prev) => (prev === "error" ? "idle" : prev));
        }
      })
      .catch(() => {
        if (!pendingSettingsRef.current) {
          showSaveStatus("error", 3000);
        }
      });
  };

  const handleApplyShortcut = async (shortcut: string): Promise<void> => {
    const current = settingsRef.current;
    if (!current) return;
    const next: AppSettings = { ...current, shortcut };
    await enqueueSettingsSave(next);
    settingsRef.current = next;
    setSettings(next);
    initialSettingsRef.current = { ...next };
    showSaveStatus("saved", 2000);
  };

  const handleDiscard = () => {
    if (!initialSettingsRef.current) return;
    const reverted = { ...initialSettingsRef.current };
    settingsRef.current = reverted;
    setSettings(reverted);
    broadcastThemeChange(reverted.theme);
    i18n.changeLanguage(reverted.language);
    void enqueueSettingsSave(reverted).catch(() => {});
    showSaveStatus("idle");
  };

  const handleSave = async () => {
    const current = settingsRef.current;
    if (!current) return;
    try {
      await enqueueSettingsSave(current);
      initialSettingsRef.current = { ...current };
      showSaveStatus("saved", 2000);
    } catch {
      showSaveStatus("error", 3000);
    }
  };

  if (isPopup) {
    return <PopupView />;
  }

  if (loading || !settings) {
    return (
      <div className="w-screen h-screen overflow-hidden flex items-center justify-center bg-[var(--surface)] text-[var(--text-muted)] text-sm font-sans select-none">
        {t("app.loading")}
      </div>
    );
  }

  const navItems: Array<{
    id: SettingsNav;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: "projects",
      label: t("settings.projects.title"),
      icon: FolderGit2,
    },
    {
      id: "provider",
      label: t("settings.provider.title"),
      icon: SlidersHorizontal,
    },
    {
      id: "shortcut",
      label: t("settings.shortcut.title"),
      icon: Keyboard,
    },
    {
      id: "appearance",
      label: t("settings.appearance.title"),
      icon: Contrast,
    },
    {
      id: "language",
      label: t("settings.language.title"),
      icon: Globe,
    },
    {
      id: "privacy",
      label: t("settings.privacy.title"),
      icon: ShieldCheck,
    },
    {
      id: "stats",
      label: t("settings.stats.nav"),
      icon: BarChart3,
    },
  ];

  const isSaved = saveStatus === "saved";
  const isError = saveStatus === "error";
  const activeIndex = Math.max(
    0,
    navItems.findIndex((i) => i.id === activeNav)
  );

  return (
    <div
      data-glass={settings.glass_surfaces === true ? "on" : "off"}
      className="w-screen h-screen overflow-hidden bg-[var(--bg)] text-[var(--text)] font-sans antialiased flex flex-row items-stretch rounded-none select-none"
    >
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      >
        {isSaved ? t("settings.saved") : isError ? t("settings.save_error") : ""}
      </div>

      {/* Liquid Glass optical refraction filter (Settings only).
          feTurbulence builds a lens displacement field; feDisplacementMap bends
          the backdrop near curved edges, feSpecularLighting adds the rim light. */}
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
            <feGaussianBlur
              in="displaced"
              stdDeviation="0.35"
              result="softened"
            />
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

      {isOnboardingOpen ? (
        <>
          <main className="w-full h-full overflow-y-auto custom-scrollbar flex flex-col">
            <QuickStartCard
              hasProvider={(providerCount ?? 0) > 0}
              hasProject={(projectCount ?? 0) > 0}
              hasTestedShortcut={hasTestedShortcut}
              hideMascot={Boolean(settings.hide_mascot)}
              shortcut="Ctrl+Shift+Space"
              language={settings.language === "pl" ? "pl" : "en"}
              onChangeLanguage={handleQuickStartLanguageChange}
              onChooseProvider={handleChooseQuickStartProvider}
              onAddProject={handleQuickStartAddProject}
              onTestShortcut={() => void handleQuickStartTestShortcut()}
              onDismiss={handleDismissQuickStart}
            />
          </main>
          <ProviderSection
            modalOnly
            settings={settings}
            onChange={handleUpdate}
            onSave={(committed) => {
              if (committed) {
                initialSettingsRef.current = { ...committed };
              }
            }}
            onProfilesCountChange={handleProfilesCountChange}
            quickStartRequest={quickStartProviderRequest}
            onQuickStartHandled={handleQuickStartHandled}
          />
          <ProjectsSection
            modalOnly
            settings={settings}
            onProjectsCountChange={handleProjectsCountChange}
            triggerAddProjectNonce={triggerAddProjectNonce}
            onAddProjectTriggered={handleAddProjectTriggered}
          />
        </>
      ) : (
        <>
          <aside className="w-[240px] h-full m-0 shrink-0 rounded-tr-3xl rounded-br-3xl rounded-tl-none rounded-bl-none bg-[var(--surface)] border border-[var(--card-border)] flex flex-col justify-between overflow-y-auto custom-scrollbar z-10">
        <div className="px-5 pt-7 pb-5 flex items-center gap-3 shrink-0">
          {!settings?.hide_mascot && (
            <button
              type="button"
              onClick={handleMascotClick}
              disabled={mascotReaction}
              aria-label={t("mascot.name")}
              className="cursor-pointer hover:scale-105 active:scale-95 transition-transform duration-[var(--dur-ui)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] rounded-xl shrink-0 select-none"
              title={t("mascot.name")}
            >
              <Mascot state={mascotReaction ? "success" : "idle"} size={38} />
            </button>
          )}

          <div className="flex flex-col min-w-0">
            <h1 className="font-semibold text-[15px] text-[var(--text)] tracking-tight leading-tight">
              {t("app.title")}
            </h1>
            <p className="text-[11px] text-[var(--text-muted)] mt-0.5 truncate">
              {t("app.subtitle")}
            </p>
          </div>
        </div>

        <nav
          aria-label={t("settings.nav_label")}
          className="relative flex-1 px-3 flex flex-col gap-1"
        >
          <span
            aria-hidden="true"
            className="liquid-glass absolute left-3 right-3 h-10 rounded-full bg-[var(--nav-active-bg)] border border-[var(--card-border)] pointer-events-none"
            style={{
              top: 0,
              transform: `translateY(${activeIndex * 44}px)`,
              transition:
                "transform 220ms cubic-bezier(0.34, 1.4, 0.64, 1)",
            }}
          />
          {navItems.map((item) => {
            const isActive = activeNav === item.id;
            const IconComponent = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveNav(item.id)}
                className={`relative z-10 flex items-center gap-3 w-full h-10 px-3.5 rounded-full text-[13px] transition-colors duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] select-none ${
                  isActive
                    ? "text-[var(--text)] font-semibold"
                    : "text-[var(--text-muted)] hover:text-[var(--text)] font-medium"
                }`}
              >
                <IconComponent
                  className={`w-4 h-4 shrink-0 transition-opacity duration-[var(--dur-ui)] ${
                    isActive ? "opacity-100" : "opacity-65"
                  }`}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="mt-auto px-5 pb-6 pt-4 shrink-0 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => void handleOpenWebsite()}
            className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text)] transition-colors duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] rounded-md py-1 -mx-1 px-1 w-fit select-none"
            title={t("website.tooltip")}
          >
            <Globe className="w-3.5 h-3.5 shrink-0 opacity-80" />
            <span className="truncate">{t("website.label")}</span>
            <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-60" />
          </button>
          <div className="flex items-center gap-2 flex-wrap pt-0.5">
            {appVersion && (
              <span className="font-mono text-[11px] text-[var(--text-muted)] opacity-60 tabular-nums select-none">
                v{appVersion}
              </span>
            )}
            {availableUpdate && (
              <button
                type="button"
                onClick={() => setIsReleaseNotesOpen(true)}
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-[var(--butter)]/15 border border-[var(--butter-border-subtle)] text-[var(--keycap-trigger-text)] hover:bg-[var(--butter)]/25 transition-colors duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] whitespace-nowrap select-none"
                title={t("updater.whats_new")}
              >
                <span
                  aria-hidden="true"
                  className="w-1.5 h-1.5 rounded-full bg-[var(--butter)] shrink-0"
                />
                <span>
                  {t("updater.sidebar_available", {
                    version: availableUpdate.version.replace(/^v/i, ""),
                  })}
                </span>
              </button>
            )}
          </div>
          {import.meta.env.DEV && (
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={handleDevTestUpdate}
                className="text-[10.5px] text-[var(--text-muted)] opacity-60 hover:opacity-100 hover:text-[var(--text)] underline-offset-2 hover:underline transition-opacity duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] rounded select-none"
              >
                {t("dev.test_update")}
              </button>
              <button
                type="button"
                onClick={handleDevResetOnboarding}
                className="text-[10.5px] text-[var(--text-muted)] opacity-60 hover:opacity-100 hover:text-[var(--text)] underline-offset-2 hover:underline transition-opacity duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] rounded select-none"
              >
                {t("dev.reset_onboarding")}
              </button>
            </div>
          )}
        </div>
      </aside>

      <main className="relative flex-1 h-full min-w-0 overflow-hidden flex flex-col justify-between bg-[var(--bg)]">
        <div
          key={activeNav}
          className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-10 pt-8 pb-24 flex flex-col"
        >
          {activeNav === "projects" && (
            <ProjectsSection
              settings={settings}
              onProjectsCountChange={handleProjectsCountChange}
              triggerAddProjectNonce={triggerAddProjectNonce}
              onAddProjectTriggered={handleAddProjectTriggered}
            />
          )}
          {activeNav === "provider" && (
            <ProviderSection
              settings={settings}
              onChange={handleUpdate}
              onSave={(committed) => {
                if (committed) {
                  initialSettingsRef.current = { ...committed };
                }
              }}
              onProfilesCountChange={handleProfilesCountChange}
              quickStartRequest={quickStartProviderRequest}
              onQuickStartHandled={handleQuickStartHandled}
            />
          )}
          {activeNav === "shortcut" && (
            <ShortcutSection
              settings={settings}
              onApplyShortcut={handleApplyShortcut}
            />
          )}
          {activeNav === "appearance" && (
            <AppearanceSection
              settings={settings}
              onChange={handleUpdate}
            />
          )}
          {activeNav === "language" && (
            <LanguageSection
              settings={settings}
              onChange={handleUpdate}
            />
          )}
          {activeNav === "privacy" && (
            <PrivacySection
              settings={settings}
              onChange={handleUpdate}
            />
          )}
          {activeNav === "stats" && <StatsSection settings={settings} />}
        </div>

        <footer className="absolute bottom-6 right-10 z-20">
          <div className="liquid-glass rounded-full bg-[var(--surface)] border border-[var(--card-border)] flex items-center gap-2 pl-5 pr-2 py-2">
            {isError && (
              <span className="text-xs text-[var(--danger)] font-medium pr-1">
                {t("settings.save_error")}
              </span>
            )}

            <button
              type="button"
              onClick={handleDiscard}
              className="text-xs text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--nav-hover-bg)] px-3.5 py-2 rounded-full transition-[background-color,color] duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] font-medium active:scale-[0.98]"
            >
              {t("settings.discard")}
            </button>

            <button
              type="button"
              onClick={handleSave}
              disabled={isSaved}
              className="bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)] border border-[var(--btn-primary-border)] font-bold text-xs px-5 py-2.5 rounded-full hover:bg-[var(--butter-press)] active:scale-[0.98] transition-[background-color,transform] duration-[var(--dur-ui)] cursor-pointer flex items-center gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] disabled:opacity-80"
            >
              {isSaved ? (
                <>
                  <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>{t("settings.saved")}</span>
                </>
              ) : (
                <span>{t("settings.save")}</span>
              )}
            </button>
          </div>
        </footer>
      </main>
        </>
      )}

      {isUpdateToastVisible && availableUpdate && (
        <UpdateBanner
          version={availableUpdate.version}
          body={availableUpdate.body}
          hasBottomActionBar={!isOnboardingOpen}
          isInstalling={isInstallingUpdate}
          progress={updateProgress}
          error={updateInstallError}
          onInstall={() => void handleInstallUpdate()}
          onOpenNotes={() => setIsReleaseNotesOpen(true)}
          onDismiss={handleDismissUpdate}
        />
      )}

      {isReleaseNotesOpen && availableUpdate && (
        <ReleaseNotesModal
          version={availableUpdate.version}
          body={availableUpdate.body}
          hasInstallableUpdate
          isInstalling={isInstallingUpdate}
          progress={updateProgress}
          error={updateInstallError}
          onInstall={() => void handleInstallUpdate()}
          onClose={() => setIsReleaseNotesOpen(false)}
        />
      )}
    </div>
  );
}

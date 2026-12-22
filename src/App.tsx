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
} from "lucide-react";
import { UpdateBanner } from "./components/common/UpdateBanner";
import { loadCapabilities } from "./utils/capabilities";
import { useLiquidGlass } from "./utils/liquidGlass";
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
import { Sidebar, SidebarItem } from "./components/settings/Sidebar";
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

/** Compares settings, treating missing, null, empty and false as the same value. */
const sameSettings = (a: AppSettings, b: AppSettings | null): boolean => {
  if (!b) return true;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<
    keyof AppSettings
  >;
  return [...keys].every((key) => (a[key] || null) === (b[key] || null));
};

/** The part of the settings that belongs to the active provider. */
const providerFields = (from: AppSettings) => ({
  provider: from.provider,
  custom_url: from.custom_url,
  model_id: from.model_id,
  fallback_model_id: from.fallback_model_id,
});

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
  useLiquidGlass(!isPopup && settings?.glass_surfaces === true);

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
      body: "### Added\n- Dev preview of the update notice\n- Sample `inline code` in a release note\n### Changed\n- Sample change shown in the release notes\n### Fixed\n- Sample fix shown in the release notes",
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

  const handleUpdate = (
    updated: Partial<AppSettings>,
    onSaveFailed?: () => void
  ) => {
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
          onSaveFailed?.();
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

  // Only the provider fields: other unsaved changes keep their save bar.
  const commitProviderBaseline = (committed: AppSettings) => {
    if (!initialSettingsRef.current) return;
    initialSettingsRef.current = {
      ...initialSettingsRef.current,
      ...providerFields(committed),
    };
  };

  // Changes on the provider list are saved at once and cannot be discarded, so
  // the save bar must not flash while they are on their way to the disk. It
  // comes back when saving fails.
  const handleProviderUpdate = (updated: Partial<AppSettings>) => {
    const current = settingsRef.current;
    const saved = initialSettingsRef.current;
    if (!current || !saved) return;
    commitProviderBaseline({ ...current, ...updated });
    handleUpdate(updated, () => commitProviderBaseline(saved));
  };

  const handleProviderSaved = (committed?: AppSettings) => {
    if (!committed) return;
    commitProviderBaseline(committed);
    // The baseline lives in a ref, so re-render to update the save bar.
    setSettings((prev) => (prev ? { ...prev } : prev));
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

  const navItems: Array<SidebarItem<SettingsNav>> = [
    {
      id: "projects",
      label: t("settings.projects.title"),
      icon: FolderGit2,
      motion: "branch",
    },
    {
      id: "provider",
      label: t("settings.provider.title"),
      icon: SlidersHorizontal,
      motion: "sliders",
    },
    {
      id: "shortcut",
      label: t("settings.shortcut.title"),
      icon: Keyboard,
      motion: "keys",
    },
    {
      id: "appearance",
      label: t("settings.appearance.title"),
      icon: Contrast,
      motion: "turn",
    },
    {
      id: "language",
      label: t("settings.language.title"),
      icon: Globe,
      motion: "globe",
    },
    {
      id: "privacy",
      label: t("settings.privacy.title"),
      icon: ShieldCheck,
      motion: "check",
    },
    {
      id: "stats",
      label: t("settings.stats.nav"),
      icon: BarChart3,
      motion: "bars",
    },
  ];

  const isSaved = saveStatus === "saved";
  const isError = saveStatus === "error";
  // Nothing to save or discard: keep the bar out of the way.
  const showSaveBar =
    isSaved || isError || !sameSettings(settings, initialSettingsRef.current);

  return (
    <div
      data-glass={settings.glass_surfaces === true ? "on" : "off"}
      className="glass-backdrop relative w-screen h-screen overflow-hidden bg-[var(--bg)] text-[var(--text)] font-sans antialiased flex flex-row items-stretch rounded-none select-none"
    >
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      >
        {isSaved ? t("settings.saved") : isError ? t("settings.save_error") : ""}
      </div>

      {isOnboardingOpen ? (
        <>
          <main className="relative z-10 w-full h-full overflow-y-auto custom-scrollbar flex flex-col">
            <QuickStartCard
              hasProvider={(providerCount ?? 0) > 0}
              hasProject={(projectCount ?? 0) > 0}
              hasTestedShortcut={hasTestedShortcut}
              hideMascot={Boolean(settings.hide_mascot)}
              shortcut={settings.shortcut || "Ctrl+Shift+Space"}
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
            onChange={handleProviderUpdate}
            onSave={handleProviderSaved}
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
          <Sidebar
            items={navItems}
            activeId={activeNav}
            onSelect={setActiveNav}
            hideMascot={Boolean(settings.hide_mascot)}
            mascotReacting={mascotReaction}
            onMascotClick={handleMascotClick}
            onOpenWebsite={() => void handleOpenWebsite()}
            appVersion={appVersion}
            updateVersion={availableUpdate?.version.replace(/^v/i, "")}
            onOpenUpdate={() => setIsReleaseNotesOpen(true)}
            devLinks={
              import.meta.env.DEV && (
                <>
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
                </>
              )
            }
          />

      <main className="relative flex-1 h-full min-w-0 overflow-hidden flex flex-col justify-between">
        <div
          key={activeNav}
          className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-10 pt-8 pb-24"
        >
          <div className="w-full max-w-[760px] mx-auto flex flex-col">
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
              onChange={handleProviderUpdate}
              onSave={handleProviderSaved}
              onProfilesCountChange={handleProfilesCountChange}
              quickStartRequest={quickStartProviderRequest}
              onQuickStartHandled={handleQuickStartHandled}
            />
          )}
          {activeNav === "shortcut" && (
            <ShortcutSection
              settings={settings}
              onApplyShortcut={handleApplyShortcut}
              onChange={handleUpdate}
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
        </div>

        {showSaveBar && (
          <footer className="absolute bottom-6 inset-x-10 z-20 flex justify-center pointer-events-none">
            <div className="w-full max-w-[760px] flex justify-end">
              <div className="pointer-events-auto liquid-glass glass-popover rounded-full bg-[var(--surface)] border border-[var(--card-border-strong)] shadow-[var(--shadow-popup)] flex items-center gap-1 p-1.5 settings-enter">
                {isError && (
                  <span className="text-xs text-[var(--danger)] font-medium pl-2.5 pr-1">
                    {t("settings.save_error")}
                  </span>
                )}

                {!isSaved && (
                  <button
                    type="button"
                    onClick={handleDiscard}
                    className="text-xs text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--nav-hover-bg)] px-3.5 py-2 rounded-full transition-[background-color,color] duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] font-medium active:scale-[0.98]"
                  >
                    {t("settings.discard")}
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleSave}
                  disabled={isSaved}
                  className="liquid-glass-primary bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)] border border-[var(--btn-primary-border)] font-semibold text-xs px-4 py-2 rounded-full hover:bg-[var(--btn-primary-hover-bg)] active:scale-[0.98] transition-[background-color,transform] duration-[var(--dur-ui)] cursor-pointer flex items-center gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] disabled:opacity-80"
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
            </div>
          </footer>
        )}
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
          hideMascot={Boolean(settings.hide_mascot)}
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

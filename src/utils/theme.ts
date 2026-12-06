import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { emit } from "@tauri-apps/api/event";

export type ThemePreference = "system" | "light" | "dark";

export const THEME_STORAGE_KEY = "exord_theme_preference";
export const THEME_CHANGED_EVENT = "theme-changed";

/**
 * Applies the theme to the current window document and native window frame.
 */
export function syncDocumentTheme(theme: ThemePreference) {
  const isDark =
    theme === "dark" ||
    (theme === "system" &&
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);

  if (theme === "system") {
    delete document.documentElement.dataset.theme;
  } else {
    document.documentElement.dataset.theme = theme;
  }
  document.documentElement.classList.toggle("dark", isDark);

  try {
    const tauriTheme = theme === "system" ? null : theme;
    getCurrentWebviewWindow().setTheme(tauriTheme).catch(() => {});
  } catch {
    // Graceful fallback for non-Tauri / test environments
  }
}

/**
 * Broadcasts a theme change across all Tauri webview windows and via localStorage fallback.
 */
export async function broadcastThemeChange(theme: ThemePreference) {
  syncDocumentTheme(theme);

  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage quota errors
  }

  try {
    await emit(THEME_CHANGED_EVENT, theme);
  } catch (err) {
    console.warn("Failed to emit theme-changed event:", err);
  }
}

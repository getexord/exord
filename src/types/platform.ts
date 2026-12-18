export type CaptureMethod = "simulated_copy" | "primary_selection" | "none";
export type PasteMethod = "simulated_paste" | "none";
export type SessionType = "wayland" | "x11" | "other";
/** How the global shortcut reaches the app. */
export type GlobalHotkey = "native" | "portal" | "cli_only";

export interface Capabilities {
  platform: "windows" | "linux" | "macos" | "other";
  session: SessionType;
  global_hotkey: GlobalHotkey;
  /** The app may update itself (false for Linux installs outside an AppImage). */
  self_update: boolean;
  capture: CaptureMethod;
  paste: PasteMethod;
  clipboard_exclusion: boolean;
  active_window: boolean;
  popup_at_cursor: boolean;
}

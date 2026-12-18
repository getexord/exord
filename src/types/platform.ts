export type CaptureMethod = "simulated_copy" | "none";
export type PasteMethod = "simulated_paste" | "none";

export interface Capabilities {
  platform: "windows" | "linux" | "macos" | "other";
  capture: CaptureMethod;
  paste: PasteMethod;
  clipboard_exclusion: boolean;
  active_window: boolean;
  popup_at_cursor: boolean;
}

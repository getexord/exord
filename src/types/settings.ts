export type BackendProviderId =
  | "openrouter"
  | "openai"
  | "anthropic"
  | "gemini"
  | "groq"
  | "mistral"
  | "deepseek"
  | "together"
  | "ollama"
  | "lmstudio"
  | "custom";

export interface AppSettings {
  provider: BackendProviderId;
  custom_url: string;
  model_id: string;
  fallback_model_id: string | null;
  theme: "system" | "light" | "dark";
  language: "en" | "pl";
  always_output_english?: boolean;
  hide_mascot?: boolean;
  shortcut?: string;
  glass_surfaces?: boolean;
  /** Paste back with redaction placeholders instead of original values (default false). */
  keep_placeholders_on_paste?: boolean;
  /** Improve the selected text as soon as the shortcut is pressed (default false). */
  sharpen_on_trigger?: boolean;
  /** Last project picked in the popup. Written by the backend only. */
  last_project_id?: string | null;
}

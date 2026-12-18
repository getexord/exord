export interface IncludedFile {
  path: string;
  char_count: number;
}

export interface ProjectScanPreview {
  project_name: string;
  root_path: string;
  tree_summary: string;
  included_files: IncludedFile[];
  masked_secrets_count: number;
  raw_payload: string;
}

export interface RegisteredProject {
  id: string;
  name: string;
  path: string;
  start_prompt: string;
  last_scanned_at: string;
  external_api_consent: boolean;
}

export interface PopupContextInfo {
  captured_prompt: string | null;
  selected_project_id: string | null;
  available_projects: RegisteredProject[];
  target_process: string | null;
  auto_sharpen: boolean;
  timestamp?: number;
  /** Why the selected project was chosen without the user: explicit paths or last used. */
  auto_selected?: "path" | "last" | null;
}

/** Dry run result of `preview_sharpen_payload`: what a request would contain. */
export interface SendPreview {
  user_content: string;
  project_name: string | null;
  context_files: string[];
  redaction_summary: { total_masked: number; categories: string[] };
}

export interface RedactionSummary {
  total_masked: number;
  categories: string[];
}

export interface PromptCandidate {
  id: string;
  prompt: string;
}

export interface SharpenResponse {
  detected_language: string;
  input_kind: string;
  task_type: string;
  complexity: string;
  intervention: string;
  already_good: boolean;
  recommended_variant: string;
  candidates: PromptCandidate[];
  /** Candidates with redaction placeholders kept; empty when nothing was masked. */
  masked_candidates?: PromptCandidate[];
  files_referenced: string[];
  assumptions: string[];
  unverified: string[];
  risk_flags: string[];
  notes: string;
  active_project?: string;
  context_files?: string[];
  redaction_summary?: RedactionSummary;
}

export interface RedactionSummary {
  total_masked: number;
  categories: string[];
}

export interface PromptCandidate {
  id: string;
  prompt: string;
}

/** What the model assumed or could not check. */
export interface PromptInsights {
  assumptions: string[];
  unverified: string[];
  notes: string;
}

/** A finished result kept in memory until Exord quits. Never written to disk. */
export interface RecentResult {
  id: number;
  createdAt: number;
  original: string;
  refined: string;
  masked: string;
  alreadyGood: boolean;
  insights: PromptInsights;
  redaction: RedactionSummary | null;
  riskFlags: string[];
  files: string[];
  projectName: string | null;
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

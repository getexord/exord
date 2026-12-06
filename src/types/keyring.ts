export type KeyStatus = "untested" | "active" | "invalid" | "rate_limited";

export interface ApiKeyMetadata {
  id: string;
  provider_id: string;
  masked: string;
  label?: string | null;
  created_at: number;
  status: KeyStatus;
}

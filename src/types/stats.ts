export interface AppStats {
  total_sharpened: number;
  total_applied: number;
  total_copied: number;
  rate_limit_errors: number;
  avg_latency_ms: number;
  complexity_counts: Record<string, number>;
}

export type ProviderErrorKind =
  | "unauthorized"
  | "payment"
  | "forbidden"
  | "rate_limited"
  | "timeout"
  | "network"
  | "no_key"
  | "other";

/**
 * Classifies a raw error string returned by the backend (connection test or
 * sharpen run) into a stable kind used to pick translated messages.
 * Order matters: a timeout message may also mention the network.
 */
export function classifyProviderError(raw: string): ProviderErrorKind {
  if (/\b401\b|unauthori[sz]ed|invalid api key/i.test(raw)) return "unauthorized";
  if (/\b402\b|payment|insufficient (credits|balance)|balance required/i.test(raw))
    return "payment";
  if (/\b403\b|forbidden/i.test(raw)) return "forbidden";
  if (/\b429\b|rate[ -]?limit|too many requests/i.test(raw)) return "rate_limited";
  if (/timed out|timeout/i.test(raw)) return "timeout";
  if (/no api key|credential store/i.test(raw)) return "no_key";
  if (
    /could not connect|network error|connection (refused|reset|closed)|error sending request|dns/i.test(
      raw
    )
  )
    return "network";
  return "other";
}

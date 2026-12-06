import React from "react";
import {
  SiAnthropic,
  SiGoogle,
  SiGooglegemini,
  SiMeta,
  SiOllama,
  SiDeepseek,
  SiMistralai,
  SiOpenrouter,
  SiLmstudio,
} from "@icons-pack/react-simple-icons";

export interface ProviderMarkProps {
  letter?: string;
  providerId?: string;
  modelId?: string;
  size?: "sm" | "md";
  className?: string;
}

export type RecognizedProviderKey =
  | "openai"
  | "anthropic"
  | "gemini"
  | "google"
  | "groq"
  | "mistral"
  | "meta"
  | "ollama"
  | "deepseek"
  | "openrouter"
  | "together"
  | "lmstudio"
  | "custom";

export function resolveProviderIconKey(
  providerId?: string,
  modelId?: string
): RecognizedProviderKey | null {
  const normModel = (modelId || "").toLowerCase();
  const normProvider = (providerId || "").toLowerCase();

  if (normModel) {
    if (
      normModel.startsWith("openai/") ||
      normModel.includes("gpt-") ||
      normModel.includes("o1-") ||
      normModel.includes("o3-") ||
      normModel.includes("chatgpt")
    ) {
      return "openai";
    }
    if (
      normModel.startsWith("anthropic/") ||
      normModel.includes("claude")
    ) {
      return "anthropic";
    }
    if (
      normModel.startsWith("google/") ||
      normModel.includes("gemini") ||
      normModel.includes("gemma")
    ) {
      return "gemini";
    }
    if (
      normModel.startsWith("meta-llama/") ||
      normModel.startsWith("meta/") ||
      normModel.includes("llama")
    ) {
      return "meta";
    }
    if (
      normModel.startsWith("mistralai/") ||
      normModel.startsWith("mistral/") ||
      normModel.includes("mistral") ||
      normModel.includes("mixtral") ||
      normModel.includes("codestral")
    ) {
      return "mistral";
    }
    if (
      normModel.startsWith("deepseek/") ||
      normModel.includes("deepseek")
    ) {
      return "deepseek";
    }
    if (normModel.startsWith("groq/")) {
      return "groq";
    }
    if (normModel.startsWith("ollama/")) {
      return "ollama";
    }
    if (normModel.startsWith("together/")) {
      return "together";
    }
    if (normModel.startsWith("lmstudio/")) {
      return "lmstudio";
    }
  }

  if (normProvider === "openai") return "openai";
  if (normProvider === "anthropic") return "anthropic";
  if (normProvider === "gemini") return "gemini";
  if (normProvider === "google") return "google";
  if (normProvider === "groq") return "groq";
  if (normProvider === "mistral") return "mistral";
  if (normProvider === "ollama") return "ollama";
  if (normProvider === "deepseek") return "deepseek";
  if (normProvider === "openrouter") return "openrouter";
  if (normProvider === "meta") return "meta";
  if (normProvider === "together") return "together";
  if (normProvider === "lmstudio") return "lmstudio";
  if (normProvider === "custom") return "custom";

  return null;
}

function FullColorProviderIcon({
  name,
  className = "",
}: {
  name: RecognizedProviderKey;
  className?: string;
}) {
  switch (name) {
    case "openai":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="#10A37F">
          <path d="M22.28 9.82a6 6 0 0 0-.52-4.91 6.05 6.05 0 0 0-6.51-2.9A6.07 6.07 0 0 0 4.98 4.18a6 6 0 0 0-4 2.9 6.05 6.05 0 0 0 .74 7.1 6 6 0 0 0 .51 4.91 6.05 6.05 0 0 0 6.51 2.9A6.07 6.07 0 0 0 19.03 19.8a6 6 0 0 0 4-2.9 6.05 6.05 0 0 0-.75-7.08zm-9.02 12.61a4.5 4.5 0 0 1-2.88-1.04l.14-.08 4.78-2.76a.8.8 0 0 0 .4-.68v-6.74l2.02 1.17a.07.07 0 0 1 .04.05v5.58a4.5 4.5 0 0 1-4.5 4.5zm-9.66-4.13a4.5 4.5 0 0 1-.53-3.01l.14.08 4.78 2.76a.77.77 0 0 0 .78 0l5.85-3.37v2.33a.08.08 0 0 1-.03.06L9.74 19.95a4.5 4.5 0 0 1-6.14-1.65zM2.34 7.9a4.5 4.5 0 0 1 2.37-1.98v5.69a.77.77 0 0 0 .39.68l5.81 3.35-2.02 1.17a.08.08 0 0 1-.07 0l-4.83-2.79A4.5 4.5 0 0 1 2.34 7.9zm16.1 3.86l-5.84-3.38 2.02-1.16a.08.08 0 0 1 .07 0l4.83 2.79a4.5 4.5 0 0 1-.68 8.1v-5.67a.8.8 0 0 0-.4-.68zm2.01-3.03l-.14-.08-4.77-2.78a.78.78 0 0 0-.79 0L9.41 9.23V6.9a.07.07 0 0 1 .03-.06l4.83-2.79a4.5 4.5 0 0 1 6.18 2.68zm-8.45 4.55l-2.45-1.41 2.45-1.42 2.45 1.42z" />
        </svg>
      );

    case "anthropic":
      return <SiAnthropic color="#D97757" className={className} />;

    case "gemini":
      return <SiGooglegemini color="#818CF8" className={className} />;

    case "google":
      return <SiGoogle color="#4285F4" className={className} />;

    case "groq":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="#F55036">
          <path d="M12 3a9 9 0 0 0-9 9c0 4.97 4.03 9 9 9a8.98 8.98 0 0 0 8.05-5H17.5a6.5 6.5 0 1 1 0-8h2.55A8.98 8.98 0 0 0 12 3zm1 7h5v2h-5z" />
        </svg>
      );

    case "mistral":
      return <SiMistralai color="#FA520F" className={className} />;

    case "meta":
      return <SiMeta color="#0467DF" className={className} />;

    case "ollama":
      return <SiOllama className={className} color="currentColor" />;

    case "deepseek":
      return <SiDeepseek color="#4D6BFE" className={className} />;

    case "openrouter":
      return <SiOpenrouter color="#6366F1" className={className} />;

    case "together":
      return (
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          className={className}
          fill="none"
          stroke="#38BDF8"
          strokeWidth="1.7"
          strokeLinecap="round"
        >
          <ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(-24 12 12)" />
          <ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(52 12 12)" />
          <circle cx="12" cy="12" r="2.1" fill="#38BDF8" stroke="none" />
          <circle cx="19.3" cy="8.4" r="1.5" fill="#38BDF8" stroke="none" />
          <circle cx="5.2" cy="15.9" r="1.3" fill="#38BDF8" stroke="none" />
        </svg>
      );

    case "lmstudio":
      return <SiLmstudio color="#A78BFA" className={className} />;

    case "custom":
      return (
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          className={className}
          fill="none"
          stroke="#A8A29E"
          strokeWidth="1.7"
          strokeLinecap="round"
        >
          <circle cx="12" cy="12" r="8.5" />
          <path d="M3.5 12h17" />
          <path d="M12 3.5c2.3 2.3 3.4 5.1 3.4 8.5s-1.1 6.2-3.4 8.5c-2.3-2.3-3.4-5.1-3.4-8.5S9.7 5.8 12 3.5Z" />
        </svg>
      );
  }
}

export const ProviderMark: React.FC<ProviderMarkProps> = ({
  letter,
  providerId,
  modelId,
  size = "md",
  className = "",
}) => {
  const iconKey = resolveProviderIconKey(providerId, modelId);
  const fallbackLetter = (
    letter ||
    (modelId && modelId.split("/").pop()?.[0]) ||
    (providerId && providerId[0]) ||
    "?"
  ).toUpperCase();

  // Uniform badge slot: 28x28 flex-centered, inner SVG 18px (sm) / 20px (md).
  const innerSizeClass = size === "sm" ? "w-[18px] h-[18px]" : "w-5 h-5";

  if (iconKey) {
    return (
      <span
        aria-hidden="true"
        className={`inline-flex w-7 h-7 items-center justify-center shrink-0 select-none ${className}`}
        style={iconKey === "ollama" ? { color: "var(--text)" } : undefined}
      >
        <FullColorProviderIcon name={iconKey} className={innerSizeClass} />
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`inline-flex w-7 h-7 shrink-0 rounded-full bg-[var(--surface-2)] border border-[var(--border)] items-center justify-center font-semibold text-[12px] text-[var(--text)] select-none ${className}`}
    >
      {fallbackLetter}
    </span>
  );
};

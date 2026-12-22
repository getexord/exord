import React from "react";
import {
  SiAnthropic,
  SiGoogle,
  SiMeta,
  SiOllama,
  SiDeepseek,
  SiLmstudio,
} from "@icons-pack/react-simple-icons";
import {
  GeminiLogo,
  GroqLogo,
  MistralLogo,
  OpenAiLogo,
  OpenRouterLogo,
  TogetherLogo,
} from "./providerLogos";
import { MODEL_LOGOS, type LogoPath, type ModelLogoKey } from "./modelLogos";

export interface ProviderMarkProps {
  letter?: string;
  providerId?: string;
  modelId?: string;
  /** `xs` sits inline next to a model name. */
  size?: "xs" | "sm" | "md";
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
  | "custom"
  | ModelLogoKey;

/** Who made the model, from the vendor part of ids like `qwen/qwen3-32b`. */
const VENDOR_ICONS: Record<string, RecognizedProviderKey> = {
  "01-ai": "yi",
  alibaba: "qwen",
  allenai: "ai2",
  amazon: "nova",
  anthropic: "anthropic",
  "arcee-ai": "arcee",
  baidu: "baidu",
  bytedance: "bytedance",
  "bytedance-seed": "bytedance",
  cohere: "cohere",
  coherelabs: "cohere",
  deepseek: "deepseek",
  "deepseek-ai": "deepseek",
  google: "gemini",
  groq: "groq",
  "ibm-granite": "ibm",
  inception: "inception",
  liquid: "liquid",
  liquidai: "liquid",
  lmstudio: "lmstudio",
  meta: "meta",
  "meta-llama": "meta",
  microsoft: "microsoft",
  minimax: "minimax",
  minimaxai: "minimax",
  mistral: "mistral",
  mistralai: "mistral",
  moonshotai: "kimi",
  nvidia: "nvidia",
  ollama: "ollama",
  openai: "openai",
  openrouter: "openrouter",
  perplexity: "perplexity",
  qwen: "qwen",
  stepfun: "stepfun",
  "stepfun-ai": "stepfun",
  tencent: "tencent",
  together: "together",
  "x-ai": "grok",
  xai: "grok",
  "z-ai": "zai",
  "zai-org": "zai",
};

/**
 * Model families by name, for ids without a known vendor. The first match
 * wins: distilled and tuned models (`deepseek-r1-distill-llama`,
 * `llama-nemotron`) come before the base model they also mention.
 */
const FAMILY_ICONS: Array<[RegExp, RecognizedProviderKey]> = [
  [/deepseek/, "deepseek"],
  [/nemotron/, "nvidia"],
  [/qwen|\bqwq|\bqvq/, "qwen"],
  [/kimi|moonshot/, "kimi"],
  [/\b(chat)?glm/, "zai"],
  [/grok/, "grok"],
  [/gemini|gemma/, "gemini"],
  [/claude/, "anthropic"],
  [/gpt-|chatgpt|whisper|dall-e|(^|\/)o\d(-|:|$)/, "openai"],
  [/mistral|mixtral|ministral|codestral|devstral|magistral|pixtral|voxtral/, "mistral"],
  [/llama/, "meta"],
  [/\bphi-?\d/, "microsoft"],
  [/(^|\/)(command|c4ai|aya)\b/, "cohere"],
  [/(^|\/)sonar\b/, "perplexity"],
  [/minimax/, "minimax"],
  [/(^|\/)nova-/, "nova"],
  [/ernie/, "baidu"],
  [/doubao|(^|\/)seed-/, "bytedance"],
  [/hunyuan/, "tencent"],
  [/(^|\/)step-?\d/, "stepfun"],
  [/(^|\/)yi-/, "yi"],
  [/(^|\/)lfm/, "liquid"],
  [/(^|\/)mercury/, "inception"],
  [/arcee/, "arcee"],
  [/olmo/, "ai2"],
  [/granite/, "ibm"],
  [/(^|\/)compound/, "groq"],
];

const PROVIDER_ICONS = new Set<string>([
  "openai",
  "anthropic",
  "gemini",
  "google",
  "groq",
  "mistral",
  "meta",
  "ollama",
  "deepseek",
  "openrouter",
  "together",
  "lmstudio",
  "custom",
]);

/** APIs that serve their own models only, so their logo fits any model id. */
const FIRST_PARTY = new Set(["openai", "anthropic", "gemini", "mistral", "deepseek"]);

/**
 * With a model id this is the logo of the model, whoever serves it. An unknown
 * model on a host such as Groq or OpenRouter gives null (a neutral letter)
 * instead of the logo of the host.
 */
export function resolveProviderIconKey(
  providerId?: string,
  modelId?: string
): RecognizedProviderKey | null {
  const model = (modelId || "").trim().toLowerCase();
  const provider = (providerId || "").toLowerCase();

  if (model) {
    const vendor = model.includes("/") ? model.split("/")[0] : "";
    if (Object.prototype.hasOwnProperty.call(VENDOR_ICONS, vendor)) return VENDOR_ICONS[vendor];
    const family = FAMILY_ICONS.find(([pattern]) => pattern.test(model));
    if (family) return family[1];
    if (!FIRST_PARTY.has(provider)) return null;
  }

  return PROVIDER_ICONS.has(provider)
    ? (provider as RecognizedProviderKey)
    : null;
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
      return <OpenAiLogo className={className} />;

    case "anthropic":
      return <SiAnthropic color="#D97757" className={className} />;

    case "gemini":
      return <GeminiLogo className={className} />;

    case "google":
      return <SiGoogle color="#4285F4" className={className} />;

    case "groq":
      return <GroqLogo className={className} />;

    case "mistral":
      return <MistralLogo className={className} />;

    case "meta":
      return <SiMeta color="#0467DF" className={className} />;

    case "ollama":
      return <SiOllama className={className} color="currentColor" />;

    case "deepseek":
      return <SiDeepseek color="#4D6BFE" className={className} />;

    case "openrouter":
      return <OpenRouterLogo className={className} />;

    case "together":
      return <TogetherLogo className={className} />;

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

    default: {
      const paths: LogoPath[] = MODEL_LOGOS[name];
      return (
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          className={className}
          fill="currentColor"
        >
          {paths.map(({ d, fill }) => (
            <path key={d} d={d} fill={fill} />
          ))}
        </svg>
      );
    }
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
    (modelId && modelId.trim().split("/").pop()?.[0]) ||
    letter ||
    (providerId && providerId[0]) ||
    "?"
  ).toUpperCase();

  // Badge slot: 28x28 with an 18px (sm) / 20px (md) logo, or 16x16 with 14px (xs).
  const slotClass = size === "xs" ? "w-4 h-4" : "w-7 h-7";
  const innerSizeClass =
    size === "xs" ? "w-3.5 h-3.5" : size === "sm" ? "w-[18px] h-[18px]" : "w-5 h-5";

  if (iconKey) {
    return (
      <span
        aria-hidden="true"
        className={`inline-flex ${slotClass} items-center justify-center shrink-0 select-none text-[var(--text)] ${className}`}
      >
        <FullColorProviderIcon name={iconKey} className={innerSizeClass} />
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`inline-flex ${slotClass} shrink-0 rounded-full bg-[var(--surface-2)] border border-[var(--border)] items-center justify-center font-sans font-semibold ${size === "xs" ? "text-[9px]" : "text-[12px]"} text-[var(--text)] select-none ${className}`}
    >
      {fallbackLetter}
    </span>
  );
};

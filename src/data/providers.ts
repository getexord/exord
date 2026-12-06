import { BackendProviderId } from "../types/settings";

export interface ProviderDef {
  id: string;
  backendProvider: BackendProviderId;
  baseUrl: string;
  requiresKey: boolean;
  disabled?: boolean;
  keyUrl?: string;
}

export const PROVIDERS: ProviderDef[] = [
  {
    id: "openrouter",
    backendProvider: "openrouter",
    baseUrl: "https://openrouter.ai/api/v1",
    requiresKey: true,
    keyUrl: "https://openrouter.ai/keys",
  },
  {
    id: "openai",
    backendProvider: "openai",
    baseUrl: "https://api.openai.com/v1",
    requiresKey: true,
    keyUrl: "https://platform.openai.com/api-keys",
  },
  {
    id: "gemini",
    backendProvider: "gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    requiresKey: true,
    keyUrl: "https://aistudio.google.com/app/apikey",
  },
  {
    id: "groq",
    backendProvider: "groq",
    baseUrl: "https://api.groq.com/openai/v1",
    requiresKey: true,
    keyUrl: "https://console.groq.com/keys",
  },
  {
    id: "mistral",
    backendProvider: "mistral",
    baseUrl: "https://api.mistral.ai/v1",
    requiresKey: true,
    keyUrl: "https://console.mistral.ai/api-keys/",
  },
  {
    id: "deepseek",
    backendProvider: "deepseek",
    baseUrl: "https://api.deepseek.com/v1",
    requiresKey: true,
    keyUrl: "https://platform.deepseek.com/api_keys",
  },
  {
    id: "together",
    backendProvider: "together",
    baseUrl: "https://api.together.xyz/v1",
    requiresKey: true,
    keyUrl: "https://api.together.ai/settings/api-keys",
  },
  {
    id: "ollama",
    backendProvider: "ollama",
    baseUrl: "http://localhost:11434/v1",
    requiresKey: false,
  },
  {
    id: "lmstudio",
    backendProvider: "lmstudio",
    baseUrl: "http://localhost:1234/v1",
    requiresKey: false,
  },
  {
    id: "custom",
    backendProvider: "custom",
    baseUrl: "",
    requiresKey: true,
  },
  {
    id: "anthropic",
    backendProvider: "custom",
    baseUrl: "",
    requiresKey: false,
    disabled: true,
  },
];

export function getProvider(id: string): ProviderDef | undefined {
  return PROVIDERS.find((p) => p.id === id);
}

export function inferProviderId(provider: string, customUrl: string): string {
  if (provider && provider !== "custom") {
    const direct = PROVIDERS.find((p) => !p.disabled && p.id === provider);
    if (direct) return direct.id;
  }
  const match = PROVIDERS.find(
    (p) => p.id !== "openrouter" && p.id !== "custom" && p.baseUrl && p.baseUrl === customUrl
  );
  if (match) return match.id;
  return "custom";
}

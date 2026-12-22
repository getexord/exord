# Provider endpoints and models API documentation

Lists each supported provider, its base URL, and the official API documentation URL for its `GET /models` endpoint.
Unverified providers or providers without a documented models endpoint are marked unverified.

| Provider | Base URL | Models endpoint URL | Official API docs for models endpoint | Status | Notes |
|---|---|---|---|---|---|
| OpenRouter | `https://openrouter.ai/api/v1` | `https://openrouter.ai/api/v1/models` | https://openrouter.ai/docs/api-reference/overview | Verified | Aggregator with 100+ models. Returns `{"data": [{"id": "..."}]}`. |
| OpenAI | `https://api.openai.com/v1` | `https://api.openai.com/v1/models` | https://platform.openai.com/docs/api-reference/models/list | Verified | Official OpenAI models endpoint. Requires API key. |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta/openai` | `https://generativelanguage.googleapis.com/v1beta/openai/models` | https://ai.google.dev/gemini-api/docs/openai | Verified | OpenAI-compatible endpoint for Gemini. Requires API key. |
| Groq | `https://api.groq.com/openai/v1` | `https://api.groq.com/openai/v1/models` | https://console.groq.com/docs/models | Verified | Groq fast inference API. Requires API key. |
| Mistral | `https://api.mistral.ai/v1` | `https://api.mistral.ai/v1/models` | https://docs.mistral.ai/api/ | Verified | Mistral AI API models listing. Requires API key. |
| DeepSeek | `https://api.deepseek.com/v1` | `https://api.deepseek.com/v1/models` | https://api-docs.deepseek.com/api/list-models | Verified | DeepSeek chat and reasoner models list. Requires API key. |
| Together | `https://api.together.xyz/v1` | `https://api.together.xyz/v1/models` | https://docs.together.ai/reference/models-1 | Verified | Together AI models endpoint. Requires API key. |
| Ollama | `http://localhost:11434/v1` | `http://localhost:11434/v1/models` | https://ollama.com/blog/openai-compatibility | Verified | Local server. No key required. |
| LM Studio | `http://localhost:1234/v1` | `http://localhost:1234/v1/models` | https://lmstudio.ai/docs/api/openai-api | Verified | Local server. No key required. |
| Custom URL | User-defined | `{base}/models` | . | User-configured | Custom OpenAI-compatible endpoint. Requires key if configured. |
| Anthropic | `https://api.anthropic.com/v1` | `https://api.anthropic.com/v1/models` | https://platform.claude.com/docs/en/api/openai-sdk | Documented, not tested with a live key | Chat goes through the OpenAI-compatible `/chat/completions` (`Authorization: Bearer`), `/models` needs `x-api-key` and `anthropic-version`. No `temperature` is sent (HTTP 400 on current models). Anthropic describes the compatibility layer as meant for testing; the native Messages API is the fallback if it goes away. Keys that are not bound to a workspace may need the `anthropic-workspace-id` header, which Exord does not send. |

## Provider Logos and Trademark Permissions

Check of `assets/providers/`: no third-party raster logo files are bundled in the repository.
`src/components/ui/ProviderMark.tsx` shows each provider with its own logo in color, drawn as inline SVG and used only to identify that provider in lists. The shapes come from `@icons-pack/react-simple-icons` and, where that set is missing or outdated, from LobeHub Icons 1.107.0 (MIT, path data copied to `src/components/ui/providerLogos.tsx`, no new dependency). Model names carry the logo of whoever made the model, not of the API that serves it (a Qwen model on Groq shows the Qwen logo); the mapping is in `ProviderMark.tsx`, the extra logos in `src/components/ui/modelLogos.ts` (same LobeHub source), and an unknown model on a multi-vendor API gets a neutral letter. An icon license does not grant trademark rights: the permission column below still applies, and using the logos is a decision of the project owner (19.12.2026).

| Provider | Official Brand Guidelines URL | Official Logo Usage Permitted? | Used Representation | Reason / Policy Reference |
|---|---|---|---|---|
| OpenRouter | https://openrouter.ai | Not documented | Logo (LobeHub Icons) | No explicit third-party open software redistribution license. |
| OpenAI | https://openai.com/brand | No (explicitly requires prior written permission) | Logo (LobeHub Icons), text color | OpenAI brand policy forbids third-party apps from embedding logos without contract. |
| Google Gemini | https://about.google/brand-resource-center/ | No (requires explicit written consent) | Logo (LobeHub Icons) | Google brand terms require explicit partnership agreement to redistribute logos. |
| Groq | https://groq.com | Not documented | Logo (LobeHub Icons) | Permission not documented. |
| Mistral | https://mistral.ai | Not documented | Logo (LobeHub Icons) | Permission not documented. |
| DeepSeek | https://deepseek.com | Not documented | Logo (Simple Icons) | Permission not documented. |
| Together | https://www.together.ai | Not documented | Logo (LobeHub Icons) | Permission not documented. |
| Ollama | https://ollama.com | Not documented | Logo (Simple Icons), text color | Permission not documented. |
| LM Studio | https://lmstudio.ai | Not documented | Logo (Simple Icons) | Permission not documented. |
| Anthropic | https://www.anthropic.com | Prohibited | Logo (Simple Icons), next to Anthropic models and, since `v0.1.4`, the provider | Exord design rules forbid any shapes resembling Anthropic/Claude logos. |
| Custom URL | N/A | N/A | Neutral globe | Custom user-provided endpoint. |

**Conclusion**: No official brand files are bundled. The logos are redrawn shapes from open icon sets; OpenAI, Google and Anthropic ask for prior permission, so replace them with neutral marks (`ProviderMark` without a matching key) if an owner objects.

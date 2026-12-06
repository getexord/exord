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
| Anthropic | (not OpenAI-compatible) | . | . | Unverified / Unsupported | Anthropic lacks an OpenAI-compatible `/models` endpoint. Disabled. |

## Provider Logos and Trademark Permissions

Check of `assets/providers/`: no third-party raster logo files are bundled in the repository.
Per Exord design rules and trademark policy, `src/components/ui/ProviderMark.tsx` uses monochrome `currentColor` icons from `@icons-pack/react-simple-icons` where available and neutral SVG/letter marks (`--surface-2` and `--text`) otherwise, without bundling proprietary corporate brand assets.

| Provider | Official Brand Guidelines URL | Official Logo Usage Permitted? | Used Representation | Reason / Policy Reference |
|---|---|---|---|---|
| OpenRouter | https://openrouter.ai | Not documented | Neutral letter mark ("O") | No explicit third-party open software redistribution license. Neutral letter mark used. |
| OpenAI | https://openai.com/brand | No (explicitly requires prior written permission) | Neutral letter mark ("O") | OpenAI brand policy forbids third-party apps from embedding logos without contract. |
| Google Gemini | https://about.google/brand-resource-center/ | No (requires explicit written consent) | Neutral letter mark ("G") | Google brand terms require explicit partnership agreement to redistribute logos. |
| Groq | https://groq.com | Not documented | Neutral letter mark ("G") | Permission not documented. Neutral letter mark used. |
| Mistral | https://mistral.ai | Not documented | Neutral letter mark ("M") | Permission not documented. Neutral letter mark used. |
| DeepSeek | https://deepseek.com | Not documented | Neutral letter mark ("D") | Permission not documented. Neutral letter mark used. |
| Together | https://www.together.ai | Not documented | Neutral letter mark ("T") | Permission not documented. Neutral letter mark used. |
| Ollama | https://ollama.com | Not documented | Neutral letter mark ("O") | Permission not documented. Neutral letter mark used. |
| LM Studio | https://lmstudio.ai | Not documented | Neutral letter mark ("L") | Permission not documented. Neutral letter mark used. |
| Anthropic | https://www.anthropic.com | Prohibited | Neutral letter mark ("A") | Exord design rules forbid any shapes resembling Anthropic/Claude logos. |
| Custom URL | N/A | N/A | Neutral letter mark ("C") | Custom user-provided endpoint. |

**Conclusion**: Proprietary third-party logo files are not bundled in the repository. Exord uses monochrome `currentColor` icons (`@icons-pack/react-simple-icons`) and neutral letter/SVG marks in compliance with design rules and trademark policy.

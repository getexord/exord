# Stage 0 scope (prototype), from plan v1.10 section 14

> Historical prototype scope document. The items listed below have since been implemented in `v0.1.0` (`Beta 0.1`: global shortcut `Ctrl + Shift + Space`, floating popup, project scanning, Start Prompt generation, and signed GitHub Releases auto-updates), while license checks and cloud sync remain unimplemented.

## In scope now
1. Tauri 2 + React + TypeScript project in the repo root, layout from AGENTS.md.
2. Design tokens wired in, both themes, no hardcoded colors.
3. i18n with en and pl, no hardcoded UI strings.
4. Settings: provider (OpenRouter or custom OpenAI-compatible URL), model id, theme, language.
5. API key stored only in the OS credential store (keyring). Never in files or logs.
6. Provider client for OpenAI-compatible chat completions: timeouts, retry on 429, one fallback model, JSON parsing with one retry, typed errors. Tested against a mock server only.

## Not yet (wait for the Stage 0.5 verdict or a later stage)
- Global hotkey, popup window, clipboard read and paste simulation.
- Project scanning and Start Prompt generation.
- Anything that sends repository content to a provider.
- Auto-update, signing, license checks, sync.

## Rules that apply to every task
See AGENTS.md "Stop and ask a human before changing" list. Each task ends with build, test and a short summary of what changed.

# Decisions and open points (one page)

Source: plan v1.10, sections 16 and 23. Update this file before changing the plan or the code.

## Decided
- Name: Exord. Domain: getexord.xyz (bought). Trademark policy: TRADEMARK.md (draft).
- License: AGPL-3.0 for code. Name, logo and mascot are excluded (TRADEMARK.md).
- Model: BYOK. Code and prompts go straight from the user's machine to the provider they chose. No telemetry.
- Stack: Tauri 2, Rust backend, React + TypeScript + Tailwind + shadcn/ui, i18next (en first, then pl).
- Target: Windows 11 first. Linux Wayland in `v0.1.2`, macOS later.
- Clipboard in MVP: text only, restore previous content, exclude from history/cloud where the OS allows.
- Mascot name is a placeholder. Use the i18n key `mascot.name`, never the literal name.
- Shortcut placeholder: Ctrl+Shift+Space (Alt+Space is reserved by Windows for the window system menu).
- 08.11.2026: Mascot named Dozy (replacing earlier working name due to smart-home industry trademark collision). Known conflict: Dozy (a children's sleep app on Product Hunt). Open: trademark and app store check for Dozy.
- 08.11.2026: Popup mascot exception: 56 px with corner overlap (placed at top-left corner, shifted -22 px / ~40% outside the card, z-index above border, pointer-events none). The 24-32 px header rule no longer applies to the popup.
- 08.11.2026: App icon source is assets/brand/app-icon.svg (mascot only, no sparkle, no tile on a transparent background). assets/brand/dozy-logo.svg remains the source for the in-app mascot, dated 08.11.2026.
- 11.11.2026: Provider and model marks: inline monochrome SVGs for recognized providers and model families (OpenAI, Anthropic, Gemini, Groq, Mistral, Meta/Llama, Ollama, DeepSeek, OpenRouter) styled with currentColor; neutral letter badges retained as dynamic fallback for unknown third-party models.
- 06.12.2026 (`v0.1.0` / Beta 0.1): Initial public release targets Windows 11 (x64) with NSIS installer branding, `Glass surfaces` (`glass_surfaces`) disabled by default (`false`), Beta 0.1 local limits (3 projects, 3 providers, 3 keys per provider, zero paid tiers), GitHub Releases signed auto-updater (`tauri-plugin-updater`), and single public contact address `contact.exord@tuta.io`.
- 11.12.2026 (`v0.1.1`): Removed all Beta 0.1 limits (projects, provider profiles, API keys per provider); `get_license_tier` stays for future tiers. Added `keep_placeholders_on_paste` (default `false`, `#[serde(default)]` so `v0.1.0` `settings.json` still loads), `masked_candidates` in `SharpenResponse` (filled only when something was masked, via `rehydrate_response`), a `Privacy` settings tab and a per-prompt `Keep placeholders` checkbox in the popup. `Test Connection` is available for keyless/local providers and keeps its result until a field changes, with EN/PL messages for 401, 402, 403, 429, timeout and network errors. Popup error state explains the failure and offers `Paste original` (existing `apply_sharpened_text`). No visual/theme changes.
- 12.12.2026 (`v0.1.1`, audit fixes): The API key index is split into chunks below 1000 UTF-16 units (chunk 0 keeps the legacy `key_index_v1` entry) because Windows Credential Manager rejects blobs above 1280 UTF-16 units, which capped the unlimited keys at about 9. `add_key` validates the index before writing, rolls the secret back when the index write fails and refuses to overwrite an unreadable index. Failover tries at most 4 providers (`MAX_FAILOVER_TARGETS`) within 3x the request timeout in total. The model list request waits 800 ms after the last keystroke before using an API key typed in the provider form. Open: failover from a local provider to cloud profiles is unchanged.
- 18.12.2026 (`v0.1.2`, Stage 1: platform abstraction): `v0.1.2` adds Linux with the least risk to Windows 11. Wayland is the main target; the default safe mode is clipboard plus the `popup.copied_manual_paste` toast, with no `RemoteDesktop` portal and no `libei`. X11 is best-effort with no dedicated work. Platform code moves behind a `Platform` trait (`src-tauri/src/platform/`: `windows.rs` is the existing Win32 code moved 1:1 with the delays 15/70/40/150 ms unchanged, `stub.rs` returns explicit results: `CaptureMethod::None`, `PasteOutcome::ManualPasteRequired`, instead of silent `Ok(())`). `target_hwnd: Option<isize>` becomes `Option<Target>` and the `get_capabilities` command tells the frontend what the platform can do. Approved exceptions to the "Stop and ask" list (clipboard/input, keyring via Secret Service without a file fallback, Linux paths in the redactor, NVIDIA/WebKitGTK workaround in `main.rs`, `ubuntu-22.04` with `max-parallel: 1`) are listed in AGENTS.md. In `v0.1.2`: 1.1 (project auto-select plus last used project), 1.2 (dry-run preview "what will be sent"), 1.3 (Linux paths in the redactor), 1.5 (popup shortcuts: paste original, `Ctrl+R` on error). Deferred to `v0.1.3`: 1.4, 1.6, `RemoteDesktop` / `libei`, active-window adapters for Hyprland, Sway and KDE.

## Gates
- Stage 0.5 verdict (does context beat no-context?) decides whether the rewrite-with-context feature is built. Scaffold, settings, keys and the provider client do not depend on it.

## Open
- Model for the coding agent: Gemini 3.8 Flash (high thinking) in Antigravity for now.
- Development machine (Linux) vs Windows test machine: where do we test the clipboard and hotkey code?
- Cost ceiling for paid API use during development.
- Legal: terms of use draft (docs/legal) needs review by a lawyer before selling.


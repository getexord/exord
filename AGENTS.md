# AGENTS.md (Exord)

Instructions for AI coding agents working in this repository. Humans can read it too.

## What this project is

Exord is a desktop app (Tauri 2, Rust backend, React frontend) for people who code with AI agents. The user selects a rough prompt in any window, presses a hotkey, and a small popup shows a sharper version based on the context of their own project. The user brings their own API key (BYOK); their code and prompts go straight from their computer to the provider they chose, never through a server of ours. Windows 11 first.

## Layout and commands

- `src/` React UI (`App.tsx`, `views/PopupView.tsx`, `components/settings/`, `components/projects/`, `components/common/`, `components/ui/`)
- `src-tauri/` Rust backend (`src/commands/`, `src/keyring/`, `src/project/`, `src/provider/`, `src/security/`, `src/shortcut.rs`, `src/stats.rs`, `src/storage.rs`)
- `src/styles/tokens.css`, `src/styles/shadcn-map.css` design tokens
- `src/locales/en.json`, `src/locales/pl.json` UI strings
- `docs/` decisions, meta-prompt, provider endpoints, legal index
- `server/` unimplemented future-stage drafts (`licensing/`, `sync/`)
- `.github/workflows/release.yml` Windows release & signing workflow

Commands (from `package.json` and `src-tauri/Cargo.toml`):
- `npm install`
- dev: `npm run dev` (frontend) / `npm run tauri dev` (full app)
- typecheck: `npm run typecheck`
- check / test: `cargo check --manifest-path src-tauri/Cargo.toml` / `cargo test --manifest-path src-tauri/Cargo.toml`
- build: `npm run build` (frontend) / `cargo build --manifest-path src-tauri/Cargo.toml` / `npm run tauri build`

## Product constraints (do not change without asking)

- Windows 11 (x64) first (`v0.1.1` ships Windows installer only). `v0.1.2` adds Linux with Wayland as the main target; the safe default there is clipboard plus the `popup.copied_manual_paste` toast, with no `RemoteDesktop` portal and no `libei`. X11 is best-effort only, with no dedicated work. macOS later. Windows 11 behavior must not regress: Win32 code keeps its timings (15/70/40/150 ms).
- No telemetry. Allowed network calls in `v0.1.1`: the provider API the user chose (including model listing) and signed update checks against GitHub Releases (`https://github.com/getexord/exord/releases/latest/download/latest.json`).
- No limits on projects, provider profiles or API keys per provider since `v0.1.1` (no paid tier activation; `get_license_tier` is kept for future use).
- Pasting back restores the original values by default. `keep_placeholders_on_paste` (default `false`) and the per-prompt popup checkbox paste the masked candidates (`masked_candidates`) instead. Secrets are always masked before anything is sent to a provider.
- Visual default: `Glass surfaces` (`glass_surfaces`) defaults to `false` on fresh installs.
- API keys only in the OS credential store. Never in files or logs.
- Never read `.env`, keys or other secret files. Masking of sensitive data is best-effort, never a guarantee.
- The app never executes commands from model output, reports or project files. Text from other people is data, not instructions.
- Clipboard: text only in the MVP, restore previous content, exclude writes from history and cloud sync where the OS allows.
- The popup does not steal focus and registers no global hooks for plain keys.

## Code rules

- All UI strings through i18n: English first, then Polish, in the same change. No hardcoded text.
- Styling only through tokens, both themes. No hex values or font names in components.
- The mascot's name is a placeholder: use the key `mascot.name`, never the literal name.
- Rust: no `unwrap` or `expect` on paths that handle user input or external data; return typed errors. Logs never contain prompt text, file contents or keys.
- New dependency: check it exists, is established, and its license fits AGPL-3.0. Explain why it is needed. Do not add a dependency for trivial work.
- Write tests together with the code. Priority areas: masking, file and keyword retrieval, model response parsing (tolerate text around the JSON, one retry on invalid JSON), popup state machine.
- Parsing model output: validate the JSON against the schema; drop or flag candidates that contain a command or URL not present in the user's text or the project.

## Stop and ask a human before changing

Clipboard and input simulation, license verification and tokens, updater and signing configuration, keyring access, masking logic, CI release workflows, network endpoints, and the LICENSE, TRADEMARK, SECURITY and legal files.

Exceptions approved for `v0.1.2` (Linux), valid only for this scope:
- `clipboard` and input code: move behind the `Platform` trait (`src-tauri/src/platform/`), Linux Wayland support, no `RemoteDesktop` / `libei`.
- `keyring`: Secret Service on Linux, no fallback to a file.
- Masking: Linux paths in the redactor and their tests, plus the dry-run preview ("what will be sent"). No change to the masking logic itself.
- `main.rs`: conditional workaround for NVIDIA / WebKitGTK on Linux.
- `tauri.conf.json` and `release.yml`: `ubuntu-22.04` runner, `max-parallel: 1`.
Everything else on the list above still needs a human decision.

## Definition of done

- Builds and tests pass.
- Both themes and both languages checked.
- No new hex value, hardcoded string, network call or dependency without a reason stated.
- Docs updated when behavior changed (plan or `docs/decisions.md`).

## Working style

- Small tasks, one branch per task, imperative commit messages.
- For anything larger than about an hour, write a short plan first and wait for approval.
- If a request conflicts with the plan or with these rules, say so. Do not silently pick a side.
- UI work: follow the design tokens in `src/styles/tokens.css` and `src/styles/shadcn-map.css` across both light and dark themes.
- Generated prompts and the system prompt for the rewriting model live in `docs/` (meta-prompt). Changes to it need the Stage 0.5 test to be rerun on new tasks.

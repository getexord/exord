<img width="700" height="393" alt="exord-gh" src="https://github.com/user-attachments/assets/347b235f-8846-4e74-9dc1-58ff1cd5a0f0" />

# Exord

**Sharper prompts with local project context.**

Exord (`v0.1.0`) is a lightweight desktop overlay (Tauri 2, Rust, React) for developers working with AI coding agents such as Claude Code, Cursor, Cline, OpenCode, and Windsurf. Select a rough prompt in any window, press `Ctrl + Shift + Space`, review a grounded rewrite alongside your repository's real files and conventions, and apply it in place.

- **Download (Windows 11 x64):** [Latest Release (`.exe` / `.msi`)](https://github.com/getexord/exord/releases/latest)
- **Website:** [https://getexord.xyz](https://getexord.xyz)
- **Repository:** [https://github.com/getexord/exord](https://github.com/getexord/exord)
- **Community & Feedback:** [Discord](https://discord.gg/b6THKXQUWz)

## Key Features (`v0.1.0`)

- **Anywhere Hotkey & Floating Popup:** Select text in your editor, terminal, or browser, press `Ctrl + Shift + Space` (customizable), inspect the diff, and paste back or copy safely.
- **Local Project Context:** Index local repositories on-device to generate structured Start Prompts (preserving protected custom rules and domain glossaries) and retrieve relevant `@file` snippets automatically instead of letting agents sweep entire directory trees.
- **Bring Your Own Key (BYOK) & Local Models:** Configure provider profiles for OpenRouter, OpenAI, Google Gemini, Groq, Mistral, DeepSeek, Together, custom OpenAI-compatible endpoints, or local servers (Ollama, LM Studio) with no API key required.
- **Privacy & Ephemeral Redaction:** Zero telemetry and zero calls to Exord servers. API keys live exclusively in your OS credential store (Windows Credential Manager). `.env*`, `*.pem`, and `*.key` files are hard-excluded from scanning, while credentials, tokens, payment card numbers (Luhn check), high-entropy secrets, emails, IPs, and user home paths are masked locally (best-effort) before outbound calls and rehydrated afterward.
- **Bilingual, Theme-Aware & Glass Surfaces:** Full English and Polish interface with warm cream light and warm brown dark themes, plus an optional **Glass surfaces** visual mode (disabled by default on fresh installs).
- **Signed Auto-Updates:** Checks GitHub Releases (`github.com/getexord/exord`) for signed updates (`latest.json` + `minisign` signature).

## Platform Support

- **Windows 11 (x64):** Prebuilt signed `.exe` and `.msi` installers available in [Releases](https://github.com/getexord/exord/releases/latest).
- **Linux (Wayland) and macOS:** Planned for future releases (no prebuilt binaries in `v0.1.0`).

## Development

Prerequisites: Node.js 20+, Rust stable toolchain, and Tauri v2 prerequisites for Windows (WebView2).

```bash
# Install frontend dependencies
npm install

# Run full desktop app in development
npm run tauri dev

# Typecheck frontend
npm run typecheck

# Run Rust test suite
cargo test --manifest-path src-tauri/Cargo.toml

# Build frontend & Rust backend
npm run build
cargo build --manifest-path src-tauri/Cargo.toml

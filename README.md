<img width="700" height="393" alt="exord-gh" src="https://github.com/user-attachments/assets/347b235f-8846-4e74-9dc1-58ff1cd5a0f0" />
# Exord

**Sharper prompts with local project context.**

Exord (`v0.1.0`, Beta 0.1) is a lightweight desktop tool (Tauri 2, Rust, React) for developers who work with AI coding agents such as Claude Code, Cursor, Cline, OpenCode, and Windsurf. Select a rough prompt in any window, press `Ctrl + Shift + Space`, review a grounded rewrite alongside your repository's real files and conventions, and apply it in place.

- Website: [https://getexord.xyz](https://getexord.xyz)
- Repository: [https://github.com/getexord/exord](https://github.com/getexord/exord)

## Key Features (`v0.1.0` / Beta 0.1)

- **Anywhere Hotkey & Floating Popup:** Select text in your editor, terminal, or browser, press `Ctrl + Shift + Space` (customizable), inspect the diff, and paste back or copy safely.
- **Local Project Context:** Index up to **3 local repositories** in Beta 0.1 to generate structured Start Prompts (preserving protected custom rules and domain glossaries) and retrieve relevant code snippets automatically.
- **Bring Your Own Key (BYOK) & Local Models:** Configure up to **3 provider profiles** (and up to **3 API keys per provider**) for OpenRouter, OpenAI, Google Gemini, Groq, Mistral, DeepSeek, Together, custom OpenAI-compatible endpoints, or local servers (Ollama, LM Studio) with no API key required.
- **Privacy & Ephemeral Redaction:** Zero telemetry and zero calls to Exord servers. API keys live exclusively in your OS credential store. `.env` and key files are hard-excluded from scanning, while credentials, tokens, payment card numbers (Luhn check), high-entropy secrets, emails, IPs, and user home paths are masked locally before outbound calls and rehydrated afterward.
- **Bilingual, Theme-Aware & Glass Surfaces:** Full English and Polish interface with warm cream light and warm brown dark themes, plus an optional **Glass surfaces** visual mode (disabled by default on fresh installs).
- **Signed Auto-Updates:** Checks GitHub Releases (`github.com/getexord/exord`) for signed updates (`latest.json` + minisign signature).

## Platform Support

- **Windows 11 (x64):** The only platform with a prebuilt installer in `Beta 0.1` (`v0.1.0`).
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
```

## Documentation & Policies

- [Privacy Policy](PRIVACY.md) (`contact.exord@tuta.io`)
- [Security Policy](SECURITY.md) (`contact.exord@tuta.io`)
- [Contributing Guide](CONTRIBUTING.md)
- [Trademark Policy](TRADEMARK.md)

## License & Trademarks

The source code in this repository is licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0)** (see [`LICENSE`](LICENSE) for the full text).

**Trademark Notice:** The AGPL-3.0 license does **not** grant any rights to use the **Exord** name, wordmark, logo, domain (`getexord.xyz`), or the **Dozy** mascot character and artwork. All trademark and brand rights are reserved by **SiRec** (Exord Project) as detailed in [`TRADEMARK.md`](TRADEMARK.md).

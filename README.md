<img width="680" height="523" alt="exord-demo" src="https://github.com/user-attachments/assets/8d0c047b-5320-4f47-a2c1-5026a1ecf900" />

**Sharper prompts with local project context.**

Exord (`v0.1.4`, Beta 0.1) is a lightweight desktop tool (Tauri 2, Rust, React) for developers who work with AI coding agents such as Claude Code, Cursor, Cline, OpenCode, and Windsurf. Select a rough prompt in any window, press `Ctrl + Shift + Space`, review a grounded rewrite alongside your repository's real files and conventions, and apply it in place.

- Website: [https://getexord.xyz](https://getexord.xyz)
- Repository: [https://github.com/getexord/exord](https://github.com/getexord/exord)

## Key Features (`v0.1.4` / Beta 0.1)

- **Anywhere Hotkey & Floating Popup:** Select text in your editor, terminal, or browser, press `Ctrl + Shift + Space` (customizable), review and edit the result, and paste it back or copy it. Optionally Exord improves the text right after the shortcut and starts with the system.
- **Local Project Context:** Index any number of local repositories to generate structured Start Prompts (preserving protected custom rules and domain glossaries) and retrieve relevant code snippets automatically.
- **Bring Your Own Key (BYOK) & Local Models:** Configure as many provider profiles and API keys per provider as you need (no limits) for OpenRouter, OpenAI, Anthropic, Google Gemini, Groq, Mistral, DeepSeek, Together, custom OpenAI-compatible endpoints, or local servers (Ollama, LM Studio) with no API key required.
- **Privacy & Ephemeral Redaction:** Zero telemetry and zero calls to Exord servers. API keys live exclusively in your OS credential store. `.env` and key files are hard-excluded from scanning, while credentials, tokens, payment card numbers (Luhn check), high-entropy secrets, emails, IPs, and user home paths are masked locally before outbound calls and rehydrated afterward. The new **Privacy** tab adds `Keep placeholders when pasting back` (off by default): when on, the improved prompt is pasted with placeholders such as `[API_KEY_1]` instead of the original values; the popup also offers this per prompt whenever something was masked.
- **Bilingual, Theme-Aware & Glass Surfaces:** Full English and Polish interface with warm white light and near-black dark themes with gold accents, plus an optional **Glass surfaces** visual mode (disabled by default on fresh installs).
- **Signed Auto-Updates:** Checks GitHub Releases (`github.com/getexord/exord`) for signed updates (`latest.json` + minisign signature).

## Platform Support

- **Windows 11 (x64):** Prebuilt NSIS installer with signed auto-updates.
- **Linux (Wayland):** Main Linux target since `v0.1.2` (`.deb`, `.rpm` and AppImage). Exord reads the highlighted text (the `PRIMARY` selection) where the compositor allows it, and copies the improved prompt to the clipboard; you paste it with `Ctrl+V`. It never simulates key presses. The global shortcut goes through the desktop's shortcut portal when available. Otherwise bind a key to `exord --trigger` in your desktop's keyboard settings. API keys are stored in the Secret Service (gnome-keyring or KWallet); there is no file fallback. Auto-update works for the AppImage only; use your package manager for `.deb` and `.rpm`.
- **Linux (X11):** Best-effort, with no dedicated work. The same clipboard mode applies and the global shortcut is registered directly.
- **macOS:** Planned for a future release.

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

## Using Exord with OpenCode

1. Highlight a rough prompt inside your OpenCode terminal session and press `Ctrl + Shift + Space` (or open the popup directly).
2. Exord retrieves relevant snippets from your indexed local repository, hard-excludes `.env` and key files, and redacts credentials, tokens, and secrets locally before sending the rewrite request to your configured provider (BYOK or local Ollama / LM Studio).
3. Review the grounded prompt in the floating diff popup and apply it back in place. If **Keep placeholders when pasting back** is enabled (in **Privacy** settings or per prompt in the popup), placeholders like `[API_KEY_1]` remain intact when pasted into OpenCode.

## What Exord Does Not Protect Against

Exord secures the **prompt refinement and context-retrieval layer** before text is sent to your chosen LLM provider. It is **not** a runtime sandbox or tool-call hook for coding agents:

- Once an agent (such as Claude Code, Cursor, Cline, OpenCode, or Windsurf) runs with filesystem or shell permissions, it can still read `.env` or secret files directly using its own tools (`Read`, `grep`, `cat`, `Get-Content`, etc.).
- To prevent autonomous file reads by the agent itself, pair Exord with agent-level deny rules, `PreToolUse` hooks, or plugin-level redaction.

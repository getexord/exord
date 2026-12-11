# Privacy Policy

**Effective date:** November 16, 2026  
**Applies to:** Exord desktop application (`v0.1.1`)  
**Maintainer:** SiRec (Exord Project)  
**Privacy contact:** `contact.exord@tuta.io`

Exord is built around a strict local-first, Bring Your Own Key (BYOK) architecture. Your prompts, source code, and API keys are never sent to or stored on any Exord server.

## 1. Zero Telemetry

Exord contains **no telemetry, analytics, crash reporting, or tracking SDKs**. The application makes zero calls to Exord-operated servers in `Beta 0.1` (`v0.1.1`). The only automatic non-provider request is a signed update check against GitHub Releases (`https://github.com/getexord/exord/releases/latest/download/latest.json`) performed 3 seconds after the main window opens, which sends no user data, prompt text, or usage counters.

Usage statistics shown in the Settings window (such as prompt count, apply rate, average latency, and complexity distribution) are plain numeric counters stored solely on your own computer in your local app configuration directory (`stats.json`). Prompt text and file contents are never written to stats or logs.

## 2. Direct Provider Requests (BYOK & Local Models)

When you sharpen a prompt, test a connection, list models, or approve generating a project Start Prompt:

- Requests are sent **directly from your device** to the AI provider endpoint you configured (for example, OpenRouter, OpenAI, Google Gemini, Groq, Mistral, DeepSeek, Together, a custom URL, or a local server such as Ollama or LM Studio on `localhost`).
- If you use a cloud provider, that provider processes the transmitted payload under its own terms of service and privacy policy.
- If you use a local provider (`Ollama` or `LM Studio`), inference stays entirely on your machine.

## 3. Local Context, Hard Exclusions & Ephemeral Redaction

- **Local indexing & explicit consent:** Repository scanning and keyword-based code snippet retrieval run locally on your machine. Before sending scanned repository summaries to an external provider to create or refresh a Start Prompt, Exord shows a blocking preview of the included files and raw payload requiring your explicit consent.
- **Hard-excluded files:** Exord refuses to read `.env` files (`.env`, `.env.*`), private keys and certificates (`*.pem`, `*.key`, `*.p12`, `*.pfx`, `id_rsa*`, `id_ed25519*`), password databases (`*.kdbx`), `secret*` files, build/dependency folders, and binary assets.
- **Best-effort ephemeral masking:** Before sending a prompt sharpening request, Exord runs an in-memory redaction pass to replace detected API keys, bearer/JWT tokens, PEM blocks, payment card numbers (13–19 digits passing Luhn validation), standalone high-entropy secrets, non-example email addresses, non-loopback IPv4 addresses, and local OS user home paths with placeholders (such as `[API_KEY_1]`, `[CARD_1]`, `[SECRET_1]`), restoring them locally in memory when the response arrives. By default the improved prompt is pasted back with the original values; if you turn on `Keep placeholders when pasting back` in Settings -> Privacy (or tick `Keep placeholders` in the popup for a single prompt), the placeholder version is pasted instead, and the original values are not written into the target window. Both versions are held only in memory for the open popup and are never stored or logged. Masking is a defense-in-depth safeguard and cannot guarantee detection of every secret format.

## 4. API Keys & Local Storage

- **API keys:** Stored exclusively in your operating system's native credential store (Windows Credential Manager on Windows). API keys are never written to JSON settings files or logs.
- **Local configuration:** Preferences (`settings.json`), provider profiles (`providers.json`, containing only masked key previews), registered project metadata (`projects.json`), and numeric counters (`stats.json`) live locally in your OS user configuration directory and can be deleted at any time by removing the folder or uninstalling Exord.

## 5. Clipboard Handling

Exord accesses the system clipboard only when you trigger the capture shortcut, copy text, or apply a sharpened prompt. On Windows, Exord backs up and restores your previous text clipboard content and sets OS clipboard metadata flags (`CanIncludeInClipboardHistory = 0`, `CanUploadToCloudClipboard = 0`, `ExcludeClipboardContentFromMonitorProcessing = 0`) to exclude temporary clipboard writes from Windows Clipboard History and Cloud Clipboard sync where supported by the OS.

## 6. Contact

For privacy questions or requests regarding Exord, contact **SiRec (Exord Project)** at `contact.exord@tuta.io`.

# Security Policy

Exord simulates keyboard input, reads and writes the clipboard, stores API keys in the OS credential store, and communicates with user-configured AI provider endpoints. Security reports are welcome and taken seriously.

## Supported Versions

Only the latest released version receives security updates.

| Version | Supported |
| --- | --- |
| `0.1.x` | Yes |
| `< 0.1.0` | No |

## How to Report a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

1. **Preferred:** Use **GitHub Private Vulnerability Reporting** ("Report a vulnerability" under the repository's **Security** tab).
2. **Email:** Write to **SiRec** (Exord Project) at `contact.exord@tuta.io`.

Please include:
- A clear description of the issue and affected version/OS,
- Minimal steps to reproduce,
- Your assessment of the security or privacy impact.

Do not include real API keys, credentials, or third-party confidential data in your report.

## What to Expect

- Acknowledgement within **7 days**.
- Initial assessment and remediation plan (or request for clarification) within **30 days**.
- Coordinated disclosure: please keep the report private until a fix is published or **90 days** have elapsed, whichever comes first. Reporters are credited in release notes upon request.
- Exord is an independent open-source project maintained by **SiRec** and does not operate a paid bug bounty program.

## In Scope

- Clipboard handling, focus restoration, and input simulation (for example, leaking or overwriting user clipboard data, or pasting into an unintended window).
- Storage or unintended exposure of API keys.
- Bypasses of hard secret-file exclusions, preview-before-send consent, or client-side redaction, as well as any secret or prompt content appearing in logs.
- Prompt post-validation bypasses allowing untrusted shell commands or unverified external URLs into sharpened output without risk flags.
- Update signature verification and release artifact signing (minisign via `tauri-plugin-updater`).

## Out of Scope

- Attacks requiring a compromised operating system, local administrator privileges, or physical device access.
- Vulnerabilities in third-party AI providers chosen by the user (OpenRouter, OpenAI, Ollama, etc.) or in external coding agents.
- Social engineering or volumetric denial of service.
- Theoretical hardening suggestions without a demonstrable security impact.

## Maintainer Commitments

Release signing keys and infrastructure credentials are kept offline or in isolated build secrets; any key compromise results in immediate revocation, a patched release, and a public security advisory.

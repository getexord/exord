# Contributing to Exord

Thank you for your interest in contributing to Exord.

## Ground Rules

Before opening a pull request, please review [`AGENTS.md`](AGENTS.md) for architectural and security rules:

- **Zero telemetry:** Never add analytics, tracking, or silent background network calls.
- **Credentials & secrets:** API keys belong only in the OS credential store (`keyring`), never in files or logs. Never read `.env`, private keys, or secret files.
- **UI & i18n:** Every visible string must be added to both `src/locales/en.json` and `src/locales/pl.json` in the same change. Style components strictly via tokens in `src/styles/tokens.css` (both light and dark themes), with no hardcoded hex colors.
- **Focused changes:** Keep pull requests small and scoped to one logical change. Discuss larger architectural changes in an issue first.

## Local Verification

Ensure all checks pass before submitting a pull request:

```bash
npx tsc --noEmit
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml
```

## Developer Certificate of Origin (DCO)

Contributors retain copyright to their contributions and license them under the project's [GNU Affero General Public License v3.0](LICENSE) (`AGPL-3.0`). We do not require a copyright assignment; instead, every commit in a pull request must include a **Developer Certificate of Origin (`Signed-off-by`)** trailer.

Sign off your commits automatically using `git commit -s`:

```text
Signed-off-by: Your Name <your.email@example.com>
```

Please use a real name or established identity and a valid email address matching your Git commit author. Contributions do not grant any rights to the Exord name, logo, or mascot (see [`TRADEMARK.md`](TRADEMARK.md)).

### Developer Certificate of Origin, Version 1.1

```text
Developer Certificate of Origin
Version 1.1

Copyright (C) 2004, 2006 The Linux Foundation and its contributors.

Everyone is permitted to copy and distribute verbatim copies of this
license document, but changing it is not allowed.


Developer's Certificate of Origin 1.1

By making a contribution to this project, I certify that:

(a) The contribution was created in whole or in part by me and I
    have the right to submit it under the open source license
    indicated in the file; or

(b) The contribution is based upon previous work that, to the best
    of my knowledge, is covered under an appropriate open source
    license and I have the right under that license to submit that
    work with modifications, whether created in whole or in part
    by me, under the same open source license (unless I am
    permitted to submit under a different license), as indicated
    in the file; or

(c) The contribution was provided directly to me by some other
    person who certified (a), (b) or (c) and I have not modified
    it.

(d) I understand and agree that this project and the contribution
    are public and that a record of the contribution (including all
    personal information I submit with it, including my sign-off) is
    maintained indefinitely and may be redistributed consistent with
    this project or the open source license(s) involved.
```

## Contact

General inquiries: `contact.exord@tuta.io`  
Security reports: see [`SECURITY.md`](SECURITY.md)

# Third-Party Open Source Notices

SecretBridge is licensed under the Apache License, Version 2.0 (`LICENSE`).
This project incorporates or depends upon the following third-party open-source packages (verified against `package-lock.json` on 2026-11-27). All runtime dependencies are compatible with Apache-2.0.

## Runtime Dependencies (Bundled in Production `dist/`)

| Package | Version | License | Source / Publisher |
|---|---|---|---|
| `firebase` | `13.4.0` | Apache-2.0 | Google LLC (`https://github.com/firebase/firebase-js-sdk`) |
| `@firebase/app` | `0.16.7` | Apache-2.0 | Google LLC |
| `@firebase/ai` | `3.1.0` | Apache-2.0 | Google LLC |
| `@firebase/app-check` | `0.13.2` | Apache-2.0 | Google LLC |
| `@firebase/component` | `0.7.5` | Apache-2.0 | Google LLC |
| `@firebase/logger` | `0.5.2` | Apache-2.0 | Google LLC |
| `@firebase/util` | `1.15.3` | Apache-2.0 | Google LLC |
| `idb` | `7.1.1` | ISC | Jake Archibald (`https://github.com/jakearchibald/idb`) |
| `tslib` | `2.9.1` | 0BSD | Microsoft Corp. (`https://github.com/microsoft/tslib`) |
| `react` | `19.3.1` | MIT | Meta Platforms, Inc. (`https://github.com/facebook/react`) |
| `react-dom` | `19.3.1` | MIT | Meta Platforms, Inc. |
| `scheduler` | `0.28.0` | MIT | Meta Platforms, Inc. |

## Development & Test Tooling (`devDependencies` — Not Bundled in Production `dist/`)

- `vite` (`^6.4.0`, MIT)
- `@vitejs/plugin-react` (`^4.3.4`, MIT)
- `typescript` (`^5.7.0`, Apache-2.0)
- `vitest` (`^5.1.2`, MIT)
- `@playwright/test` (`^1.65.1`, Apache-2.0)
- `eslint` (`^9.18.0`, MIT), `@eslint/js` (MIT), `eslint-plugin-react-hooks` (MIT), `typescript-eslint` (MIT), `globals` (MIT)
- `@types/react` (MIT), `@types/react-dom` (MIT)

## Assets & External Resources
- SecretBridge uses local system font stacks and original inline SVG icons only.
- No third-party fonts, icon packs, analytics libraries, or external CDN assets are bundled or loaded at runtime (excluding Google's `ReCaptchaEnterpriseProvider` script loaded lazily by `@firebase/app-check` upon explicit cloud inference approval).

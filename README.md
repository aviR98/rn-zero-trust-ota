# ⚡ rn-zero-trust-ota

**Plug-and-play, Zero-Trust Over-The-Air (OTA) updates for any React Native or Expo app — built to run for almost \$0/month.**

> **Open-Source Release (`v0.1.0`)**  
> A self-hosted, zero-trust OTA pipeline and React Native / Expo client SDK ready to drop into any mobile app today — built to grow alongside the open-source community (see the [Open-Source Roadmap](#-open-source-roadmap--contributing)).

---

## ✨ Why `rn-zero-trust-ota`?

Managed OTA services (like EAS Update or CodePush alternatives) get expensive quickly as your monthly active users scale. **`rn-zero-trust-ota`** gives you complete ownership of your update pipeline in **under 2 minutes**:

- **Almost Free Hosting (\$0–\$1/month)**: Ships directly to **Cloudflare R2** (10 GB free + **\$0 egress fees**), **AWS S3 / Backblaze B2**, **Azure Blob Storage**, or **Static Pages** (Cloudflare Pages / Netlify / GitHub Pages).
- **Plug & Play Setup**: Run `npx rn-zero-trust-ota init` to auto-detect your framework, generate RSA-2048 keys, configure `.gitignore`, scaffold GitHub Actions, and patch `app.json` / Android certs.
- **Zero-Trust Security (Expo Updates RFC 0001)**: Every manifest is signed with **RSA-2048 SHA-256** at build time and verified on-device against your embedded X.509 certificate (`certificate.pem`) before any bundle executes.
- **Works With Any React Native + Expo Framework**:
  - **Expo Managed & Prebuild (CNG)** (`expo export:embed`)
  - **Expo Router** (auto-detects `expo-router/entry`)
  - **Bare React Native CLI** (`0.72` – `0.85+`, New Architecture & Old Architecture)
  - **Hermes AOT Bytecode (`.hbc`)** on macOS, Linux, and Windows CI runners (with `--no-hermes` JS fallback)
- **Delta Sync & Gzip Compression**: Skips unchanged assets via Content-MD5 / ETag checks, gzips `.hbc` / `.svg` payloads, strips source maps, and garbage-collects stale bundles automatically.
- **Drop-In React Native Client SDK**: `<OtaProvider>`, `useOtaUpdate()`, `checkAndApplyOtaUpdate()`, and `getOtaTelemetry()` with built-in critical-update restart prompts.

---

## 💰 Cost Comparison (100k Monthly OTA Checks / 50k Updates)

| Provider | Storage | Egress / Bandwidth | Typical Monthly Cost |
|---|---|---|---|
| **Cloudflare R2 + Worker** *(Recommended)* | 10 GB Free | **\$0.00 (Zero Egress)** | **\$0 / month** |
| **Cloudflare Pages / GitHub Pages** | Free Static | Free | **\$0 / month** |
| **Azure Blob Storage** | ~\$0.02/GB | ~\$0.08/GB after free tier | **< \$1 – \$3 / month** |
| **AWS S3** | ~\$0.023/GB | ~\$0.09/GB after 100 GB free | **< \$1 – \$4 / month** |

---

## 🚀 Plug-and-Play Quickstart (2 Minutes)

### 1. Install in your React Native or Expo repository

```bash
npm install rn-zero-trust-ota
npx expo install expo-updates
```

> Using Bare React Native without Expo installed yet? Run `npx install-expo-modules@latest` (or install `expo` + `expo-updates`).

### 2. Initialize keys, config, and workflow

```bash
npx rn-zero-trust-ota init --provider r2 --public-url https://ota.yourdomain.com --apply
```

What `init` does for you automatically:
1. Detects Expo vs Bare React Native, entry file, and `runtimeVersion`.
2. Generates an RSA-2048 keypair & X.509 certificate in `./certs/`.
3. Adds `certs/private-key.pem` and `.env.ota` to `.gitignore` so secrets are never committed.
4. Creates `ota.config.json`, `.env.ota.example`, and `.github/workflows/deploy-ota.yml`.
5. With `--apply`, patches `app.json` (`expo.updates`) and copies `certificate.pem` to `android/app/src/main/res/raw/certificate.pem` when present.

Verify everything is ready:

```bash
npx rn-zero-trust-ota doctor
```

### 3. Add `<OtaProvider>` to your App (Plug & Play Client SDK)

Wrap your root component (`App.tsx` or `app/_layout.tsx` in Expo Router):

```tsx
import React from 'react';
import { OtaProvider } from 'rn-zero-trust-ota';

export default function App() {
  return (
    <OtaProvider checkOnMount checkOnForeground>
      <YourRootNavigator />
    </OtaProvider>
  );
}
```

Or use the `useOtaUpdate` hook for custom UI, telemetry badges, and critical update modals:

```tsx
import { useOtaUpdate, getOtaTelemetry } from 'rn-zero-trust-ota';

function UpdateBanner() {
  const { isUpdateAvailable, isCritical, updateInfo, applyUpdate } = useOtaUpdate({
    onCriticalUpdate: (info, reload) => {
      // Show your custom branded blocking modal, then call reload()
      reload();
    },
  });

  const telemetry = getOtaTelemetry(); // { updateId, updateTag, gitCommit, runtimeVersion }
  ...
}
```

### 4. Deploy an OTA Update

Copy `.env.ota.example` to `.env.ota`, fill in your R2/S3/Azure credentials, and run:

```bash
# Deploy Android & iOS production update
npx rn-zero-trust-ota deploy --platform both --channel production --tag v1.0.1

# Emergency critical hotfix (triggers forced restart prompt on client devices)
npx rn-zero-trust-ota deploy --platform android --critical --tag HOTFIX_AUTH

# Local dry-run (build, compile Hermes .hbc, and sign without uploading)
npx rn-zero-trust-ota deploy --platform android --dry-run
```

---

## 📱 Existing React Native Repository Setup Guide

Already have an active **Bare React Native CLI** or **Expo** repository? Follow this end-to-end checklist to integrate `rn-zero-trust-ota` without rewriting your app.

### Step 1: Install dependencies in your app repo

From the root of your existing React Native project:

```bash
# Install from npm (or directly from GitHub: github:aviR98/rn-zero-trust-ota)
npm install rn-zero-trust-ota
```

Ensure `expo-updates` is installed in the native project:
- **Existing Expo app:**
  ```bash
  npx expo install expo-updates
  ```
- **Existing Bare React Native CLI app** (if Expo modules aren't installed yet):
  ```bash
  npx install-expo-modules@latest
  npx expo install expo-updates
  ```

### Step 2: Run `init` from your repo root

```bash
npx rn-zero-trust-ota init --provider r2 --public-url https://ota.yourdomain.com --apply
```

This creates:
- `./certs/private-key.pem` *(added to `.gitignore` — keep secret)*
- `./certs/certificate.pem` *(public X.509 certificate embedded in your native app)*
- `./ota.config.json` *(auto-detected `entryFile`, `runtimeVersion`, `provider`, `publicUrl`)*
- `./.env.ota.example`
- `./.github/workflows/deploy-ota.yml`

If your mobile app lives in a subdirectory (e.g. `apps/mobile`), pass `--app-dir apps/mobile`.

### Step 3: Embed the public certificate & manifest URL in native builds

Because zero-trust verification happens on-device, your native binary needs `certificate.pem` and the platform manifest URL **once per native build**:

- **Expo (Managed or Prebuild / CNG):**
  `init --apply` already patches `app.json` (`expo.updates` + `codeSigningCertificate`). If you use native folders (`android/` / `ios/`), run:
  ```bash
  npx expo prebuild
  ```
- **Bare React Native CLI:**
  - **Android:** `init --apply` copies `certificate.pem` to `android/app/src/main/res/raw/certificate.pem` automatically. Configure `expo-updates` in `android/app/src/main/AndroidManifest.xml` with your manifest URL (`https://ota.yourdomain.com/ota-updates/production/android/<runtimeVersion>/manifest.json`), runtime version, and code-signing certificate (`@raw/certificate`, `alg: rsa-v1_5-sha256`, `keyid: main`) per the `expo-updates` bare setup.
  - **iOS:** Include `certs/certificate.pem` in your Xcode target's **Copy Bundle Resources** and configure `EXUpdatesURL` (`https://ota.yourdomain.com/ota-updates/production/ios/<runtimeVersion>/manifest.json`), `EXUpdatesRuntimeVersion`, and code-signing certificate (`certificate.pem`, `keyid: main`, `alg: rsa-v1_5-sha256`) in `Expo.plist`.

> **Important:** Rebuild and release your native binary (`npx react-native run-android` / `run-ios`, or store build) once after adding `expo-updates` or rotating `certs/certificate.pem`. Subsequent JS/asset updates ship purely via OTA.

### Step 4: Wrap your root component

Add `<OtaProvider>` around the root component in `App.tsx` (or `app/_layout.tsx` for Expo Router), as shown in [Quickstart Step 3](#3-add-otaprovider-to-your-app-plug--play-client-sdk).

### Step 5: Configure storage credentials & verify

1. Copy `.env.ota.example` to `.env.ota` (already git-ignored) and fill in your R2, S3, or Azure credentials.
2. If using **Cloudflare R2**, deploy [`templates/cloudflare-worker.js`](./templates/cloudflare-worker.js) bound to your `OTA_BUCKET` so `expo-signature` headers are attached automatically.
3. Run the diagnostic check:
   ```bash
   npx rn-zero-trust-ota doctor
   ```
4. Test a local dry-run before your first upload:
   ```bash
   npx rn-zero-trust-ota deploy --platform android --dry-run
   ```
5. Deploy your first live OTA update:
   ```bash
   npx rn-zero-trust-ota deploy --platform both --channel production --tag v1.0.1
   ```

> **CI/CD tip:** To deploy automatically on push or manually from GitHub Actions, add `OTA_RSA_PRIVATE_KEY` (contents of `certs/private-key.pem`) and your storage secrets to **GitHub → Settings → Secrets and variables → Actions** for the generated `.github/workflows/deploy-ota.yml`.

---

## 🔐 How Zero-Trust Code Signing Works

```mermaid
sequenceDiagram
    autonumber
    participant CLI as rn-zero-trust-ota CLI
    participant CDN as R2 / S3 / Azure / Static Edge
    participant App as React Native / Expo App

    CLI->>CLI: 1. Metro Bundle (Expo or RN) + Strip Source Maps
    CLI->>CLI: 2. Compile Hermes Bytecode (.hbc)
    CLI->>CLI: 3. Build RFC 0001 manifest.json + Sign with RSA-2048 (manifest.sig)
    CLI->>CDN: 4. Delta Sync (MD5/ETag skip + Gzip + Purge stale bundles)

    Note over App,CDN: On App Launch / Foreground
    App->>CDN: GET manifest.json (with expo-signature header)
    App->>App: Verify RSA-2048 signature against embedded certificate.pem
    alt Signature Valid
        App->>CDN: Download .hbc bundle + changed assets
        App->>App: Apply seamlessly or prompt restart if extra.critical = true
    else Signature Invalid / Tampered
        App->>App: Reject payload & keep embedded native bundle
    end
```

### Enabling `expo-signature` Headers on Cloudflare R2 (Free Tier)

`expo-updates` checks the HTTP `expo-signature` response header when verifying signed manifests. Drop [`templates/cloudflare-worker.js`](./templates/cloudflare-worker.js) onto a free-tier Cloudflare Worker bound to your R2 bucket (`OTA_BUCKET`) — it serves files directly from R2 and automatically injects `expo-signature`, `expo-protocol-version: 1`, and `expo-sfv-version: 0` from `manifest.sig`.

For static hosts (Cloudflare Pages / Netlify), `provider: "local"` automatically writes a ready-to-deploy `_headers` file!

---

## 🤖 Reusable GitHub Actions CI/CD

Every `init` creates `.github/workflows/deploy-ota.yml`, or any React Native repo can call our reusable workflow directly:

```yaml
jobs:
  ota:
    uses: aviR98/rn-zero-trust-ota/.github/workflows/deploy-ota.yml@main
    with:
      platform: both
      channel: production
      runtime_version: '1.0.0'
      provider: r2
      public_url: https://ota.yourdomain.com
    secrets:
      OTA_RSA_PRIVATE_KEY: ${{ secrets.OTA_RSA_PRIVATE_KEY }}
      OTA_S3_BUCKET: ${{ secrets.OTA_S3_BUCKET }}
      OTA_S3_ENDPOINT: ${{ secrets.OTA_S3_ENDPOINT }}
      OTA_S3_ACCESS_KEY_ID: ${{ secrets.OTA_S3_ACCESS_KEY_ID }}
      OTA_S3_SECRET_ACCESS_KEY: ${{ secrets.OTA_S3_SECRET_ACCESS_KEY }}
```

---

## 🧰 CLI Reference

| Command | Description |
|---|---|
| `rn-zero-trust-ota init` | Generate config, RSA-2048 certs, `.gitignore`, `.env.ota.example`, and CI workflow |
| `rn-zero-trust-ota keygen` | Generate or rotate RSA-2048 keypair & X.509 `certificate.pem` |
| `rn-zero-trust-ota deploy` | Bundle, compile Hermes `.hbc`, sign RFC 0001 manifest, and delta-sync to cloud |
| `rn-zero-trust-ota doctor` | Validate Node.js, OpenSSL, keypair match, `hermesc`, `expo-updates`, and credentials |

---

## 🌱 Open-Source Roadmap & Contributing

This **`v0.1.0`** release is just the starting foundation — there is **much more this repository can give to the React Native & Expo open-source ecosystem**. Planned next milestones and community welcome areas:

- [ ] **Phased Rollouts & Percentage Buckets** (roll out to 5% → 25% → 100% of devices)
- [ ] **Automated Instant Rollback CLI** (`rn-zero-trust-ota rollback` keeping signed release history metadata)
- [ ] **Expo Config Plugin (`app.plugin.js`)** for automatic zero-config CNG prebuild certificate embedding
- [ ] **Binary Diff / bsdiff Patches** to shrink `.hbc` download sizes by another 70–90%
- [ ] **GitHub Releases & Supabase Storage Providers**
- [ ] **Web Dashboard / Release Inspector** for viewing active runtime versions and channels

Pull requests, issues, and ideas are warmly welcomed! See [LICENSE](./LICENSE) (MIT).

---

## 📬 Maintainer & Contact

**Avinash R**
- **GitHub:** [@aviR98](https://github.com/aviR98)
- **Email:** [contact.avinashr98@gmail.com](mailto:contact.avinashr98@gmail.com)
- **Issues & Feature Requests:** [GitHub Issues](https://github.com/aviR98/rn-zero-trust-ota/issues)

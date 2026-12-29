<div align="center">

<img src="web-atlas/public/anatomia-logo.png" alt="Anatomia logo" width="110" />

<h1>Anatomia</h1>

<p>
  Offline-first clinical 3D human anatomy atlas built with Three.js, React 19, Vite, and a hardware-accelerated Android WebView shell.
  <br />
  Explore 14 male &amp; female anatomical systems with multi-layer peeling, cross-section slicing, and real-time joint motion — free and offline.
</p>

<p>
  <img src="https://img.shields.io/badge/Three.js%20%2B%20React%2019-14191f?style=for-the-badge&logo=react&logoColor=2dd4bf" alt="Three.js + React 19" />
  <img src="https://img.shields.io/badge/Android%20%C2%B7%20Web%20PWA%20%C2%B7%20iOS%20(Soon)-14191f?style=for-the-badge&logo=android&logoColor=2dd4bf" alt="Platforms" />
  <img src="https://img.shields.io/badge/100%25%20Offline-0f766e?style=for-the-badge" alt="100% Offline" />
  <img src="https://img.shields.io/badge/version-1.5.1-2dd4bf?style=for-the-badge&labelColor=14191f" alt="Version 1.5.1" />
</p>

<p>
  <a href="https://rynozz.github.io/Anatomia/">
    <img src="https://img.shields.io/badge/OPEN%20LIVE%20WEB%20ATLAS-2dd4bf?style=for-the-badge&labelColor=2dd4bf&color=0d9488&logo=googlechrome&logoColor=white" alt="Open Live Web Atlas" />
  </a>
</p>

<p>
  <a href="https://github.com/Rynozz/Anatomia/releases/tag/v1.5.1">Download APK (v1.5.1)</a> ·
  <a href="https://rynozz.github.io/Anatomia/">Web / PWA</a> ·
  <a href="docs/ARCHITECTURE.md">Architecture</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

<br />

<a href="https://rynozz.github.io/Anatomia/">
  <img src="web-atlas/public/videos/anatomia-showcase-preview.gif" alt="Anatomia v1.5.1 45s Showcase Video" width="380" />
</a>

</div>

---

# Anatomia

Offline-first clinical 3D human anatomy atlas built with **Three.js**, **React 19**, **Vite**, and a hardware-accelerated **Android WebView** shell.

> **Version:** `1.5.1` · **100% Offline** · **Male & Female**

## Downloads (v1.5.1)

- **Web View / PWA (iOS & Android, Instant):** https://rynozz.github.io/Anatomia/
  - **iOS (Safari):** Tap **Share** → **Add to Home Screen**
  - **Android (Chrome):** Tap **⋮** → **Add to Home screen / Install app**
- **Android Release APK (`v1.5.1`, `d02d518`, v2+v3 signed):** [GitHub Release v1.5.1](https://github.com/Rynozz/Anatomia/releases/tag/v1.5.1)
  - File: `Anatomia-v1.5.1-release.apk` (`321,562,309` bytes)
  - SHA-256: `486cb0bbcafe3bd10da519605f6d4ad7a63cda5d8b1cec7028a2cc7801ebd0f9`
- **Standalone Offline Web/PWA Bundle:** `Anatomia-v1.5.1-web-pwa-d02d518.zip` (`321,084,571` bytes)
  - SHA-256: `43da0c66850a5877120430d62bcbaa79fe4e975157d7ae64356cd035faa00193`
- **iOS `.ipa`:** `.github/workflows/build-ios.yml` (`release_tag: v1.5.1`) is ready on `main` and pending GitHub Actions billing limits.

## Key Features

- **14 Anatomical Systems (Male & Female):** Skeletal, Connective, Muscular, Arterial, Venous, Nervous, Respiratory, Digestive, Cardiac, Brain, Urinary, Lymphatic, Endocrine, and Reproductive (`2,913+` named structures with multi-primitive glTF metadata inheritance).
- **Skin-Free Male & Female Parity:** Clean internal anatomy without opaque skin shells — Female mode includes **16 HRA internal mammary/breast meshes** and **38 HRA female reproductive meshes** (uterus, cervix, vagina, ovaries, fallopian tubes/fimbriae, and ligaments) with sex-specific vascular/nervous filtering.
- **Per-System L1 / L2 / L3 Layer Filtering:** Step through Deep → Intermediate → Superficial / Core → Branch → Distal layers across systems, with automatic organ-only explore mode for internal systems and skull-cap lift in Brain view.
- **Smooth 2K PBR Materials:** Cached `MeshPhysicalMaterial` pipeline with balanced front/back bone illumination and zero corduroy/striped UV artifacts.
- **Cross-Section Slicing & Radiology:** Top, Bottom, and Sagittal clipping planes with solid slice caps, translucent X-ray/Radiology presets, and attachment overlays.
- **Joint Movements & Study Quiz:** Interactive 3D joint kinematics (`8` joints), mutually exclusive Joint Movements / Structure Info sheets, natural isolated textures in Study Quiz with centered camera framing, and native Android Text-to-Speech pronunciation.
- **Offline Showcase Video:** Built-in `anatomia-showcase.mp4` (`540×960`, H.264 + AAC ambient synth bed) with hero poster thumbnail and native WebView fullscreen support.
- **Smooth 120 Hz-Ready UI:** GPU-accelerated transitions (`prefers-reduced-motion` aware), delta-time-clamped camera damping, and zero React per-frame state updates inside `requestAnimationFrame`.

## Repository Layout

```text
.
├── .github/
│   ├── codeql/                # CodeQL configuration
│   ├── workflows/             # build-apk, build-ios, deploy-pages, codeql
│   └── PULL_REQUEST_TEMPLATE.md
├── docs/
│   ├── ARCHITECTURE.md        # System architecture and offline asset flow
│   └── RELEASE.md             # Packaging, QA, and release checklist
├── gradle/                    # Gradle wrapper files
├── scripts/
│   ├── apply_pbr_materials.py # Blender 2K PBR texture generator
│   ├── sync_skeletal_manifest.py
│   └── sync-viewer.sh         # Builds web-atlas & syncs into Android assets
├── src/main/
│   ├── java/com/example/anatomyapp/
│   ├── res/
│   └── AndroidManifest.xml
├── web-atlas/
│   ├── app/                   # React UI, Three.js viewer, systemLevels, sliceCaps
│   ├── public/                # Logo, manifest, sw.js, Draco decoders, showcase video
│   └── web/                   # Vite entry HTML and React root
├── CHANGELOG.md
├── build.gradle
├── settings.gradle
└── gradlew
```

## Quick Start (Web Viewer)

Requirements: **Node.js ≥ 22.13**

```bash
cd web-atlas
npm ci
npx tsc --noEmit
npm run dev
```

To build for production:

```bash
cd web-atlas
npm run build
```

> **Note on 3D Model Assets:** Large `.glb` and `.bin` model packs are intentionally gitignored and provisioned into `web-atlas/public/models/` (for web) or `src/main/assets/viewer/models/` (for Android APK packaging). See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for details.

## Building the Android APK

Requirements: **JDK 17**, **Android SDK (`platforms;android-35`, `build-tools;35.0.0`)**

1. Provision the offline 3D model packs (`zanatomy/`, `zanatomy-female/`, and `atlas-female.json` + `.bin` chunks) into `src/main/assets/viewer/models/`.
2. Build and sync the web viewer (strips any `.gz`/`.br` files while preserving `models/`):
   ```bash
   ./scripts/sync-viewer.sh
   ```
3. Assemble the debug APK:
   ```bash
   ./gradlew assembleDebug --stacktrace
   ```
   Output: `build/outputs/apk/debug/Anatomia-debug.apk` (or module APK path under `build/outputs/apk/debug/`).

## Scripts

- `scripts/sync-viewer.sh` — Runs `npm run build` in `web-atlas/`, copies `web-atlas/dist/` into `src/main/assets/viewer/` (preserving `models/`), and removes `*.gz`/`*.br` files.
- `scripts/apply_pbr_materials.py` — Headless Blender script to generate and pack 2K PBR textures while preserving `z_id`/`z_name`/`z_system` metadata.
- `scripts/sync_skeletal_manifest.py` — Adds mirrored phalanges and reference-chart aliases to `manifest.json`.

## Attribution & Licensing

- **Z-Anatomy:** Anatomical meshes and naming hierarchy derived from [Z-Anatomy](https://github.com/Z-Anatomy/Models-of-human-anatomy), licensed under **CC BY-SA 4.0**.
- **HuBMAP Human Reference Atlas (HRA):** Female mammary/breast and reproductive meshes derived from the [HuBMAP Human Reference Atlas](https://humanatlas.io/), licensed under **CC BY 4.0**.
- **BodyParts3D:** Legacy reference structures credited to DBCLS (**CC BY-SA 2.1 JP / CC BY 4.0**).
- **Arabic Vocabulary:** Public-domain Wikidata labels (**CC0 1.0**) via property `P1402`.

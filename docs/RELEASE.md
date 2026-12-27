# Release Guide

## Pre-Release Verification

1. **Web Type-Check & Build**
   ```bash
   cd web-atlas
   npm ci
   npx tsc --noEmit
   npm run build
   ```
2. **Sync Viewer into Android Assets**
   ```bash
   ./scripts/sync-viewer.sh
   ```
   Confirm zero `*.gz` or `*.br` files exist under `src/main/assets/viewer/`.
3. **Verify Offline Models**
   Confirm `src/main/assets/viewer/models/` contains:
   - `zanatomy/` (14 system GLBs + `manifest.json`)
   - `zanatomy-female/` (14 system GLBs + `manifest.json`)
   - `atlas-female.json` and referenced `.bin` chunks
4. **Assemble APK**
   ```bash
   ./gradlew assembleDebug --stacktrace
   ```
   Record the APK path, file size, and SHA-256 checksum:
   ```bash
   sha256sum build/outputs/apk/debug/*.apk
   ```
5. **QA Smoke Test (`390×844`)**
   - Home Hub logo renders cleanly; Showcase poster loads and plays with fullscreen & audio.
   - Male & Female full-body views, per-system L1/L2/L3 layers, organ-only explore mode, and Brain skull-cap lift.
   - Detailed / Brain & Organs → Back → Male/Female resets camera zoom cleanly.
   - Joint Movements & Info Sheet are mutually exclusive; Study Quiz card does not overlap the right tool rail.
   - About Anatomia displays `APK vX.Y.Z · Offline` (no build number).
   - Zero console errors, page errors, or missing-asset 404s.

## Versioning

- Update `versionName` (and increment `versionCode` for store/upgrade builds) in `build.gradle`.
- Update the version badge and release summary in `web-atlas/app/page.tsx` (About modal) and `CHANGELOG.md`.
- Update cache key in `web-atlas/public/sw.js` whenever cached shell assets change.

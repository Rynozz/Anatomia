# Changelog

All notable changes to **Anatomia** are documented in this file.

## [1.5.1] - 2026-12-27

### Added
- **Clean Anatomia v1.5.1 Repository:** Consolidated production source layout separating web viewer, Android shell, active utilities, documentation, and CI workflows.
- **Offline Showcase Video:** Added `anatomia-showcase.mp4` (`540×960`, H.264 + subtle stereo ambient AAC track) with hero poster thumbnail (`anatomia-showcase-poster.jpg`), Home Hub & Search `VIDEOS` integration, and native Android WebView fullscreen playback (`WebChromeClient.onShowCustomView` / `onHideCustomView`).
- **Home Hub App Logo:** Replaced the temporary `A3` text badge with the official Anatomia launcher logo (`anatomia-logo.png`).
- **About Anatomia Update:** Updated version badge to `APK v1.5.1 · Offline` (no build number), refreshed 2×2 stats grid, and added v1.5.1 release notes.
- **Sync Script:** Added `scripts/sync-viewer.sh` to build `web-atlas` and sync into `src/main/assets/viewer/` without touching `models/` or bundling `.gz`/`.br` files.

### Changed
- **Per-System Layer Filtering:** Replaced muscular-only layer gating with real L1/L2/L3 filtering across systems (`systemLevels.ts`).
- **Organ-Only Explore Mode:** Exploring layers on internal organ systems hides `skeletal` automatically for unobstructed inspection.
- **Smooth 2K PBR Materials:** Cached `MeshPhysicalMaterial` pipeline eliminates repeating corduroy/striped UV artifacts and balances front/back bone lighting.
- **Skin-Free Female Parity:** Disabled outer skin shells in both sexes, restoring 16 internal HRA breast/mammary meshes and upgrading 38 HRA female reproductive meshes to smooth visceral PBR with `.bin` fallback and strict sex-filtering (`0` leaks across 14 systems).
- **UI & Motion Polish:** GPU-accelerated transitions (`prefers-reduced-motion` aware), delta-time-clamped 120 Hz-ready camera damping, mutually exclusive Joint Movements / Info Sheet panels, stacked Explore Layers actions, centered Study Quiz framing with natural isolated textures, and removal of Guided Tours & Auto-Rotate buttons.

### Fixed
- Guarded `MeshPhysicalMaterial.copy()` for standard PBR GLB materials and preserved load errors at 100% progress.
- Reset camera zoom, target, active region, focus, isolate, and skull lift cleanly when returning from Detailed / Brain & Organs to Male/Female full-body views.
- Anchored the viewer right-side tool rail to prevent overlap with the Study Quiz card on `390×844` mobile viewports.
- Added `.mp4` MIME type (`video/mp4`), `Accept-Ranges: bytes`, and media playback config in `MainActivity.kt`.

# Architecture

Anatomia pairs a React + Three.js offline web viewer (`web-atlas/`) with a thin native Android WebView shell (`src/main/`).

## Runtime Layers

1. **Android Shell (`src/main/java/com/example/anatomyapp/MainActivity.kt`)**
   - Hardware-accelerated WebView serving local assets via `WebViewAssetLoader` from `src/main/assets/viewer/`.
   - Explicit MIME handling (including `.wasm` and `.mp4` with `Accept-Ranges: bytes`).
   - Fullscreen HTML5 video support through `WebChromeClient.onShowCustomView` / `onHideCustomView`.
   - Native Android `TextToSpeech` bridge for structure pronunciation.
   - High-refresh-rate display mode selection where supported (120 Hz-ready).

2. **Web Viewer (`web-atlas/app/`)**
   - `page.tsx`: Home Hub, Models, Search, Bookmarks, Joint Movements, Study Quiz, Showcase modal, About modal, and bottom dock controls.
   - `zscene.tsx`: Three.js rendering pipeline (`GLTFLoader` + `DRACOLoader`), multi-primitive glTF metadata inheritance, smooth `MeshPhysicalMaterial` cache, sex-specific part filtering (`isMalePart` / female-only HRA meshes), skull-cap lift in Brain mode, cross-section clipping, and delta-time-clamped camera damping.
   - `systemLevels.ts`: Per-system L1 / L2 / L3 layer hierarchy definitions.
   - `sliceCaps.ts`: Solid cross-section cap geometry helpers.
   - `AtlasPanels.tsx`: Layer capsule, anatomy tree, and search overlay UI.

3. **Offline 3D Assets (Gitignored)**
   - Provisioned outside Git into `src/main/assets/viewer/models/` (for APK builds) or `web-atlas/public/models/` (for local web dev):
     - `models/zanatomy/*.glb` + `manifest.json` — Male 14-system 2K PBR export (`2,913` parts).
     - `models/zanatomy-female/*.glb` + `manifest.json` — Female 14-system export.
     - `models/atlas-female.json` + uncompressed `female-*.bin` chunks — 16 HRA mammary/breast meshes and 38 HRA female reproductive meshes.
   - Draco decoders (`web-atlas/public/draco/`) and the Showcase video (`web-atlas/public/videos/`) are committed directly so fresh clones build without external downloads.

## Build Flow

```text
web-atlas/ (React + Three.js + Vite)
        │  scripts/sync-viewer.sh (npm run build + strip *.gz/*.br)
        ▼
src/main/assets/viewer/  (+ pre-populated models/)
        │  ./gradlew assembleDebug
        ▼
Anatomia-debug.apk
```

#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WEB_DIR="$ROOT_DIR/web-atlas"
VIEWER_DIR="$ROOT_DIR/src/main/assets/viewer"

echo "[sync-viewer] Building web-atlas..."
(cd "$WEB_DIR" && npm run build)

echo "[sync-viewer] Syncing web-atlas/dist/ -> src/main/assets/viewer/ (preserving models/)..."
mkdir -p "$VIEWER_DIR"

# Remove previous generated web files while preserving any pre-populated models/ directory
find "$VIEWER_DIR" -mindepth 1 -maxdepth 1 -not -name 'models' -exec rm -rf {} +
cp -a "$WEB_DIR/dist/." "$VIEWER_DIR/"

# Ensure no precompressed .gz / .br assets are bundled inside the APK
find "$VIEWER_DIR" -type f \( -name '*.gz' -o -name '*.br' \) -delete

echo "[sync-viewer] Done."

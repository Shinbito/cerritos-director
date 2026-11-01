#!/bin/bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
mkdir -p "$ROOT/work/clang-cache" "$ROOT/work/spm-cache" "$ROOT/outputs"
CLANG_MODULE_CACHE_PATH="$ROOT/work/clang-cache" \
SWIFTPM_MODULECACHE_OVERRIDE="$ROOT/work/clang-cache" \
swift build --disable-sandbox --cache-path "$ROOT/work/spm-cache" -c release
APP="$ROOT/outputs/TOKQI Controller.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$ROOT/.build/release/TOKQIController" "$APP/Contents/MacOS/TOKQIController"
cp "$ROOT/Resources/Info.plist" "$APP/Contents/Info.plist"
cat > "$APP/Contents/PkgInfo" <<'PKG'
APPL????
PKG
codesign --force --deep --sign - "$APP"
echo "Aplicación creada: $APP"

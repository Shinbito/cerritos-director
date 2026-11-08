#!/bin/bash
# Compila TOKQI Controller en el Mac: pruebas sin hardware, Release, bundle .app con los modelos del autónomo
# (Nano 2.0 y Medium, fuera de git: Scripts/preparar_modelos.sh) y firma local ad hoc.
# Resultado: outputs/TOKQI Controller.app
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
mkdir -p "$ROOT/work/clang-cache" "$ROOT/work/spm-cache" "$ROOT/outputs"
SRC=Sources/TOKQIController

# 1. Pruebas sin gimbal ni cámara (vectores del protocolo de Cerritos Cámara y reglas de TOKQI). Si fallan, no se arma.
xcrun swiftc -parse-as-library $SRC/CameraWire.swift $SRC/GimbalProtocol.swift $SRC/GimbalMando.swift \
  $SRC/GimbalSuave.swift Scripts/pruebas_gimbal.swift -o work/pruebas_gimbal
work/pruebas_gimbal
xcrun swiftc -parse-as-library $SRC/CameraWire.swift $SRC/GimbalProtocol.swift $SRC/GimbalMando.swift \
  $SRC/VivoPostproceso.swift $SRC/ControlManual.swift Scripts/pruebas_tokqi.swift -o work/pruebas_tokqi
work/pruebas_tokqi

# 2. Release
CLANG_MODULE_CACHE_PATH="$ROOT/work/clang-cache" \
SWIFTPM_MODULECACHE_OVERRIDE="$ROOT/work/clang-cache" \
swift build --disable-sandbox --cache-path "$ROOT/work/spm-cache" -c release

# 3. Bundle
APP="$ROOT/outputs/TOKQI Controller.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$ROOT/.build/release/TOKQIController" "$APP/Contents/MacOS/TOKQIController"
cp "$ROOT/Resources/Info.plist" "$APP/Contents/Info.plist"
cat > "$APP/Contents/PkgInfo" <<'PKG'
APPL????
PKG

# 4. Modelos del autónomo dentro del .app (Contents/Resources/RFDETRNano.mlmodelc y RFDETRMedium.mlmodelc).
#    Sin modelos la app igual abre y funciona en manual.
bash "$ROOT/Scripts/preparar_modelos.sh" "$APP/Contents/Resources"

# 5. Firma ad hoc. Sin sandbox ni hardened runtime no hacen falta entitlements: macOS pide el permiso de cámara y de
#    Bluetooth con los textos de Info.plist (NSCameraUsageDescription, NSBluetoothAlwaysUsageDescription).
codesign --force --deep --sign - "$APP"
echo "Aplicación creada: $APP"

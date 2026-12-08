#!/bin/bash
# Compila el puente de la cámara nativa (sólo Mac). Sale en build/camara-nativa; la app de escritorio lo empaqueta.
# El Info.plist va dentro del ejecutable: así, corrido desde la Terminal, macOS sabe para qué pide la cámara.
set -e
cd "$(dirname "$0")"
mkdir -p build
# macOS 14 o más nuevo (la Cámara de Continuidad como dispositivo .continuityCamera); para la arquitectura de este Mac.
swiftc -O main.swift -o build/camara-nativa -target "$(uname -m)-apple-macos14" \
  -framework AVFoundation -framework VideoToolbox -framework CoreMedia -framework CoreImage -framework Network \
  -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker Info.plist
codesign --force --sign - build/camara-nativa
# Ayudante de copia al iPhone por cable (videos grabados -> VLC › Cerritos). Necesita libimobiledevice (brew);
# si no está, el puente funciona igual y la pestaña Cámaras avisa que falta.
PREFIJO="$(brew --prefix 2>/dev/null || echo /opt/homebrew)"
if [ -f "$PREFIJO/include/libimobiledevice/libimobiledevice.h" ]; then
  clang -O2 ../iphonecam/iphonecam-push.c -o build/iphonecam-push -mmacosx-version-min=14.0 \
    -I"$PREFIJO/include" -L"$PREFIJO/lib" -limobiledevice-1.0 -lplist-2.0
  codesign --force --sign - build/iphonecam-push
  echo "Listo: $(pwd)/build/iphonecam-push"
else
  echo "Aviso: sin libimobiledevice (brew install libimobiledevice): no se compila la copia al iPhone."
fi
echo "Listo: $(pwd)/build/camara-nativa"

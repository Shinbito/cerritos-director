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
echo "Listo: $(pwd)/build/camara-nativa"

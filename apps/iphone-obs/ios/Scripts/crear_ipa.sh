#!/bin/bash
# Compila Cerritos Camera SIN firma y arma CerritosCamera.ipa para instalar con Sideloadly (que lo firma con tu Apple ID).
# Uso (en un Mac con Xcode): cd carpeta ios && bash Scripts/crear_ipa.sh
set -e
cd "$(dirname "$0")/.."
# Politica HD60/4K y bitrates en el mismo Swift que usa la app, sin iPhone ni firma.
carpetaPrueba=$(mktemp -d -t cerritos-grabacion)
prueba="$carpetaPrueba/prueba"
trap 'rm -f "$prueba"; rmdir "$carpetaPrueba"' EXIT
xcrun swiftc -parse-as-library CerritosCamera/RecordingProfile.swift Scripts/pruebas_grabacion.swift -o "$prueba"
"$prueba"
xcrun swiftc -parse-as-library CerritosCamera/CameraWire.swift Scripts/pruebas_usb.swift -o "$prueba"
"$prueba"
rm -rf build Payload CerritosCamera.ipa
xcodebuild -project CerritosCamera.xcodeproj -scheme CerritosCamera -configuration Release -sdk iphoneos \
  -derivedDataPath build CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" clean build
mkdir Payload
cp -R build/Build/Products/Release-iphoneos/CerritosCamera.app Payload/
zip -qry CerritosCamera.ipa Payload
rm -rf Payload
echo "Listo: $(pwd)/CerritosCamera.ipa  -> llevalo a Windows y abrelo con Sideloadly"

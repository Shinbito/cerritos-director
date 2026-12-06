#!/bin/zsh
# Compila iPhoneCam.app (no requiere cuenta de desarrollador: firma ad-hoc).
set -e
cd "${0:A:h}"
# Requiere: brew install libimobiledevice
APP=iPhoneCam.app
rm -rf $APP
mkdir -p $APP/Contents/MacOS
swiftc -O main.swift -o $APP/Contents/MacOS/iPhoneCam \
  -framework AppKit -framework AVFoundation -framework AVKit -framework CoreMediaIO
cat > $APP/Contents/Info.plist <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>iPhoneCam</string>
  <key>CFBundleIdentifier</key><string>local.iphonecam</string>
  <key>CFBundleExecutable</key><string>iPhoneCam</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSCameraUsageDescription</key><string>Para mostrar y grabar el video del iPhone.</string>
  <key>NSMicrophoneUsageDescription</key><string>Para grabar el audio junto con el video.</string>
  <key>NSCameraUseContinuityCameraDeviceType</key><true/>
</dict></plist>
EOF
clang -O2 iphonecam-push.c -o $APP/Contents/MacOS/iphonecam-push \
  -I/opt/homebrew/include -L/opt/homebrew/lib -limobiledevice-1.0 -lplist-2.0
codesign --force --sign - $APP/Contents/MacOS/iphonecam-push
codesign --force --sign - $APP
echo "Listo: $(pwd)/$APP"

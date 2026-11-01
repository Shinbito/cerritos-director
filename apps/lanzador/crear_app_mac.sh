#!/bin/bash
# Crea "Cerritos.app" en el Mac (equivalente a Cerritos.exe de Windows): una ventana con Gimbal y Director,
# Dia/Noche y grabacion de los iPhones. Correr UNA vez en Terminal desde esta carpeta:   bash crear_app_mac.sh
# Requisitos: Node 22+ (https://nodejs.org), python3, y una vez "npm install" en ../gimbal-director/live.
# Para la ventana propia usa Google Chrome o Microsoft Edge si estan instalados (si no, Safari; se cierra con Salir).
# El gimbal se mueve con la app TOKQI (../gimbal-director: bash Scripts/build-app.sh).
set -e
AQUI="$(cd "$(dirname "$0")" && pwd)"
APP="$AQUI/Cerritos.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
 <key>CFBundleName</key><string>Cerritos</string>
 <key>CFBundleDisplayName</key><string>Cerritos</string>
 <key>CFBundleIdentifier</key><string>cl.cerritos.transmision</string>
 <key>CFBundleExecutable</key><string>Cerritos</string>
 <key>CFBundleIconFile</key><string>Cerritos</string>
 <key>CFBundlePackageType</key><string>APPL</string>
 <key>CFBundleShortVersionString</key><string>1.0</string>
 <key>LSMinimumSystemVersion</key><string>12.0</string>
</dict></plist>
PLIST

# las apps abiertas desde Finder no traen el PATH de la Terminal: se agregan las rutas habituales de node y python
cat > "$APP/Contents/MacOS/Cerritos" <<LANZADOR
#!/bin/bash
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:\$PATH"
cd "$AQUI" && exec node cerritos.mjs --abrir >"\${TMPDIR:-/tmp}/cerritos.log" 2>&1
LANZADOR
chmod +x "$APP/Contents/MacOS/Cerritos"

# icono desde el escudo de Cerritos Pro
if [ -f "$AQUI/escudo-cerritos-pro.png" ]; then
  SET="$(mktemp -d)/Cerritos.iconset"; mkdir -p "$SET"
  for t in 16 32 64 128 256 512; do
    sips -z $t $t "$AQUI/escudo-cerritos-pro.png" --out "$SET/icon_${t}x${t}.png" >/dev/null
    sips -z $((t*2)) $((t*2)) "$AQUI/escudo-cerritos-pro.png" --out "$SET/icon_${t}x${t}@2x.png" >/dev/null
  done
  iconutil -c icns "$SET" -o "$APP/Contents/Resources/Cerritos.icns" || true
fi
echo "Listo: $APP  (arrastrala al Dock o a Aplicaciones; la primera vez: clic derecho > Abrir)"

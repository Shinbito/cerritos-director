#!/bin/bash
# Compila en el Mac las dos apps del iPhone (IPA para Sideloadly), el Director para el Mac (.dmg) y la app Mac de
# control manual del gimbal (TOKQI Controller), todo al Escritorio:
#   1. Cerritos Camera   (repo Shinbito/cerritos-camera-ios, rama camara-planilla-completa = Camara pro: interfaz limpia,
#                         clips/VAR al Director, planilla y marcador de la liga, sobre gimbal + audio + Nano 2.0 + envio al PC)
#   2. Cerritos DT       (repo Shinbito/cerritos-analisis-app, rama main = app de analisis para los DTs)
#   3. TOKQI Controller  (repo Shinbito/cerritos-director, apps/gimbal-director = gimbal a mano con mouse/teclado/mando)
#   4. Cerritos Director (repo Shinbito/cerritos-director, rama director-alineacion-sitio = VAR 21-11 + Camara pro + aspecto del sitio)
# Uso, en Terminal del Mac:   bash compilar_apps_mac.sh
# Primera vez: instala lo que falte (Homebrew, gh, Flutter, CocoaPods) y te pide entrar a GitHub una vez.
# Requisito que no se instala solo: Xcode desde la App Store, abierto al menos una vez para aceptar la licencia.
set -e
RAMA_CAMARA="${RAMA_CAMARA:-camara-planilla-completa}"   # 11-12-2026: + tarjetas, MVP, alineación y N° camiseta
RAMA_DT="${RAMA_DT:-main}"
RAMA_DIRECTOR="${RAMA_DIRECTOR:-director-alineacion-sitio}"   # 11-12-2026: interfaz del sitio + alineación/N° a la liga
BASE="$HOME/cerritos-build"
SALIDA="$HOME/Desktop"
AVISOS=""
mkdir -p "$BASE"

echo "== Revisando herramientas"
if ! xcodebuild -version >/dev/null 2>&1; then
  echo "Falta Xcode. Instalalo desde la App Store, abrelo una vez y vuelve a correr este script."; exit 1
fi
sudo xcode-select -s /Applications/Xcode.app/Contents/Developer 2>/dev/null || true
sudo xcodebuild -license accept 2>/dev/null || true
if ! command -v brew >/dev/null; then
  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
  eval "$(/opt/homebrew/bin/brew shellenv 2>/dev/null || /usr/local/bin/brew shellenv)"
fi
command -v gh >/dev/null      || brew install gh
command -v pod >/dev/null     || brew install cocoapods
command -v flutter >/dev/null || brew install --cask flutter
gh auth status >/dev/null 2>&1 || gh auth login --hostname github.com --git-protocol https --web
gh auth setup-git

traer() {  # traer <repo> <carpeta> <rama>
  if [ -d "$BASE/$2/.git" ]; then
    git -C "$BASE/$2" fetch origin "$3" && git -C "$BASE/$2" checkout -B "$3" "origin/$3"
  else
    git clone --branch "$3" "https://github.com/$1.git" "$BASE/$2"
  fi
}

echo "== 1/4 Cerritos Camera ($RAMA_CAMARA)"
traer Shinbito/cerritos-camera-ios camara "$RAMA_CAMARA"
cd "$BASE/camara"
# Clave PUBLICA de la liga (la misma del sitio) para que la camara guarde alineacion y N° camiseta. No esta en GitHub:
# deja supabase_anon.txt en ~/cerritos-build (o exporta CERRITOS_SUPABASE_ANON). Sin ella el IPA sale igual, sin esa parte.
if [ -z "${CERRITOS_SUPABASE_ANON:-}" ]; then
  for f in "$BASE/supabase_anon.txt" "$BASE/director/apps/lanzador/supabase_anon.txt"; do
    [ -f "$f" ] && export CERRITOS_SUPABASE_ANON=$(tr -d ' \r\n' < "$f") && break
  done
fi
[ -n "${CERRITOS_SUPABASE_ANON:-}" ] || AVISOS="$AVISOS\n  - Camara SIN clave publica de la liga: no guardara alineacion ni N° camiseta (pon supabase_anon.txt en $BASE)"
# Modelos de deteccion ya compilados (release modelos-v1). Sin ellos la app igual compila y los busca en Documentos.
# El Nano 2.0 (2 clases) viene en el repo (Modelos/nano_2_0) y crear_ipa.sh lo pone por encima del Nano del release.
if ! ls Modelos/*.mlmodelc >/dev/null 2>&1; then
  if gh release download modelos-v1 -R Shinbito/cerritos-camera-ios -p modelos-coreml.tar.gz -D /tmp --clobber; then
    tar -xzf /tmp/modelos-coreml.tar.gz -C Modelos
  else
    echo "AVISO: no se bajaron los modelos del release; el IPA sale solo con el Nano 2.0 del repo"
  fi
fi
bash Scripts/crear_ipa.sh
cp CerritosCamera.ipa "$SALIDA/CerritosCamera.ipa"

echo "== 2/4 Cerritos DT ($RAMA_DT)"
traer Shinbito/cerritos-analisis-app dt "$RAMA_DT"
cd "$BASE/dt"
flutter --disable-analytics >/dev/null 2>&1 || true
flutter pub get
flutter build ios --release --no-codesign
rm -rf Payload && mkdir Payload && cp -R build/ios/iphoneos/Runner.app Payload/
zip -qry "$SALIDA/CerritosDT.ipa" Payload && rm -rf Payload

echo "== 3/4 TOKQI Controller (control manual del gimbal, $RAMA_DIRECTOR)"
traer Shinbito/cerritos-director director "$RAMA_DIRECTOR"
# Si falla no corta el resto: se avisa al final.
if (cd "$BASE/director/apps/gimbal-director" && bash Scripts/build-app.sh \
      && rm -rf "$SALIDA/TOKQI Controller.app" && cp -R "outputs/TOKQI Controller.app" "$SALIDA/"); then
  TOKQI_OK=1
else
  TOKQI_OK=0
  AVISOS="$AVISOS\n  - TOKQI Controller NO se compilo (ver el error arriba; cd ~/cerritos-build/director/apps/gimbal-director && bash Scripts/build-app.sh)"
fi

echo "== 4/4 Cerritos Director para este Mac ($RAMA_DIRECTOR)"
command -v node >/dev/null   || { brew install node@22 && brew link --overwrite node@22 2>/dev/null || true; }
# El Director usa ffmpeg para compilar partidos, VAR y repeticiones. El normal de Homebrew no trae drawtext (textos):
# hace falta ffmpeg-full, que convive con el otro (la app lo busca primero).
[ -x "$(brew --prefix)/opt/ffmpeg-full/bin/ffmpeg" ] || brew install ffmpeg-full
cd "$BASE/director/apps/gimbal-director/live" && npm ci
cd "$BASE/director/apps/escritorio" && npm ci
bash "$BASE/director/apps/camara-nativa/compilar.sh"   # puente de la cámara nativa (Continuidad), va dentro de la app
ARCH=$([ "$(uname -m)" = "arm64" ] && echo arm64 || echo x64)
rm -f "$BASE/director/dist/"*.dmg
CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --mac --$ARCH --publish never
cp "$BASE/director/dist/"*.dmg "$SALIDA/"

echo
echo "LISTO. En el Escritorio quedaron:"
echo "  CerritosCamera.ipa    (camara: gimbal TOKQI + audio + Nano 2.0 + envio al PC + BLE) -> Sideloadly"
echo "  CerritosDT.ipa        (app de los DTs)                                              -> Sideloadly"
if [ "$TOKQI_OK" = 1 ]; then
  echo "  TOKQI Controller.app  (gimbal a mano con mouse/teclado/mando, macOS 13+)            -> 1a vez: clic derecho > Abrir"
fi
echo "  Cerritos-*.dmg        (Director para este Mac) -> abrelo y arrastra Cerritos a Aplicaciones"
echo "IPAs: en Sideloadly arrastra el IPA, pon tu Apple ID y Start (duran 7 dias)."
echo "Director y TOKQI Controller: la primera vez, clic derecho > Abrir (no estan firmados por Apple)."
echo "Para el marcador del Director hace falta Google Chrome instalado en el Mac."
if [ -n "$AVISOS" ]; then
  echo
  echo "OJO, hubo problemas:"
  printf '%b\n' "$AVISOS"
fi

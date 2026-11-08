#!/bin/bash
# Compila en el Mac las dos apps del iPhone (IPA para Sideloadly) y el Director para el Mac (.dmg), todo al Escritorio:
#   1. Cerritos Camera  (repo Shinbito/cerritos-camera-ios, rama gimbal-puente-audio = graba con audio)
#   2. Cerritos DT      (repo Shinbito/cerritos-analisis-app, rama main = app de analisis para los DTs)
# Uso, en Terminal del Mac:   bash compilar_apps_mac.sh
# Primera vez: instala lo que falte (Homebrew, gh, Flutter, CocoaPods) y te pide entrar a GitHub una vez.
# Requisito que no se instala solo: Xcode desde la App Store, abierto al menos una vez para aceptar la licencia.
set -e
RAMA_CAMARA="${RAMA_CAMARA:-gimbal-puente-audio}"
RAMA_DT="${RAMA_DT:-main}"
RAMA_DIRECTOR="${RAMA_DIRECTOR:-director-app}"
BASE="$HOME/cerritos-build"
SALIDA="$HOME/Desktop"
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

echo "== 1/2 Cerritos Camera ($RAMA_CAMARA)"
traer Shinbito/cerritos-camera-ios camara "$RAMA_CAMARA"
cd "$BASE/camara"
# Modelos de deteccion ya compilados (release modelos-v1). Sin ellos la app igual compila y los busca en Documentos.
if ! ls Modelos/*.mlmodelc >/dev/null 2>&1; then
  if gh release download modelos-v1 -R Shinbito/cerritos-camera-ios -p modelos-coreml.tar.gz -D /tmp --clobber; then
    tar -xzf /tmp/modelos-coreml.tar.gz -C Modelos
  else
    echo "AVISO: no se bajaron los modelos; el IPA sale sin deteccion incluida"
  fi
fi
bash Scripts/crear_ipa.sh
cp CerritosCamera.ipa "$SALIDA/CerritosCamera.ipa"

echo "== 2/2 Cerritos DT ($RAMA_DT)"
traer Shinbito/cerritos-analisis-app dt "$RAMA_DT"
cd "$BASE/dt"
flutter --disable-analytics >/dev/null 2>&1 || true
flutter pub get
flutter build ios --release --no-codesign
rm -rf Payload && mkdir Payload && cp -R build/ios/iphoneos/Runner.app Payload/
zip -qry "$SALIDA/CerritosDT.ipa" Payload && rm -rf Payload

echo "== 3/3 Cerritos Director para este Mac ($RAMA_DIRECTOR)"
command -v node >/dev/null   || { brew install node@22 && brew link --overwrite node@22 2>/dev/null || true; }
command -v ffmpeg >/dev/null || brew install ffmpeg      # el Director lo usa para compilar partidos, VAR y repeticiones
traer Shinbito/cerritos-director director "$RAMA_DIRECTOR"
cd "$BASE/director/apps/gimbal-director/live" && npm ci
cd "$BASE/director/apps/escritorio" && npm ci
ARCH=$([ "$(uname -m)" = "arm64" ] && echo arm64 || echo x64)
rm -f "$BASE/director/dist/"*.dmg
CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --mac --$ARCH --publish never
cp "$BASE/director/dist/"*.dmg "$SALIDA/"

echo
echo "LISTO. En el Escritorio quedaron:"
echo "  CerritosCamera.ipa  (camara con audio)       -> Sideloadly"
echo "  CerritosDT.ipa      (app de los DTs)         -> Sideloadly"
echo "  Cerritos-*.dmg      (Director para este Mac) -> abrelo y arrastra Cerritos a Aplicaciones"
echo "IPAs: en Sideloadly arrastra el IPA, pon tu Apple ID y Start (duran 7 dias)."
echo "Director: la primera vez, clic derecho en Cerritos > Abrir (no esta firmado por Apple)."
echo "Para el marcador del Director hace falta Google Chrome instalado en el Mac."

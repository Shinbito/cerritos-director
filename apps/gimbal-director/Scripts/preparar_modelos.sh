#!/bin/bash
# Deja RFDETRNano.mlmodelc (Nano 2.0, 2 clases: balón + jugador en cancha) y RFDETRMedium.mlmodelc (Medium 448 de vivo)
# en la carpeta pedida ($1). Los modelos NO van en git: se buscan en apps/gimbal-director/Modelos/ y, si faltan, se bajan
# con gh (repos privados: `gh auth login`):
#   - Nano 2.0: Modelos/nano_2_0/RFDETRNano.mlpackage.zip de Shinbito/cerritos-camera-ios (rama iphone-completa, la misma
#     que usa Cerritos Cámara); se compila con `xcrun coremlcompiler compile`.
#   - Medium: RFDETRMedium.mlmodelc del release modelos-v1 (modelos-coreml.tar.gz) del mismo repo, ya compilado.
#     Ese release trae también un Nano VIEJO (6 clases): solo se usa si no se pudo conseguir el Nano 2.0, y se avisa.
# Sin modelos la app igual funciona en manual y lo dice en el panel del autónomo. Nunca falla: avisa y sigue.
# Uso: Scripts/preparar_modelos.sh <carpeta destino>   (build-app.sh lo llama con Contents/Resources del .app)
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="${1:?falta la carpeta destino}"
M="$ROOT/Modelos"
REPO_CAMARA="${REPO_CAMARA:-Shinbito/cerritos-camera-ios}"
RAMA_NANO="${RAMA_NANO:-iphone-completa}"
mkdir -p "$M" "$DEST"
aviso() { echo "OJO modelos: $*" >&2; }

# ---- Nano 2.0 ----
if [ ! -d "$M/RFDETRNano.mlpackage" ] && [ ! -d "$M/RFDETRNano.mlmodelc" ]; then
  if [ ! -f "$M/RFDETRNano.mlpackage.zip" ] && command -v gh >/dev/null 2>&1; then
    echo "Bajando Nano 2.0 de $REPO_CAMARA ($RAMA_NANO)…"
    if gh api -H "Accept: application/vnd.github.raw" \
        "repos/$REPO_CAMARA/contents/Modelos/nano_2_0/RFDETRNano.mlpackage.zip?ref=$RAMA_NANO" > "$M/RFDETRNano.mlpackage.zip.tmp"; then
      mv "$M/RFDETRNano.mlpackage.zip.tmp" "$M/RFDETRNano.mlpackage.zip"
    else
      rm -f "$M/RFDETRNano.mlpackage.zip.tmp"; aviso "no se pudo bajar el Nano 2.0 (¿gh auth login?)"
    fi
  fi
  if [ -f "$M/RFDETRNano.mlpackage.zip" ]; then
    # Zip armado en Windows: unzip avisa por los separadores "\\" (sale con 1, pero extrae bien) y deja carpetas sin u+wx.
    unzip -q -o "$M/RFDETRNano.mlpackage.zip" -d "$M"; [ $? -le 1 ] && chmod -R u+rwX "$M/RFDETRNano.mlpackage" \
      && echo "Nano 2.0 descomprimido en Modelos/RFDETRNano.mlpackage"
  fi
fi

# ---- Medium (y Nano viejo de respaldo) del release modelos-v1 ----
if [ ! -d "$M/RFDETRMedium.mlmodelc" ] && [ ! -d "$M/RFDETRMedium.mlpackage" ] && command -v gh >/dev/null 2>&1; then
  echo "Bajando el release modelos-v1 (Medium) de ${REPO_CAMARA}…"
  TMP="$M/release-tmp"; rm -rf "$TMP"; mkdir -p "$TMP"
  if gh release download modelos-v1 -R "$REPO_CAMARA" -p modelos-coreml.tar.gz -D "$TMP" --clobber \
      && tar -xzf "$TMP/modelos-coreml.tar.gz" -C "$TMP"; then
    [ -d "$TMP/RFDETRMedium.mlmodelc" ] && mv "$TMP/RFDETRMedium.mlmodelc" "$M/"
    [ -d "$TMP/RFDETRNano.mlmodelc" ] && rm -rf "$M/RFDETRNano-v1-6clases.mlmodelc" && mv "$TMP/RFDETRNano.mlmodelc" "$M/RFDETRNano-v1-6clases.mlmodelc"
  else
    aviso "no se pudo bajar el release modelos-v1 (¿gh auth login?)"
  fi
  rm -rf "$TMP"
fi

# ---- al destino: Nano ----
rm -rf "$DEST/RFDETRNano.mlmodelc" "$DEST/RFDETRMedium.mlmodelc"
if [ -d "$M/RFDETRNano.mlpackage" ]; then
  xcrun coremlcompiler compile "$M/RFDETRNano.mlpackage" "$DEST" >/dev/null && echo "Modelo incluido: Nano 2.0 (compilado)" \
    || aviso "coremlcompiler no pudo compilar el Nano 2.0"
elif [ -d "$M/RFDETRNano.mlmodelc" ]; then
  cp -R "$M/RFDETRNano.mlmodelc" "$DEST/" && echo "Modelo incluido: Nano (Modelos/RFDETRNano.mlmodelc)"
elif [ -d "$M/RFDETRNano-v1-6clases.mlmodelc" ]; then
  cp -R "$M/RFDETRNano-v1-6clases.mlmodelc" "$DEST/RFDETRNano.mlmodelc"
  aviso "falta el Nano 2.0: va el Nano VIEJO de 6 clases del release (funciona, pero no es el adoptado)"
else
  aviso "sin modelo Nano: el autónomo con Nano no va a estar disponible"
fi
# ---- al destino: Medium ----
if [ -d "$M/RFDETRMedium.mlpackage" ]; then
  xcrun coremlcompiler compile "$M/RFDETRMedium.mlpackage" "$DEST" >/dev/null && echo "Modelo incluido: Medium (compilado)" \
    || aviso "coremlcompiler no pudo compilar el Medium"
elif [ -d "$M/RFDETRMedium.mlmodelc" ]; then
  cp -R "$M/RFDETRMedium.mlmodelc" "$DEST/" && echo "Modelo incluido: Medium (release modelos-v1)"
else
  aviso "sin modelo Medium: el autónomo con Medium no va a estar disponible"
fi
exit 0

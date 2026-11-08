#!/bin/bash
# Mide en este Mac cuántos ms por cuadro tarda cada detector del autónomo (Nano 2.0 y Medium), con el mismo código de
# la app (DetectorRFDETR, CoreML con Neural Engine/GPU cuando se puede). Para el Claude del Mac: pega la tabla en
# NOTAS.md y en el informe. Uso, desde apps/gimbal-director:
#   bash Scripts/medir_modelos.sh                       # imagen de ruido 1280x720
#   bash Scripts/medir_modelos.sh --imagen cuadro.jpg   # un cuadro real de la cancha (más representativo)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
mkdir -p work
# DetectorRFDETR busca los modelos dentro de la app, en Documentos o en ~/Library/Application Support/Modelos:
# aquí se dejan en este último (sirve también para `swift run`).
SOPORTE="$HOME/Library/Application Support/Modelos"
bash Scripts/preparar_modelos.sh "$SOPORTE"
xcrun swiftc -O -parse-as-library Sources/TOKQIController/VivoPostproceso.swift Sources/TOKQIController/VivoDetector.swift \
  Scripts/medir_modelos.swift -o work/medir_modelos
work/medir_modelos "$@"

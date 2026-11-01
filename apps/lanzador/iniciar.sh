#!/bin/bash
# Lanzador para Mac (lo llaman "Cerritos Gimbal.command" y "Cerritos Director.command"; doble clic en Finder).
# Requisitos en el Mac (una vez): python3 (viene con las herramientas de Xcode), Node 22+ y, en apps/gimbal-director/live,
# "npm install". El receptor del iPhone usa el servicio de Apple que trae macOS (no hay que instalar nada).
MODO="${1:-gimbal}"
APPS="$(cd "$(dirname "$0")/.." && pwd)"
RECEPTOR="$APPS/iphone-obs/windows-python/recibir_iphone.py"
LIVE="$APPS/gimbal-director/live"
LOGS="${TMPDIR:-/tmp}/cerritos"; mkdir -p "$LOGS"
PIDS=()
apagar() { for p in "${PIDS[@]}"; do kill "$p" 2>/dev/null; done; }
trap apagar EXIT
libre() { ! lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1; }

echo "== Cerritos $MODO =="
UDIDS=($(python3 "$RECEPTOR" --listar | grep -Eo '^[0-9A-Fa-f-]{20,}'))
if [ ${#UDIDS[@]} -eq 0 ]; then echo "No hay iPhones por USB. Conectalos, desbloquealos y abre Cerritos Camera."; read -p "Enter para salir"; exit 1; fi
PUERTOS=()
for i in "${!UDIDS[@]}"; do
  p=$((8090 + i)); PUERTOS+=("$p")
  if libre "$p"; then
    python3 -u "$RECEPTOR" --udid "${UDIDS[$i]}" --puerto "$p" >"$LOGS/iphone$((i+1)).log" 2>&1 & PIDS+=($!)
    echo "iPhone $((i+1)) (${UDIDS[$i]}) -> http://127.0.0.1:$p/"
  else echo "iPhone $((i+1)): ya habia un receptor en el puerto $p (se reutiliza)"; fi
done
sleep 3
CAMS=$(IFS=,; echo "${PUERTOS[*]}")
cd "$LIVE" || exit 1
if [ "$MODO" = "director" ]; then
  [ -z "$OBS_PASSWORD" ] && echo "Si OBS pide contrasena: export OBS_PASSWORD=... en ~/.zshrc"
  if ! nc -z 127.0.0.1 4455 2>/dev/null; then echo "OBS no responde: abre OBS y activa Herramientas > Configuracion del servidor WebSocket."; read -p "Enter para salir"; exit 1; fi
  libre 8096 && { node main.mjs --config config.dos.json >"$LOGS/director.log" 2>&1 & PIDS+=($!); }
  URL="http://127.0.0.1:8096/"
else
  # en el Mac se puede agregar --gimbal al director para mover el gimbal real con TOKQI
  libre 8095 && { node prueba_gimbal.mjs --fuente "http://127.0.0.1:${PUERTOS[0]}" --camaras "$CAMS" --puerto 8095 >"$LOGS/gimbal.log" 2>&1 & PIDS+=($!); }
  URL="http://127.0.0.1:8095/"
fi
sleep 5; open "$URL"
echo; echo "Listo: $URL (se abrio en el navegador). Registros en $LOGS"
read -p "Enter (o cerrar esta ventana) para APAGAR todo"

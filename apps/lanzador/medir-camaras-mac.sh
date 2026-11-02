#!/bin/sh
# Medir en cancha: ejecutar con 1, 2 y 4 cámaras, mismas vistas/modelo.
# Uso: sh medir-camaras-mac.sh 1 60 > costo-1.csv
cantidad=${1:-1}
segundos=${2:-60}
printf 'camaras,segundo,grupo,cpu_pct,rss_mb\n'
i=0
while [ "$i" -lt "$segundos" ]; do
 ps -axo pcpu=,rss=,command= | awk -v n="$cantidad" -v t="$i" '
 /awk/ {next}
 /recibir_iphone.py/ {cpu["receptor"]+=$1;rss["receptor"]+=$2;next}
 /ffmpeg.*stream.mjpg/ {cpu["buffer"]+=$1;rss["buffer"]+=$2;next}
 /Google Chrome|Microsoft Edge/ {cpu["vistas navegador"]+=$1;rss["vistas navegador"]+=$2;next}
 /main.mjs|prueba_gimbal.mjs|cerritos.mjs/ {cpu["director"]+=$1;rss["director"]+=$2}
 END {for(k in cpu)printf "%d,%d,%s,%.3f,%.3f\n",n,t,k,cpu[k],rss[k]/1024}'
 sleep 1
 i=$((i+1))
done

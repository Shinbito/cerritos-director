#!/bin/sh
# Carga del Mac con OBS: stream + grabacion limpia (Source Record) + bufer de repeticion = 3 codificaciones por hardware.
# Medir 3 veces, 120 s cada una, con la misma escena:
#   1) solo stream                       sh medir-obs-mac.sh solo-stream 120 > obs-1.csv
#   2) stream + grabacion limpia         sh medir-obs-mac.sh stream-limpia 120 > obs-2.csv
#   3) stream + limpia + bufer           sh medir-obs-mac.sh stream-limpia-bufer 120 > obs-3.csv
# Columnas: CPU % y memoria de OBS y del resto de Cerritos; GPU (uso del codificador/render) con powermetrics si se
# corre con sudo (sudo sh medir-obs-mac.sh ...). Mirar tambien en OBS: Ver > Estadisticas (cuadros perdidos por
# codificacion / render): si suben al pasar de 2 a 3 codificaciones, bajar la grabacion limpia a 30 Mb/s o el bufer a 20 s.
caso=${1:-caso}
segundos=${2:-120}
printf 'caso,segundo,grupo,cpu_pct,rss_mb\n'
i=0
while [ "$i" -lt "$segundos" ]; do
 ps -axo pcpu=,rss=,command= | awk -v c="$caso" -v t="$i" '
 /awk/ {next}
 /OBS.app|obs-browser-page|obs-ffmpeg-mux/ {cpu["obs"]+=$1;rss["obs"]+=$2;next}
 /recibir_iphone.py|ffmpeg.*stream.mjpg|main.mjs|cerritos.mjs|prueba_gimbal.mjs/ {cpu["cerritos"]+=$1;rss["cerritos"]+=$2;next}
 END {for(k in cpu)printf "%s,%d,%s,%.3f,%.3f\n",c,t,k,cpu[k],rss[k]/1024}'
 if [ "$(id -u)" = "0" ] && [ $((i % 10)) -eq 0 ]; then
  powermetrics --samplers gpu_power -i 1000 -n 1 2>/dev/null | awk -v c="$caso" -v t="$i" '/GPU HW active residency/ {gsub("%","",$5);printf "%s,%d,gpu_activa,%s,0\n",c,t,$5}'
 fi
 sleep 1
 i=$((i+1))
done

# iPhoneCam (app suelta para Mac)

App de Mac que muestra y graba el iPhone como cámara nativa (Cámara de Continuidad, sin instalar nada en el iPhone).
De aquí salió el puente `../camara-nativa`, que hace lo mismo dentro de Cerritos Director.

- Graba en `~/Movies/iPhoneCam` y respalda cada video al iPhone por cable (libimobiledevice), en la carpeta
  Documentos de VLC → `iPhoneCam` (se ve en la app Archivos). Deja siempre 300 MB libres en el iPhone; si no cabe, avisa
  y reintenta cuando haya espacio.
- Pestaña Videos: lista, reproductor, estado en el iPhone y copia de los seleccionados. Separador arrastrable.
- Empieza a grabar al instante (archivo preparado de antemano); selector de 30/60 fps.
- Requisitos: misma cuenta de Apple en el Mac y el iPhone; `brew install libimobiledevice`; VLC en el iPhone para el respaldo.
- Compilar: `bash apps/iphonecam/build.sh` (firma ad-hoc, sin cuenta de desarrollador).

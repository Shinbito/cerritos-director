# Tarea GPT: seguimiento vivo — TERCERA PASADA
Worktree D:\futbol-bot-vivo (rama vivo-mac), sin commits. Lee tareas/ENTREGA_GPT_VIVO.md y apps/gimbal-director/OPTIMIZACION_MAC.md.
OJO: la rama vivo-mac ya se mezclo en director-app; no rompas el formato /detecciones (FORMATO_DETECCIONES.md).
GPU OCUPADA con un analisis largo (python analizar.py): NO uses la GPU; bench y pruebas en CPU (sirve de proxy del Mac lento).
1. Modelos LIVIANOS ya entrenados (Claude, 02-11): D:\futbol-bot\resultados_v4_small\checkpoint_best_total.pth y
   resultados_v4_nano\... (clases juntas v4). Medidos contra etiquetas a mano: Nano F1 0.905, balon 14/18 con 1 falsa
   (igual que Medium). Adapta Scripts/exportar_onnx.py para Small/Nano (rfdetr.RFDETRSmall/RFDETRNano), exporta 384/448/512
   fp32+fp16 a D:\futbol-bot\apps\gimbal-director\models\v4_small y v4_nano con clases.json, y medilos con bench.mjs en CPU
   (ms, RSS, recall de balon dia/noche) junto a v3 Medium 448. Deja la recomendacion (esperada: Nano para el gimbal) y que
   main.mjs/la app permitan elegir v4_nano.
2. Meta < 3% de pelota fuera de cuadro a 20-30 det/s: calibrar prediccion con partidos completos de D:\futbol-bot\cache
   (separando calibracion/validacion por partido) y reportar la tabla det/s vs % fuera.
3. Revisar que el zoom de busqueda y 60 c/s (ya implementados) tengan tests y documentacion para probar en el iPhone; la app
   iOS se compila en GitHub (repo privado Shinbito/cerritos-camera-ios, carpeta D:\cerritos-camera-ios): si cambias Swift,
   copialo tambien ahi (Claude hace el push).
Al final reescribe tareas/ENTREGA_GPT_VIVO.md (corto).
4. (usuario) Grabacion local del iPhone a la MAXIMA calidad y fps: CORRECCION DEL USUARIO: graban en HD (1080p), NO en 4K (no les alcanza el disco). Dejar 1080p60 HEVC por defecto (HEVC
   ocupa ~la mitad que H.264 con la misma calidad), bitrate alto razonable; 4K solo como opcion en ajustes, apagada. Copiar el Swift cambiado a D:\cerritos-camera-ios (Claude hace el push y la compilacion).

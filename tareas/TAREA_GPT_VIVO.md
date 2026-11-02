# Tarea GPT: seguimiento en vivo en el Mac M1 (8 GB) — continuar el traspaso de Claude

Trabajas en `D:\futbol-bot-vivo` (rama vivo-mac). Escribe en espanol. NO hagas commits (Claude local revisa y comitea).
Lee PRIMERO `apps/gimbal-director/OPTIMIZACION_MAC.md` (traspaso con todo lo hecho, numeros y la lista priorizada) y
`apps/gimbal-director/live/FORMATO_DETECCIONES.md`. No toques `apps/lanzador/` (la interfaz la hace otro agente en otra rama);
la vista del Director va a consumir `/detecciones` segun FORMATO_DETECCIONES.md: no cambies ese formato sin anotarlo.

Haz la lista "Lo que falta" del traspaso en orden, en particular:
1. Una sola sesion ONNX en el Mac (8 GB): `main.mjs` detecta para todas las camaras con prioridad a la del gimbal y alimenta
   el seguimiento (crearSeguidor/prediccion.mjs); que no haga falta correr prueba_gimbal.mjs en paralelo.
2. Migrar `main.mjs` a `detector.mjs` (clases por nombre desde clases.json; el bug de indices [1,2,7,8] debe desaparecer).
3. Entrada por MJPEG del receptor (`fuente_mjpeg.mjs`) en vez de GetSourceScreenshot (este queda solo de respaldo), y publicar `/detecciones`.
4. Preparado de imagen barato (sharp concurrency(1) o pedir 960x540 al receptor).
5. Terminar los bench de 384/448/512 (y 416) con recall de balon dia/noche, y exportar v4 (`Scripts/exportar_onnx.py`;
   venv D:\futbol-bot\venv). Si la GPU esta ocupada, anota que los ms son pesimistas.
6. Medir la latencia cuadro -> orden al gimbal antes/despues.
`npm test` en live debe pasar; agrega tests para lo nuevo. Actualiza OPTIMIZACION_MAC.md (seccion "Hecho por GPT") con
numeros, archivos cambiados y el paso a paso para probar en el M1. Al final escribe `tareas/ENTREGA_GPT_VIVO.md` (resumen corto).

## ACTUALIZACION (pedido del usuario): bajar MUCHO el % de tiempo con la pelota fuera de cuadro
Hoy, con prediccion, a 10 det/s la pelota queda fuera del cuadro 9.8% del tiempo (15 det/s: 6.6%). El usuario quiere que
sea MUCHO menor. Meta: < 3% a la velocidad realista del M1 (20-30 det/s) y lo mas bajo posible a 10-15 det/s.
- Calibra y valida con MUCHO mas que el clip de 41 s: hay detecciones de partidos completos en D:\futbol-bot\cache\*\detecciones.parquet
  y pelota.parquet (ej. cuervos_vs_3_leches_0s-1315s__v3, whisky_vs_union_la_villa_400s-890s, pulpos_vs_cuervos). Simula
  el gimbal como un recorte que se mueve sobre el cuadro completo, separa calibracion y validacion por partido.
- Ideas: sintonizar Kalman (ruido de proceso/medicion, aceleracion), latencia compensada medida, zona muerta y ganancia
  segun la velocidad de la pelota, apuntar con margen hacia donde va el juego (sesgo hacia el arco/la direccion del ataque),
  objetivo combinado pelota + centro de jugadores cercanos, reacquisicion rapida, y limites de velocidad del gimbal reales.
- Reporta en OPTIMIZACION_MAC.md la tabla % fuera de cuadro y error medio vs det/s (10, 15, 20, 25, 30) y latencia, antes/despues.

## ACTUALIZACION 2 (pedido del usuario): al perder la pelota, abrir a gran angular para encontrarla
La app iOS (`apps/iphone-obs/ios/CerritosCamera/CameraService.swift`) hoy usa solo `.builtInWideAngleCamera` (1x), sin zoom.
Implementa "zoom de busqueda":
1. iOS: usar `.builtInDualWideCamera` (iPhone 12 tiene ultra gran angular; respaldo a wide si no existe) para que
   videoZoomFactor 1.0 = ultra gran angular (0.5x) y 2.0 = normal (1x); cambiar con `ramp(toVideoZoomFactor:withRate:)`
   para que sea suave en la transmision (sin salto de lente brusco). Mantener la grabacion local funcionando.
2. Protocolo: comando nuevo receptor -> iPhone (ej. `ZOOM <factor> <rate>`) en `apps/iphone-obs/protocol/CCAM-v1.md`
   (actualiza fixtures/tests), soportado en `apps/iphone-obs/windows-python/recibir_iphone.py` con un endpoint local
   HTTP (ej. POST /zoom) que use el seguimiento. El iPhone informa el zoom actual en sus metadatos/estado.
3. Seguimiento (prediccion.mjs / lazo del gimbal): estados SIGUIENDO -> PERDIDA (la prediccion sigue unos cientos de ms)
   -> BUSCANDO (abre a gran angular; el detector mira el cuadro amplio; el gimbal deja de moverse o va al centro de los
   jugadores) -> REENCONTRADA (apunta a la pelota y vuelve a 1x con rampa mientras la centra). Histeresis para no hacer
   zoom in/out nervioso; tiempos configurables. Convertir coordenadas segun el zoom actual (el campo de vision cambia).
4. Simulacion: agrega el modo zoom al simulador (recorte mas grande al buscar) y reporta cuanto baja el % fuera de cuadro
   y el tiempo medio para reencontrar la pelota.
La app iOS no se puede compilar aqui: deja el codigo Swift revisado con cuidado y los pasos para compilarla en el Mac con Xcode.

## ACTUALIZACION 3 (URGENTE, pedido del usuario): la imagen del gimbal en OBS se va ATRASANDO con el tiempo + subir a 60 fps
Sintoma: grabando/transmitiendo en OBS con la camara del gimbal, el retraso CRECE durante el partido. Con la imagen atrasada
el operador no puede seguir la pelota a mano (se pasa de largo) y el automatico tambien llega tarde.
Revisa la cadena iPhone (CameraService.swift, ACK por cuadro) -> recibir_iphone.py (/stream.mjpg, ThreadingHTTPServer) ->
OBS (fuente Navegador http://127.0.0.1:8090/ o Fuente multimedia con stream.mjpg) y tambien el ffmpeg del VAR y el detector,
que leen el mismo stream. Sospechas a comprobar con mediciones:
- /stream.mjpg escribe cada cuadro con wfile.write bloqueante: si el cliente (OBS/navegador/ffmpeg) consume mas lento que
  30-60 c/s, los cuadros se acumulan en el buffer de envio TCP (en Mac/Windows se autoajusta a varios MB) y el retraso crece
  sin limite. Arreglo: por cliente, SO_SNDBUF chico y SALTAR cuadros si el cliente va atrasado (enviar siempre el ultimo,
  nunca encolar); un hilo/escritor por cliente con "solo el ultimo cuadro pendiente".
- La Fuente multimedia (ffmpeg) de OBS con MJPEG sin marcas de tiempo asume un fps fijo y acumula buffer: documentar que se
  use la fuente Navegador, o configurar la multimedia sin buffer; probar ambas.
- El iPhone calienta (graba 1080p60 en local y ademas comprime JPEG para OBS): medir fps reales en el tiempo.
Haz una prueba de larga duracion (30+ min con un iPhone simulado/receptor falso y un cliente lento) que mida el retraso
(marca de tiempo del cuadro vs llegada) y demuestre que NO crece. Agrega test.
60 FPS: el usuario quiere 60 c/s. Sube el envio iPhone->PC a 60 c/s (targetFPS) si el enlace USB y el Mac lo aguantan:
el ACK por cuadro (stop-and-wait) limita: permite una ventana de 2-3 cuadros en vuelo sin perder la propiedad de no
acumular. Mide c/s reales y retraso a 60 vs 30, y deja configurable (60 por defecto si funciona). El buffer del VAR a 60
lo hace el otro agente (Director) en var.mjs: no lo toques.

# TOKQI Automático — prototipo para validar en Mac

## Qué está hecho

- Fuente Swift de TOKQI con entrada TCP local 127.0.0.1:8766, activación explícita del automático y prioridad del control manual.
- El automático sigue trabajando al cambiar el foco a OBS. El modo manual conserva la parada al perder foco.
- Órdenes proporcionales PAN/TILT con límite de velocidad, inversión de ejes y suavizado existente. Activa Movimiento suave en TOKQI para usar la rampa existente.
- Sin objetivo nuevo durante 650 ms: detiene el movimiento. El botón Detener automático deshabilita el seguimiento.
- Auxiliar Node para recibir imágenes de TRES fuentes OBS, detectar balón y contar jugadores/arqueros. Sin OCR, identidad, homografía ni análisis de jugadas.
- Selector con permanencia de 3 s, margen de 18 puntos y confirmación de 0,6 s. Pérdida de pelota: excepción tras 0,3 s y confirmación alternativa de 0,15 s. No cambia si ninguna cámara confirma pelota.
- Descarta imágenes vencidas y evita acumular cuadros. Exige resultados recientes de las tres cámaras antes de cambiar automáticamente; si el Mac es lento queda en observación y lo informa.

## Simulación: empezar aquí

Abre simulation/abrir.html, preferentemente en Safari del Mac. No instala nada ni mueve el gimbal ni cambia OBS. Pulsa Reproducir. Muestra tres encuadres virtuales, la salida elegida, puntajes y registro de cortes. Se pueden variar permanencia y margen.

Incluye IMG_1679.MOV: 41,003 s, 2460 cuadros, con detecciones reales leídas de cache/img_1679/detecciones.parquet. Se aplica un tracker causal de confianza y continuidad: no usa la trayectoria refinada offline ni cuadros futuros. Las cajas de jugadores se filtran a clases 1,2,7,8 y se eliminan duplicadas por IoU.

IMPORTANTE: son tres RECORTES del mismo video, no tres ángulos reales. El gimbal virtual usa la detección en la vista completa como referencia; esto permite inspeccionar el controlador pero no demuestra reacquisición real cuando el gimbal pierde su propio encuadre. El video original también tiene movimiento de cámara. Esta prueba NO mide rendimiento de inferencia, comunicación Bluetooth, sincronización USB ni calidad con tres cámaras físicas.

Resultados registrados en simulation/resultados.json. La primera corrida produjo 12 cortes, todos por pérdida del balón en el encuadre actual. Es una referencia inicial; hay varios cortes menores de 3 s por esa excepción, no una cadencia de realización ya afinada.

Si el navegador no decodifica MOV, usa Safari o selecciona una copia MP4 compatible del MISMO clip, sin recortes y conservando el tiempo. No se ha inspeccionado visualmente la reproducción en este entorno.

## Compilar TOKQI en el Mac

Requiere macOS 13+ y Swift 5.9+. Desde esta carpeta:

    bash Scripts/build-app.sh

Abre outputs/TOKQI Controller.app y conecta el gimbal. Todavía NO habilites Seguimiento automático hasta comprobar el auxiliar en observación. Este fuente no está restringido explícitamente a arm64; la compilación y el runtime en el Mac Pro concreto siguen pendientes.

## Auxiliar OBS en el Mac

Requiere Node 22 o posterior. Los paquetes están fijados en live/package.json. Desde live/:

    npm install
    npm test
    node main.mjs

Antes de arrancar, edita config.json con los nombres exactos de tus fuentes y escenas. Define OBS_PASSWORD en el entorno si OBS exige contraseña. La clave no se guarda en el proyecto. Activa el servidor WebSocket de OBS (v5). Cada escena debe mostrar una cámara. Mantén las tres fuentes USB activas incluso fuera del aire; comprueba que sus capturas son actuales. Mantén el audio de la transmisión en una fuente común para que los cortes no cambien el sonido. Iguala el retardo de las cámaras en OBS antes de usar el director.

La primera ejecución SOLO observa e imprime latencia, antigüedad del cuadro y puntajes. Si fresh/allFresh permanecen falsos, NO amplíes los tiempos para aparentar rendimiento: hace falta un detector más rápido o una ruta de captura más eficiente. Las capturas JPEG por WebSocket son una ruta de prototipo; no un plugin nativo optimizado.

Una vez comprobados los datos, para permitir cambios de escenas:

    node main.mjs --auto

Para conectar también el gimbal (activa además Seguimiento automático en TOKQI):

    node main.mjs --auto --gimbal

Comprueba inicialmente con velocidad baja e inversión de ejes ajustada. El gimbal usa SOLO la pelota de su propia cámara; si la pierde se detiene. No calcula jugadas ni usa los jugadores como objetivo de giro. El conteo de jugadores solo interviene en el puntaje de realización.

Si OBS está en una escena ajena a las tres configuradas, el auxiliar pausa los cortes y manda reposo al gimbal. Ctrl+C detiene el auxiliar. No se implementó reconexión automática de OBS: ante una desconexión, vuelve a iniciarlo.

## Modelo y límites actuales

Incluye models/rfdetr-medium.onnx, copia de la exportación v1 existente en etiquetado/_trabajo_noche/modelo/. Entrada 576x576, una pasada por imagen; CPU. No se ejecutó inferencia aquí y no se promete tiempo real de tres cámaras en el Mac Pro. El preproceso reproduce RGB/ImageNet y el fondo se excluye. La selección por consulta y NMS es una simplificación para uso ligero, no una réplica exacta del top-300 de entrenamiento.

No se ha compilado Swift ni probado OBS/Bluetooth: este entorno Windows no permite lanzar procesos y no tiene el hardware. Validación realizada: sintaxis JavaScript y 13 comprobaciones ejecutadas del motor de decisiones, más reproducción matemática de 2460 cuadros reales. No se ejecutó la reproducción audiovisual del simulador.

## Archivos principales

- Sources/TOKQIController/AutomationBridge.swift: entrada local y caducidad del objetivo.
- Sources/TOKQIController/BLEController.swift: aplicación directa de velocidades, prioridad manual y cancelación de paradas antiguas.
- live/engine.mjs: reglas independientes y tracker causal.
- live/main.mjs: OBS, detector y conexión a TOKQI.
- live/tests.mjs: pruebas del director.
- simulation/abrir.html y data.js: simulador sin dependencias.

Documentación primaria consultada: https://github.com/obsproject/obs-websocket/blob/master/docs/generated/protocol.md, https://onnxruntime.ai/docs/get-started/with-javascript/node.html y https://sharp.pixelplumbing.com/api-resize/.

Se trabajó en una copia aislada temporal. No se modificó D:/futbol-bot ni se usó la GPU.

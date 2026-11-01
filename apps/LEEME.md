# apps/ — transmisión en vivo (gimbal automático, director de cámaras, cámaras para OBS)

Rescatado el 01-11-2026 de la carpeta temporal de Windows, donde lo dejó GPT (se podía borrar sola).
Los archivos pesados (modelo ONNX de 120 MB y videos de la simulación) quedan en disco pero fuera de git.

| Carpeta | Qué es | Dónde corre | Estado |
|---|---|---|---|
| `gimbal-director/` | App TOKQI (control del gimbal M0X por Bluetooth) + auxiliar Node que mira 3 cámaras de OBS, mueve el gimbal hacia la pelota y cambia la escena | **Mac** (Swift/CoreBluetooth + Node) | Protocolo PAN/TILT probado a mano en el gimbal real. Lo automático: sin compilar ni probar |
| `iphone-obs/` | App iOS "Cerritos Camera" + plugin C++ de OBS **Windows** que recibe el video del iPhone por USB | iPhone + **PC Windows** | Sin compilar (faltan Xcode/firma y Visual Studio + SDK de OBS) |

## Revisión de Claude (gerente)

Comprobado: las 13 pruebas del director (`gimbal-director/live`) y las 14 del protocolo de cámara pasan.

### Problemas encontrados
1. **Arquitectura cruzada.** El director y el gimbal están hechos para el Mac, pero el plugin del iPhone es para el
   OBS de Windows. Las 3 cámaras tienen que entrar al MISMO OBS donde corre el director. Hay que decidir qué
   computador transmite en la cancha.
2. **Modelo viejo.** `models/rfdetr-medium.onnx` es la exportación v1 (la peor: mAP 0.34). Hay que exportar el v2 o el
   v4 (cuando exista; v4 usa clases `jugador`/`arquero` sin equipo: ajustar `main.mjs`, que filtra por clases 1,2,7,8).
3. **Velocidad.** RF-DETR Medium en CPU para 3 cámaras a 4 imágenes/s (12 por segundo) casi seguro no alcanza.
   Opciones: modelo más chico afinado con nuestro dataset, menos imágenes por segundo, o detectar en la GPU del PC.
4. **El gimbal solo sigue la pelota y se detiene si la pierde** (pasa seguido: es chica y se tapa). Falta seguir el
   centro de los jugadores cuando no hay pelota, para que no dé tirones.
5. **La simulación usa 3 recortes del mismo video**, no 3 cámaras reales: sirve para revisar reglas, no rendimiento.
6. **iPhone:** la app iOS necesita Xcode y firma (con cuenta gratis de Apple hay que reinstalarla cada 7 días).
   El OBS de este PC es 25.0.8 (2020): conviene actualizar a OBS 30 o más antes de compilar plugins.

### Alternativas más simples (a evaluar según dónde corra OBS)
- **Nikon D3500:** no necesita plugin. La utilidad gratis de Nikon (Webcam Utility) la soporta; la cámara debe estar
  en modo P, S, A o M. Aparece en OBS como "Dispositivo de captura de video".
- **iPhones en un Mac:** macOS usa el iPhone por cable como cámara (Continuity). Para varios iPhones a la vez, la
  opción probada es una app NDI en cada iPhone + plugin NDI de OBS con un router local.

## Probar en Windows (01-11-2026)
- **Cámara iPhone:** `iphone-obs/windows-python/recibir_iphone.py` hace lo mismo que el plugin C++ pero sin compilar
  (Python, sirve con OBS 25). Probado: habla con el servicio de Apple y ve el iPhone por USB; la recepción CCAM + ACK +
  MJPEG se probó con un iPhone simulado. Falta: instalar la app `ios/` en el iPhone (Xcode en el Mac) y probar video real.
- **Director:** `gimbal-director/simulation/abrir.html` ahora usa el MP4, que se reproduce en Chrome/Edge de Windows.
- **Gimbal:** este PC no tiene Bluetooth; el gimbal M0X es Bluetooth (no USB), se prueba en el Mac o con un adaptador
  Bluetooth USB.

## Seguimiento en vivo: revisión y mejoras de Claude (01-11-2026)
Probado de verdad en este PC (antes nada se había ejecutado):
- **El detector funciona** (`live/bench.mjs` con imágenes reales del clip): encuentra pelota y jugadores; las clases
  están bien (balón 3; personas 1,2,7,8). **Velocidad:** CPU 300-400 ms por imagen (no alcanza para vivo);
  **tarjeta de video con DirectML: 20-25 ms** (unas 40 por segundo). En el Mac usa CoreML (no medido aquí).
- **Programa completo** contra un OBS y un gimbal falsos (`live/simular_obs.mjs` + `config.prueba.json`):
  24 detecciones/s, 40 ms de retraso, órdenes continuas al gimbal y cortes de cámara.

Cambios en `live/`:
1. **Gimbal a ritmo fijo (20 veces/s) entre detecciones** con el nuevo `Seguidor` (engine.mjs): suavizado, zona
   muerta, límite de aceleración (sin tirones) y **adelanto según la velocidad de la pelota** para compensar el retraso.
2. **Sin pelota sigue el centro de los jugadores** (mediana de los pies); sin nada reciente se queda quieto.
3. La cámara del gimbal se detecta **la mitad de las veces** y se captura justo antes de detectar (imagen más nueva).
4. La escena al aire se consulta en segundo plano (antes, en cada detección).
5. Aceleración automática: DirectML (Windows) / CoreML (Mac) con respaldo en CPU. Clases configurables
   (`"clases"` en config.json, para el detector v4).
6. Director: con pelota perdida ya no corta antes de 1,5 s al aire (antes podía parpadear cada 2 s).
7. La pelota se pone un poco bajo el centro (`tiltTarget` 0.58) para ver más cancha.
8. Resumen cada 2 s (detecciones/s, retraso, qué sigue el gimbal) en vez de una línea por imagen.
21 pruebas (`npm test`).

### Probar en Windows
- Sin cámaras: `node simular_obs.mjs CARPETA_JPG` y en otra consola `node main.mjs --auto --gimbal --config config.prueba.json`.
- Con OBS real: hace falta **OBS 28 o más nuevo** (trae el WebSocket v5; el OBS 25 de este PC no). Tres "Fuentes
  multimedia" con videos de partidos sirven como cámaras de prueba.
- El gimbal real solo desde el Mac (TOKQI es Bluetooth/macOS) o con un adaptador Bluetooth en el PC.

## App del iPhone (Cerritos Camera): revisión de Claude (01-11-2026)
- Protocolo CCAM v1 igual al receptor (verificado leyendo el código; el receptor se probó con un iPhone simulado).
- Mejoras: 1080p si el iPhone puede (si no, 720p), 30 cuadros/s (antes 15), sin estabilización del iPhone (el gimbal
  ya estabiliza y la del iPhone suma retraso al seguimiento), enfoque/exposición/blanco continuos.
- `windows-python/recibir_iphone.py` ahora funciona también en el **Mac** (socket /var/run/usbmuxd).
- SIN COMPILAR: el proyecto Xcode lo escribió GPT a mano. En el Mac: abrir `ios/CerritosCamera.xcodeproj`, elegir tu
  equipo en Signing & Capabilities y correr en el iPhone conectado.

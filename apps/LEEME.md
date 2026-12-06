# apps/ — transmisión en vivo (gimbal automático, director de cámaras, cámaras para OBS)

**Director 7 (02-11):** cámaras persistentes por UDID con pantalla Asignar cámaras y corte bloqueado si falta imagen; repetición con límites y capas corregidos; planilla con cabecera negra, zona clara y pestañas/columnas según ancho. Partido completo incorpora animaciones configurables y resúmenes oficiales; cierre de grabación de 5 s configurable. YouTube registra el ID en el fixture. Highlights para Instagram vertical/cuadrado de hasta 90 s, sin subida a YouTube. Guía vigente: [USO.md](lanzador/USO.md). Evidencias y límites de hardware: [entrega Director 7](../tareas/ENTREGA_GPT_DIRECTOR.md). Sin commits ni GPU.

Rescatado el 01-11-2026 de la carpeta temporal de Windows, donde lo dejó GPT (se podía borrar sola).
Los archivos pesados (modelo ONNX de 120 MB y videos de la simulación) quedan en disco pero fuera de git.

| Carpeta | Qué es | Dónde corre | Estado |
|---|---|---|---|
| `gimbal-director/` | App TOKQI (control del gimbal M0X por Bluetooth) + auxiliar Node que mira 3 cámaras de OBS, mueve el gimbal hacia la pelota y cambia la escena | **Mac** (Swift/CoreBluetooth + Node) | Protocolo PAN/TILT probado a mano en el gimbal real. Lo automático: sin compilar ni probar |
| `iphone-obs/` | App iOS "Cerritos Cámara" + plugin C++ de OBS **Windows** que recibe el video del iPhone por USB | iPhone + **PC Windows** | Sin compilar (faltan Xcode/firma y Visual Studio + SDK de OBS) |
| `camara-nativa/` | Puente Swift: el iPhone como cámara nativa del Mac (Continuidad), sin app en el iPhone; mismo HTTP que `recibir_iphone.py` | Mac + iPhone con la misma cuenta de Apple | Compila con `bash camara-nativa/compilar.sh`; ver [LEEME](camara-nativa/LEEME.md) |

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

## App del iPhone (Cerritos Cámara): revisión de Claude (01-11-2026)
- Protocolo CCAM v1 igual al receptor (verificado leyendo el código; el receptor se probó con un iPhone simulado).
- Mejoras: 1080p si el iPhone puede (si no, 720p), 30 cuadros/s (antes 15), sin estabilización del iPhone (el gimbal
  ya estabiliza y la del iPhone suma retraso al seguimiento), enfoque/exposición/blanco continuos.
- `windows-python/recibir_iphone.py` ahora funciona también en el **Mac** (socket /var/run/usbmuxd).
- SIN COMPILAR: el proyecto Xcode lo escribió GPT a mano. En el Mac: abrir `ios/CerritosCamera.xcodeproj`, elegir tu
  equipo en Signing & Capabilities y correr en el iPhone conectado.

## VAR (01-11-2026): clip de los últimos minutos, desde el PC que transmite (Mac Pro)
Viene dentro de Cerritos (`lanzador/var.mjs`). No usa la grabación del iPhone (esa queda en Fotos y se ve después).
- **Cámaras:** por cada iPhone, un ffmpeg lee el video que ya llega al PC (`http://127.0.0.1:8090/stream.mjpg`, 8091…)
  y guarda siempre los **últimos 10 min** en tramos de 10 s (carpeta temporal, se borra al abrir Cerritos).
  Mac: comprime con la tarjeta (`h264_videotoolbox`). Cambiar los minutos: variable `CERRITOS_VAR_MIN`.
- **Al aire:** si OBS tiene el **Búfer de repetición** habilitado (Ajustes > Salida > Búfer de repetición, tiempo máx.
  ≥ 5 min), Cerritos lo enciende solo al conectar OBS y en cada VAR guarda también lo transmitido ("Al aire.mp4").
- **Sacar clip:** tecla **V** o botón **Pedir VAR** del Director de escena. Minutos: 30 s a 5 min (se
  elige en el Director o la revisión VAR). Queda en `~/Movies/Cerritos VAR/<fecha_hora>/iPhone 1.mp4 …`.
- **Revisión VAR:** ángulos lado a lado sincronizados (terminan juntos), ±5 s, cámara lenta ½, cuadro a cuadro,
  clic en el nombre para agrandar un ángulo, «Abrir carpeta».
- **Requisito en el Mac (una vez):** `brew install ffmpeg`. Sin ffmpeg Cerritos funciona igual, pero sin VAR (lo avisa).
- **Probado en Windows** con 2 cámaras simuladas (mismo formato que el receptor del iPhone): clip de 30 s de las dos
  cámaras en 1,1 s, H.264 a 30 cuadros/s, sincronizadas. **Falta probar en el Mac:** `h264_videotoolbox`
  con iPhones reales y el Búfer de repetición del OBS del Mac.

## Director de escena: estado final

Director con Grabar/Pausar, planilla, Google, MJPEG/SSE, VAR, biblioteca permanente y highlight automático. Sin controles ni pestaña Gimbal: el seguimiento sigue sin ventana y el control manual queda en TOKQI.

Instrucciones actuales: [USO.md](lanzador/USO.md). Para pruebas aisladas usar otro puerto: `node apps/lanzador/cerritos.mjs --sin-dispositivos --puerto 8319`; no cerrar la app del operador en 8099.

El seguimiento tiene un indicador de solo lectura sobre su cámara: dirección e intensidad, estado, pelota y predicción. Añadir `?demo=1` permite verlo sin hardware. Revisión VAR maximizada del clip elegido y prueba reproducible de exportación real: `powershell -NoProfile -File apps/lanzador/probar-media.ps1`.

## Partido completo y YouTube (Director 6)

El entretiempo pausa inmediatamente la grabación local; al iniciar 2T vuelve a grabar. La planilla usa los componentes del admin del sitio: alineación y dorsal, gol con selector de asistencia, tarjetas, jugadas, arqueros y podio. Se abre al lado de las cámaras o en otra ventana. Las funciones sin endpoint del VPS quedan identificadas como locales en la pantalla. Un gol sin autor tiene contador de tres minutos y puede completarse después; el clip adopta el autor sin volver a emitirse.

El panel **Partido completo** agrega Recibir videos → Unir partido → Subir a YouTube, selección de cámara, privacidad y modo automático. Recibe bloques reanudables, verifica tamaño/SHA-256 y conserva los originales bajo `partido/`. Espera cierre de 1T y 2T antes de unir; copia sin recomprimir si los formatos coinciden y normaliza con VideoToolbox en Mac si difieren. Si entra otro fixture al aire, espera o interrumpe la unión y la vuelve a preparar después; las subidas conservan su sesión.

**Integración pendiente del otro agente:** [TRANSFERENCIA.md](iphone-obs/protocol/TRANSFERENCIA.md) propone el puente de archivos sobre el mismo túnel USB y la marca de cierre del periodo. El Director está implementado y probado con receptor falso; Swift y el receptor del iPhone deben incorporar ese contrato para recibir videos físicos.

YouTube necesita un cliente OAuth de escritorio en `lanzador/.local/youtube-client.json` y autorizar el canal desde el botón Conectar. El token de renovación se guarda en `.local/youtube-token.json`, con permisos de archivo privados en sistemas POSIX; `.local*/` está ignorado por git y nunca se sirve por HTTP. Callback normal: `http://127.0.0.1:8099/youtube/callback`, con PKCE y estado de un solo uso. No se usaron credenciales reales ni se subieron videos durante estas pruebas.

Guía completa y restricciones de auditoría/cuota: [USO.md](lanzador/USO.md). Tests: `node --test --experimental-test-isolation=none apps/lanzador/*.test.mjs`. Prueba real de unión CPU: `powershell -NoProfile -File apps/lanzador/probar-partido.ps1`. Capturas: `node apps/lanzador/capturas6.mjs` con servidor aislado en 8199 y Puppeteer instalado. El entorno actual impide iniciar Chromium; la igualdad visual final sigue pendiente, registrada en la entrega.

## Conectar YouTube: crear tu client_id en Google Cloud (paso a paso, 06-11-2026)

Sin client_id la app funciona igual que siempre (OBS transmite con la clave que pongas a mano y no se sube nada a
YouTube). Con client_id se activan **Subir a YouTube** y **Preparar transmisión en YouTube**. El client_id y su
secreto se guardan **sólo en este PC** (`.local/youtube-client.json`, ignorado por git); nunca van al repo.

1. Entra a <https://console.cloud.google.com/> con la cuenta de Google **dueña del canal** de la liga (o una que la
   administre) y crea un proyecto nuevo: menú de proyectos → **Proyecto nuevo** → nombre `Cerritos Director` → Crear.
2. **Habilitar la API:** *APIs y servicios → Biblioteca* → busca **YouTube Data API v3** → **Habilitar**.
3. **Pantalla de consentimiento** (*Google Auth Platform → Branding / Público*, antes «Pantalla de consentimiento de
   OAuth»): tipo de usuario **Externo**; nombre de la app `Cerritos Director`; correo de asistencia y de contacto tuyos.
   En **Público** deja la app en modo **Prueba** y agrega como **usuario de prueba** el correo con que vas a autorizar
   el canal. (En modo Prueba la autorización dura 7 días: si deja de subir, vuelve a pulsar Conectar; para que no
   venza hay que publicar la app y, para videos públicos, pasar la auditoría de YouTube — ver USO.md.)
4. **Permisos (Acceso a los datos):** agrega `.../auth/youtube.upload` y `.../auth/youtube.force-ssl` (este último sólo
   si vas a transmitir en vivo desde la app).
5. **Crear el cliente:** *Google Auth Platform → Clientes → Crear cliente* (o *Credenciales → Crear credenciales →
   ID de cliente de OAuth*) → Tipo de aplicación **App de escritorio** → nombre `Cerritos PC` → Crear.
   **No** elijas «Aplicación web»: la app usa la vuelta *loopback* `http://127.0.0.1:<puerto>/youtube/callback` con PKCE,
   que sólo aceptan los clientes de escritorio (cualquier puerto local sirve, no hay que registrar URIs).
6. Copia el **ID de cliente** (termina en `.apps.googleusercontent.com`) y el **Secreto del cliente** (`GOCSPX-…`).
   Google lo pide en los clientes de escritorio aunque no es un secreto real; igual no lo compartas ni lo subas a git.
7. En la app: **YouTube → Partido completo → Cliente de Google** → pega client_id y secreto → **Guardar cliente**.
   Alternativas: descargar el JSON del cliente y guardarlo como `apps/lanzador/.local/youtube-client.json` (en la
   app de escritorio: carpeta `local/` del usuario), o definir `CERRITOS_YOUTUBE_CLIENT_ID` y
   `CERRITOS_YOUTUBE_CLIENT_SECRET` antes de abrir Cerritos.
8. Pulsa **Conectar canal de YouTube** (sólo subir) o **Conectar para transmitir** (subir + en vivo). Se abre el
   navegador del sistema: elige la cuenta/canal correcto y acepta. Si Google avisa «app no verificada», pulsa
   *Configuración avanzada → Ir a Cerritos Director* (es tu propio proyecto). Al volver verás «Canal conectado».
9. **Transmitir en vivo (opcional):** el canal debe tener habilitado *Emitir en vivo* en YouTube Studio (la primera vez
   tarda hasta 24 h). Antes del partido pulsa **Preparar transmisión en YouTube**: la app crea la emisión (con la
   privacidad elegida), el stream RTMP y los enlaza, y deja la dirección y la clave **directo en OBS** (la clave no se
   muestra ni se guarda). Al iniciar la transmisión en OBS, YouTube sale al aire solo; al pararla, termina sola
   (o pulsa **Terminar transmisión**). El enlace `youtu.be/…` se envía a la liga en el aviso de «EN VIVO».
10. Para quitar el acceso: **Desconectar canal** borra el token local; **Olvidar cliente** borra el client_id. Para
   revocarlo también en Google: <https://myaccount.google.com/permissions>.

Pruebas (sin internet ni credenciales, con un Google falso local): `node --test apps/lanzador/youtube-oauth.test.mjs`.

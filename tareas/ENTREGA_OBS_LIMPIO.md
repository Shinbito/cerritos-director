# Entrega: grabación LIMPIA de OBS + Replay Buffer + marcador nativo de respaldo (TAREA_GPT_DIRECTOR_9)

Fecha: 02-11-2026. Worktree `D:\futbol-bot-obs`, rama `obs-limpio` (sale de `director-app`). **No hice commits.**
No toqué el OBS real de este PC: estaba cerrado y el 4455 libre. Todo lo de OBS se probó contra un **OBS falso**
(`apps/lanzador/obs-falso.mjs`, armado como `gimbal-director/live/simular_obs.mjs`). Lo de ffmpeg se probó de verdad
en este PC con la Radeon RX 9060 XT.

Pruebas: `node --test --experimental-test-isolation=none apps/lanzador/*.test.mjs` → **126/126** (111 de antes + 15 nuevas).

## Qué quedó

| Pieza | Archivo | Estado |
|---|---|---|
| Escena "Partido": cámara elegida + marcador, y el corte de cámara se hace dentro de ella | `obs-escenas.mjs`, `gimbal-director/live/main.mjs` | Probado con OBS falso |
| Grabación limpia con Source Record (Grabar/Pausar/VAR/entretiempo/fin, nombre según el fixture) | `obs-grabacion.mjs` | Probado con OBS falso |
| Sin el plugin: graba el programa y anota los tramos de Repetición/VAR para quitarlos | `obs-grabacion.mjs` | Probado con OBS falso |
| Perfil de OBS: HQ por hardware, hybrid_mp4, 60 c/s, búfer de repetición de 30 s, sin tocar el stream | `configurarPerfil` | Probado con OBS falso (Windows y Mac) |
| Replay Buffer: el clip con marcador ("Al aire") pasa a ser el ángulo principal de jugadas y goles | `produccion.mjs`, `media.mjs` | Tests de siempre pasan |
| Marcador + reloj nativos con ffmpeg y barras de gol desde gol-obs.html (respaldo para videos crudos) | `marcador-nativo.mjs` | **Probado de verdad** (ffmpeg + Edge sin ventana) |
| Cliente obs-websocket persistente (pedidos + eventos + reconexión) | `obs-cliente.mjs` | Probado con OBS falso |
| Prueba de punta a punta | `probar-obs-limpio.mjs` | Funciona con OBS falso; con el real hay que pasar `--obs-real --si` |

## 1. Escenas en OBS

- **Partido** = las escenas "Cámara N" metidas dentro (se ve una sola) + el marcador `gol-obs.html` encima, que trae el
  marcador chico y las barras de gol. Si ya existe una fuente navegador con `gol-obs.html`, la reusa; si no, crea
  "Cerritos Marcador" (1920×1080, CSS `zoom:1.5` = el 1280×720×1.5 del VPS, `shutdown:false`). El marcador que estaba dentro de
  las escenas de cámara se oculta para que no salga doble.
- Cerritos arma Partido al conectar OBS y cada vez que relanza el director. Si al aire había una escena de cámara
  suelta, pasa el programa a Partido: la imagen es la misma, ahora con marcador.
- El director (`main.mjs`, con `escenaPartido` en su config) **corta prendiendo y apagando la cámara dentro de
  Partido**, sin cambiar la escena de programa. Primero prende la nueva y después apaga la otra, así no queda un cuadro negro.
  Mientras hay una Repetición al aire, la grabación limpia sigue mostrando la cámara en vivo. `/estado` del director
  ahora entrega `escena` (la cámara dentro de Partido) y `programa` (lo que está al aire).
- "Repeticion" y "VAR" siguen como estaban. Al volver de un VAR, Cerritos regresa al **programa** anterior (Partido)
  y no a la cámara. La ventana chica de la repetición usa la fuente de la cámara visible en Partido.
- Para volver al esquema anterior (una escena por cámara): `CERRITOS_ESCENA_PARTIDO=0`.

## 2. Grabación limpia (Source Record)

- Filtro **"Cerritos Grabación limpia"** (`source_record_filter`) puesto en la escena Partido. Se maneja por
  obs-websocket con `CallVendorRequest`, vendor `source-record`: `record_start` (con `filename` y `stop_existing`),
  `record_pause`, `record_unpause` y `record_stop`. Si esos pedidos fallan, se usa `SetSourceFilterSettings record_mode`
  (0 = nada, 1 = siempre). Saqué los nombres y parámetros del código del plugin (`exeldro/obs-source-record`, `source-record.c`).
- Calidad, independiente del stream:
  - Windows: el codificador por hardware del perfil (`amd_hevc` en este PC), CQP 18.
  - Mac: `apple_hevc` a 40 Mb/s (ABR; funciona en cualquier Mac).
  - Formato: el del perfil, `hybrid_mp4`. No se corrompe si se corta la luz; si alguien elige MKV, al terminar se pasa a MP4 sin recomprimir.
  - Si el filtro ya existía y el usuario lo ajustó a mano, solo se cambian la carpeta y el formato.
- Cuándo graba (sigue `GRABACION.deseado()`, igual que los iPhones):
  - **Grabar**: empieza.
  - **Pausar** y **VAR**: pausan, siguiendo en el mismo archivo.
  - **Entretiempo**, **fin** y **cambio de partido o de tiempo**: detienen, así 1T y 2T quedan en archivos separados.
  - Mientras dura el cierre de 5 s sigue grabando.
  - Si la versión de Source Record no tiene pausa, cada pausa cierra el archivo y el siguiente lleva número.
- Nombre de los archivos: `<carpeta del partido>/obs/<fecha> <Local> vs <Visita> - 1T limpio[ N] <hh-mm-ss>.mp4`. La hora
  evita pisar un archivo si OBS se reinicia con el filtro en "siempre". Al reconectar OBS se cierra el segmento y la siguiente
  orden abre otro. Índice: `<carpeta del partido>/.cerritos/obs-grabacion.json`.
- **Sin el plugin**:
  - El registro y la cabina avisan: "⚠ SIN Source Record: graba programa".
  - Se usan `StartRecord`, `PauseRecord`, `ResumeRecord` y `StopRecord`, con `SetRecordDirectory` y el nombre del fixture.
    El `FilenameFormatting` del usuario se restaura enseguida.
  - Con el evento `CurrentProgramSceneChanged` se anota cuándo estuvo al aire Repeticion/VAR (`outputDuration` de
    `GetRecordStatus`, que no cuenta las pausas): `quitar:[{desde,hasta,escena}]`. **Esos tramos del juego se pierden.**
  - `listaConcat()` arma la lista del concat de ffmpeg con `inpoint`/`outpoint`, sin recomprimir. El corte cae en el
    cuadro clave anterior, así que a cada tramo quitado le agrego 2 s (`CERRITOS_MARGEN_CORTE`).
- La cabina muestra `OBS conectado · grabación limpia REC/pausada/detenida`. El aviso completo queda en el registro y al pasar el mouse.

### Instalar Source Record (una vez por equipo)
Necesita OBS 30 o más nuevo (obs-websocket 5 viene incluido).
- **Windows:**
  1. Bajar el instalador de https://obsproject.com/forum/resources/source-record.1285/ (pestaña Download) y
     ejecutarlo con OBS cerrado. También se puede usar el zip: copiar `obs-plugins` y `data` dentro de `C:\Program Files\obs-studio`.
  2. Abrir OBS. Clic derecho en la escena Partido > Filtros > +: debe aparecer "Source Record".
- **Mac (Apple Silicon):**
  1. Bajar el `.pkg` de macOS de la misma página e instalarlo con OBS cerrado. Queda en
     `~/Library/Application Support/obs-studio/plugins/source-record.plugin`.
  2. Si macOS lo bloquea, ir a Ajustes del Sistema > Privacidad y seguridad > "Abrir igualmente".
  3. Abrir OBS y comprobar el filtro igual que en Windows.
- No hay que crear el filtro a mano: Cerritos lo crea y lo configura.
- Para que el plugin reciba Pausar por WebSocket hace falta una versión reciente (`record_pause`/`record_unpause` existen en el código actual).
  Con una versión vieja también funciona, pero cada pausa deja un archivo aparte.

## 3. Replay Buffer (clips con marcador)

- `sacarVar` ya llamaba `SaveReplayBuffer` para VAR, "Repetir jugada" y goles cuando OBS tenía el búfer encendido.
  En este PC el búfer estaba **apagado**. Ahora el perfil lo enciende (`RecRB=true`, 30 s, 2 GB) y Cerritos lo arranca al conectar.
- **Jugadas y goles**: el ángulo **principal** pasa a ser "Al aire" (con marcador y gráficas); las cámaras quedan como
  respaldo y ángulos alternativos. En el VAR siguen primero las cámaras y "Al aire" va al final. Para volver a lo
  de antes: `CERRITOS_CLIP_AIRE=0`.
- Al armar el highlight o una repetición de gol con un ángulo "Al aire", **no** se agrega encima otra barra de gol
  (la grabación ya la trae).
- Límite: el búfer es de 30 s. Un VAR de más de 30 s tendrá "Al aire" solo de 30 s; las cámaras sí traen el clip completo.

## 4. Perfil de OBS por la app (`configurarPerfil`, al conectar OBS)

- **Salida simple:** `RecQuality=HQ`, `RecEncoder` = el de hardware (en el Mac `apple_hevc`; en Windows se respeta el de hardware que ya
  tenga, `amd_hevc` aquí), `RecFormat2=hybrid_mp4`, `RecRB=true`, `RecRBTime=30`, `RecRBSize=2048`.
- **No se tocan** `VBitrate`, `StreamEncoder`, `ABitrate` ni el servicio (los tests lo comprueban).
- **Salida avanzada:** `AdvOut.RecType=Standard`, `RecEncoder=com.apple.videotoolbox.videoencoder.ave.hevc` (o el id de AMD/NVENC), formato y búfer.
  La calidad avanzada (`recordEncoder.json`) no se puede fijar por WebSocket, así que se avisa.
- **60 c/s:** con `SetVideoSettings`, solo si no hay stream, grabación ni búfer activos. Si los hay, solo avisa, para no cortar la transmisión.
- **Si algo cambió:** el registro dice "cierra y abre OBS una vez (sin transmitir)". OBS lee el codificador y el búfer nuevos cuando
  reinicia sus salidas; por WebSocket no se puede forzar.
- En este PC (perfil "Sin Título") los valores ya coinciden con lo que dejó Claude, así que no cambia nada. Hay un test con ese perfil.

## 5. Respaldo: marcador nativo con ffmpeg (videos crudos del iPhone)

`node apps/lanzador/marcador-nativo.mjs entrada.mp4 salida.mp4 config.json` o `quemarMarcador()`.

- **Diseño:** el marcador chico de gol-obs.html a 1920×1080 (×1.5): negro #141414, amarillo #F7B618, gris #2A2A2A,
  rojo #E5564E. Las letras son Archivo cursiva 900 y Archivo 515, sacadas de las fuentes del sitio (variables) como TTF fijos
  `fuentes/marcador-*.ttf` (licencia OFL). Los anchos para ubicar las cajas están en `fuentes/marcador-anchos.json`.
- **Reloj:** se calcula con una expresión en función de `t`, sin generar imágenes. El cero es el saque marcado, se detiene en las pausas,
  muestra "· PAUSA", "VAR" en rojo y "ENTRETIEMPO"/"FINAL". `base` permite partir el 2T desde otro valor (por defecto 00:00).
- **Marcador:** cambia en el instante del gol (`gte(t,T)`) y muestra el destello GOL de 3 s.
- **Goles:** salen de la planilla (`/api/app/partido`: minuto, segundo, periodo; un autogol suma al rival).
- **Barras de gol:** las genera la página oficial `gol-obs.html?render=1&marcador=0` con Chrome/Edge sin ventana. Solo se generan los cuadros
  de los tramos de `window.momentosAnimados`; el tramo quieto copia el último cuadro. Se superponen en su instante.
  Para eso exporté `abrirCDP` de `diseno.mjs`.
- **Pausas:** no hay endpoint de eventos del timer en el VPS. Cerritos ahora **guarda cada cambio de estado del timer** en
  `<carpeta del partido>/.cerritos/timer.json` (`RegistroTimer`), y `pausasDesdeTimer()` los ancla al saque marcado.
  También se pueden poner las pausas a mano en la config. **Pedido al VPS:** `GET /api/app/timer/eventos?fixture=ID`
  (estado, periodo, segundos_base y hora de cada cambio), para los partidos que se grabaron sin Cerritos abierto.
- **Codificador:** se prueba de verdad con un cuadro (amf → nvenc → qsv; en el Mac VideoToolbox) y si no hay ninguno usa libx264.
  Bitrate igual o mayor al original (mínimo 20 Mb/s).
- **Medido en este PC** (Radeon RX 9060 XT, `hevc_amf`, video sintético 1080p60 de 25 Mb/s):
  - **15 s por minuto de video** sin barras.
  - **27 s por minuto** con una barra de gol (incluye abrir Edge y generar 318 cuadros).
  - 45 min ≈ 11–12 min más ~12 s por gol. El Mac no está medido.
- Evidencia: `tareas/capturas/obs-limpio-marcador-nativo.png` (1–1 después del gol de visita, "2T 00:34" tras una pausa de 6 s,
  barra oficial "GOL DIEGO SOTO").

## 6. Para el orquestador (al juntar con `director-app` / el otro subagente)

- **YouTube y Reels usan la grabación de OBS:** `segmentosPartido(dirPartido, fixture)` devuelve `{1:[...], 2:[...]}`, prefiriendo
  los segmentos limpios. Cada uno trae `archivo`, `modo` y `quitar`.
  - Modo limpia: unir los archivos sin recomprimir, igual que ahora.
  - Modo programa: usar `listaConcat()` con `duracion` (de `sondear`) para quitar repeticiones y VAR.
  - Sin grabación de OBS (iPhone crudo): usar `quemarMarcador()`.
  - **No lo conecté a `partido-completo.mjs`** porque esa parte es del otro subagente.
- **Cambios chicos en archivos compartidos** (posibles choques al juntar):
  - `cerritos.mjs`: imports, bloque "OBS: perfil HQ…", `aplicarGrabacion`, `prepararVar` (programa), `fuenteVivo`, `REG_TIMER`, `/estado.obsGrabacion`.
  - `director.mjs`: línea `#conexion`.
  - `produccion.mjs`: "Al aire" principal y `config.principalAire`.
  - `media.mjs`: sin barra en el ángulo "Al aire".
  - `diseno.mjs`: `export` de `abrirCDP`.
  - `USO.md`: sección agregada al final.
  - `gimbal-director/live/main.mjs`: `escenaPartido`.
- `main.mjs` importa `../../lanzador/obs-escenas.mjs`. Revisé que el código sea válido (`node --check`), pero no lo ejecuté:
  en este worktree no está instalado `node_modules` de `live` (falta `ws`/onnx).

## 7. Qué falta y no se verificó

- **OBS real:** no lo toqué (consigna). Antes del partido, en el Mac y sin transmitir:
  `node apps/lanzador/probar-obs-limpio.mjs --obs-real --si`. Arma Partido, graba unos 12 s con pausa, una repetición y
  un corte, y muestra el archivo. Con eso hay que revisar a ojo:
  - que el CSS `zoom:1.5` del marcador cuadre en 1920×1080;
  - que Source Record grabe la escena anidada con el marcador.
- **Carga del Mac** con stream + limpia + búfer (3 codificaciones por hardware): sin medir. Script:
  `sh apps/lanzador/medir-obs-mac.sh <caso> 120 > obs-N.csv` (con `sudo` agrega la actividad de la GPU), en los tres casos que indica.
- **Source Record:** los pedidos WebSocket (`record_pause`/`record_unpause`) están en el código actual del plugin. Una
  versión vieja cae a cerrar y abrir archivos (probado con un OBS falso sin pausa).
- **Perfil:** los cambios hechos con `SetProfileParameter` (codificador o búfer) los toma OBS al reiniciarse una vez. Así funciona OBS.
- **Reloj del 2T:** por defecto el reloj del 2T arranca en 00:00, como el `momento()` de gol-obs.html. Si en vivo el 2T se muestra desde 23:00,
  usar `base: 1380` en la config.

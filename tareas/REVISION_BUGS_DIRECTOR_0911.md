# Revisión de bugs de Cerritos Director (09-11-2026)

Rama `revision-bugs-director-0911` (desde `director-app`). Sin merge, sin tocar `main` ni `director-app`, sin GPU,
sin cerrar el Director abierto en 8099.

## Qué se revisó
- `apps/lanzador/`: servidor `cerritos.mjs`, partido completo (`partido-completo.mjs`, `completo-api.mjs`,
  `partido-media.mjs`, `partes-media.mjs`, `partido-edicion.mjs`), editor de línea (`linea-editor.mjs`,
  `linea-media.mjs`), en vivo (`en-vivo-director.mjs`), YouTube (`youtube.mjs`), transferencias, VAR (`var.mjs`),
  clips/biblioteca (rutas de archivos), Chrome sin ventana (`diseno.mjs`), `media.mjs`, `auth-api.mjs`.
- `apps/escritorio/main.cjs` y `preload.cjs`.
- `apps/gimbal-director/windows/gimbal_ble.py` y servidores HTTP de `live/` (main.mjs, prueba_gimbal.mjs). Swift no.
- Arreglos recientes revisados y que siguen bien: formatos distintos al unir (aviso temprano en `linea-media`),
  pista de silencio para videos sin audio, botón de YouTube, cola entre partidos. El **aviso al cerrar** tenía
  huecos (ver hallazgo 2, arreglado).

## Hallazgos (por gravedad)

| # | Gravedad | Dónde | Qué falla / cómo se reproduce | Estado |
|---|---|---|---|---|
| 1 | Alta | `linea-editor.mjs` `compilar()` | El trabajo se marcaba ocupado DESPUÉS de `await quemador()` (lee la planilla). Doble clic en «Compilar» o compilar 2 partidos casi a la vez → dos ffmpeg sobre el mismo «Partido completo.mp4» y `ocupado=false` con uno todavía corriendo. | Arreglado `4944f49` |
| 2 | Alta | `main.cjs` aviso al cerrar + `partido-completo.mjs` | El aviso buscaba texto en `d.estado`: no veía «Quemando marcador…», «Recibiendo videos», compilación en cola, highlight compilando/subiendo. Tras un cierre forzado quedaba «Compilando la línea de tiempo» en disco y avisaba en cada cierre. Sin partido elegido `/partido-completo/estado` daba 400 y no veía nada. | Arreglado `7458838` |
| 3 | Alta | `cerritos.mjs` `pararTodo()` | Salir/cerrar ventana solo paraba los auxiliares. Los ffmpeg de compilar/unir/marcador y los Chrome sin ventana quedaban vivos en Windows (CPU 100 %, archivo a medio escribir). `/salir` no cancelaba el trabajo del partido completo. | Arreglado `f05e953` |
| 4 | Media | `diseno.mjs` `abrirCDP()` | Si Chrome no publicaba CDP (PC cargado) el perfil se borraba al tiro, fallaba (bloqueado) y quedaba en `%TEMP%` (~85 MB c/u). Renders cortados nunca se limpiaban. En la prueba de humo había 5 viejos en C:. | Arreglado `ad544a4` |
| 5 | Media (seguridad) | `cerritos.mjs` servidor | Sin chequeo de `Host`: con DNS rebinding una página de internet puede mandar `X-Cerritos` y leer/usar toda la API (estado, videos, grabación, subir, Salir). | Arreglado `c70be7b` |
| 6 | Media (seguridad) | `gimbal_ble.py` puerto 8766 | Una página web puede hacer POST a `127.0.0.1:8766` con líneas JSON en el cuerpo y mover el gimbal. Además cualquier conexión al cerrarse ponía pan/tilt en 0 (cortaba al director). | Arreglado `54eb505` |
| 7 | Media | `linea-editor.mjs` `bloque()` | Sin `total` válido el primer bloque cerraba el archivo (video cortado registrado como completo). Dos videos con el mismo nombre: el segundo pisaba al primero aunque estuviera en la línea. | Arreglado `4beb1e1` |
| 8 | Baja (seguridad) | `live/main.mjs`, `live/prueba_gimbal.mjs`, `gimbal_ble.py` 8767 | Mismo DNS rebinding que el #5 en los servidores 8095/8096/8767 (podrían cortar cámara, cambiar modo, detener el gimbal). | No arreglado (ver abajo) |
| 9 | Baja | `linea-editor.mjs` cola entre partidos | `colaGlobal` vivía en memoria: si se cerraba la app con compilaciones en cola, se perdían. | Arreglado en `director-final` (15-11): `cola-compilacion.json` en la carpeta de datos local; al reabrir, lo que esperaba parte solo y lo que compilaba queda «interrumpida». Prueba: `cola-persistente.test.mjs` |
| 10 | Baja | `diseno.mjs` `renderOficial` (barras de gol) | Las secuencias PNG por gol (`.cerritos/graficas/<clip>/`, hasta ~360 PNG 1080p) no se borran. Están en la carpeta del partido (D:), no en C:. | No arreglado |
| 11 | Baja | `partido-completo.mjs` `tick()` catch | Si el trabajo se cancela por cerrar la app, el estado dice «Esperando: hay otro partido al aire». Al reabrir ahora se corrige (hallazgo 2). | No arreglado (cosmético) |
| 12 | Baja | `partes-media.mjs` `sondearClaves` | ffprobe con timeout de 15 min no se registra para matarlo al Salir (solo lee; muere por timeout). | No arreglado |

## Commits (uno por bug)
1. `4944f49` Editor: «Compilar» reserva el trabajo antes de leer la planilla. Prueba: `marcador-resumen.test.mjs`
   «doble clic mientras se lee la planilla…».
2. `7458838` Aviso al cerrar: `PartidosCompletos.trabajoActivo()` (lo que corre en memoria) en cada trabajo de
   `/partido-completo/estado`; `main.cjs` lo usa; estado «en curso» viejo se pasa a «interrumpida» al reabrir;
   `estado()` lista trabajos sin partido elegido (y `clips-vista.mjs` maneja `actual:null`). Prueba:
   `fuente-partido.test.mjs` «aviso al cerrar: trabajoActivo…».
3. `f05e953` `procesos.mjs` anota ffmpeg/Chrome; `pararTodo()` cancela el partido completo y los mata. Prueba:
   `procesos.test.mjs`.
4. `ad544a4` `borrarPerfil()` también en el camino de error; `limpiarPerfilesViejos()` (>6 h) al arrancar.
   Prueba: `diseno.test.mjs` «Chrome sin ventana: el perfil temporal…».
5. `c70be7b` `hostLocal()` en `auth-api.mjs`; 403 si Host no es `127.0.0.1:PUERTO`/`localhost:PUERTO`.
   Prueba: `auth-api.test.mjs`.
6. `54eb505` `gimbal_ble.py`: corta conexiones que empiezan con un pedido HTTP; solo la conexión que mandó
   órdenes deja el gimbal quieto. Prueba: assert al importar + prueba asyncio manual (sin gimbal real).
7. `4beb1e1` `bloque()` valida total/offset y no pisa nombres repetidos («nombre (2).mp4»; el mismo tamaño se
   reusa). Prueba: `linea-editor.test.mjs`.

## Qué NO se arregló y por qué
- #8: los servidores de `live/` son de la parte del gimbal (otra rama/agente) y no se pueden probar con hardware
  aquí; el riesgo es bajo (necesita DNS rebinding activo). Arreglo sugerido: el mismo `hostLocal()` al inicio de
  cada `createServer` y en `http_estado` de `gimbal_ble.py`.
- #9: persistir la cola cambia el flujo de arranque (que la compilación parta sola al abrir); mejor decidirlo con
  el usuario.
- #10 a #12: bajos, sin pérdida de trabajo ni de disco C:.
- Swift (`apps/gimbal-director/Sources`) no se revisó a fondo (no se compila aquí).

## Pruebas
- `node --test --experimental-test-isolation=none apps/lanzador/*.test.mjs`: **219/219** (antes 213; +6 pruebas nuevas).
- `apps/gimbal-director/live`: `npm test` → 195 comprobaciones correctas.
- Humo: `node apps/lanzador/cerritos.mjs --puerto 8199 --sin-dispositivos` → `/estado` 200, Host
  `evil.example:8199` 403, POST sin `X-Cerritos` 403, `/partido-completo/estado` con `trabajoActivo`, `/salir`
  apaga (el puerto deja de responder). Al arrancar borró 5 perfiles viejos de Chrome en `%TEMP%`. El 8099 no se tocó.

## Cómo probarlo a mano
1. Compilar un partido y hacer doble clic en «Compilar»: el segundo queda «encolado», nunca dos barras a la vez.
2. Con una unión «Quemando marcador» o una compilación en cola, cerrar la app: debe preguntar «Seguir abierta /
   Cerrar igual». Sin nada corriendo, no pregunta (aunque antes se haya cerrado a la fuerza).
3. Compilar y apretar Salir: en el Administrador de tareas no deben quedar `ffmpeg.exe` ni `msedge.exe` sin ventana.
4. `curl -H "Host: x.example:8099" http://127.0.0.1:8099/estado` → 403.

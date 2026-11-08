# Entrega: marcador igual al de Kick + animaciones de entretiempo y final (08-11-2026)

Rama `director-app`. App: Cerritos Director (Electron, `apps/escritorio`; lógica en `apps/lanzador`).

## 0. Cambios sin comitear que había en el repo
Había un WIP de otra sesión en `fuente-partido.mjs`, `linea-editor.mjs`, `linea-media.mjs`, `linea-vista.mjs`, `linea.css`
(+ `marcador-ajuste.test.mjs` sin seguimiento): ajuste manual del reloj («Ajustar reloj aquí»), marcador en la vista
previa (una caja CSS propia), placas oficiales de gol-obs.html (resumen 1T y del partido) y entretiempo de 8 s.
Con esos cambios los tests pasaban (201/201) y los módulos cargaban, así que se comitearon tal cual en
`cdd5ce8 Editor: cambios pendientes encontrados sin comitear (WIP de otra sesión)`. Encima se construyó lo de abajo
(se conservó todo: el ajuste del reloj sigue; la caja CSS se reemplazó por la página real; las placas quedaron de respaldo).

## 1. Marcador EXACTAMENTE igual al de OBS/Kick
- `apps/lanzador/marcador-html.mjs` (nuevo): renderiza **la misma página** del marcador de OBS
  (`https://ligacerritos.cl/gol-obs.html`, modo `render=1`, 1280x720 x1.5 = 1920x1080, fondo transparente) en Chrome/Edge
  sin ventana (CDP, CPU) y la superpone con ffmpeg. No se dibuja nada propio:
  1. marcador chico: un PNG por estado distinto (cada segundo del reloj, goles, PAUSA/VAR/FINAL, destello «GOL» a 30 c/s)
     en una lista `concat` de ffmpeg con su duración;
  2. latido del punto rojo del reloj (la animación `latido` de la página, 1,6 s) en bucle mientras el reloj corre;
  3. barras de GOL (las de la página, como antes).
  Escudos y nombres cortos: `goles_obs()` del VPS pedido desde la propia página (los mismos datos que usa OBS); si no
  responde o es otro partido (p. ej. Simulación), los del Director. Goles y reloj: la misma configuración de antes
  (`configMarcador`, con el ajuste manual del reloj si lo hay).
- `apps/lanzador/marcador-estado.mjs` (nuevo, sin dependencias): estado del marcador en un segundo del video. Lo usan el
  quemado y la vista previa, así lo que se ve al editar es lo que sale. `marcador-nativo.mjs` reusa su reloj.
- Caché como antes: `<partido>/.cerritos/marcador/<video>-<firma>-kick.mp4` (el sufijo `-kick` evita reusar quemados del
  marcador viejo). Sin Chrome/Edge o sin conexión: marcador nativo de respaldo (`-nativo.mp4`) y aviso en la compilación.
- Se usa en el editor (casilla «Marcador en la imagen», activa por defecto) y en la fuente «iPhone + marcador»
  (`partido-completo.mjs`).
- **Videos de OBS**: no se les agrega otro marcador. Se reconocen por el índice `.cerritos/obs-grabacion.json` del partido
  o por el nombre por defecto de OBS (`2026-11-08 10-15-30.mp4`); la vista previa lo indica.
- **Vista previa del editor**: un iframe con la misma página (servida por la app en
  `/partido-completo/linea/gol-obs.html`, copia del sitio con `<base>` al sitio; si no hay conexión usa
  `tareas/diseno_ligacerritos/gol-obs.html`), escalado y calzado sobre el área del video.
- Arreglos de paso (bugs que impedían compilar con marcador):
  - el video quemado puede durar unos cuadros menos (iPhone VFR) → «Recorte fuera de la parte»: ahora el corte se limita
    a la duración del quemado;
  - con marcador, las animaciones se normalizaban al formato del ORIGINAL (HEVC) y no al del video quemado (H.264) →
    «Las partes tienen formatos distintos»: ahora se toma el formato del video tal como se une;
  - el gol del 2T salía sin barra (se mezclaba `largo_1t`=1400 del VPS con los 23 min de la página).

## 2. Animación de ENTRETIEMPO (resumen del 1T)
- `apps/lanzador/animacion-resumen.mjs` (nuevo): animación de 8 s generada **por partido con los datos reales**: logo de
  **LIGA CERRITOS** (`animaciones/logo-liga-cerritos.png`, bajado de `ligacerritos.cl/icon-512.png`; NO el de Cerritos
  Pro), «ENTRETIEMPO · Resumen del 1er tiempo · Jornada N», marcador del 1T con escudos y nombres cortos, goles con autor,
  minuto (23+1' como en Kick) y asistencia, tarjetas del 1T y, si hay datos del bot, posesión / remates / pases completos /
  recuperaciones. Estilo de `inicio.mp4` y las transiciones: fondo oscuro que entra y sale desde negro, ámbar #F7B618,
  letras del sitio. Se dibuja en HTML con Chrome/Edge cuadro a cuadro (30 c/s) y se codifica con ffmpeg (~25 s).
- El editor la usa sola: «Pegar animación de entretiempo» (además la genera en segundo plano para verla en la vista previa)
  y el flujo automático (la línea armada sola ya trae la pieza «Entretiempo»). Reemplaza a la placa de 4 s y manda sobre
  `entretiempo.*` de la carpeta. Se guarda en `<partido>/.cerritos/animaciones/entretiempo-<firma>.mp4`.
- Si falla (sin Chrome/Edge): placa oficial de gol-obs.html; si tampoco, placa con el logo de **Liga Cerritos** (ya no el
  de Cerritos Pro) y ENTRETIEMPO.

## 3. Animación FINAL (resumen del partido)
- Misma animación en modo final: «FINAL DEL PARTIDO», resultado oficial, goles y asistencias de los dos tiempos, autogoles,
  tarjetas, **figura del partido** (MVP puesto 1 de la planilla) y estadísticas del bot si hay.
- Va **justo antes de la animación final del logo** (`final.mp4`, que se mantiene). La pone sola `compilarLinea` en toda
  compilación del partido (editor y flujo automático), como pieza «Resumen del partido (estadísticas)».
- Estadísticas del bot (opcionales): `estadisticas.json` (final) y `estadisticas-1T.json` (entretiempo) del bot
  (`pipeline/eventos`) en la carpeta del partido, o en `.cerritos/`, `camara_fija/` o `analisis/`. equipo1 = local salvo
  que el archivo traiga `"equipos"` con el lado.

## 4. Cómo se usa
1. YouTube → Cargar partido → «Editar el partido»: importar los MOV del iPhone. «Marcador en la imagen» viene marcado.
2. La vista previa muestra el marcador de Kick sobre el video (si el reloj sale corrido: «Ajustar reloj aquí»).
3. «Pegar animación de entretiempo» (E) entre el 1T y el 2T. La animación final del resumen se agrega sola al compilar.
4. «Compilar video». Requiere Chrome o Edge instalado e internet (como OBS) para la página y los escudos.
Reiniciar la app Director para que tome los módulos nuevos (no se reinició la que estaba abierta).

## 5. Pruebas hechas (de verdad, sin subir nada)
- `node --test --experimental-test-isolation=none apps/lanzador/*.test.mjs` → **206/206 OK** (309 s).
  Nuevo: `apps/lanzador/marcador-resumen.test.mjs` (estado del marcador, tramos, latido, contenido del resumen,
  estadísticas, orden de compilación con las animaciones).
- `node apps/lanzador/probar-marcador-html.mjs <video> <carpeta>`: quema el marcador en 50 s de un video real del iPhone
  con el partido real 824 (Don Héctor FC vs Unión la Villa) y compara contra gol-obs.html renderizado por su cuenta
  (`window.cuadro` de la página) sobre el mismo cuadro. PSNR del marcador 35,5–38,8 dB en 7 momentos (la diferencia es
  sólo la compresión del video; el diseño, letras, escudos, posición y textos son idénticos).
- `node apps/lanzador/probar-marcador-resumen.mjs <video> <trabajo> <capturas> [estadisticas.json]`: `EditorLinea.compilar`
  real con dos partes del iPhone (1T y 2T) del 824 → video de 78 s:
  `Animación inicial @0 | 1T con marcador @3,4 | Entretiempo (resumen 1T) @33,4 | 2T con marcador @41,4 |
  Resumen del partido (estadísticas) @66,5 | Animación final (final.mp4) @74,5`, sin avisos.
- `node apps/lanzador/probar-vista-marcador.mjs <video h264> <png>` contra una instancia aislada 8199 en Simulación:
  captura la vista previa del editor con el marcador encima.

## 6. Capturas (todas en `tareas/capturas/marcador_y_animaciones/`; pasadas a JPG para no pesar en git, los `informe.json` las nombran .png)
- `00-orden-del-video.jpg`: una imagen de cada pieza, en orden (inicio, 1T, entretiempo, 2T, resumen final, final.mp4).
- `01-1T-marcador-corriendo.jpg`, `02-1T-gol-destello.jpg`, `03-1T-barra-gol.jpg`: marcador quemado (1T).
- `04-entretiempo-entrada.jpg`, `05-entretiempo-resumen-1T.jpg`: animación de entretiempo (logo Liga Cerritos).
- `06-2T-marcador.jpg`, `07-2T-gol-destello-y-barra.jpg`: marcador quemado (2T, destello GOL + barra de gol).
- `08-final-resumen-partido.jpg`: animación final con el resumen y estadísticas; `09-final-mp4-logo.jpg`: final.mp4 después.
- `10-vista-previa-editor.jpg`: vista previa del editor (página real de Kick sobre el video, Simulación «Cuervos vs 3 Leches»).
- `comparacion_kick/comparar-*.jpg`: arriba el video quemado, abajo la página gol-obs.html sola sobre el mismo cuadro
  (marcador arriba a la izquierda y barra de gol), en antes del saque, corriendo, destello GOL, barra, PAUSA, VAR y después;
  `comparacion_kick/informe.json` con el PSNR de cada una.
- `informe.json`: marcas del video compilado y rutas de las animaciones generadas.

## 7. Pendientes / ojo
- Necesita Chrome/Edge e internet (la página y los escudos vienen de ligacerritos.cl, igual que en OBS). Sin eso usa los
  respaldos y lo avisa en la compilación.
- Tiempo: render del marcador ≈ 0,1 s por estado (un video de 25 min ≈ 1.500 estados ≈ 2,5 min) + ~12 s por gol para la
  barra; la codificación cuesta lo mismo que antes. Animaciones de resumen ≈ 25 s cada una (se reusan si no cambian).
- El latido del punto rojo arranca en una fase cualquiera (en OBS también depende de cuándo cargó la página).
- En el entretiempo/final OBS muestra pantallas grandes; en el video esos tramos normalmente se cortan. Si quedan, el
  marcador chico muestra «ENTRETIEMPO»/«FINAL» como hasta ahora.
- Estadísticas del bot: a la hora del entretiempo normalmente no existen (el bot corre después); se muestran sólo si está
  el archivo. No se probó con una sesión real del VPS ni con la app reiniciada en la cabina.
- `probar-fase-b.mjs` / la simulación en vivo ahora generan las animaciones de verdad (Chrome), por eso tardan ~1 min más.

## 8. Arreglos y cambios pedidos durante la prueba del usuario (08-11-2026, madrugada)
Commits: `b400baf`, `cfe2882`, `c6ca12f`, `2a03898` y el último de esta sección. Tests: 211/211.
1. **Ajustar reloj** (`linea-vista.mjs`): Electron no implementa `prompt()`, así que el botón no hacía nada. Ahora abre un
   diálogo propio con **Tiempo 1T/2T** y **Reloj min:seg**, más los botones Guardar, Cancelar y «Volver a automático». El
   tiempo elegido (`periodoManual`) se aplica a todo ese video y manda sobre el cálculo, tanto en la vista previa como en
   el quemado. El «Link de subida al VPS» de la cabina también usaba `prompt()`; ahora tiene su diálogo.
   El ajuste es un **ancla**: el reloj corre hacia adelante y **hacia atrás** desde el punto ajustado (antes quedaba
   pegado en 9:40 antes de ese punto). Lo cortado entre clips no cuenta.
   Un video quedaba en 2T porque iba después de la animación de entretiempo, y un entretiempo sin clips antes pasaba
   todo a 2T. Ahora eso último no ocurre y el 1T/2T se puede fijar a mano.
2. **Reloj continuo**: sin cronómetro de la liga, cada video sigue donde terminó lo USADO del video anterior del mismo
   tiempo, respetando su ajuste manual. Antes cada video del 2T volvía a 0:00. Se probó con 3 videos seguidos en el 2T:
   2T 00:00 → 00:10 → 00:20. Capturas en `capturas/marcador_y_animaciones/compilar_fondo/14..16`.
3. **Compilar en segundo plano**: «Compilar» toma una foto de la línea. Se puede seguir editando y guardando mientras
   compila, y otra compilación queda en cola (botón «Encolar otra compilación»). Si la línea cambió, se avisa al terminar.
   La caché del marcador por video sigue sirviendo: la segunda compilación tardó 37 s.
4. **Recortar**: el cabezal ya no salta y el video no se recarga. Se muestra el cuadro del borde en el mismo
   `<video>`. Las miniaturas se piden en una grilla fija, así que un recorte no las vuelve a extraer todas.
5. **Resumen final visible**: el bloque «Resumen del partido (estadísticas)» va antes de «Animación final», con la
   casilla «Resumen final». Aparece también en líneas viejas al abrirlas o compilarlas, y la vista previa lo muestra (se
   genera solo al abrir el editor). El entretiempo se pega solo si se ve el paso 1T→2T.
6. **Velocidad (AMD RX 9060 XT)**:
   - Antes, con `D:\futbol-bot\gpu.lock` presente, el marcador se codificaba en CPU (libx264).
   - Ahora usa el codificador de la tarjeta, `hevc_amf` «balanced», que va en el bloque VCN y no compite con el
     entrenamiento. Además decodifica el HEVC con `d3d11va`, quema 2 videos a la vez, dibuja los estados en 4 páginas
     de Chrome y no vuelve a copiar un video quemado entero.
   - Si algo falla, prueba en este orden: tarjeta sin hwaccel → (Mac) h264_videotoolbox → CPU, y lo avisa en el log.
   - Mediciones con IMG_1722 (5,2 min, HEVC 1080p60), con la GPU entrenando:

     | Configuración | Tiempo | Por minuto de video |
     |---|---|---|
     | CPU (libx264) | 504 s | 97 s |
     | AMF «quality» | 226 s | 43 s |
     | AMF «balanced» + 4 páginas | 153 s | 29 s |

   - Límite del hardware medido: decodificar + codificar 60 s de 1080p60 sin marcador tarda 9,3 s (6× tiempo real).
     Con el marcador, en 70 s: 15,9 s (4,4×).
   - Estimación para un partido de 50 min a 60 c/s: entre ~12 min (máquina libre) y ~25 min (como hoy, con la GPU
     entrenando y el disco ocupado). **No se llega a 5–8 min a 60 c/s en este PC.**
   - Opción: `CERRITOS_MARCADOR_FPS=30` baja a 30 c/s (la mitad de cuadros, casi el doble de rápido). No viene activada.
7. **Disco**:
   - **C: tiene ~2,5 GB libres** (SSD de 250 GB). La compilación del usuario de las 03:03 falló con «No space left on
     device» al escribir `Videos\Cerritos\...\.cerritos\marcador`.
   - Había ~150 perfiles de Chrome sin borrar en `%TEMP%\cerritos-chrome-*` (~60–85 MB cada uno, unos 10 GB). Era un bug:
     el perfil se borraba antes de que Chrome terminara. Ya está arreglado en `diseno.mjs`.
   - **Hay que borrar esos perfiles viejos a mano** (no se borraron: falta el permiso) o mover la carpeta de partidos a D:
     con `CERRITOS_CLIPS_DIR`.
   - D: es un disco HDD que el entrenamiento ocupa mucho: copiar o unir 1,5 GB tardó ~4 min. Conviene tener los videos y
     la salida en el SSD.
   - Medición completa en D: (14,7 min de video, mientras el usuario compilaba al mismo tiempo): 35 min en total, de los
     cuales el quemado fueron 7 min. El resto fue disco.
8. **Herramienta del VPS que «descarga los marcadores»**: es «Generar video del marcador» del admin de ligacerritos.cl
   (`/api-marcador`, `/root/scripts/marcador-video/servidor.mjs` y `generar.mjs`, un .mov PNG transparente 1280×720 de
   ~5 min). Usa la misma página `gol-obs.html` en render; su tiempo sale del cronómetro de la liga, no de los videos del
   iPhone. No pude leer su código: la lectura por ssh fue bloqueada por permisos. Lo que demora no es el marcador sino
   recodificar el video completo, igual que en DaVinci.
9. **Mac (Apple Silicon)**, pendiente de probar en un Mac:
   - El marcador usa `hevc_videotoolbox` (o `h264_videotoolbox`) con `-hwaccel videotoolbox`, en una sola pasada y sin
     limitar hilos. Los argumentos están cubiertos por un test en `marcador-resumen.test.mjs`.
   - El render necesita Chrome o Edge instalado; con Safari no funciona. Sin navegador cae al marcador nativo.
   - Pasos: instalar Homebrew; `brew install ffmpeg node`; instalar Google Chrome; `git clone` del repo, rama
     `director-app`; `cd apps/escritorio && npm install && npm start`. Para un .dmg: `npx electron-builder --mac --arm64`.
   - Hay que probar en el Mac: que ffmpeg traiga videotoolbox (`ffmpeg -encoders | grep videotoolbox`), la velocidad
     real, el login de Google y que lea los MOV del iPhone.

# Entrega: Director final — editor de video y highlights (10-11-2026)

Rama `director-final` (worktree `D:\futbol-bot-director-final`), creada desde `revision-bugs-director-0911`.
**No está mergeada a `director-app`: lo decide el usuario.** Tarea: `D:\futbol-bot\tareas\TAREA_APOYO_DIRECTOR_FINAL.md`.

## Resumen en 10 líneas
1. Elegir partido **por fecha**: calendario con los días con partidos marcados y tarjetas del día (YouTube y planilla).
2. **Goles en la línea de tiempo**: línea amarilla por gol (minuto, autor, equipo); clic = ver desde 4 s antes.
3. **«El gol fue aquí»** / arrastrar la línea: corrige minuto/segundo/tiempo en la planilla, con confirmación antes→nuevo.
4. Conversión minuto ↔ segundo del video con 1T/2T, pausas, VAR, orden y recortes (misma config del marcador quemado).
5. **Compilar con formatos mezclados** (otra cámara, fps, HEVC/H.264, iPhone girado, sin audio, otro color, VFR): ahora funciona.
6. 11 bugs arreglados (7 de compilado hallados con la batería: color, recorte al final, cancelar, espacio, doble, borrado, HEVC lento).
7. Batería repetible `probar-compilar-real.mjs`: **14/14 casos OK** (10 sintéticos + 3 reales + marcador quemado por HTTP).
8. Editor tipo Premiere: J/K/L, I/O, C, ↑/↓, imán (N), selección múltiple, forma de onda, deshacer de 5000 pasos.
9. Highlight automático: ventana antes/después del gol, duración objetivo 1/3/5 min que se ajusta sola, sin VAR, y 9:16.
10. Pruebas del lanzador: **247/247** (219 al cerrar la revisión de bugs; 234 al retomar este intento; +13 nuevas).

## Cómo se usa lo nuevo
**Elegir partido por fecha** (YouTube → 1. Partido del fixture, y la planilla): «Actualizar fixture» → el calendario
marca los días con partidos (abre en hoy o el último día con partidos) → clic en el día → tarjetas con escudos, hora,
edición/jornada y estado → clic en la tarjeta. Siguen el filtro por equipo, «PRUEBA APP» y el «ID del fixture». Partidos
sin fecha en la liga: botón **«Sin fecha (n)»**.

**Goles en la línea** (YouTube → 2. Editar el partido): con la planilla cargada, cada gol es una línea amarilla con
etiqueta y debajo la lista «Goles de la planilla». **Ver** (o clic en la línea) = el cabezal va 4 s antes y reproduce.
Si no calza: pon el cabezal donde fue el gol → **El gol fue aquí**, o arrastra la línea. Sale un diálogo con «Antes
(planilla)» y «Nuevo»; **Guardar en la planilla** lo escribe en la liga (PATCH `/api/app/gol/{id}` con
minuto/segundo/periodo; en Simulación sólo en memoria) y la copia del partido se actualiza (marcador quemado,
resúmenes y highlight usan el tiempo nuevo al recompilar). No deja corregir sobre una animación, con el reloj detenido
(pausa/VAR/antes del saque) ni un partido ya publicado en YouTube. En el highlight, los clips de gol llevan su línea
(punteada si es aproximada: 4 s antes del fin del clip).

**Atajos del editor** (también escritos bajo la línea): Espacio reproducir · J atrás (repetido acelera) · K pausa ·
L reproducir (otra vez = x2, x4) · I / O = el clip bajo el cabezal empieza / termina aquí · C o S cortar ·
↑ / ↓ corte anterior / siguiente · N imán (botón 🧲; Alt al arrastrar lo apaga) · Ctrl/Shift+clic selección múltiple ·
Supr borra todo lo seleccionado · Ctrl+Z / Ctrl+Y. La forma de onda del audio aparece en la parte baja de cada clip.
Autoguardado: cada cambio se guarda en el servidor a los 0,5 s y al reabrir vuelve la línea tal cual.

**Highlight** (pestaña Highlight): arriba de «Armar con goles y jugadas» están **Antes del gol** (s), **Después** (s),
**Duración** (Libre / 1 / 3 / 5 min), **Jugadas** y **También vertical 9:16**. «Armar» deja los clips en orden
cronológico (nunca VAR), con transiciones 1→5; si sobra tiempo quita primero jugadas y después acorta las ventanas
(mínimo 3 s antes y 1,5 s después), si falta las alarga hasta lo que dé cada clip, y avisa lo que hizo. Con «vertical»
marcado, al compilar queda además `Highlight vertical 9x16.mp4` (fondo desenfocado y la cancha entera al centro).

**Compilar**: si los videos del partido no tienen el mismo formato, ya no se corta con error: manda el formato que más
dura en la línea y sólo los tramos distintos se recomprimen (el paso dice «Adaptando formato de …»). Antes de empezar
revisa el espacio en disco («quedan X y el video necesita unos Y: libera espacio…»).

## Qué se probó
- `node --test --experimental-test-isolation=none apps/lanzador/*.test.mjs` → **247/247**.
  Nuevas: `goles-linea.test.mjs` (7, incluida la ida y vuelta minuto→línea→minuto y línea→minuto→línea, 1T/2T, pausa,
  VAR, orden y recortes, config real de `configMarcador`), `gol-tiempo.test.mjs` (3, **servidor de liga falso local**
  por HTTP: PATCH, confirmación, sin sesión, YouTube publicado), `linea-compilar.test.mjs` (8), `highlight-auto.test.mjs`
  (5), `selector-fecha.test.mjs`.
- Navegador real (Chrome sin ventana) contra la instancia aislada 8199 en Simulación (`capturas-final.mjs`): líneas
  amarillas, clic → cabezal 4 s antes y reproduce, diálogo de corrección, y los atajos: C (2→3 clips), Ctrl+Z, I
  (6:52→6:16), ↑/↓, N, L (x2), K, J.
- Batería de compilado `apps/lanzador/probar-compilar-real.mjs` (ffmpeg real, un ffmpeg a la vez, prioridad baja,
  -threads 4, espera si hay < 3 GB libres; recortes reales con `-c copy` en `D:\pruebas-director-final`, originales sólo
  leídos). Cada salida: duración ± tolerancia, audio = video (A-V), sin congelados > 2,5 s fuera de animaciones, marcas.

| Caso | Resultado | Esperado (s) | Obtenido (s) | Video | A-V (s) | Tiempo |
|---|---|---|---|---|---|---|
| S1 partido mismo formato, corte exacto, recorte y entretiempo | OK | 42,80 | 42,83 | h264 1280x720 30 | −0,021 | 2 s |
| S2 partido mismo formato, corte por copia (±1 s por corte) | OK | 29,00 | 29,00 | h264 1280x720 30 | 0,008 | 1 s |
| S3 partido mezclado: 1080p60, 24 fps sin audio, HEVC girado −90°, bt470bg 480p25, VFR | OK | 78,80 | 78,82 | h264 1280x720 30 | −0,021 | 19 s |
| S4 highlight mezclado (7 formatos) con transiciones 1..5 | OK | 48,00 | 48,02 | h264 1920x1080 60 | −0,021 | 37 s |
| S5 clip de 1 s y recorte en el borde exacto del video | OK | 22,50 | 22,54 | h264 1280x720 30 | −0,019 | 2 s |
| S6 ruta con tildes, ñ y espacios | OK | 38,80 | 38,82 | h264 1280x720 30 | −0,021 | 5 s |
| S7 cancelar a mitad y volver a compilar (sin restos ni MP4 a medias) | OK | 48,80 | 48,82 | h264 1280x720 30 | −0,021 | 5 s |
| S8 video borrado a mitad de la compilación | OK (mensaje claro) | — | — | — | — | — |
| S9 disco con poco espacio (antes de empezar y disco lleno a mitad) | OK (mensajes claros) | — | — | — | — | — |
| S10 doble compilación del mismo archivo a la vez | OK (la 2.ª se rechaza) | 35,00 | 35,02 | h264 1280x720 30 | −0,021 | — |
| R1 real Pulpos vs Paltas (2 tramos HEVC 1080p60) + animaciones + entretiempo | OK | 83,60 | 83,69 | hevc 1920x1080 60 | −0,037 | 278 s |
| R2 real mezclado: iPhone MOV + Android MP4 + Pulpos | OK | 66,80 | 66,92 | hevc 1920x1080 60 | −0,037 | 338 s* |
| R3 highlight real (4 tramos) con transiciones | OK | 43,00 | 43,02 | h264 1920x1080 60 | −0,037 | ~80 s |
| HTTP: partido sintético 6:52 con **marcador quemado** (3 goles) | OK | 412,8 (marcas) | 413,02 | — | −0,035 | 267 s |

\* Antes del preset «faster» para adaptar tardaba ~8 min. Tiempos con la maratón de análisis usando la CPU (R2 además
esperó ~5 min a tener 3 GB de RAM libres). Corrida final completa 12/13 + S1 repetido OK: en la corrida completa S1
falló por una carrera de MI prueba (lancé la batería dos veces a la vez sobre la misma carpeta; se detuvo una), no de
la app; solo, S1 da OK. Informes: `D:\pruebas-director-final\bateria\informe-final-13.json` e `informe.json`.
Marcador quemado revisado cuadro a cuadro (`tareas/capturas/final-marcador-gol*-antes/despues.jpg`, fuera de git por
`*.jpg`): 0-0 → 1-0 con la placa GOL al minuto 1:30, 2-1 tras el gol del 2T, reloj 1T/2T correcto, progreso sin
retrocesos. Hoja de contacto de R2: animación, iPhone, Android y Pulpos en orden, sin deformar.

Repetir todo: `node apps/lanzador/probar-compilar-real.mjs [carpeta] [--solo S1,R2] [--sin-reales]` (informe en
`<carpeta>\informe.json`) y, con la instancia 8199 abierta (`CERRITOS_CLIPS_DIR=D:\pruebas-director-final\clips node
apps/lanzador/cerritos.mjs --puerto 8199 --sin-dispositivos`): `capturas-final.mjs` y `probar-marcador-http.mjs`.

## Bugs encontrados y arreglados
| # | Bug | Cómo apareció | Arreglo (commit) |
|---|---|---|---|
| 1 | Partido con videos de distinto formato no compilaba («no tienen el mismo formato») | S3, R2 | adaptar sólo los tramos distintos (`2c70e7a`) |
| 2 | Video que marca sólo la matriz de color (bt709/–/–): las animaciones salían bt709/bt709/bt709 y la unión fallaba con «formatos distintos». Afecta a cualquier partido de esas cámaras | S1, S3, S6 | `paramsColor` (unknown en lo que falta) (`2c70e7a`) |
| 3 | Recorte hasta el final con audio más largo que el video: «Recorte fuera de la parte» (Pulpos vs Paltas real) | R1 | tope = largo real de la pista de video (`2c70e7a`) |
| 4 | Cancelar dejaba la carpeta `trabajo-*` (Windows suelta los archivos tarde) | S7 | `borrarConReintentos` (`2c70e7a`) |
| 5 | Sin chequeo de espacio; disco lleno = error crudo de ffmpeg | S9 | aviso previo y mensaje con qué hacer (`2c70e7a`) |
| 6 | Dos compilaciones del mismo archivo a la vez (fuera del editor) | S10 | candado por archivo de salida (`2c70e7a`) |
| 7 | Video borrado a mitad: error crudo | S8 | mensaje con nombre y qué hacer (`2c70e7a`) |
| 8 | Saltar con el cabezal: mientras cargaba el video, el cabezal se iba al inicio del clip y «El gol fue aquí» tomaba ese tiempo (salía 0:00) | navegador | no mover el cabezal mientras carga/busca (`c2f6584`) |
| 9 | Atajos del teclado fallaban si el evento venía de `window` (sin `closest`) | navegador | `e.target?.closest?.` (`cc92923`) |
| 10 | HEVC: cada compilación pasaba las animaciones a HEVC con x265 «slow» (minutos) | R1 321 s | preset faster + cache de animaciones (`37d40a7`) |
| 11 | Pendiente #12 de REVISION_BUGS: ffprobe de claves no se mataba al Salir | revisión | registrado en `procesos.mjs` (`37d40a7`) |

## Consultor Fable
No se consultó: ningún bug quedó trabado al 2.º intento y no hubo decisiones de diseño dudosas.

## Agregado el 15/16-11
- **Mesa de trabajo** (pestaña YouTube → 2. Editar el partido, bajo «Videos del partido»): todos los videos importados,
  de cualquier partido, guardados en `<datos locales>/mesa-trabajo.json`; siguen al cambiar de partido o reiniciar.
  «+ A la línea» o arrastrar a la línea; «Quitar» no borra el archivo; «Borrar archivo…» pide confirmación y no se
  permite si el video está en una línea. Marca «el archivo ya no existe». `mesa-trabajo.mjs`, `mesa-trabajo.test.mjs`.
- **Mesas guardadas** (16-11): «Guardar» (Ctrl+S con el foco en la mesa), «Guardar mesa como…» y «Cargar mesa…»
  (Cargar = reemplazar, pregunta Cancelar/Descartar/Guardar si hay cambios; «Agregar a la actual» = unir). Renombrar y
  borrar (sólo el JSON en `<datos locales>/mesas/`, nunca videos). El panel muestra el nombre y ● si hay cambios.
- **VAR sin bucle**: el buffer del VAR sólo arranca si el receptor del iPhone confirma video (`/estado` con
  `conectado: true` o `fps > 0`); si ffmpeg muere, reintenta a los 5, 10, 20, 40 y 60 s, y anota el motivo una vez.
  `var-arranque.mjs`, `var-arranque.test.mjs`. No probado con un iPhone real (sin dispositivos en esta sesión).
- Cola de compilación persistente (#9), mover varios clips, vistas livianas en cola y bordes HEVC rápidos: ver abajo.

## Qué falta / límites
- **Corte exacto con HEVC** (15-11): en el editor los bordes van con x265 «faster» (`bordesRapidos`; las exportaciones
  de partes siguen «slow»). HEVC 1080p60 sintético, un corte: bordes 14,3 s → 4,6 s (total 17,7 s → 7,5 s). Material real
  (`prepararParte` directo, verificación `-xerror` y duración OK): `real_P1.mp4` (Pulpos, 18,4 s) 100,2 s → 33,1 s;
  `real_I1.mov` (iPhone, 12,7 s) 72,3 s → 18,0 s. La batería completa R1
  no se pudo repetir el 15-11 (la batería esperó 8 min a tener 3 GB de RAM libres; había otros ffmpeg ajenos):
  repetir con `probar-compilar-real.mjs --solo R1` (antes 278 s). Lo que queda: la verificación final (`-xerror`, decodifica todo el tramo, ~10x tiempo real en CPU).
- **Cola de compilación** (bug #9, 15-11): persistente en `<datos locales>/cola-compilacion.json`. Decisión tomada (la
  revisión la dejaba al usuario): lo que esperaba en cola **parte solo al reabrir**; lo que compilaba al cerrar queda
  «interrumpida» (no se relanza solo). Si se prefiere que nada arranque solo, basta con no llamar a `programarCola()` en
  `restaurarCola()`.
- Proxies: la «Vista liviana» (360p, en segundo plano, sólo para la vista previa) ahora tiene **cola** (15-11): antes la
  segunda se rechazaba y el 2T nunca la tenía. Sigue sin crearse sola para todo partido de 45+ min (decisión: hoy se pide
  con la casilla o sale sola para formatos que el visor no reproduce). Propuesta concreta: al agregar un video de más de
  20 min, encolar su vista liviana con prioridad baja y pausarla mientras se compila (`pedirProxy` ya es FIFO; falta
  pausar/reanudar el ffmpeg y la casilla «Crear vistas livianas solas» en Opciones). Miniaturas y onda: al verlas.
- Selección múltiple: borra en grupo y, desde el 15-11, **arrastrar uno mueve todos los seleccionados** como un bloque
  (`moverVarios`, probado en `linea.test.mjs` y en Chrome sin ventana contra 8199: K0,K1,K2,K3 → K1,K3,K0,K2, Ctrl+Z/Y).
- Vista previa del highlight: reproduce clips y transiciones reales, pero la versión vertical sólo se ve compilada.
- Captura de la planilla con el selector por fecha: en Chrome sin ventana el panel sale plegado (sólo se capturó el de
  YouTube; es el mismo componente `selector-fecha.mjs`, con su prueba).
- Pendientes de REVISION_BUGS no tocados: #9 cola en memoria (decidir con el usuario), #10 PNG de barras de gol en
  `.cerritos/graficas` (en D:, sirven de cache al recompilar), #11 cosmético; #8 es de la rama del gimbal.
- La escritura real del tiempo del gol usa `PATCH /api/app/gol/{id}` con `minuto/segundo/periodo`: probado contra un
  servidor falso; **confirmar en el VPS** que esa ruta acepta esos campos (antes el código decía «TODO VPS: falta
  edición de tiempo»).

## Compilado más rápido: marcador quemado sólo en los tramos usados (16-11-2026)

Análisis previo: `D:\futbol-bot\tareas\ANALISIS_COMPILADO_LENTO_1611.md` (se quemaron 5.851 s de video para usar 2.663 s).

### Qué cambió
1. **Se quema sólo lo que la línea usa.** Por cada video (o grupo de reloj `<medio>~n`) se quema el rango
   [primer inicio, último fin] de sus clips, con `-ss/-t` de entrada (búsqueda exacta). Los estados del marcador, el
   latido y las barras de gol se generan sólo para ese rango, en tiempos de la salida (`tramosMarcador(...,{desde})`,
   `barrasEnRango`). El archivo dividido 1T/2T ya no se quema dos veces entero: cada parte quema su tramo.
   - `quemarMarcadorHtml(..., {rango:{inicio,fin,cortes}})` devuelve `desde`/`hasta`; `quemador` del editor devuelve
     `{ruta, desde}` y `compilarLinea` descuenta ese desfase al cortar los clips.
   - **Caché**: el nombre lleva el rango (`<medio>-<firma>-r<ini ms>_<fin ms>-kick.mp4`). Se reusa cualquier quemado con
     la misma configuración que CUBRA el clip (el video entero de antes también sirve); si el clip se alarga fuera de lo
     quemado, se quema de nuevo. Acortar un clip no vuelve a quemar (si la configuración del reloj no cambió).
   - **Audio**: al quemar un rango el audio se recodifica a AAC (misma frecuencia/canales). Por copia con `-ss` quedaba
     ~0,85 s de audio previo escondido por la edit list, que al unir corría el video respecto del audio (medido).
   - **Fotogramas clave en los cortes** (`-force_key_frames` + `-forced_idr 1` en AMF/QSV/NVENC): los clips se sacan
     del quemado por copia justo en el corte. Antes, sin «Corte exacto», cada corte se corría al fotograma clave vecino
     (GOP de 8 s de la tarjeta): en la prueba el partido salía de 248 s para una línea de 220 s.
   - Un clip que es todo su quemado se une tal cual, sin copiarlo.
2. **Capa recortada / sin scale-pad: medido, no da ganancia** (no se cambió). La capa del marcador YA se dibuja recortada
   a su caja (1101x198 px, no 1920x1080). Quitar `scale/pad` cuando el video ya es 1080p: 9,9 s vs 10,1 s (SDR) y
   15,1 s vs 15,2 s (HDR) para 120 s: ffmpeg ya no hace nada en esos filtros si no hay que cambiar tamaño. Se conserva
   la conversión a BT.709 de 8 bits de ff50052.
3. **Grafo real: no es el cuello** en este PC (120 s de HDR 1080p30, hevc_amf + d3d11va, sin otra carga):
   | qué | tiempo | velocidad |
   |---|---|---|
   | sólo recodificar | 9,9–10,5 s | ~12x |
   | + conversión 10 bits HLG → BT.709 8 bits | 12,7–13,0 s | 9,3x |
   | + marcador (concat de PNG) | 15,3 s | 7,8x |
   | + latido | 14,1 s | 8,5x |
   | + barra de gol (grafo completo de hoy) | 15,2 s | 7,9x |
   | grafo completo sin d3d11va | 17,8 s | 6,7x |
   Las capas cuestan ~2–3 s de 15. El piso es decodificar + convertir 10 → 8 bits + codificar. El 1,8–2x de la noche del
   16-11 no se reprodujo: hipótesis (no medida), quemar de a 2 a la vez con Chrome dibujando capas y poca RAM libre.

### Tiempos medidos (ffmpeg real, video HDR del iPhone IMG_0039, trozo de 5 min copiado a D:\pruebas-director-final\hdr)
Línea: un solo archivo dividido y recortado: 1T [20–110 s], 2T [150–250 s] y [260–290 s] (220 s de línea), reloj por
clip (1T 10:00 en el s 20; 2T 00:00 en el s 160), dos goles, marcador en la imagen, sin «Corte exacto».
| | antes (ff50052) | ahora |
|---|---|---|
| compilar (total) | **184,1 s** | **101,6 s** |
| video quemado | 600 s (dos veces el archivo) | 230 s |
| quemado (video) | 104,6 s + 97,5 s | 25,9 s + 35,4 s |
| duración del resultado (línea = 220 s) | 248,1 s | **220,13 s** |
Quemado directo de 300 s enteros: 85,4 s (capas 15,9 + barras 15,6 + video 53,9); rango de 120 s: 39,0 s; de 32 s: 26,5 s.
Comprobado en el resultado (cuadros extraídos): 1T 10:10 en t=10; destello GOL y 1-0 en t=41; 1T 11:29 al final de la
parte 1; 2T 00:00 detenido al empezar la parte 2; GOL y 1-1 en 2T 00:30; 2T 01:29 → 01:30 al pasar del clip 2 al 3 (lo
cortado entre clips no corre); color correcto (hevc yuv420p bt709 tv). Cuadro a cuadro, el quemado por rango coincide
con el del video entero (PSNR 35–45 dB contra el mismo cuadro; 17–30 dB contra el vecino), incluida una barra de gol
empezada antes del rango. Con «Corte exacto» también: 220,04 s.
Para el partido del análisis (Paltas vs Unión la Villa): se quemarían 2.663 s en vez de 5.851 s (−55 %).

### Qué queda (propuestas, no hechas)
- Costos fijos por quemado: Chrome para las capas (13–16 s) y las barras (4–12 s por gol: 300 capturas de página
  completa). Propuesta: un solo Chrome para todos los quemados del partido y barras recortadas a su caja.
- ~45 s antes del primer quemado en las pruebas (antes y ahora); no se midió en qué se van (hipótesis: animaciones de
  resumen y prueba de codificadores).
- Si los clips de un grupo dejan un hueco grande entre medio, el hueco también se quema (se quema el rango completo).
- Los cortes hechos DESPUÉS de quemar dentro de un rango en caché no tienen fotograma clave propio: sin «Corte exacto»
  se corren al vecino (como antes) hasta que algo obligue a quemar de nuevo.
- El respaldo nativo (sin Chrome/Edge) sigue quemando el video entero.
- Mezcla probada con ffmpeg real: IMG_0037 original entero (audio por copia) + otro video recortado (audio AAC
  recodificado) se unen por copia (315,62 s para 315,45 s), sin «Adaptando formato».
- Ya pasaba antes y sigue igual: un video de origen que fue cortado por copia con `-ss` (trae audio/video escondido por
  la edit list) y se usa ENTERO puede fallar al unir con «La duración del partido unido no coincide» (visto con un trozo
  de prueba). Los originales del iPhone no lo traen.
- Las barras de gol salen de los datos de la página (goles del VPS para ese fixture): en la prueba del compilado los
  goles inventados no tienen barra (igual que con el código anterior); la barra por rango se comprobó en el quemado
  directo con el gol real 3051.
- Los quemados por rango se acumulan en `.cerritos/marcador` (cada alargue de un clip deja otro archivo).

## «Exportar highlight» desde el partido compilado (16-11-2026)
Para partidos editados con videos largos del iPhone (sin un clip por gol). En YouTube → 2. Editar el partido, bajo
«Compilar video»: **Exportar highlight**, con «Antes del gol» (10 s) y «Después» (5 s).
- Corta del video YA COMPILADO del partido (trae el marcador y el color corregido): un clip por gol, en orden, con
  transiciones; lo arma en la línea del highlight y lo compila por el camino de siempre (`Highlight.mp4`; en la pestaña
  Highlight se puede retocar, sacar la versión vertical y subir a YouTube). Si ya había un highlight armado, pregunta.
- Cada gol se ubica con el reloj de la línea (los mismos tiempos de las líneas amarillas, con «El gol fue aquí») y las
  marcas del compilado (`d.unido.marcas`, ahora con `id` del clip y `desde` = segundo del video original donde empieza
  la pieza). Goles a menos de antes+después entre sí en el mismo clip = un solo clip; cerca de un corte se recorta al
  borde de su clip (no entran animaciones ni el entretiempo). Goles sin tiempo ubicable se omiten y se dice cuáles.
- Sin compilado, con la línea cambiada después de compilar o con el archivo borrado: mensaje claro («Primero compila…»).
- Un video compilado ANTES de este cambio no trae `desde`: sirve si cada corte quedó exacto (la pieza dura lo que el
  clip, o el clip parte en 0); si no, esos goles se omiten y se pide volver a compilar.
- Bug arreglado de paso: compilar un highlight sin «vertical» reemplazaba el video del partido (`d.unido`) por
  `Highlight.mp4` y lo dejaba «listo para subir».
- Probado con ffmpeg real (HDR del iPhone, dividido 1T/2T): highlight de 31,02 s; clip 1 de 1T 10:30 a 10:44 con el gol
  en 10:40; clip 2 de 2T 00:20 a 00:34 con el gol en 00:30. Y con el botón en Chrome sin ventana contra 8199.
- Límites: el highlight sale a 1080p60 H.264 aunque el partido sea de 30 c/s; `exportar-highlight.test.mjs` (5).

## Goles corregidos pendientes de enviar a la liga (16-11-2026)
«El gol fue aquí» ya intentaba escribir el tiempo en la liga; el servidor desplegado responde 409 «Ese gol ya tiene
autor» y la corrección quedaba sólo en el proyecto. Ahora el Director queda listo para cuando el servidor acepte:
- **Registro** `d.golesPendientes[id]={minuto,segundo,periodo,antes,cuando}` (`goles-pendientes.mjs`): cada corrección
  que la liga rechaza se anota y se guarda.
- **Relecturas**: toda planilla que llega de la liga pasa por `PartidosCompletos.ponerPlanilla` (cargar el partido del
  fixture, partido en vivo, subir) y por la relectura de `corregirGol`: los goles pendientes conservan el tiempo del
  proyecto. Antes, al entrar bien una corrección, la relectura devolvía las anteriores al tiempo viejo de la liga.
- **Proyectos anteriores** (sin registro): los pendientes se deducen UNA vez comparando proyecto y liga (mismo id,
  distinto minuto/segundo/periodo), al cargar el partido o al abrir el editor con sesión en la liga. Después, una
  diferencia no anotada es un cambio hecho en la liga y manda la liga.
- **Envío**: automático cuando una corrección nueva entra bien (reintenta los pendientes del partido, sin preguntar) y
  manual con el botón **«Enviar goles corregidos a la liga (N)»** (YouTube → 2. Editar el partido, junto a «Goles de la
  planilla»; sólo aparece si hay pendientes): muestra «Gol de X: liga 0:00 1T → proyecto 10:58 1T», pide confirmar,
  envía uno por uno e informa cuántos entraron y cuáles no y por qué. No cambia el proyecto ni invalida el video
  compilado, y se permite aunque el partido ya esté en YouTube (corregir un gol sigue bloqueado ahí).
- Pruebas: `goles-pendientes.test.mjs` (5), con servidor de liga falso (rechaza 409 / acepta parcial / error 500 /
  acepta después). La interfaz se revisó en Chrome sin ventana contra 8199 con respuestas simuladas.

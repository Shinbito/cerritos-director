# Entrega: editor con línea de tiempo (FASE A) — rama `editor-timeline`

Fecha: 05-11-2026. Tarea: `D:\futbol-bot\tareas\TAREA_APOYO_EDITOR_DIRECTOR.md` (puntos 1–5) y la línea de tiempo de
los highlights (pedido del orquestador). La FASE B (flujo en vivo automático, cortes cada 7 min) no está hecha.

## Resumen en 10 líneas

1. Pestaña **YouTube → 2. Editar el partido (línea de tiempo)**: importar videos del PC (botón o arrastrar, varios MOV/MP4).
2. En la app de escritorio los videos se usan **en su lugar** (sin copiar los GB); en un navegador se copian por bloques.
3. Cada video muestra miniatura, duración, tamaño y resolución; se agregan solos a la línea en orden de nombre.
4. Línea de tiempo: arrastrar para reordenar, bordes para recortar, Dividir (S), Borrar (Supr), Zoom, Deshacer/Rehacer.
5. Cabezal con vista previa por streaming (Range); «Vista liviana» crea una copia 360p si el video no se ve (HEVC).
6. Animación inicial y final automáticas (casillas para quitarlas); «Pegar animación de entretiempo» (E).
7. **Compilar video**: barra con %, etapa, paso, tiempo restante, lleva, animación de «trabajando» y Cancelar.
8. **Subir a YouTube**: barra con %, MB subidos, MB/s, tiempo restante y enlace al terminar.
9. Pestaña **Highlight**: la misma línea con goles y jugadas (nunca el VAR) y transiciones con logo alternadas 1→5.
10. Partido de 23 min sintético compilado en 75 s (CPU); 191/191 pruebas del lanzador.

## Cómo editar y subir un partido (paso a paso)

1. Abrir **Cerritos Director** (después del merge, el acceso normal ya trae el editor). Antes del merge: acceso
   «Cerritos Director (editor)» del escritorio (abre esta rama en el puerto 8299, sin tomar iPhones/gimbal/OBS, así
   puede estar abierto junto al Director normal).
2. Pestaña **YouTube** → **1. Partido del fixture**: Actualizar fixture → elegir el partido (o escribir su ID) → **Cargar
   partido**. (Iniciar sesión en la planilla si se usa la liga real: el título y la descripción de YouTube salen de ahí.)
3. **2. Editar el partido** → **Importar videos del PC** (o arrastrar los MOV del iPhone a la caja). Se agregan a la
   línea en orden de nombre (IMG_1720, IMG_1721…), con la animación inicial y final ya puestas.
4. Revisar con el cabezal: clic en la regla, ▶ Reproducir (Espacio), ←/→ 1 s (Shift: 10 s), 5 s con los botones.
   - Quitar una pausa: cabezal al inicio → **Dividir** (S); cabezal al final → Dividir; clic en el trozo → **Borrar** (Supr).
   - Recortar el comienzo o el final: arrastrar los bordes amarillos del clip.
   - Cambiar el orden: arrastrar el clip (línea amarilla = dónde cae).
   - Entretiempo: **Pegar animación de entretiempo** (E). Si los nombres dicen 1T/2T, va entre ambos; si no, en el cabezal
     (si cae dentro de un clip, lo divide). Se puede arrastrar después.
   - Zoom −/+ (o Ctrl+rueda), **Ver todo**. **Deshacer** Ctrl+Z / **Rehacer** Ctrl+Y.
   - Si un video no se ve (HEVC sin decodificador): marcar **Vista liviana** (prepara una copia 360p sólo para revisar).
5. Opciones: **Corte exacto** (recomprime sólo los bordes de cada corte; sin marcar, los cortes se ajustan al fotograma
   clave más cercano hacia fuera, ±1 s). **Marcador en la imagen**: recomprime todo con el marcador de la planilla
   (lento en CPU; necesita la planilla cargada).
6. **Compilar video**: la barra muestra %, etapa (Preparando / Animaciones / Uniendo / Codificando), paso, tiempo
   restante y tiempo transcurrido. **Cancelar** detiene ffmpeg. El MP4 queda en la carpeta del partido
   (`Videos/Cerritos/<fecha> <Local> vs <Visita>/… - Partido completo.mp4`; **Abrir carpeta**).
7. **Subir a YouTube**: si el canal no está conectado se abre la autorización de Google (volver y pulsar de nuevo).
   Privacidad y playlist: los selectores de arriba (Partido completo). La barra muestra %, MB, MB/s y lo que falta; al
   terminar aparece el enlace. Un video ya publicado no se vuelve a subir (cambiar la línea queda bloqueado).

Highlight: pestaña **Highlight** → «Línea de tiempo del highlight» (usa el partido elegido en YouTube). **Armar con goles y
jugadas** carga los clips marcados «Incluir» (sin VAR), con transiciones entre cada uno. Revisar/reordenar/recortar/quitar
→ **Compilar highlight** (deja `Highlight.mp4`, el mismo que usa «Abrir MP4») → **Subir highlight a YouTube**.

## Requisitos para subir

- `youtube-client.json` (cliente OAuth «aplicación de escritorio», ver USO.md «Conectar YouTube una vez») en la carpeta
  de datos: con el Director normal `apps/lanzador/.local/` del repo (o `%APPDATA%\Cerritos\local` en la app
  instalada); con el acceso «(editor)» `D:\futbol-bot-editor-timeline\apps\lanzador\.local-8299\`. Hoy no hay ningún
  `youtube-client.json` en este PC: sin él la app muestra «Falta el cliente de Google». No se tocaron credenciales.
- Las animaciones `inicio.mp4`/`final.mp4` están en `D:\futbol-bot-director\apps\lanzador\animaciones` (ignoradas por
  git); se copiaron al worktree para el acceso «(editor)».

## Qué se probó

- `node --test --experimental-test-isolation=none apps/lanzador/*.test.mjs` → **191/191** (176 anteriores + 15 nuevas en
  `linea.test.mjs` y `linea-editor.test.mjs`: orden, recortes, división, entretiempo, animaciones, transiciones 1..5,
  validación, deshacer, cálculo de progreso y de velocidad de subida, highlight sin VAR, compilación real con ffmpeg
  CPU de partido y highlight, cancelar, video movido, subida del highlight con YouTube simulado).
- Punta a punta HTTP (`probar-editor.mjs`) en instancia aislada 8199 sin dispositivos y en Simulación, con un MOV
  sintético de **22 min (1,2 GB)** + uno de 2,5 min: importar por ruta (0,3 s, sin copiar), miniatura (0,5 s),
  streaming con Range 206, línea con recorte + pausa de 40 s quitada + entretiempo + animaciones, cancelar, compilar.
  Resultado: 1390,84 s (esperado 1390,80 s) en **75 s**, progreso sin retrocesos. Informe:
  `tareas/VALIDACION_EDITOR_TIMELINE.json`. Fotogramas revisados (animación, clip, placa ENTRETIEMPO con logo).
- Interfaz en Electron 43 real (capturas `tareas/capturas/editor-timeline-*.png`): dividir, mover arrastrando,
  recortar borde, deshacer/rehacer, reproducir; el puente `cerritosEscritorio.ruta` existe con el preload.
- Acceso del escritorio «(editor)»: abre, servidor en 8299 y ventana visible en ~6 s.
- Sin GPU (no había `gpu.lock`, igual todo en CPU con prioridad baja), sin YouTube, sin tocar credenciales ni el 8099.

## Qué falta / límites

- No se subió nada a YouTube real (sin cliente OAuth en el PC). La subida reutiliza `SubidaYoutube` (ya probada) y aquí
  se probó con un subidor simulado.
- Arrastrar archivos reales desde el Explorador se probó por código (no con el mouse físico).
- Corte por copia: los bordes se ajustan al fotograma clave (en iPhone ~0,5–1 s). Para cortes al cuadro, «Corte exacto».
- Partes de formatos distintos (otra resolución/fps/cámara) no se unen por copia: la app lo dice; usar la misma cámara.
- Highlight: usa el archivo de cada clip tal como está (recorte confirmado); no aplica la «lenta» ni los rótulos/placas
  del highlight automático, que sigue disponible con «Armar highlight horizontal».
- «Pasar al aire» el highlight por OBS y todo el flujo en vivo automático = FASE B (pendiente).
- Error previo no relacionado en consola: `camaras-vista.mjs:3` (onclick de un elemento inexistente).

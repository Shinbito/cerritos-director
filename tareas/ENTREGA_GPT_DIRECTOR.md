# Entrega Director — TAREA_GPT_DIRECTOR_4

02-11-2026. Worktree `D:\futbol-bot-director`, rama `director-app`. Sin commits. Se conservaron los cambios previos; no se modificó `pipeline/`, no se usó GPU ni se cerró la instancia 8099. Las pruebas HTTP usaron 18199 sin dispositivos y una biblioteca dentro de la carpeta de pruebas.

## Punto 1 — segunda pasada revisada

Estaba terminada según la entrega y el log. Antes de continuar se ejecutaron sus pruebas: **58/58 casos del lanzador y 21 comprobaciones live**, todos correctos. Se mantuvieron el indicador de seguimiento sin controles, biblioteca, repeticiones A/B y highlight automático.

## Punto 2 — tercera pasada implementada

- VAR único, 30 s por defecto, duración configurable. Confirmación inmediata y modal a pantalla completa con «¿Quién pidió el VAR?»; elegir equipo marca el cronómetro después del pedido. Pulsaciones simultáneas no generan capturas adicionales.
- Reproductor HTML5 con controles normales, volumen, pantalla completa, 0,25/0,5/1×, espacio, ±5 s y coma/punto según fps. Pestañas de ángulo alineadas por el final. MANTIENE/PIERDE resuelven, cierran y vuelven a grabar; OBS opcional. Revisar un archivo no modifica el partido. Se puede acortar el clip activo sin crear otro VAR; aumentar la duración configura el siguiente pedido.
- Carpetas por fecha y equipos; nombres legibles, sufijos para repetidos. Índice, miniaturas y auxiliares en `.cerritos/`; recortes reemplazan el mismo MP4 y preservan originales en respaldo. Migración comprobada también para clips antiguos ya recortados y con varios ángulos. Los temporales nuevos se retiran tras archivarlos correctamente.
- Editor en un diálogo: vídeo grande, miniaturas, manijas de inicio/fin, tiempos y duración, Probar / Guardar / Cancelar.
- Búfer conserva timestamps y cuadros recibidos. Se corrigió la búsqueda imprecisa en TS: ahora se decodifica antes del recorte; también se limita la copia de OBS al tiempo pedido. Se muestran fps medidos, o «sin medir» si ffprobe falla.

Al cerrar este punto pasaban 60/60 pruebas; después se agregaron casos de migración, fallo de red, escudos, fuentes y reproductor.

## Punto 3 — rediseño implementado

Paleta oficial, Archivo cursiva 900 en títulos, Archivo 515 en etiquetas y Helvetica/Arimo en cuerpo. Las ocho fuentes WOFF2 están copiadas en la app y sus URLs son locales. HTML/CSS/JS separados y legibles; planilla en su módulo. Botones grandes con atajos G/P/V/A, indicador rojo pulsante y planilla con marcador, reloj, planteles y acciones. CSS para 1280×800 y 1920×1080, con ajustes por altura en el editor.

Descripción de todas las pantallas y límite de la revisión visual: [ENTREGA_GPT_REDISENO.md](ENTREGA_GPT_REDISENO.md).

## Verificado al finalizar

- **66/66 casos node:test** y **21 comprobaciones live**, sin fallos. Sintaxis de los módulos del navegador comprobada con `node --check`.
- HTTP real en 18199: HTML, CSS, JS, fuentes, estado y biblioteca; login mock, configuración del VAR y recuperación del error sin hardware. Instancia cerrada al terminar.
- FFmpeg real CPU: fuente de 25 fps → **49 cuadros / 1,927433 s**; fuente de 60 fps → **120 cuadros / 1,990233 s**, para recortes pedidos de 2 s. Datos en [VALIDACION_BUFFER_DIRECTOR.json](VALIDACION_BUFFER_DIRECTOR.json).
- Highlight real: **1920×1080, 60 fps, 8,183333 s**, con recorte confirmado, lenta, placas y concat.

```powershell
node apps/lanzador/cerritos.mjs --sin-dispositivos --puerto 8199
# http://127.0.0.1:8199/?demo=1
node --test --experimental-test-isolation=none apps/lanzador/*.test.mjs
npm test --prefix apps/gimbal-director/live
powershell -NoProfile -File apps/lanzador/probar-buffer.ps1
powershell -NoProfile -File apps/lanzador/probar-media.ps1
```

## Validación pendiente por el entorno

No se afirma validación visual completada: el navegador integrado devolvió «browser access host is unavailable»; Edge terminó con error de aplicación sin publicar CDP; la revisión automática rechazó usar Opera («Computer Use was not approved to use opera»). Se entrega descripción de pantallas, sin capturas inventadas. Falta confirmar visualmente ambas resoluciones y el aspecto de los controles nativos en Mac.

Siguen pendientes las pruebas físicas con iPhones/TOKQI/OBS, Google/admin real y la gráfica oficial con red. No se hicieron escrituras externas; fixtures de prueba disponibles según el VPS: 855/856/857. El fallback de highlight sí fue probado con FFmpeg real. Esos límites ya existían en la segunda pasada.

Coloca aquí `inicio.*` y `final.*` (un archivo de cada tipo, cualquier formato que FFmpeg lea, con o sin audio).
Puedes cambiar la carpeta en Partido completo o con CERRITOS_ANIMACIONES. Si faltan, la unión continúa.
El orden es inicio, 1T, resumen 1T, 2T, resumen final, final. Resúmenes y cierre de grabación: 5 segundos por defecto.

Editor con línea de tiempo: `inicio.*` y `final.*` se ponen solos al principio y al final (se pueden quitar).
«Pegar animación de entretiempo» pone la ANIMACIÓN DE ENTRETIEMPO con el resumen del 1T (8 s), generada por partido con
los datos reales (animacion-resumen.mjs): logo de LIGA CERRITOS (`logo-liga-cerritos.png`, el de ligacerritos.cl, no el de
Cerritos Pro), marcador del 1T, escudos, goles con autor/minuto/asistencia, tarjetas del 1T y, si están, estadísticas del bot
(`estadisticas-1T.json` en la carpeta del partido). Antes de `final.*` se agrega sola la ANIMACIÓN FINAL con el resumen del
partido (resultado, goles y asistencias, tarjetas, figura/MVP y `estadisticas.json` del bot si existe).
Se guardan en `<partido>/.cerritos/animaciones/`. Si no hay Chrome/Edge: placa oficial de gol-obs.html y, si tampoco,
`entretiempo.*` de esta carpeta o una placa de 4 s con el logo de Liga Cerritos y ENTRETIEMPO.
Transiciones del highlight: carpeta `transiciones/` (ver su LEEME.md).

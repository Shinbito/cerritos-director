# lote_02_noche_revisado: lote de deteccion de NOCHE corregido (listo para entrenar)

Es `lote_02_noche` con las correcciones de Claude (31-10-2026), revisando las 367 imagenes que nadie habia
mirado a mano (las 70 "(revisada)" ya estaban bien). 3 imagenes fuera (2 intros y 1 cuadro de lado).
Las imagenes NO se copiaron: `_annotations.coco.json` apunta a `../lote_02_noche/ARCHIVO.jpg`.

- 437 imagenes, 4671 cajas. Cambios: 438 de clase, 3 borradas, 9 agregadas.
- Se rehace con: `etiquetado/_revision_local/aplicar.py lote_02_noche` (lee `correcciones.json`).

| clase | antes | despues |
|---|---|---|
| jugador_a | 1317 | 1224 |
| jugador_b | 1445 | 1264 |
| banca | 777 | 965 |
| arquero_a | 147 | 175 |
| arquero_b | 150 | 192 |
| espectador | 247 | 260 |
| arbitro | 291 | 294 |
| balon | 296 | 297 |

Errores tipicos corregidos: gente parada detras de la linea (suplentes) marcada como jugador -> banca;
arqueros marcados como jugador (o de equipo cambiado); arbitro celeste/fluor marcado como jugador y al reves;
algun foco marcado como balon. Revision a nivel de hoja (4 imagenes 960x540 por vista, zoom en lo dudoso):
cajas chicas del fondo pueden tener errores que no se vieron.

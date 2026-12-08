Transiciones del highlight (entre cada par de clips). En la pestaña Highlight, «Transiciones» elige una, ninguna o que se alternen.

Las actuales (06-11-2026) son sobrias y suaves: 1 s, fondo oscuro de la marca que entra y sale desde negro, el logo de
Liga Cerritos y un solo gesto en ámbar con poca opacidad:
  1 fundido (leve acercamiento) · 2 línea bajo el escudo · 3 subida leve · 4 dos trazos que se acercan · 5 halo tenue.
Se regeneran con `python apps/lanzador/animaciones/generar_transiciones.py` (ajusta duración con `--duracion`).

Para reemplazarlas: pon aquí `transicion_1.*` ... `transicion_5.*` (cualquier formato que FFmpeg lea; la duración del
archivo es la de la transición) y vuelve a compilar el highlight, sin tocar código.
Si falta alguna, se usa la transición base: 1 s con el logo de Liga Cerritos con fundido.

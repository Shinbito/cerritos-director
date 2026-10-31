# Etiquetado - notas

## Que hice
- `preetiquetar.py`: saca cuadros de videos, los pre-etiqueta con el modelo actual
  (`pipeline/comun.py:cargar_modelo`) y corrige con reglas. Deja un lote COCO listo para subir a Roboflow.
- `lote_01/`: 155 imagenes (1920x1080) de 25 videos (edicion 9 fecha 1 y 2, edicion 8 final), ~45% de dia y
  ~55% atardecer/noche. Ver `lote_01/LEEME.md` para subirlo y revisarlo.
- `fuentes_lote_01.json`: lista de videos usados, con el color del arbitro de cada uno.
- No se usaron `IMG_1679.MOV` ni Whisky vs Union la Villa 560-760 s (evaluacion). Tampoco los clips crudos
  rojo vs franjas (IMG_1689, 1691, 1694, 1695, 1697, 1698) por si eran el mismo partido de Whisky.
- Nada se subio a Roboflow.

## Como correrlo (lote nuevo)
1. Copiar `fuentes_lote_01.json` a `fuentes_lote_02.json` y poner otros videos (o los mismos con otros
   tramos). `arbitro`: `celeste`, `fluor` o `auto`. `marcador: true` en los partidos editados.
2. GPU (de a un proceso; se puede cortar y retomar, guarda por video en `_trabajo/<lote>/`):
   `venv\Scripts\python.exe etiquetado\preetiquetar.py candidatos --lote lote_02`
3. CPU: `venv\Scripts\python.exe etiquetado\preetiquetar.py armar --lote lote_02 --n 150 --evitar lote_01`
   (guarda avances cada 25 imagenes). Si un cuadro sale malo (camara girada, borroso), ponerlo en
   `"descartar"` del JSON y volver a correr `armar`.
4. Copiar `lote_01/LEEME.md` al lote nuevo.

## Reglas que aplica
- Elige cuadros a >= 4 s entre si, sin casi-duplicados, priorizando: personas grandes o cortadas por el
  borde, personas de primer plano con poca confianza, arbitro, arqueros, balon, muchas personas, noche.
- Umbral 0.3; personas grandes/en el borde se aceptan desde 0.12 (marcadas como dudosas).
- Quita el marcador de los videos editados, cajas duplicadas (IoU > 0.55 o una dentro de otra).
- Arbitro solo si el color de la camiseta calza con el del arbitro del video (aprendido de las
  detecciones "arbitro" del modelo que no se parecen a ningun equipo, partiendo del color esperado).
  Si no, pasa al equipo mas parecido.
- jugador_a / jugador_b por color (KMeans de 2 equipos por video, voto por pixel de la camiseta).
- Jugadores con los pies fuera de la cancha en la mitad de arriba de la imagen -> banca (dudoso).
- Balon: confianza >= 0.3, tamano chico, no foco brillante arriba, con cancha cerca.

## Resultados medidos (revision visual de ~44 imagenes con cajas dibujadas)
- Ubicacion de cajas: buena; ~5% de problemas (duplicados de dos personas juntas, gente lejana sin caja).
- Clase: ~20% de las cajas de personas con clase mala. Lo que mas falla:
  - jugador_a/jugador_b cambiados (camisetas a rayas, petos sobre otra camiseta, blanco vs gris).
  - arbitro de noche/contraluz no reconocido (queda jugador_a); en Pulmone vs 3Leches el fluor del
    arbitro se parece al verde de un equipo.
  - gente en la orilla/fuera de la cancha quedando como jugador en vez de banca/espectador.
- Arbitro de dia en primer plano: casi siempre bien despues de las reglas (antes era el error principal).

## Problemas abiertos
- El color del arbitro de noche cambia mucho; seria mejor marcarlo a mano una vez por video.
- La clase "arco" no existe en el modelo: hay que anotarla a mano si se agrega.
- Paquetes nuevos: ninguno (usa opencv, pandas, numpy, scikit-learn que ya estan en el venv).

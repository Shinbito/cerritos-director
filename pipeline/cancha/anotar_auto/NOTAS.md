# Frente C2: anotacion semiautomatica de puntos de la cancha

Genera el dataset COCO keypoints `etiquetado/cancha_01/` (36 puntos de `pipeline/cancha/modelo_cancha.json`)
sin anotar a mano. Todo en CPU (OpenCV + numpy + scipy + scikit-image). Ver `etiquetado/cancha_01/LEEME.md`.

## Como correrlo (un partido)
```
python extraer.py "edicion 9/fecha 2/Paltas vs Pulmone.mp4" --marcador      # 1 lectura con leer_cuadros(): chico 960x540 a 6 fps, grande 1920x1080 a 1 fps
python lineas.py hojas NOMBRE                                                # (opcional) cuadros con muchas lineas
python buscar.py NOMBRE CUADRO                                               # (opcional) buscar la camara en un cuadro y mirar _busq0.jpg
python etiquetar.py NOMBRE                                                   # semillas de semillas.json -> semillas_H.json
python propagar.py NOMBRE --tramos "0-900,1700-2600" [--anexar]             # sigue la camara (3 fps), se re-ubica sola
python armar.py NOMBRE --sep 1.5 --max 150                                   # cuadros grandes: ajuste fino + puntos + filtro
python revisar.py previas NOMBRE                                             # hojas de 6 vistas previas para revisar
python coco.py                                                               # arma train/valid/test + vistas_previas
```
`descartar.json`: imagenes vistas malas (nombre_cuadro) que coco.py deja fuera.

## Como funciona
1. **Lineas**: top-hat de min(azul, verde) (el cemento rosado tiene poco de ambos, la linea blanca mucho; el amarillo
   de voleibol tiene poco azul y no sale), umbral segun el contraste del cuadro (sirve de dia y de noche), solo dentro
   de la zona de cancha (cemento rosado/anaranjado, el pedazo mas grande, sin casco convexo) y sacando zonas
   "llenas" (reja, follaje, camisetas) por densidad del esqueleto.
2. **Camara de 7 parametros** (x, y, z, giro, inclinacion, roll, foco) en vez de homografia libre: la homografia
   libre se iba a minimos locales con cizalle imposible. Limites fisicos: z 1.3-3.8 m, detras del lateral cercano.
3. **Calce**: promedio pesado de exp(-d^2/2s^2) (d = distancia al centro de la linea) con s de 24 a 2.5 px.
4. **Busqueda** (buscar.py): grilla de giro/inclinacion/foco/roll con la camara en 3 posiciones del costado
   (el que graba esta casi siempre a ~3 m del lateral cercano, x 7-21, z ~2.3) + chequeo de que la cancha
   proyectada coincida con la zona rosada (evita soluciones "aplastadas").
5. **Seguimiento** (propagar.py): flujo optico del piso -> prediccion -> ajuste de la camara; si se pierde
   (corte de edicion) re-busca cada 12 s.
6. **Puntos** (armar.py, a 1920x1080): proyeccion + correccion local con la evidencia (cruce de las 2 rectas
   ajustadas a los pixeles de cada linea, o proyeccion perpendicular sobre la linea). err_pts = distancia
   proyectado vs medido. Se acepta si err_pts <= 5 px, cobertura de lineas >= 0.40, err lineas <= 3 px.
7. **Modelo ajustado** (calibrar_modelo.py -> modelo_ajustado.json): medidas corregidas con 4 cuadros buenos
   (triple r=6.61 centro 1.62, llave 4.66 x 5.86, semicirculo r=1.68, linea a 4.04 m). Mismos 36 puntos.
   Ojo frente C: el FIBA exacto no calza del todo con lo pintado (o hay error de medicion); revisar con huincha.

## Version 2 (ampliacion, 709 train)
- `extraer.py --solo_grande` (re-sacar solo los cuadros de 1 s), `propagar.py --anexar --tramos`.
- `armar.py --sep 1 --sep_der 1 --err_max 6`: toma 1 cuadro por segundo; reutiliza lo ya aceptado.
- `calibrar_modelo.py --der` -> `modelo_ajustado_der.json`: lo pintado del arco derecho tiene otras medidas;
  `armar.py` lo usa cuando la camara mira a ese arco (`lado()`).
- `coco.py` agrega `lado` (izq/der/centro) por imagen y el conteo en `resumen.json`.

## Resultados y problemas
Ver numeros en `etiquetado/cancha_01/LEEME.md` y `resumen.json`.
- **Los arcos (porterias) no siempre estan centrados** (en Pulpos vs Cuervos el arco esta corrido ~1.5 m hacia el
  lado cercano). Por eso los puntos 8, 9, 24, 25 (base de los postes) NO se marcan (v=0). Para el frente C:
  `util.en_area`/goles no deberian suponer el arco centrado en y=6..9.
- Referencias del frente C: la de Whisky 600 s (`referencias/whisky_vs_union_la_villa_600s-720s.json`, cuadro 14400)
  no calza con las lineas; la de 696 s si (despues del ajuste).
- IMG_1679 (camara baja, la cancha ocupa la franja de abajo, casi horizontal): no se logro ubicar la camara
  automaticamente -> sin imagenes de prueba de ese video.
- Noche (Primitos vs Pulpos): 0 cuadros; Pulpos vs Cuervos (noche con luces) pocos.
- Lento: ~1.5 s de CPU por segundo de video en propagar.py (la busqueda tras cada corte es lo caro).

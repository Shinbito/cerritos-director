# Frente C3: puntos de la cancha DE NOCHE

Genera `etiquetado/cancha_02_noche/` (COCO keypoints, mismos 36 puntos y orden que `cancha_01`).
Es una copia adaptada de `../anotar_auto/` (frente C2, no se toco). Todo en CPU (OpenCV + numpy + scipy).
Ver `etiquetado/cancha_02_noche/LEEME.md` para los numeros.

## Como correrlo (un partido)
```
python extraer.py "edicion 9/Don HÃ©ctor vs Pulpos.mp4" --marcador          # leer_cuadros(): chico 960x540 a 6 fps + grande 1 fps
python hojas_tiempo.py NOMBRE --cada 60                                      # miniaturas para elegir semillas (izq / der)
python buscar.py NOMBRE CUADRO --centro 14 17.5 2.6                          # (opcional) busqueda en grilla
python probar_q.py NOMBRE CUADRO x y z giro incl roll foco [--der] --local    # adivinar camara + busqueda local
python probar_armar.py NOMBRE CUADRO --q ...                                 # ajuste a 1920x1080 + VISTA DESDE ARRIBA
#   -> si la vista desde arriba (CUADRO_planta.jpg) calza, la q va a semillas.json ("der": true si mira al arco derecho)
python etiquetar.py NOMBRE                                                   # semillas -> semillas_H.json
python propagar.py NOMBRE --paso 3                                           # sigue la camara (2 por segundo)
python propagar.py NOMBRE --solo_nuevos --paso 2                             # tras agregar semillas: solo lo no seguido
python armar.py NOMBRE --sep 1 --sep_der 1 --max 400 --err_max 6             # cuadros grandes: ajuste fino + puntos + filtro
python revisar.py previas NOMBRE                                             # hojas de 6 vistas previas
python coco.py                                                               # arma train/valid + vistas_previas
```
`descartar.json`: imagenes vistas malas (nombre_cuadro) que coco.py deja fuera.

## TERMINADO (31-10-2026): 939 imagenes en etiquetado/cancha_02_noche (ver su LEEME.md).
Las 2as pasadas COB_MIN=0.28 de DHvP y PW no sumaron aceptadas (armar exige lo mismo): 244 y 280 igual que antes.
Falta: borrar _trabajo/*/chico, grande, previas, revision, semillas cuando el modelo entrenado este medido.

## ESTADO / AVANCE (actualizar en cada paso; para que otro pueda seguir)
Trabajo en `etiquetado/cancha_02_noche/_trabajo/<partido>/` (info, chico/, grande/, semillas_H.json, pista.json,
anotaciones.json, previas/). Logs de cada paso en `_trabajo/*.log` y `*.err`. Semillas en `semillas.json` (esta carpeta).
Python: `D:\futbol-bot\venv\Scripts\python.exe`, correr desde esta carpeta. Maximo 2 procesos pesados a la vez.

| partido | extraido | propagado | armado (aceptadas) | lado |
|---|---|---|---|---|
| pulpos_vs_cuervos (ed9 f2) | si | si (+ 2a pasada `--solo_nuevos` con semilla der 6600: 3083 buenos de 8122, antes 1039) | 400 (tope --max; 1026 candidatas, err_pts 3.9 px). Antes de la 2a pasada: 247 (log armar1_*) | ver resumen.json |
| don_hector_vs_pulpos (ed9) | si | si (--paso 3); 2a pasada COB_MIN=0.28 `--solo_nuevos` CORRIENDO desde 30-10 23:10 (log propagar2_*) | 244 | izq 239, der 5 |
| paltas_vs_whisky (ed9) | si | si (--paso 3); 2a pasada COB_MIN=0.28 `--solo_nuevos` CORRIENDO desde 30-10 23:30 (log propagar2_*) | 280 | izq 242, der 25, centro 13 |
| primitos_vs_pulpos (ed8 final) | si (en 2 tramos: 0-1316 s y `--inicio 1316`) | si (`--paso 3`): solo 38 buenos de 5152 (se pierde casi enseguida; faltan semillas) | 15 (de 19 candidatas) | - |
| paltas_vs_pulmone 2o tiempo | no (no alcanzo el tiempo) | - | - | - |

Siguientes pasos:
```
python armar.py pulpos_vs_cuervos --sep 1 --sep_der 1 --max 400 --err_max 6    # tras la 2a pasada (reusa lo ya aceptado)
python propagar.py primitos_vs_pulpos --paso 3                                   # cuando termine la extraccion (semillas 23400 izq, 14850 der ya en semillas_H.json)
python armar.py primitos_vs_pulpos --sep 1 --sep_der 1 --max 400 --err_max 6
# arco derecho (falta): segunda pasada mas permisiva SOLO para seguir (armar sigue exigiendo lo mismo):
$env:COB_MIN="0.28"; python propagar.py don_hector_vs_pulpos --solo_nuevos --paso 3   # idem paltas_vs_whisky
python revisar.py previas NOMBRE      # mirar _trabajo/NOMBRE/revision/previas_XX.jpg; malas -> descartar.json
python coco.py                        # arma train/valid/vistas_previas + resumen.json
```
Al final: borrar `_trabajo/*/chico`, `_trabajo/*/grande`, `_trabajo/*/previas`, `_trabajo/*/revision`, `_trabajo/*/semillas`
(coco.py copia antes las imagenes y previas que necesita).
Revisado a ojo hasta ahora: hojas de previas de PvC (00, 08, 15, 35, 45, 60), DHvP (20), PW (00, 25), 6 de PW del
arco der y las 3 de primitos (ed8): bien. Despues de las 2as pasadas de DHvP y PW: `armar.py` de los dos y `coco.py`.

## Que cambio respecto de C2 (para la noche)
1. **Zona de cancha** (`base.zona_cancha`): C2 se quedaba con el pedazo de cemento mas grande; de noche un
   jugador en primer plano parte la cancha en dos y se perdia la mitad (justo la del arco). Ahora se quedan todos
   los pedazos grandes (>= 2% de la imagen o 15% del mayor), con umbrales de color algo mas bajos
   (tono <= 22 o >= 165, saturacion >= 20, brillo >= 45: el cemento bajo los focos se ve rosado palido/anaranjado).
2. **Lineas blancas** (`base.mascara_blanca`), umbral RELATIVO al brillo local:
   - canal min(azul, verde) como C2;
   - fondo = mediana local (13 px a 960) en vez de la apertura morfologica: junto a un jugador oscuro la apertura
     baja el fondo y el cemento parecia "linea" (C2 marcaba el contorno de cada jugador);
   - rel = (canal - fondo) / fondo; umbral = mediana + 3.5 * MAD de rel dentro de la cancha (entre 0.04 y 0.085);
   - que sea linea: el promedio de rel a lo largo de un trazo corto (31 px a 1920) en alguna de 12 direcciones
     sobresale del de las demas (una mancha o un jugador responde parejo);
   - fuera pedacitos (< 16 px a 1920) y maraÃ±as (> 30% de pixeles de linea en una ventana de 41 px).
   `mirar_lineas.py NOMBRE CUADRO` muestra la mascara de C2 al lado de la de noche.
   Ojo: de noche las lineas AMARILLAS de voleibol se ven casi blancas (no se pueden separar por color); el modelo
   solo usa las blancas, las amarillas quedan como ruido (no calzan exacto con el modelo, igual que en C2).
3. **Semillas**: la busqueda en grilla de C2 casi nunca acierta de noche (sobre todo en el arco derecho).
   Lo que funciono: adivinar la camara mirando la imagen (posicion ~ (12-14, 17-19, 2.5), giro hacia el arco,
   foco por el ancho del arco de 3 m) y `probar_q.py --local` (grilla chica alrededor + ajuste). Se valida con la
   **vista desde arriba** de `probar_armar.py` (la imagen rectificada con H y el modelo encima: la llave gris, el
   semicirculo, el circulo central y las lineas de voleibol deben caer sobre el modelo). Marcar puntos a mano con
   `ver.py` (ahora en coordenadas 1920x1080) resulto poco preciso de noche: lineas borrosas.
   Semillas del arco derecho con `"der": true` (se ajustan con `modelo_ajustado_der.json`).
4. **Seguimiento** (`propagar.py`): BANCO de camaras (semillas + camaras ya seguidas con buen calce, una por celda
   de giro/inclinacion/foco). Al perderse, cada 2 s se puntuan todas contra el cuadro y se afinan las 2 mejores.
   El que graba vuelve siempre a las mismas vistas: re-engancha mucho mas que la grilla (que queda cada 60 s).
   `--solo_nuevos` reusa lo ya seguido (para pasar de nuevo despues de agregar semillas).
   Ademas: de noche el flujo optico del piso falla seguido (poca textura); C2 soltaba la camara, ahora se parte
   de la anterior con un ajuste mas amplio (estado "sin_flujo") y el chequeo de calce decide. Con esto
   don_hector paso de 4% a 13% de cuadros con camara buena. COB_MIN del seguimiento = 0.33 (env COB_MIN).
   Lento: ~1.4 s de CPU por segundo de video con --paso 3 (2 cuadros/s).
5. `armar.py`, criterios de aceptacion iguales a C2 (cobertura >= 0.40, error de lineas <= 3 px, 2 direcciones,
   4+ puntos visibles, 2+ medidos, error de reproyeccion <= 6 px). Postes 8, 9, 24, 25 en v=0 como C2.
6. `coco.py`: solo train/valid (sin test), mismo formato y campos (lado, fuente, cuadro, seg, err_reproy_px).

## Cancha
Edicion 8 (final, julio) es la MISMA multicancha que edicion 9: con el modelo medido por C2 la vista desde arriba
calza (llave gris, semicirculo, circulo central, voleibol). El que graba en edicion 8 se para mas atras / detras
de la reja del lateral cercano, y la camara (Android) tiene mas desenfoque por movimiento.


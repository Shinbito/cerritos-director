# cancha_01: puntos clave de la cancha (anotacion semiautomatica)

Dataset COCO keypoints para entrenar el modelo de puntos de la cancha. Una categoria `cancha` con los
**36 puntos en el orden de `pipeline/cancha/modelo_cancha.json`** (ver `pipeline/cancha/modelo_cancha.png`).
Imagenes 1920x1080. Nadie las anoto a mano: las hizo el codigo de `pipeline/cancha/anotar_auto/`
y se revisaron a ojo por muestreo (~150 de 804).

## Que hay (version 2, ampliada)

| Carpeta | Imagenes | De donde |
|---|---|---|
| `train/` | **709** | 11 videos, todos de la misma cancha (ver abajo) |
| `valid/` | 80 | mismos videos, bloques de 2 minutos distintos a los de train |
| `test/` | 15 | Whisky vs Union la Villa **600-720 s** (reservado; NO cambio respecto de la version 1) |
| `vistas_previas/` | 804 | cada imagen con el modelo reproyectado encima (1280x720) |

Por video (train + valid): Whisky vs Union la Villa 233, Deportivo Volachos vs Don Hector 207,
Cuervos vs 3 Leches 87, Tres Leches vs Beibilacticos 75, Beibilactivos vs Union la Villa 56,
Pulmone Sucio vs Deportivo Volachos 44, Paltas vs Pulmone 25, Img 1669 23, Img 1664 21, Pulpos vs Cuervos 10 (noche),
Img 1658 8. Los `Img 16xx` son de edicion 9 fecha 1; los partidos editados son de edicion 9 (fecha 2 y la carpeta
raiz). Whisky de entrenamiento excluye 560-760 s. Cada imagen trae en el json `fuente`, `cuadro`, `seg` y `lado`.

**Vistas por arco (train)**: izquierdo 545, derecho 125, centro 39. El arco derecho sigue faltando: el que graba
casi siempre filma el lado izquierdo, y en las vistas del derecho el seguimiento se pierde mas. Ya se tomaron
TODOS los cuadros validos del lado derecho (1 por segundo).

- **Error de reproyeccion medio: 4.1 px** (mediana 4.3 px, en 1920x1080): distancia entre el punto que da la
  homografia y el cruce medido en la imagen. En la version 2 el limite se subio de 5 a **6 px** para tener mas
  imagenes: 531 de train tienen <= 5 px y 178 entre 5 y 6 px (campo `err_reproy_px` en cada anotacion,
  por si se quieren filtrar).
- **Puntos por imagen**: en promedio 27% de los 36 visibles (v=2) y 31% dentro de la imagen; 5.4 medidos
  directo en la imagen, el resto proyectados.
- Visibilidad: v=2 visible, v=1 dentro de la imagen pero tapado (jugador, marcador), v=0 fuera de la imagen.
- **Los puntos 8, 9, 24 y 25 (base de los postes) van siempre en v=0**: los arcos se mueven (no siempre centrados).
- Imagenes de 1 en 1 segundo: hay grupos de cuadros parecidos de la misma jugada (sirven, pero no son 709 vistas
  independientes).

## Cancha
Es la misma cancha en todos los videos usados. Lo pintado NO es simetrico: las vistas del arco derecho usan
medidas propias (`anotar_auto/modelo_ajustado_der.json`: llave 4.76 x 5.80 m, semicirculo r=1.78, triple r=6.66;
izquierdo: llave 4.66 x 5.86, semicirculo r=1.68, triple r=6.61). Los 36 puntos son los mismos.

## Como se ven las vistas previas
Magenta = lineas blancas del modelo, naranjo = voleibol (no se usan). Punto verde = medido en la imagen,
amarillo = proyectado, rojo = tapado (v=1). Abajo: video, cuadro, segundo, calce y error.

## Que revisar primero
1. Las imagenes con `err_reproy_px` > 5 (178 en train).
2. Los puntos amarillos (proyectados) lejos de lo medido: lateral lejano (1, 5, 13, 21, 29) y puntas de arco.
3. Pulpos vs Cuervos (noche) y Paltas del 2o tiempo (luz artificial).
4. Si alguna esta mala, anotarla en `pipeline/cancha/anotar_auto/descartar.json` y correr `coco.py`.

## Lo que no salio
- Edicion 8 final: todos los videos son de NOCHE (no se usaron, se pidio solo dia). Primitos vs Pulpos (noche): 0.
- IMG_1679 (camara muy baja): no se ubico la camara, sin test de ese video.
- Paltas vs Pulmone 900-1700 s casi no aporto (el seguimiento no engancho).

## Como se genero
Ver `pipeline/cancha/anotar_auto/NOTAS.md`. Solo CPU. Los cuadros temporales (chico/grande/previas) se borraron;
`_trabajo/<video>/` guarda `info.json`, `pista.json` (camara por cuadro) y `anotaciones.json` para reproducir.

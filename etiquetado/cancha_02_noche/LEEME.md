# cancha_02_noche: puntos de la cancha DE NOCHE (COCO keypoints)

Mismos 36 puntos y orden que `cancha_01` (modelo de `pipeline/cancha/`). Anotacion semiautomatica (frente C3,
`pipeline/cancha/anotar_noche/`, ver su NOTAS.md). Terminado el 31-10-2026.

| | imagenes |
|---|---|
| train | 795 (izq 649, der 127, centro 19) |
| valid | 144 (izq 124, der 16, centro 4) |
| **total** | **939** |

Por partido: pulpos_vs_cuervos 400, paltas_vs_whisky 280, don_hector_vs_pulpos 244, primitos_vs_pulpos 15 (ed. 8).
Error de reproyeccion medio 3.7 px (1920x1080). Sin test: valid sale de bloques de 2 min de los mismos partidos
(numeros algo optimistas; para medir de verdad usar un partido de noche que no este aqui).

- `train/`, `valid/`: imagenes 1920x1080 + `_annotations.coco.json`
- `vistas_previas/`: cada imagen con el modelo de cancha dibujado (verde = medido, amarillo = proyectado)
- `resumen.json`: los numeros
- `_trabajo/`: intermedios (pesados: chico/, grande/ de cada partido). Se pueden borrar cuando el modelo
  entrenado con este lote este medido.

Entrenar (dia + noche, una corrida de GPU):
```
venv\Scripts\python.exe -u pipeline\cancha\puntos\entrenar.py --datos etiquetado\cancha_01,etiquetado\cancha_02_noche --desde pipeline\cancha\puntos\pesos\mejor.pth --entrada 960x544 --epocas 20 --lr 5e-4
```

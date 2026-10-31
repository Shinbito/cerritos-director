# Lote 02 NOCHE: imagenes pre-etiquetadas de partidos con luz artificial

Son 440 cuadros (1920x1080) de 7 partidos jugados de noche. Sirven para reentrenar el detector RF-DETR,
que de noche rinde peor. Las cajas las puso el modelo actual (umbral bajo, imagen entera + dos mitades
agrandadas para ver a la gente del fondo). Despues se corrigieron con reglas de color y posicion.
126 imagenes (18 por partido, las de mas dudas) las revise a mano una por una.
**Las otras 314 no las revise a mano: hay que mirarlas en Roboflow antes de entrenar.**

## Que hay en esta carpeta

| Archivo | Para que sirve |
|---|---|
| `*.jpg` | las imagenes (1920x1080, sin cajas) |
| `_annotations.coco.json` | las cajas en formato COCO, mismas clases e ids que lote_01 / proyecto `futbol-5x5-stats` |
| `vistas_previas/` | las mismas imagenes con las cajas dibujadas (no subir) |
| `revisar_primero.txt` | imagenes ordenadas por cantidad de cajas dudosas |
| `dudosas.csv` | cada caja dudosa: imagen, partido, clase, confianza, posicion y motivo |

Vistas previas: rojo = jugador_a (`a`), verde = jugador_b (`b`), celeste = arbitro (`R`),
naranjo = arquero_a (`Pa`), morado = arquero_b (`Pb`), amarillo = balon (`o`), gris = banca (`bn`),
blanco = espectador (`es`). Una caja con `?` y marco morado es dudosa.

## Cuantas imagenes y cajas hay

| partido | imagenes | arbitro | arquero_a | arquero_b | balon | banca | espectador | jugador_a | jugador_b | total |
|---|---|---|---|---|---|---|---|---|---|---|
| don_hector_vs_paltas (ed. 8 final) | 65 | 48 | 20 | 11 | 43 | 95 | 75 | 212 | 204 | 708 |
| don_hector_vs_pulpos (ed. 9) | 65 | 55 | 15 | 7 | 44 | 162 | 23 | 175 | 211 | 692 |
| paltas_vs_pulmone (ed. 9 fecha 2, solo 2do tiempo) | 45 | 26 | 8 | 3 | 41 | 124 | 33 | 151 | 180 | 566 |
| paltas_vs_whisky (ed. 9) | 65 | 32 | 17 | 19 | 42 | 122 | 51 | 164 | 201 | 648 |
| primitos_vs_pulpos (ed. 8 final) | 65 | 54 | 30 | 60 | 42 | 25 | 4 | 200 | 181 | 596 |
| pulmone_vs_3leches (ed. 8 final) | 70 | 54 | 32 | 31 | 32 | 133 | 5 | 172 | 240 | 699 |
| pulpos_vs_cuervos (ed. 9 fecha 2) | 65 | 22 | 25 | 19 | 52 | 116 | 56 | 243 | 228 | 761 |
| **total** | **440** | 291 | 147 | 150 | 296 | 777 | 247 | 1317 | 1445 | **4670** |

Balance jugador_a / jugador_b: 1317 / 1445 (48% / 52%). Arquero_a / arquero_b: 147 / 150.
(En lote_01 el desbalance venia de que a/b cambiaba de imagen en imagen; aqui a y b son fijos por partido.)

## Que color es a y b en cada partido

jugador_a es SIEMPRE el mismo equipo dentro de un partido (en los videos con marcador, el de la izquierda).

| partido | jugador_a | jugador_b | arbitro | arqueros |
|---|---|---|---|---|
| primitos_vs_pulpos | rojo con franjas negras (Primitos) | negro (Pulpos) | fluor verde limon | a: azul oscuro (n24) / b: gris con guantes |
| pulmone_vs_3leches | verde camuflado (Pulmone) | negro, algunos con franja blanca (3Leches) | fluor | a: azul/morado (n11) / b: naranjo (n9) |
| don_hector_vs_paltas | azul marino (Don Hector) | blanco/gris claro (Paltas) | fluor | a: rojo/negro / b: blanco (pocos, sin confirmar) |
| don_hector_vs_pulpos | azul marino (Don Hector) | petos amarillos / amarillo-negro (Pulpos) | celeste (de noche se ve gris azulado) | a: rojo/negro / b: oscuro con dibujo amarillo |
| pulpos_vs_cuervos | petos amarillos sobre morado (Pulpos, izq. del marcador) | morado (Cuervos) | celeste | a: rosado / b: buzo negro (sin confirmar) |
| paltas_vs_pulmone | verde con negro "FIAT" (Paltas, izq. del marcador) | gris/blanco (Pulmone) | celeste | a: oscuro FIAT / b: blanco (sin confirmar) |
| paltas_vs_whisky | verde con negro "FIAT" (Paltas) | franjas verticales verde/blanco (Whisky) | celeste "TCL" | a: oscuro FIAT / b: amarillo |

Ojo: "a"/"b" no es el mismo club en todos los partidos (ej. Pulpos es b contra Primitos y Don Hector,
pero a contra Cuervos). El modelo no necesita que sea el mismo club; solo que dentro de cada imagen
cada equipo tenga una sola clase. Si en Roboflow se prefiere otra convencion, cambiar a<->b del partido entero.

## Como subirlo a Roboflow

1. Proyecto `futbol-5x5-stats` -> **Upload Data**.
2. Arrastra las `.jpg` de esta carpeta junto con `_annotations.coco.json` (NO la carpeta `vistas_previas`).
3. Revisa que aparezcan las cajas y elige **Save and Continue**.
4. Mandalas a **Annotate**, revisalas (ver abajo) y recien despues agregalas al dataset (train/valid/test) y genera version.

## Que revisar primero

1. `revisar_primero.txt`: las de arriba tienen mas dudas (las marcadas "(revisada)" ya las mire yo).
2. **Arqueros**: de noche el modelo llama "arquero" a cualquiera cerca del arco. Los marcados
   "equipo no confirmado" son arqueros cuyo equipo decidi solo por el color de su camiseta.
3. **banca vs espectador**: banca = suplentes y gente con ropa de un equipo al borde/detras de la linea;
   espectador = publico con ropa de calle. En Pulpos vs Cuervos y Don Hector vs Pulpos hay muchos suplentes
   parados en la orilla del fondo.
4. **Arbitro celeste de noche** (ed. 9): se ve gris/azul y se confunde con el azul marino de Don Hector y con
   gente de polera azul. Fluor (ed. 8): se confunde con el verde de Pulmone.
5. Personas cortadas por el borde y gente muy chica del fondo: pueden faltar cajas.
6. Balon: se aceptan desde confianza 0.2 (dudosos bajo 0.5). Pueden faltar balones movidos o tapados.

## Errores tipicos del modelo de noche (lo que corregi a mano)

- Arbitro celeste/fluor etiquetado como jugador (el de dia lo ve bien; de noche falla mucho).
- Cualquier persona junto al arco = arquero (jugadores, suplentes, el arbitro).
- Gente detras de la reja o sentada en la banca = jugador. Suplentes de pie al fondo = jugador.
- Petos amarillos sobre camiseta morada: el modelo duda entre a y b.
- Gente del fondo sin caja (por eso se usaron tambien las mitades agrandadas: agregaron ~170 personas).
- Balones: muchos balones dobles (la misma pelota dos veces) y focos o pelotas en la mano fuera de juego.

## Como hacer otro lote

Ver `etiquetado/_trabajo_noche/NOTAS.md`.

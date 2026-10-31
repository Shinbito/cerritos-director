# Lote 01 - imagenes pre-etiquetadas para revisar en Roboflow

Son 155 cuadros sacados de 25 videos de la liga (edicion 9 fecha 1 y 2, edicion 8 final),
de dia, al atardecer y de noche. Las cajas las puso el modelo actual y despues se corrigieron
con reglas de color. **No estan perfectas: hay que revisarlas una por una antes de entrenar.**

## Que hay en esta carpeta

| Archivo | Para que sirve |
|---|---|
| `*.jpg` | las imagenes (1920x1080, sin cajas) |
| `_annotations.coco.json` | las cajas en formato COCO, mismas clases que el proyecto `futbol-5x5-stats` |
| `vistas_previas/` | las mismas imagenes con las cajas dibujadas, para mirarlas rapido en el PC |
| `revisar_primero.txt` | lista de imagenes ordenadas por cantidad de cajas dudosas |
| `dudosas.csv` | cada caja dudosa: imagen, clase, confianza, posicion y el motivo |

En las vistas previas, una caja con `?` y un marco morado extra es una caja dudosa.
Colores: rojo = jugador_a, verde = jugador_b, celeste = arbitro, naranjo = arquero_a,
morado = arquero_b, amarillo = balon, gris = banca, blanco = espectador.

## Como subirlo a Roboflow

1. Entra al proyecto `futbol-5x5-stats` y anda a **Upload Data**.
2. Arrastra **la carpeta `lote_01` completa** (o selecciona todas las `.jpg` junto con
   `_annotations.coco.json`). Roboflow lee el JSON y muestra las cajas sobre cada imagen.
   No subas la carpeta `vistas_previas` (son copias con dibujos).
3. Revisa que las imagenes aparezcan con cajas antes de confirmar, y elige **Save and Continue**.
4. Mandalas a **Annotate** y revisalas una por una (ver abajo). Recien despues agregalas al dataset
   (repartir en train/valid/test como siempre) y genera una nueva version.

## Que revisar primero

1. Las imagenes de `revisar_primero.txt` (las de arriba tienen mas dudas).
2. **El arbitro.** Viste celeste (o morado en algunos partidos de la fecha 1, fluor en la edicion 8).
   - De noche y a contraluz el arbitro celeste se ve gris/verdoso: muchas veces quedo como `jugador_a`. Corregirlo.
   - En "Pulmone vs 3Leches" un equipo viste verde parecido al fluor del arbitro: revisar todo ahi.
   - Si alguien en primer plano (cerca de la camara) NO es el arbitro, debe ser jugador, banca o espectador, nunca arbitro.
3. **jugador_a vs jugador_b.** Dentro de cada imagen un equipo es `jugador_a` y el otro `jugador_b`.
   Es la clase que mas falla (camisetas a rayas, petos amarillos sobre camiseta morada, blanco vs gris).
   Mira las vistas previas: todos los de un mismo color deben tener el mismo color de caja.
4. **Gente fuera de la cancha** (detras de la reja, sentados, mirando): en el dataset original son `banca`
   (suplentes y gente al borde de la cancha) o `espectador`. Muchas quedaron como jugador: cambiarlas.
5. **Personas grandes cortadas por el borde**: deben tener caja aunque se vea media persona
   (asi esta anotado el dataset original). Hay cajas agregadas con confianza baja (0.12-0.3) marcadas con `?`:
   confirmar que son personas y su clase.
6. **Arqueros**: el modelo los confunde con jugadores y entre a/b. Revisar los marcados con `?`.
7. **Balon**: se quitaron balones imposibles (muy grandes, focos, cosas fuera de la cancha) y los de
   confianza menor a 0.3. Pueden faltar balones chicos o movidos: agregarlos a mano. Si hay un segundo
   balon fuera de juego, se puede dejar.

## Clases que suelen estar mal (lo que vi al revisar 40 imagenes)

- `jugador_a` / `jugador_b` cambiados: alrededor de 1 de cada 6 jugadores.
- `arbitro`: bien de dia; de noche/contraluz falta mas o menos la mitad (quedo como jugador_a).
- `banca` / `espectador`: la gente en la orilla casi siempre quedo como jugador.
- Personas que faltan: gente sentada lejos o muy tapada; agregar si se ve claro.

## Si se decide agregar la clase nueva "arco"

El modelo no conoce la clase `arco`, asi que **no viene ninguna caja de arco**. Si se agrega, hay que
crearla en Roboflow y dibujar a mano el arco (la estructura blanca completa, del poste al travesano y al piso)
en TODAS las imagenes del lote donde aparezca, y tambien en las imagenes viejas del dataset. Si se anota solo
en algunas imagenes el modelo aprende mal.

## Como hacer otro lote

Ver `etiquetado/NOTAS.md` (script `etiquetado/preetiquetar.py`).

# Frente B: equipos y roles

## Que hace
`roles.py` clasifica a cada persona como `equipo1, equipo2, arquero1, arquero2, arbitro, banca, espectador`
(o `desconocido` si nunca se pudo recortar) y escribe `cache/<video>/roles.parquet`.

Metodo (todo por partido, sin colores fijos de equipo):
1. Personas = todas las clases del detector menos `balon` (la clase del detector NO se usa para el rol: llama
   "arbitro" a cualquiera en primer plano). Confianza >= 0.35 y NMS sin clase (incluye cajas metidas dentro de otra).
2. Tracks: usa `tracks.parquet` si existe (frente C); si no, un ByteTrack propio solo para votar.
3. Se recortan ~3 cuadros por segundo. Por recorte: color Lab mediano de **camiseta, short y medias**
   (quitando los pixeles color cancha de ese cuadro); si esta cortado por abajo, solo camiseta (parte baja de la caja).
4. **Pisa la cancha?** En cada cuadro se busca el tono rosado mas comun (a >= 122) en la mitad de abajo, se marca
   la cancha y se toma la envolvente convexa (linea verde en las imagenes de control). Se prueba un punto 1.2% del
   alto por encima de los pies (castiga la franja del fondo donde se para la banca, no el borde de abajo).
   Funciona de dia y de noche porque el tono se calcula en cada cuadro.
5. **Equipos**: KMeans(2) sobre los recortes en cancha, con 2 reajustes sin las muestras raras.
   Rasgos: camiseta x2, short x1, medias x0.7, y la luz (L) pesa 0.4 frente al tono (a,b).
6. **Otra ropa** = la camiseta del track difiere de ambos equipos en tono (> tolerancia del equipo, minimo 15,
   el percentil 75 de lo que varian sus propios jugadores) o en luz (> 90, ej. negro vs blanco).
7. **Arbitro aprendido** (no se asume celeste): los tracks con otra ropa se agrupan por color; el arbitro es el grupo
   que aparece en mas tramos de 5 s, casi nunca con 2 personas a la vez, y suma x1.5 si su color es uno conocido
   de la liga (celeste, verde fluor). Despues tambien es arbitro quien viste igual aunque este cortado o fuera de la linea.
   Avisa si el color del arbitro se parece al de un equipo.
8. **Arqueros**: el resto de tracks con otra ropa en cancha (no cortados). Se separan en 2 por color de camiseta
   y cada grupo se une al equipo de short+medias mas parecido (arquero1 ~ equipo1). Si los 2 arqueros visten igual,
   quedan con el mismo numero.
9. **Fuera de la cancha**: banca si se viste como un equipo, si no espectador.
10. Cada deteccion toma el rol de la muestra mas cercana en el tiempo de su track (un cambio de ID del tracker
    solo afecta hasta la siguiente muestra). Solo un arbitro por cuadro.
11. **Avisos**: equipos parecidos (`delta_camiseta` < 18), arbitro parecido a un equipo, sin arbitro.
    Van a la consola y a `revision/<video>/info.json`, con el mosaico `equipos_muestras.jpg` (12 recortes por rol).

SigLIP (`--metodo mixto|siglip`, UMAP 3D + KMeans al estilo roboflow/sports) esta implementado pero NO es el
metodo por defecto: en Pulmone vs 3Leches (noche) mezclo jugadores de negro con el equipo verde; el color separo
bien. En IMG_1679 y Pulpos dio casi lo mismo que color (99.6% y 92% de acuerdo) y es 5-10 veces mas lento.

## Como correrlo
```
python pipeline/equipos/roles.py img_1679 --revisar 10              # usa cache/img_1679/
python pipeline/equipos/roles.py pipeline/equipos/pruebas/<tramo> --revisar 10
python pipeline/equipos/detectar_muestra.py VIDEO --inicio 840 --fin 930 --paso 3   # detecciones de prueba (GPU)
python pipeline/equipos/probar_variantes.py <nombre> --metodo color|siglip|mixto    # sin releer video
python pipeline/equipos/hoja_revision.py <nombre> --por-rol 10      # recortes al azar por rol, para contar a mano
```
Salidas: `cache/<video>/roles.parquet` (por track si hay tracks.parquet: `track_id, jugador_id, rol, conf_rol, n, es_local`;
si no, por deteccion: `frame, x1..y2, conf, track_id, rol, conf_rol, es_local`). Control visual en
`pipeline/equipos/revision/<video>/`: `cuadro_*.jpg` (cajas por rol + poligono de cancha), `equipos_muestras.jpg`,
`info.json` (colores, avisos, grupos de arbitro), `muestras.parquet`, `rasgos.npz`, `roles_por_deteccion.parquet`.
Sin SigLIP corre en 10-50 s por tramo de 1-2 min. Paquete nuevo: `umap-learn` (ver requisitos.txt).

## Precision medida (conteo a mano en los cuadros de control, metodo color)
| Video | Condicion | Cajas correctas | Notas por rol |
|---|---|---|---|
| IMG_1679 (41 s, 10 cuadros) | dia, blanco vs negro, arbitro celeste | 54/59 = **92%** | equipos ~91%, arbitro 6/6, arquero 2/3 (1 falso: blanco con franjas rojas), banca/espectador fuera de cancha ok |
| Pulmone vs 3Leches 560-650 s (8 cuadros) | noche, verde vs negro, arbitro **verde fluor** | ~45/61 = **74%** | arbitro aprendido bien (presencia 0.78, sin usar celeste); errores: arquero naranja como equipo1 en 1 cuadro, primeros planos cortados, jugadores en sombra cambian de equipo |
| Pulpos vs Cuervos 840-930 s (8 cuadros) | noche, **chalecos amarillos** vs morado, arbitro celeste | ~48/81 = **59%** | equipos en cancha bien (~85%); la banca morada parada en la franja del fondo sale como equipo2; chalecos con el costado negro a veces salen arquero; aviso "arbitro parecido a un equipo" (celeste vs morado de noche) |
| **Whisky vs Union la Villa 600-720 s** (prueba ciega: no se uso para ajustar) | dia, rojo vs franjas verde/blanco, arbitro celeste | 70 recortes al azar (10 por rol): 54/70 = 77%; ponderado por cuantas muestras tiene cada rol: **~84%** | ver tabla de abajo |

Whisky, por rol (10 recortes al azar de cada rol asignado, `hoja_revision.py`, mirados a mano en `revision/whisky_.../hoja_<rol>.jpg`):

| Rol asignado | Correctos | Errores |
|---|---|---|
| equipo1 (franjas) | 10/10 | - |
| equipo2 (rojo) | 7/10 | los 3 son el ARQUERO del rojo (polera roja/blanca parecida al equipo, con guantes) |
| arbitro (celeste, aprendido) | 10/10 | - |
| arquero1 (amarillo) | 10/10 | - |
| arquero2 | 3/10 | 3 bien (arquero rojo con guantes); 4 son un hombre de negro fuera de la cancha (delegado), 2 rojos y 1 franjas en sombra |
| banca | 9/10 | 1 no es persona (reja) |
| espectador | 5/10 | 3 suplentes sentados (deberian ser banca), 1 rojo en cancha |

Resumen Whisky: equipos 17/20, arqueros 13/20, arbitro 10/10.

El arbitro de la liga: celeste en edicion 9 (IMG_1679, Whisky, Paltas, Pulpos), verde fluor en edicion 8 final,
morado en Img 1658 (segun etiquetado, no probado aqui). Por eso se aprende en cada partido.

## Errores que quedan / problemas abiertos
- **Banca en la franja del fondo** (Pulpos, noche): se paran sobre piso del mismo tono que la cancha, el poligono los
  incluye y salen como equipo. Necesita la homografia de `cancha.parquet` (frente 2): con ella el test "en cancha" es exacto.
- **Chalecos**: el costado del chaleco deja ver la polera de abajo; esos recortes salen "otra ropa" -> arquero falso.
  Mejoraria con zona de camiseta solo al centro del pecho y mas votos por track (tracks largos del frente C).
- **Arqueros con la misma polera que su equipo** no se detectan (solo por color). Falta usar posicion (cerca del arco) y
  persistencia con la homografia.
- **arquero1/arquero2** se unen al equipo por short+medias: poco confiable si los dos arqueros visten igual.
- **Primeros planos** cortados por abajo y personas tapadas (IoU > 0.3 con otra) cambian poco el resultado pero son
  la mayoria de los errores de dia.
- **Orden equipo1/equipo2** = el de camiseta mas clara es equipo1 (solo para que sea estable).
- **es_local**: se llena solo para partidos anotados en `locales.json` (color a,b de la camiseta del local, revisado
  a mano); va en las filas equipo1/equipo2 y el resto queda NaN. Whisky = rojo = equipo2: lo comprobe con el gol de
  Whisky 1T 08:03 (s 466), que hace el rojo atacando el arco del arquero amarillo.
  Probe hacerlo automatico con el color del escudo del marcador (`local.py`): en Whisky dijo "local = franjas" con
  margen 26 y estaba MAL (el escudo de Whisky es dorado y el de Union la Villa es rojo). Por eso no se usa.
  Lo confiable seria usar los goles de `evaluacion/verdad/*_goles.json`: el equipo que ataca el arco donde entra
  la pelota (requiere pelota + homografia).
- **Arquero con polera parecida a su equipo** (Whisky: el arquero del rojo) sale como jugador de ese equipo.
- **Delegado/entrenador de negro** parado junto a la cancha sale como arquero (otra ropa y "en cancha").
- SigLIP: no mejoro; queda como opcion. Se podria probar embeddings solo del torso o ajustar con muestras etiquetadas.
- `roles.py` lee el video con `leer_cuadros()` (ffmpeg), descarta class_id 9 y no usa GPU (metodo color).
  `detectar_muestra.py` avanza con `grab()` y termina con `salir()`.
  Las detecciones de prueba de Pulpos y Pulmone se hicieron ANTES con `cap.set`; las cajas calzan en las imagenes
  de control, pero si se rehacen el indice podria correrse unos cuadros.
- Los trabajos de deteccion de Volachos vs Don Hector y Paltas vs Pulmone (dia, colores oscuros parecidos) fueron
  cortados por falta de memoria; no hay medicion de "colores parecidos" real todavia (el aviso esta implementado).

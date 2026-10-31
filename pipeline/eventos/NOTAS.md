# Frente F: eventos y estadisticas

## Como correrlo (solo CPU, segundos)
```
venv\Scripts\python.exe pipeline\eventos\eventos.py NOMBRE     # eventos.parquet, estadisticas.json, calor_*.png
venv\Scripts\python.exe pipeline\eventos\revisar.py NOMBRE     # mosaicos en pipeline/eventos/revision/
```
Necesita en `cache/NOMBRE/`: meta.json, tracks.parquet, roles.parquet, pelota.parquet (cancha.parquet opcional).

## Metodo
1. Dueno por cuadro: jugador (equipo1/2 o arquero) cuya zona rodilla-pie esta a menos de 0.45 altos de jugador de la pelota.
2. Posesion: el mismo dueno al menos 0.2 s seguidos. Tramos del mismo jugador separados por menos de 2 s se unen.
3. Entre dos posesiones seguidas (menos de 2 s entre ellas):
   - mismo equipo -> `pase completo`
   - otro equipo -> `recuperacion`; si la pelota viajo mas de 1 alto de jugador, ademas `pase fallido` del que la solto
4. Mas de 2 s sin dueno -> `salida` (se corta la jugada) y la siguiente es `posesion_inicio`.
5. x, y en metros solo si la homografia de ese cuadro tiene calidad >= 0.4. Mapas de calor con los pies de los jugadores.

## Resultados img_1679 (41 s, primera version, 29-10-2026)
22 posesiones, 11 pases (8 completos, 3 fallidos), 12 recuperaciones. Posesion 39/61.
73% de los cuadros con pelota tienen dueno.
Revision visual de 12 eventos: la mayoria plausibles. Error visto: f701, la "pelota" esta en el pecho del arbitro
(falso positivo del frente E) -> recuperacion falsa.
No hay verdad anotada de eventos todavia: falta medir precision de verdad.

## Resultados Whisky 600-720 s (29-10-2026)
roles.parquet viene por deteccion: se cruza con tracks por caja (IoU > 0.5) y cada track toma el rol mas votado.
Solo se usa pelota vista (la interpolada acierta ~50-70%).
58 posesiones, 23 pases completos, 8 fallidos, 25 recuperaciones. Posesion franjas 62 / rojo 38. 51% de los cuadros
con pelota vista tienen dueno.
Revision visual de 12 eventos: equipos y pelota bien. El error principal viene del tracking: j1 (franjas) esta
fusionado con el rojo #23 (ver tracking/NOTAS.md) y genera recuperaciones falsas j1<->j7 (f14472, f14484).
Pocas recuperaciones son "duelos" de 1-2 s que deberian ser una sola posesion.

## Cambios 29-10-2026 (tarde)
- `en_cancha.parquet` (pipeline/cancha/superficie.py, color de la superficie): se sacan los tracks que casi nunca
  pisan la cancha. En Whisky saca 11 de 281 tracks; no cambia los eventos (la gente de afuera no toca la pelota).
- Duelos: un tramo del otro equipo mas corto que SEG_DUELO no cuenta como recuperacion (toque en disputa).
  Whisky: recuperaciones 25 -> 10 (0.3 s), 7 (0.5 s), 3 (0.75 s). Quedo 0.5 s SIN VALIDAR: calibrar con la
  anotacion manual de pases del usuario (10:00-12:00 del reloj del marcador).
- Tracking nuevo (sin fusiones rojo/franjas): Whisky queda en 14 pases completos, 3 fallidos, 7 recuperaciones, posesion 63/37.
- `video_eventos.py`: video con equipos en su color real, pelota, dueno, eventos y posesion -> cache/NOMBRE/analisis.mp4.

## Version 3 (29-10-2026, noche)
- Candidatos a dueno = TODAS las detecciones con equipo (roles por deteccion), no solo los tracks: el tracker
  perdia justo al que conduce (ej. rojo #07 en f14824, detectado a 0.75 sin track). La identidad sale del track
  que coincida; sin track se distingue a la persona por posicion.
- Maximo 5 por equipo por cuadro (futbol 5), priorizando los que pisan la cancha y con mas confianza.
- Pelota "delante" de alguien del fondo (mas abajo que sus pies en la imagen) ya no cuenta como suya.
- Recuperacion con `resultado`: robo (contacto), intercepcion (la pelota viajo), pelota_suelta (tras > 2 s sin dueno).
  Duelo = tramo corto del rival SIN viaje de pelota y que vuelve al primer equipo: no cuenta.
- Posesion por equipo cuenta tambien el tiempo de los pases en el aire.
- Whisky: 26 pases completos, 4 fallidos, 19 recuperaciones (12 robos, 4 intercepciones, 3 sueltas). Sin validar.
- x, y de los eventos en Whisky salen fuera de la cancha (-20 m, 26 m): la homografia del frente C no sirve aun ahi.

## Version 4: ajustada con la anotacion del usuario (Whisky 10:17-10:45 del reloj, 29-10-2026)
OJO: rayas = Whisky (local, equipo1), rojo = Union la Villa (equipo2). locales.json estaba al reves; corregido.
Reloj del marcador -> cuadro: frame ~= 14403 + (segundos_reloj - 617) * 24.
`roles_detecciones.parquet` = roles.py corrido SIN tracks (copiar meta+detecciones a una carpeta aparte):
roles.py con tracks solo etiqueta lo que el tracker siguio.
Reglas nuevas:
- Altura de pelota = altura de pies (si dos se tapan, gana el que tiene los pies a la altura de la pelota).
- Tramo corto del rival (< 0.75 s) y vuelve al mismo equipo: no cuenta (duelo o pase que roza a un rival).
- Tapado: si la pelota vuelve al MISMO jugador en < 1.75 s, el rival solo pasaba por delante (valor pedido por el usuario).
- Pase largo: > 2 s sin dueno, la pelota se alejo >= 2 altos en el segundo siguiente y la toma el rival en <= 4 s
  -> pase fallido + intercepcion.
- Identidad partida: el "nuevo" dueno aparece donde estaba el anterior y la pelota no viajo -> misma persona.
Comparacion 1er minuto (usuario 11 eventos): 8 de 8 pases bien, incluido el pase largo errado de las 10:26 y su
perdida. El usuario confirmo que sus j7 / 33 / j11 son j27 / j5 (#07) / j36 (#23) del bot: leyo mal las etiquetas
chicas en el celular. Entre 10:32 y 10:37 los eventos del bot salen ~2 s antes que el reloj anotado (la conversion
de reloj a cuadro no es exacta).
Fallan las jugadas a pelota parada: remate bloqueado por un defensa (10:39) que sale al corner sale como
"recuperacion Whisky"; el corner fallido (10:44) no se ve como perdida de Union la Villa.
Para eso hace falta saber cuando la pelota sale (lineas de la cancha) y donde estan los arcos (frente C).

## Pase con la mano (columna `parte` = pie/mano en los pases)
Saques de banda (en esta liga se sacan con la mano) y saques del arquero: en los 1.5 s antes de soltarla, la pelota
estuvo >= 8 cuadros dentro del ancho de alguien de ese equipo y a la altura del pecho o sobre la cabeza.
Con 3 cuadros salian falsos por perspectiva (pelota que pasa por detras de un jugador). Whisky: marca justo los dos
conocidos (10:30 arquero j52, 11:14 saque de banda del #10, confirmado por el usuario).

## Version 5: con la anotacion del usuario de 11:14-12:16
- Posesion con las manos: pelota dentro del ancho y a la altura del pecho o la cabeza; el tramo vale solo con
  >= MIN_CUADROS_MANO cuadros (por la perspectiva). Antes los laterales del fondo (11:27-11:34) no tenian dueno.
- Criterio del usuario: la pelota sale de la camara y vuelve al MISMO equipo en <= 4 s -> pase completo. Un toque
  corto de un rival en ese rato no cuenta.
- Equipo del candidato con identidad = equipo mayoritario de todo su track (antes un cuadro mal coloreado
  inventaba un "pase de UdV" hacia un jugador de Whisky a las 12:01).
Resultado: unos 12 de 14 pases del usuario bien (11:53-12:07 completo, con ~1 s de desfase de reloj).
Fallan todas las jugadas con pelota fuera de juego: el desvio a lateral (11:26) sale como "robo Whisky", y la
devolucion de la pelota con la mano mientras esta detenida sale como pases (11:27-11:28, 11:45-11:49).
Remates detectados: 0 de 4 (11:17, 11:36 con atajada, 12:08; 10:39 en el primer minuto). Todo esto necesita
saber cuando la pelota sale de la cancha y donde estan los arcos (modelo de la cancha, frente C2).

## Verdad del usuario
La anotacion del usuario de Whisky 10:17-12:16 esta en `pipeline/evaluacion/anotaciones/whisky_vs_union_la_villa_600s-720s_eventos.csv`,
con equipo1 = Whisky. Los tiempos salen del reloj del marcador (+-2 s) y los de/a son las etiquetas que el usuario
leyo en el video. Errores conocidos que necesitan el modelo de la cancha: 10:37-10:42 (pase al companero pegado al
arquero, remate tapado por un defensa, corner; el bot dice pase fallido + intercepcion y "pase" de Whisky con la
pelota afuera) y 11:26-11:30 (punteo de Whisky al lateral; el bot dice robo y pases de Whisky, pero la posesion
sigue con UdV por el saque de banda).

## Version 6: pelota muerta + medicion contra la verdad (`comparar.py`)
- Idea del usuario: en juego solo el arquero usa las manos. Un jugador de campo con la pelota en las manos =
  pelota fuera de juego. De una seguidilla de esos tramos solo vale el ultimo (el que saca). Si se la alcanza a un
  rival, saca el rival. La transicion hacia el saque = salida "afuera" (+ recuperacion "pelota_fuera" si cambia
  el equipo), nunca pase ni robo. Con `SIN_PELOTA_MUERTA=1` se apaga para comparar.
- `python pipeline/eventos/comparar.py NOMBRE --tol 3` (tolerancia 3 s por el desfase del reloj).
  Whisky, con 27 pases anotados por el usuario:
  - sin la regla: 23 pases encontrados (contra la verdad de 25), 11 inventados, 9 recuperaciones inventadas
  - con la regla: 21 de 27 (78%) encontrados, 8 inventados, el resultado coincide en 20 de 21, 5 recuperaciones inventadas
- Problema: el arquero de Whisky a veces no sale como arquero (j2 a las 11:35, atajada) y su atajada se lee como
  "pelota muerta", lo que borra el lateral bueno de UdV de las 11:32. Hay que mejorar como se reconoce al arquero (frente B).
- 12:07-12:09 (jugada cerca del arco): defensas de UdV pegados a la pelota se llevan la posesion (robo falso)
  y el remate de Whisky sale como pases de UdV.

## Version 7
- 11:34 no era una atajada: era la pelota por el aire sobre un grupo, "a la altura del pecho" de un jugador
  del fondo (perspectiva). Ahora la pelota en las manos tiene que estar QUIETA respecto del jugador: si la
  desviacion estandar de su altura relativa es mayor que MAX_MOV_MANO = 0.05 altos, esos cuadros no cuentan
  como manos. Los laterales reales dan 0.01-0.035; la pelota aerea de 11:34 daba 0.058.
- Pelota entregada al rival: solo cuenta si el rival tambien la toma con las manos o tarda mas de 2 s en
  jugarla. Si la juega al tiro con el pie, el saque le llego al rival.
- Whisky: 22 de 27 pases (81%), 8 inventados, 7 recuperaciones inventadas.

## Remates con la cancha (con_cancha.py, 30-10-2026)
Cancha: pipeline/cancha/puntos (modelo de 36 puntos, 960x544) -> cancha_puntos.parquet -> suavizar.py -> cancha_suave.parquet.
Error de la cancha medido en metros (error_metros.py): test Whisky 0.34 m de mediana, valid 0.25 m.
Arco que defiende cada equipo: lo deduce de donde se para su arquero (Whisky izq, UdV der en el tramo 600-720).
Remates: 1 de 4 (11:17). Fallan porque:
- la pelota en el AIRE se proyecta mal (sube en la imagen = parece que va hacia la camara, o sale fuera de la cancha):
  un remate levantado no apunta "al arco" en metros. Hace falta la altura de la pelota (o la camara fija).
- cerca del arco, la posesion se la llevan los defensas (12:08-12:09).
- 11:36: la pelota esta lejos, en el fondo, y su proyeccion da valores absurdos (ahora se descartan fuera de -5..33 / -5..20 m).
"gol" no se decide por geometria: queda "al_arco" y se confirma con el marcador.

## Pendiente
- Remates y goles: necesitan la homografia estable (frente C, modelo de keypoints) para saber hacia que arco va la pelota
  y si cruzo la linea (`pipeline/cancha/util.py` ya tiene `cruzo_linea_de_gol`). En partidos editados se puede
  confirmar el gol con el marcador (`pipeline/evaluacion/marcador.py`).
- Duelos: dos jugadores pegados a la pelota alternan de dueno y generan recuperaciones de mas. Idea: exigir que
  el nuevo dueno se mantenga mas tiempo cuando la distancia entre ambos es chica.
- Pelota en el aire sobre una persona (cabeza/pecho) se lee como posesion si la caja esta mal: filtrar por `interpolada`.
- Probar en Whisky cuando esten tracks/roles/pelota de ese tramo.

# Calibracion de remates (31-10-2026)

Meta cumplida en Whisky: **7 de 9 remates encontrados, con 4 remates no anotados**, a una tolerancia de
+-3 segundos. Los siete tambien coinciden con el equipo correcto. Todo se ejecuto con CPU y datos de cache,
sin leer videos ni usar GPU. No se hicieron commits.

## Antes y despues

Se volvio a ejecutar la version inicial antes de modificarla. El valor de 1/9 de la tarea corresponde al metodo
por fin de posesion; la base completa ya incluia el metodo por trayectoria y encontraba 4/9 con 22 falsos.

| Medida | Antes | Despues |
|---|---:|---:|
| Whisky: encontrados / anotados | 4/9 | **7/9** |
| Whisky: remates no anotados (falsos) | 22 | **4** |
| Whisky: total de remates del bot | 26 | 11 |
| Whisky: encontrados con equipo correcto | 4/9 | 7/9 |
| Cuervos vs 3 Leches: equipo1 (3 Leches) | 23 | **6** |
| Cuervos vs 3 Leches: equipo2 (Cuervos) | 29 | **12** |
| Cuervos vs 3 Leches: total | 52 | **18** |

Cuervos abarca 0-1315 s, unos 22 minutos. Ambos equipos quedan en el rango pedido de 5-25 por tiempo.
Sin anotacion, este control comprueba el volumen, no la precision. Los nombres se tomaron del reporte actual;
se conservan tambien equipo1/equipo2 para evitar confundirlos con local/visita.

El denominador incluye los nueve remates/goles de la anotacion, incluido el remate anulado de 11:37.
Las tres asistencias/pases quedan fuera. Se cuenta cada deteccion una sola vez. Ademas de la comparacion oficial
por tiempo, `calibrar_remates.py` comprueba equipo y maximiza las correspondencias respetando el orden temporal.
Los resultados coinciden con el evaluador oficial en esta muestra.

## Cambios y motivo

En `pipeline/eventos/con_cancha.py`, `remates_trayectoria` ahora:

- Mira ventanas de aproximadamente 0.17, 0.25, 0.4 y 0.6 s. Un rebote ya no invalida necesariamente el movimiento
  breve que hubo justo antes. Exige al menos tres muestras y una duracion minima de 0.125 s (tres cuadros a 24 fps).
- Reduce el avance minimo de 2.5 a 1.2 m, pero exige llegar a 4 m de la linea de fondo, antes 12 m. Asi permite
  tiros cortos y descarta muchos pases o conducciones que todavia estan lejos del arco.
- Calcula la velocidad con el intervalo real entre muestras: admite 6-35 m/s. No une huecos mayores de 0.4 s
  ni saltos entre observaciones que superen 35 m/s. Conserva el filtro de puntos aislados de 2.5 m y el rechazo
  de retrocesos mayores de 0.5 m dentro de la ventana.
- Descarta ventanas cuya velocidad previa mediana supere 20 m/s, usando los 0.75 s anteriores y al menos tres
  intervalos cortos. Esto reduce trayectorias aereas mal proyectadas y saltos persistentes.
- Agrupa ventanas hacia el mismo arco mientras no haya una separacion de 2 s entre candidatos consecutivos.
  Se conserva el primer candidato del episodio, en vez de volver a contar la misma llegada cada dos segundos.
- Agrega una senal para el tiro oculto: tras un hueco de 0.5-3 s, la pelota reaparece hasta 4.5 m detras del arco,
  cerca del centro, con al menos cuatro muestras durante los siguientes 0.5 s y soporte de al menos 0.125 s.
  La muestra anterior debe estar del lado de la cancha; una pelota que ya seguia detras no abre otro episodio.
  Esta senal recupera los goles anotados de 07:36 y 08:55. Se deja `zona=None`, porque no se vio desde donde
  se pateo. La geometria puede indicar `al_arco`, pero nunca confirma `gol`.

`VEL_REMATE=7.0`, `MARGEN_ARCO=2.5` y `DIST_REMATE=16.0` se conservaron. La velocidad de 6 m/s corresponde solo
al metodo por trayectoria. Se corrigieron comentarios antiguos que decian que no se contaban tiros desde fuera.

En `pipeline/eventos/eventos.py` solo se agrego un filtro de remates: si al inicio del candidato ya controla
la pelota un jugador de campo del equipo defensor, se descarta esa direccion como remate. Con arquero defensor
se descarta solo si llevaba al menos 0.5 s en posesion: si acaba de recibirla puede ser una atajada valida.
No se aplica ese veto a posesiones reconocidas con las manos, que pueden ser pelota parada o errores de perspectiva.
Se conservan el filtro de pase largo recibido por un companero y la union con remates por posesion.

Las reglas no consultan anotaciones, nombres de partidos, identidades ni segundos particulares del video.
No se cambiaron deteccion, tracking, posesion, pases ni los otros frentes del pipeline.

## Los nueve casos

El reloj es el de la anotacion. El segundo del bot es absoluto en el video, no relativo al tramo de cache.

| Reloj | Segundo anotado | Segundo del bot | Desfase | Estado |
|---|---:|---:|---:|---|
| 07:36 | 439.00 | 439.75 | +0.75 s | Encontrado, Whisky |
| 08:22 | 485.00 | 484.29 | -0.71 s | Encontrado, Union la Villa |
| 08:55 | 518.00 | 519.08 | +1.08 s | Encontrado, Whisky |
| 10:40 | 623.00 | — | — | No encontrado |
| 11:17 | 660.00 | 660.04 | +0.04 s | Encontrado, Whisky |
| 11:37 | 680.00 | — | — | No encontrado, remate anulado |
| 12:08 | 711.00 | 710.63 | -0.38 s | Encontrado, Whisky |
| 13:37 | 800.00 | 799.13 | -0.88 s | Encontrado, Union la Villa |
| 14:52 | 875.00 | 874.75 | -0.25 s | Encontrado, Union la Villa |

Que sigue fallando:

- **10:40, 623 s:** solo 11 muestras visibles/proyectadas en los cinco segundos del diagnostico. Las ultimas
  utiles llegan cerca de 621.7 s, a unos 4 m del fondo; luego reaparece alrededor de (-4.4, -3.5) m. No hay
  una trayectoria suficiente y fiable hasta el arco. La posesion se atribuye a arqueros del equipo contrario.
- **11:37, 680 s:** el remate anulado tiene ocultaciones, posiciones cerca/fuera del fondo y saltos de hasta
  unos 101 m/s en el diagnostico. El movimiento posterior se aleja del arco. No hay evidencia fiable de entrada.
- **Resultado y zona:** se evalua encontrar el remate, no acertar si fue gol, atajada, bloqueo o desde el area.
  Por ejemplo, el gol de 13:37 sigue como `desviado`; varios tiros anotados dentro del area quedan como `fuera`
  porque el primer punto observado es anterior al disparo o la proyeccion esta desplazada. El gol debe confirmarse
  con la fuente oficial; no se corrigieron estas etiquetas a mano.

Los cuatro remates que no estan anotados son:

| Reloj aproximado | Segundo de video | Equipo | Resultado del bot |
|---|---:|---|---|
| 08:11 | 474.21 | Union la Villa | desviado, fuera |
| 09:26 | 549.54 | Whisky | desviado, area |
| 12:34 | 737.21 | Whisky | desviado, fuera |
| 13:20 | 783.38 | Whisky | al_arco, fuera |

Las posesiones y posiciones sugieren pases, conducciones o distorsion de pelota aerea en esos casos.
Son inferencias del cache; no se revisaron los videos para confirmar la causa. Se mantienen como falsos respecto
de la anotacion, sin agregar excepciones para quitarlos.

## Validacion y reproduccion

Se ejecuto el ciclo completo pedido para Whisky:

```powershell
$env:PYTHONDONTWRITEBYTECODE='1'
& D:/futbol-bot/venv/Scripts/python.exe pipeline/eventos/eventos.py whisky_vs_union_la_villa_400s-890s
& D:/futbol-bot/venv_etiquetar/Scripts/python.exe pipeline/evaluacion/remates_verdad.py anotaciones/whisky_remates_1T_07-15.xlsx --partido whisky_vs_union_la_villa --nombre whisky_vs_union_la_villa_400s-890s
& D:/futbol-bot/venv/Scripts/python.exe pipeline/evaluacion/diagnostico_remates.py anotaciones/whisky_remates_1T_07-15.json whisky_vs_union_la_villa_400s-890s
& D:/futbol-bot/venv/Scripts/python.exe pipeline/eventos/eventos.py cuervos_vs_3_leches_0s-1315s
```

El evaluador oficial imprime: `Encontrados 7 de 9 ... no estan anotados: 4`.
Los eventos, estadisticas, reporte de texto y mapas de calor de ambas carpetas de cache se regeneraron.
`eventos.py` no regenera `reporte.html`, que conserva su version previa.

Se agregaron dos scripts en evaluacion:

```powershell
# Prepara posesiones y geometria desde los parquet y mide sin generar reportes.
& D:/futbol-bot/venv/Scripts/python.exe pipeline/evaluacion/calibrar_remates.py --preparar
# Repite rapido usando los datos auxiliares ya preparados.
& D:/futbol-bot/venv/Scripts/python.exe pipeline/evaluacion/calibrar_remates.py
# Casos sinteticos de trayectorias, ruido, huecos, duplicados y control del defensor/atajada.
& D:/futbol-bot/venv/Scripts/python.exe pipeline/evaluacion/test_remates.py
```

Pasaron **9 pruebas sinteticas** y `git diff --check`. El helper guarda sus entradas auxiliares en
`cache/calibracion_remates/`; usar `--preparar` si cambian los parquet o la logica de posesiones. La medicion
inicial se guardo alli como `antes.json`, antes de editar el detector, con `--guardar-base`.

## Limites y siguiente paso

Esto es calibracion sobre una sola muestra anotada, no una medicion independiente de precision. La menor
cantidad de Cuervos puede incluir tiros perdidos; hace falta anotarlos para saberlo. No se necesitan mas
cambios para cumplir la meta pedida, pero antes de considerar confiables los remates hay que:

- Evaluar sin volver a ajustar en otro tramo anotado, incluyendo voleas, bloqueos, rebotes y partidos de noche.
- Mejorar la pelota/proyeccion en los dos casos perdidos; bajar umbrales no recupera informacion ausente.
- Revisar tiros repetidos en menos de 2 s: la agrupacion puede unirlos. Se agrupa antes del veto de posesion,
  por lo que un primer candidato descartado tambien puede ocultar otro posterior del mismo episodio.
- Medir el efecto del filtro de velocidad previa: puede perder una volea tras un pase rapido real.
- Comprobar las reapariciones detras del arco en otros videos; un balon entregado desde fuera tambien podria
  producir esa senal. La zona sigue desconocida y la confirmacion de goles sigue pendiente.

Claude local puede revisar los cambios y decidir su incorporacion. No se modificaron `NOTAS.md`, `BITACORA.md`
ni el mapa Graphify para respetar la lista de archivos autorizada en la tarea; esta nota concentra el cierre.

## Revision de Claude local (31-10-2026)
Verificado: 7/9 y 4 falsos. Pendiente: la ZONA sale mal en remates que el usuario anoto dentro del area (08:22, 13:37 gol, 14:52 marcados 'fuera'): el punto de origen es el primer punto de la ventana, no donde se pateo. Corregir buscando el punto de pateo (ultimo pie del atacante o inicio de la aceleracion).


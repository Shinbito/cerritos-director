# Guia de anotacion manual (frente G - evaluacion)

La idea: anotar a mano UN clip corto (60 s) con cuidado, una sola vez. Despues cada cambio
del pipeline se mide automaticamente contra esa anotacion (`puntaje_eventos.py`,
`puntaje_pelota.py`, `puntaje_roles.py`). No hay que anotar partidos enteros.

Los goles y el tiempo NO se anotan: salen solos del marcador en pantalla (`marcador.py`).

## Como abrirla

Desde `D:\futbol-bot\pipeline\evaluacion`:

```
D:\futbol-bot\venv\Scripts\python.exe anotar.py whisky_vs_union_la_villa --inicio 600 --dur 60
```

- El primer argumento es el partido (nombre corto, o parte del nombre: `paltas`, `pulpos`...) o la ruta de un video.
- `--inicio` y `--dur` en segundos de video. Recomendado: 600 a 660 de Whisky vs Union la Villa,
  que es el mismo tramo que se procesa en `cache/whisky_vs_union_la_villa_600s-720s/`.
- El archivo se guarda solo despues de cada marca en `pipeline/evaluacion/anotaciones/`.
  Si se cierra y se vuelve a abrir con los mismos datos, sigue agregando al mismo archivo.

## Teclas comunes (todos los modos)

| Tecla | Que hace |
|---|---|
| Espacio | play / pausa |
| d / a | avanza / retrocede 1 cuadro |
| e / q | avanza / retrocede 1 segundo |
| z | deshace la ultima marca |
| Esc | guarda y sale |
| Clic | marca un punto (se usa para la posicion del evento o de la persona) |

Conviene anotar en pausa: llegar al momento con d/a, marcar, y seguir.

## Modo eventos (por defecto): posesion, pases, remates, goles

Equipos: **equipo1 = el de la izquierda del marcador** (ej. Whisky), **equipo2 = el de la derecha**
(ej. Union la Villa). Escribir en la primera linea del archivo de notas quien es quien si hay duda.

| Tecla | Marca |
|---|---|
| 1 / 2 | desde este momento la pelota es de equipo1 / equipo2 |
| 0 | desde este momento nadie la tiene (pelota fuera, disputada, juego detenido) |
| p | pase COMPLETO (llego a un companero) |
| f | pase FALLIDO (lo corto el rival o se fue afuera) |
| r | remate al arco |
| g | gol |

Reglas simples:
- **Posesion**: solo marcar los CAMBIOS. Marcar 1/2 en el cuadro en que el jugador controla la pelota
  (no cuando la toca de rebote). La tabla por segundo se arma sola (`_posesion.csv`).
- **Pase**: marcarlo en el cuadro en que sale la pelota del pie. Antes de apretar p/f se puede
  hacer clic sobre el que pasa (queda guardada la posicion). Luego pide dos dorsales: quien pasa y
  quien recibe (para fallido: el rival que corta). Si no se ve el numero, Enter vacio.
- El evento queda con el equipo que tiene la posesion en ese momento: **marcar primero la posesion**.
- **Remate**: cuadro en que sale el tiro. Si termina en gol marcar tambien g (dos filas).
- No adivinar: si no se ve, no marcar. Mejor pocos datos seguros.

Salida:
- `anotaciones/<clip>_eventos.csv`: `t_s, frame, tipo, equipo, de, a, resultado, x, y, nota`
  (tipo = posesion | pase | remate | gol; resultado = completo | fallido para pases). La columna `nota`
  se puede llenar despues en Excel.
- `anotaciones/<clip>_posesion.csv`: `segundo, equipo` (equipo1 | equipo2 | nadie | vacio).

## Modo pelota

```
python anotar.py whisky_vs_union_la_villa --inicio 600 --dur 60 --modo pelota --cada 6
```
Clic sobre el centro de la pelota y avanza solo `--cada` cuadros (6 = 4 veces por segundo a 24 fps).
`n` = la pelota no se ve en este cuadro (tapada o fuera de imagen). `s` = saltar sin anotar.
Salida: `anotaciones/<clip>_pelota.csv` (`frame, t_s, visible, x, y`). 60 s con --cada 6 son 240 clics (~10 min).

## Modo roles

```
python anotar.py whisky_vs_union_la_villa --inicio 600 --dur 60 --modo roles --cada 240
```
En cada cuadro: clic sobre el torso de una persona y luego la tecla del rol; pide dorsal (opcional).
Anotar a TODAS las personas visibles del cuadro, despues `s` para pasar al siguiente (cada 10 s).

| 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|
| equipo1 | equipo2 | arquero1 | arquero2 | arbitro | banca | espectador |

Salida: `anotaciones/<clip>_roles.csv` (`frame, t_s, x, y, rol, dorsal`).

## Despues de anotar

```
python puntaje_eventos.py whisky_vs_union_la_villa_600s-660s
python puntaje_pelota.py  whisky_vs_union_la_villa_600s-660s
python puntaje_roles.py   whisky_vs_union_la_villa_600s-660s
```
El nombre del clip (`<partido>_<inicio>s-<fin>s`) debe coincidir con la carpeta de `cache/`. Si el
pipeline proceso un tramo mas largo (ej. 600s-720s), anotar con `--dur 120` o renombrar el archivo:
los frames son absolutos, asi que un clip anotado mas corto igual sirve dentro del tramo largo.

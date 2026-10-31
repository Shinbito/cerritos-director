# Tarea para GPT: calibrar la deteccion de REMATES (sin GPU)

Lee primero `AGENTS.md`, `CLAUDE.md` y `pipeline/eventos/NOTAS.md`. Trabajas en `D:\futbol-bot-gpt` (rama
`gpt-calibracion`). Python del proyecto: `D:\futbol-bot\venv\Scripts\python.exe` (y para leer Excel:
`D:\futbol-bot\venv_etiquetar\Scripts\python.exe`). Los datos ya analizados estan en `cache/` de esta carpeta
(deteccion, tracking, pelota y cancha listos: NO hay que correr nada de GPU).

## Problema
El usuario anoto a mano los remates del 1er tiempo de Whisky vs Union la Villa (reloj 07:00-15:00):
`anotaciones/whisky_remates_1T_07-15.json` (9 remates/goles, con segundo de video). El analisis del bot de ese tramo
es `cache/whisky_vs_union_la_villa_400s-890s`.
- Remates por fin de posesion (`con_cancha.remate`): encuentra 1 de 9 (el bot pierde al que patea).
- Remates por trayectoria de la pelota (`con_cancha.remates_trayectoria`, nuevo, sin calibrar): ahora salen 26
  (demasiados falsos).

## Objetivo
Ajustar `pipeline/eventos/con_cancha.py` (constantes TRAY_*, VEL_REMATE, MARGEN_ARCO, y la logica de
`remates_trayectoria`) y lo minimo necesario en `pipeline/eventos/eventos.py` para que:
- encuentre la mayor cantidad posible de los 9 remates anotados (tolerancia +-3 s), y
- tenga POCOS remates que no esten anotados (falsos). Meta razonable: >= 6 de 9 encontrados con <= 4 falsos.

Ciclo de prueba (segundos cada vuelta):
```
D:\futbol-bot\venv\Scripts\python.exe pipeline\eventos\eventos.py whisky_vs_union_la_villa_400s-890s
D:\futbol-bot\venv_etiquetar\Scripts\python.exe pipeline\evaluacion\remates_verdad.py anotaciones\whisky_remates_1T_07-15.xlsx --partido whisky_vs_union_la_villa --nombre whisky_vs_union_la_villa_400s-890s
D:\futbol-bot\venv\Scripts\python.exe pipeline\evaluacion\diagnostico_remates.py anotaciones\whisky_remates_1T_07-15.json whisky_vs_union_la_villa_400s-890s
```
Datos utiles: la pelota proyectada a metros tiene ruido (saltos de muchos metros cuando esta en el aire o mal
detectada); 24 cuadros/s; cancha 28x15 m; arcos en x=0 y x=28, centrados en y=7.5, 3 m de ancho; area = franja de
4.04 m frente a cada arco (regla de la liga: gol solo desde el area, pero se patea desde fuera igual).

## Control (no sobre-ajustar)
Corre tambien `cache/cuervos_vs_3_leches_0s-1315s` (22 min, sin anotacion) y reporta cuantos remates salen:
deberia quedar en un rango creible para futbol 5 (unos 5 a 25 por equipo por tiempo), no 0 ni 100.
No ajustes "a mano" segundos especificos del video: las reglas tienen que ser generales.

## Reglas
- Solo tocas `pipeline/eventos/con_cancha.py`, `pipeline/eventos/eventos.py` (solo la parte de remates) y puedes
  agregar scripts en `pipeline/evaluacion/`. NADA de GPU, NADA en `D:\futbol-bot` (otra carpeta).
- NO hagas commits (git no te deja en esta carpeta): Claude local revisa y los hace.
- Comentarios en espanol simple, como el resto del codigo.
- Al terminar escribe `pipeline/evaluacion/CALIBRACION_REMATES.md`: que cambiaste y por que, tabla antes/despues
  (encontrados/9, falsos, y remates en Cuervos vs 3 Leches), y que casos siguen fallando y por que.

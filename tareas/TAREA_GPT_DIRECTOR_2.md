# Tarea GPT: Director de escena — SEGUNDA PASADA

Mismo worktree `D:\futbol-bot-director` (rama director-app), sin commits. Tu primera entrega esta en
`tareas/ENTREGA_GPT_DIRECTOR.md`. Ahora implementa las ACTUALIZACIONES 5 a 10 de `tareas/TAREA_GPT_DIRECTOR.md`
(leelas completas) y lo de abajo, en este orden de prioridad:

1. **QUITAR el control del gimbal del Director** (flechas/pad, AUTO, velocidad, eleccion de camara del gimbal) y QUITAR
   la pestana Gimbal (ACTUALIZACION 10 y siguientes). El seguimiento automatico (proceso de deteccion -> TOKQI 127.0.0.1:8766)
   sigue corriendo sin ventana. El control manual vive en la app TOKQI.
2. **NUEVO: indicador de seguimiento automatico con flechitas** (solo lectura): sobre la camara del gimbal en el Director,
   mostrar con una flecha (direccion + largo/intensidad) hacia donde se esta mandando mover el celular, es decir las
   ordenes pan/tilt que el seguimiento envia al gimbal en ese momento, mas el estado (SIGUIENDO / PELOTA PERDIDA /
   BUSCANDO-gran angular / QUIETO), la posicion de la pelota detectada y la predicha. Datos: el SSE/`/estado` del proceso
   de seguimiento segun `apps/gimbal-director/live/FORMATO_DETECCIONES.md` (el otro agente agrega campos `gimbal`:
   {pan, tilt, estado, objetivo, prediccion}); si aun no vienen, deja el dibujo listo y un modo demo con datos simulados.
   Sin controles: el operador solo mira (sirve tambien para seguir a mano lo que haria el automatico).
3. Lista de "Jugadas guardadas" (jugadas, GOLES y VAR) con Editar/Al aire/Borrar, Lenta, disenos A/B (ACT. 5, 6, 8).
4. VAR: clip a la lista, "Reproducir VAR" maximizado con controles, botones MANTIENE VAR / PIERDE VAR (ACT. 6).
5. Clips permanentes por partido + highlight AUTOMATICO al finalizar con el diseno oficial de gol-obs.html y los recortes
   del operador (ACT. 7, 9 y `tareas/DISENO_OBS_VPS.md`).
6. Buffer del VAR/repeticiones a 60 c/s (el usuario lo pidio).

OJO: el usuario tiene la app corriendo ahora en el puerto 8099 para probar: para tus pruebas usa otro puerto (variable o
argumento) o `--sin-dispositivos` en otro puerto; no mates su proceso. Tests node:test para todo lo nuevo; los existentes deben
pasar. Al final reescribe `tareas/ENTREGA_GPT_DIRECTOR.md` con lo de esta pasada (corto: que cambio, como probar, pendientes).

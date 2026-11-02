# Tarea GPT: seguimiento vivo — SEGUNDA PASADA

Mismo worktree `D:\futbol-bot-vivo` (rama vivo-mac), sin commits. Tu primera entrega: `tareas/ENTREGA_GPT_VIVO.md`.
Implementa las ACTUALIZACIONES 1 a 3 de `tareas/TAREA_GPT_VIVO.md` (leelas completas) en este orden:
1. URGENTE (ACT. 3): la imagen del gimbal en OBS se va ATRASANDO con el tiempo -> receptor sin acumulacion (siempre el
   ultimo cuadro por cliente, SO_SNDBUF chico), prueba larga que demuestre que el retraso no crece, y envio a 60 c/s.
2. Publicar en `/estado` y el SSE (FORMATO_DETECCIONES.md, sin romper v1) un bloque `gimbal`: {pan, tilt (orden enviada,
   -1..1 o la escala real), estado: siguiendo|perdida|buscando|quieto, objetivo (x,y), prediccion (x,y), zoom} a cada orden:
   el Director lo dibuja como flechitas (otro agente, otra rama).
3. ACT. 1: bajar la pelota fuera de cuadro a < 3% a 20-30 det/s calibrando con partidos completos de cache/.
4. ACT. 2: gran angular de busqueda (iOS dual-wide + comando ZOOM + estados en el seguidor + simulacion).
Nota del usuario: este PC es MAS LENTO que el M1 para inferir: optimizar aqui sirve. Mide todo tambien en modo solo-CPU
(proxy pesimista del Mac) y busca bajar latencia total cuadro->orden (preparado, cola, hilo, MJPEG). No uses la GPU para
pruebas largas sin revisar si hay un analisis corriendo (python analizar.py). Al final reescribe tareas/ENTREGA_GPT_VIVO.md (corto).

# Registro de confianza en GPT (Codex) — lo lleva Claude local (gerente)

Regla del usuario (31-10-2026): revisar las tareas de GPT; cuando acumule varias tareas correctas sin errores,
pasarle tareas sin revisarlas completas.

**Politica:** la confianza es POR TIPO de tarea (no es lo mismo programar con pruebas que mirar imagenes).
- 0-2 tareas limpias del tipo: revision completa (correr pruebas/medidas yo mismo + leer lo sensible).
- 3-4 limpias seguidas: revision por muestra (correr pruebas + mirar 1-2 puntos al azar).
- 5+ limpias seguidas: sin revision (solo que las pruebas pasen y leer su resumen).
- Un error real vuelve ese tipo a revision completa. Lo sensible (seguridad, datos de usuarios, produccion,
  borrar cosas) se revisa SIEMPRE.

| # | Fecha | Tipo | Tarea | Resultado de la revision | Errores |
|---|---|---|---|---|---|
| 1 | 31-10 | app (codigo con pruebas) | App tarea 1: front + mock | 29 pruebas OK | ninguno (no pudo hacer commits: limitacion del entorno, no error suyo) |
| 2 | 31-10 | app (codigo con pruebas) | App tarea 2: API real, YouTube, vistas DT | 45 pruebas OK, revise captura | ninguno |
| 3 | 31-10 | app (codigo con pruebas) | App tarea 3: endurecer (tus, 401, polling, despliegue) | 71 pruebas OK, revise seguridad (no guarda tokens, errores sin rutas) | ninguno |
| 4 | 31-10 | calibracion (pipeline, sin GPU) | Remates por trayectoria | verificado 7/9 y 4 falsos | menor: no noto que la zona dentro/fuera del area sale mal en 3 casos |
| 5 | 31-10 | revision de etiquetas (imagenes) | PRUEBA: 20 imagenes del lote de dia | NO ENTREGO: se acabo el limite de uso de ChatGPT (81k tokens) a mitad. Se gasto creditos imprimiendo imagenes en base64; al reintentar, pedirle que use solo las hojas y zoom.py | sin evaluar (no cuenta) |

Estado por tipo: app = 3 limpias (pasa a revision por muestra); calibracion = 1 (revision completa);
etiquetas = 0 (prueba en curso).

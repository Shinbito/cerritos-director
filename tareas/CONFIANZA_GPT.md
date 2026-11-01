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
| 5 | 31-10 | revision de etiquetas (imagenes) | PRUEBA: 20 imagenes del lote de dia (1er intento) | no entrego: limite de uso (gasto creditos en base64) | no cuenta |
| 6 | 31-10 | app (codigo con pruebas) | App tarea 4: liga/privado, visitante, cruce planilla | 108 pruebas OK, revise seguridad (escape, permisos de borrar) | ninguno suyo (el mapa de calor 30x56 fijo lo rompi yo al cambiar la grilla) |
| 7 | 31-10 | reporte (codigo sin pruebas) | Rediseno reporte.html + logos + cadena en jugadas | node --check OK, revise escape y captura | menor: dejo una ruta fija a la carpeta planillas del proyecto principal (corregida) |
| 8 | 01-11 | revision de etiquetas (imagenes) | PRUEBA: 20 imagenes de dia, hojas adjuntas | coincide 44/115 conmigo; revise a mano los desacuerdos: GPT encontro errores reales que yo no vi (autos como personas, publico sin caja, balones quietos). Arquero a/b dudoso en ambos | ninguno claro: MEJOR que mi revision -> hace la estandarizacion; reviso muestra |
| 9 | 01-11 | revision de etiquetas (imagenes) | Estandarizacion: noche (101 restantes), dia 204, lote_01 80 de 155 (sigue) | estadisticas coherentes (publico a espectador/banca, balones agregados, falsos borrados) | menor: cambio 10 de mis 336 correcciones de noche pese a la instruccion de conservarlas |

Estado por tipo (01-11): app = 4 limpias (revision por muestra: correr pruebas + lo sensible);
calibracion = 1 (revision completa); reporte = 1 con detalle menor (revision completa);
etiquetas = 1 limpia + 1 con detalle menor (sigo revisando por muestra).

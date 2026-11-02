# Entrega GPT: seguimiento vivo (02-11-2026)

Rama `vivo-mac`, sin commits. Conservados los cambios previos de Claude. Sin usar GPU, sin modificar `pipeline/` ni `apps/lanzador/`.

- `main.mjs` atiende todas las camaras con una sola sesion ONNX en un hilo de trabajo: prioriza gimbal, prepara el siguiente cuadro mientras infiere y usa el seguidor predictivo. El hilo evita que ORT bloquee captura y control.
- MJPEG directo por camara; OBS de respaldo sin URL. Clases por nombre (corrige jugador_a=6), sharp=1, `/detecciones` y SSE v1 con `?camara=central`; `/estado` incluye gimbal, latencia y ritmo por camara.
- `npm test`: **59 comprobaciones correctas**. Ensayo completo con ONNX CPU y servicios simulados: **606 -> 299 ms** cuadro->orden; **8.8 -> 20 ordenes/s** (OBS sin hilo frente a MJPEG con hilo, v3 384). Son medidas de laboratorio Windows, no del M1 ni del motor real.
- Bench completo v2/v3/v4, 384/416/448/512, dia/noche. v3 448: recall 16/18 de dia y 22/34 de noche a umbral 0.45; v3 512: 16/18 y 24/34. Ninguna resolucion medida llega a 0.90 estricto de dia. Se mantiene v3 448 como compromiso provisional; v4 rinde peor de noche.
- Exportados v2/v3 416 y v4 384/416/448/512/576 en fp32/fp16; corregido orden del grafo fp16. Paquete local `apps/gimbal-director/models/`: **26 ONNX validados**, incluye v2/v3 384/448/512 copiados del proyecto madre. ONNX ignorados por git: copiarlos al Mac junto con clases.json.

Resultados crudos: `apps/gimbal-director/live/bench-resultados/`. Detalle de archivos y paso a paso M1: **seccion 7, Hecho por GPT, de `apps/gimbal-director/OPTIMIZACION_MAC.md`**. En el Mac ejecutar solo `main.mjs`; no iniciar `prueba_gimbal.mjs` en paralelo. El formato v1 conserva sus campos; se anota el filtro opcional por camara.

Pendiente por hardware: medir CoreML/ANE, memoria con OBS/VAR/receptores, superposicion en la vista de la otra rama y calibracion fisica del gimbal. No se entreno Nano/Small: se decide despues de medir el M1.

La revision automatica bloqueo borrar por politica la carpeta temporal vacia `apps/gimbal-director/models/v3/exp_onnx_9cac9xgd` de una exportacion fallida; no se usa y no afecta los modelos finales.

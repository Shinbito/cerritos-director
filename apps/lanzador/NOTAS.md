# Cambio acotado para los modelos del vivo (02-11-2026)

- El selector Modelo agrega v4_nano y v4_small; ambos pasan `--resolucion 448` a los auxiliares.
- Se rechazan nombres desconocidos y modelos livianos ausentes antes de reiniciar procesos.
- Se conservan Dia/v3 y Noche/v2. No se modifica var.mjs ni el cronometro del partido.
- Argumentos comunes en `../gimbal-director/live/perfiles_modelo.mjs`, cubiertos por `npm test` del vivo.
- Sintaxis del lanzador y las 10 pruebas de partido pasan. No se arranco el lanzador real: su limpieza inicial
  cierra procesos de sesiones anteriores del usuario.
- Sigue la arquitectura previa de dos auxiliares (gimbal/director). Para medir una unica sesion ONNX en M1,
  iniciar solo `main.mjs --gimbal` como indica `../gimbal-director/PROBAR_EN_MAC.md`.
- Sin commits. Detalle de modelos y mediciones: `../gimbal-director/live/bench-resultados/TERCERA_PASADA.md`.

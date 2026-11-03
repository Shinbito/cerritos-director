# Tarea GPT: el gimbal reencuentra la pelota con la posicion de la CAMARA FIJA
Worktree D:\futbol-bot-vivo (rama vivo-mac), sin commits. Lee apps/gimbal-director/OPTIMIZACION_MAC.md, live/main.mjs,
live/prediccion.mjs, live/FORMATO_DETECCIONES.md y D:\futbol-bot\ROADMAP.md (seccion "Camara fija ... gimbal").
Contexto: un iPhone FIJO y alto detectara jugadores/pelota y sabra la posicion de la pelota en METROS de la cancha
(calibracion de 4 esquinas; lo hace otro equipo en el repo cerritos-analisis-app, protocolo docs/PROTOCOLO_BLE_VIVO.md alla).
Aqui, en el Director (Mac):
1. Entrada externa de posicion de pelota en metros: endpoint HTTP/WebSocket local (ej. POST /pelota_cancha {t_ms, x_m, y_m,
   visible, conf}) y lectura opcional desde el receptor USB del iPhone fijo (dejar interfaz; el formato final lo define el otro equipo).
2. CALIBRACION DEL GIMBAL: modo en el que el operador apunta el gimbal (TOKQI) a 4-5 puntos conocidos de la cancha (esquinas,
   centro) y la app guarda pan/tilt de cada uno -> ajuste de un modelo metros->(pan,tilt) (homografia o modelo de angulos con
   altura/posicion de la camara). Guardar por cancha.
3. FUSION en el seguidor: si la camara del gimbal ve la pelota, manda su deteccion (como hoy); si la PIERDE (> ~0.5 s),
   apuntar a la posicion de la camara fija convertida a pan/tilt (con prediccion), y volver al seguimiento propio al reencontrarla.
   Estados nuevos en /estado y en gimbal.estado ("camara_fija").
4. Simulacion con cache/ (pelota en metros de cache/*/pelota + cancha_suave) y tests (npm test en live debe pasar).
Entrega: tareas/ENTREGA_GPT_GIMBAL_FIJA.md (corto).

## AGREGADO (usuario): CALIBRACION AUTOMATICA DEL GIMBAL por barrido
En vez de que el operador apunte a mano a 4-5 puntos: modo "Calibrar gimbal" en el que el gimbal se MUEVE SOLO lentamente
(barrido pan/tilt en una grilla que cubra la cancha), y en cada posicion la IA detecta lineas/esquinas de la cancha en la imagen
de la camara del gimbal (lineas blancas: segmentacion + Hough, o el modelo de puntos de cancha de pipeline/cancha si aplica a
futbolito) para obtener la homografia de esa vista; con varias vistas se ajusta el modelo metros->(pan,tilt) completo.
Seguridad: limites de pan/tilt, velocidad baja, boton para detener. Lo manual queda como respaldo.
Simula con video de cache/ si no hay gimbal.

## Nota (03-11-2026)
- El protocolo del iPhone fijo ya existe: copia en D:\cerritos-camera-vivo\docs\PROTOCOLO_BLE_VIVO.md (posiciones en pixeles
  normalizados; la tablet/Director pasa a metros con la calibracion). Usalo para la interfaz de entrada.
- Los tests de apps/lanzador tambien deben seguir pasando: `node --test --experimental-test-isolation=none apps/lanzador/*.test.mjs`.
- Datos de simulacion en D:\futbol-bot\cache\ (solo lectura).

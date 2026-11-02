# Probar el seguimiento en el MacBook Pro M1 (8 GB) — guia corta

Detalle completo: OPTIMIZACION_MAC.md (secciones 5 y 7). Esta guia es el minimo para saber si anda.

## 1. Llevar al Mac
- El repo (rama `vivo-mac` cuando Claude la comitee) y, aparte (no van en git), los modelos en
  `apps/gimbal-director/models/v3/`: `rfdetr-medium-448.onnx` (120 MB), `rfdetr-medium-448-fp16.onnx` (60 MB) y
  `clases.json`. Con eso basta para la primera prueba.
- Node 22 (ideal 22.19 o mas nuevo). En `apps/gimbal-director/live`: `npm install` y `npm test` (debe decir todo correcto).

## 2. Velocidad (5 min, sin camaras)
```
cd apps/gimbal-director/live
node bench.mjs --modelo v3 --resolucion 448 --proveedor todos --rep 30
node bench.mjs --modelo v3 --resolucion 448 --fp16 --proveedor coreml,coreml-gpu
node bench.mjs --modelo v3 --resolucion 448 --proveedor coreml --rep 5 --log 2>&1 | grep -i -E "partitions|supported"
```
Que mirar: **ms de inferencia con coreml** (meta < 40 ms; antes ~80-100), que el proveedor diga coreml (no cpu),
pocas particiones (2-3) y la memoria (RSS). Mandale a Claude la salida completa.

## 3. En vivo con el gimbal
1. Abrir TOKQI, conectar el gimbal, activar "Seguimiento automatico".
2. iPhone por USB con Cerritos Camera abierta (receptor en 8090).
3. Correr SOLO el director (no prueba_gimbal en paralelo: duplicaria el modelo en 8 GB):
   `node main.mjs` (o la app Cerritos, que lo arranca).
4. Mirar cada 5 s la linea `latencia_cuadro_a_orden_ms` (meta < 100 ms) y las detecciones/s de la camara del gimbal
   (meta 20-30). En el Monitor de Actividad, la memoria con OBS + receptores + VAR corriendo.
5. Dejar OBS 20-30 min con la camara del gimbal (fuente Navegador http://127.0.0.1:8090/) y ver si la imagen se atrasa
   (el receptor ya no deberia acumular cuadros).

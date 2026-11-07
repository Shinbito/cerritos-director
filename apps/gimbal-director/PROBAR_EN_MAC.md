# Probar el seguimiento en el MacBook Pro M1 (8 GB) — guia corta

Detalle completo: OPTIMIZACION_MAC.md (seccion 9 y anteriores). Zoom, GitHub/IPA y 30/60: PRUEBA_IPHONE.md.

## 1. Llevar al Mac
- El repo (rama `vivo-mac` cuando Claude la comitee) y, aparte (no van en git), los modelos en
  `apps/gimbal-director/models/v3/`: `rfdetr-medium-448.onnx` (120 MB), `rfdetr-medium-448-fp16.onnx` (60 MB) y
  `clases.json`. Con eso basta para la primera prueba.
- Llevar tambien `models/v4_nano/` y `models/v4_small/` (384/448/512, fp32/fp16 y clases.json). Nano 448 es
  candidato DE DIA; de noche baja el recall frente a Medium. Tabla CPU: `live/bench-resultados/TERCERA_PASADA.md`.
- Node 22 (ideal 22.19 o mas nuevo). En `apps/gimbal-director/live`: `npm install` y `npm test` (debe decir todo correcto).

## 2. Velocidad (5 min, sin camaras)
```
cd apps/gimbal-director/live
node bench.mjs --modelo v3 --resolucion 448 --proveedor todos --rep 30
node bench.mjs --modelo v3 --resolucion 448 --fp16 --proveedor coreml,coreml-gpu
node bench.mjs --modelo v3 --resolucion 448 --proveedor coreml --rep 5 --log 2>&1 | grep -i -E "partitions|supported"
node bench.mjs --modelo v4_nano --resolucion 448 --proveedor coreml --rep 30
node bench.mjs --modelo v4_small --resolucion 448 --proveedor coreml --rep 30
```
Que mirar: **ms de inferencia con coreml** (meta < 40 ms; antes ~80-100), que el proveedor diga coreml (no cpu),
pocas particiones (2-3) y la memoria (RSS). Mandale a Claude la salida completa.

## 3. En vivo con el gimbal
1. Abrir TOKQI, conectar el gimbal, activar "Seguimiento automatico".
2. iPhone por USB con Cerritos Cámara abierta (receptor en 8090).
3. Correr SOLO el director (no prueba_gimbal en paralelo: duplicaria el modelo en 8 GB):
   `node main.mjs --gimbal --modelo v4_nano --resolucion 448` (o v3 para comparar).
   El lanzador permite elegir Nano/Small a 448. Su arquitectura anterior inicia gimbal y director por separado;
   para medir UNA sesion en el M1 usar esta orden directa, con esos procesos del lanzador detenidos.
   El selector del panel del director guarda para el proximo inicio; las opciones de la orden prevalecen.
4. Mirar cada 5 s la linea `latencia_cuadro_a_orden_ms` (meta < 100 ms) y las detecciones/s de la camara del gimbal
   (meta 20-30). En el Monitor de Actividad, la memoria con OBS + receptores + VAR corriendo.
5. Dejar OBS 20-30 min con la camara del gimbal (fuente Navegador http://127.0.0.1:8090/) y ver si la imagen se atrasa
   (el receptor ya no deberia acumular cuadros).

# Revisión de bugs de Cerritos Cámara (PC) — 09-11-2026

Rama `revision-bugs-camara-pc-0911` (desde `gimbal-via-iphone`, a3bb17e). Revisado: `apps/camara-pc` (servidor.mjs,
control.mjs, main.cjs), `apps/gimbal-director/windows/gimbal_ble.py` y el receptor del iPhone
(`apps/iphone-obs/windows-python/recibir_iphone.py` + `ccam_gimbal.py`). Sin hardware y sin GPU (`--sin-detector`),
en puertos aislados (28xxx/38xxx): la app "Cerritos Camara" abierta no se tocó.

## Hallazgos y arreglos (orden de gravedad)

| # | Gravedad | Dónde | Qué fallaba | Cómo se reproducía | Estado |
|---|---|---|---|---|---|
| 1 | Alta | `ccam_gimbal.py` Ordenes, `gimbal_ble.py` ordenes() (8766) | El puerto lee líneas JSON de cualquier TCP: una **página web** con `fetch('http://127.0.0.1:8766',{method:'POST',mode:'no-cors',body:'{"pan":1,"tilt":0}\n'})` (texto plano, sin preflight) movía el gimbal | Probado: el cuerpo del POST se aceptaba como orden | Arreglado 19f9be7 (conexión que empieza como pedido HTTP se corta; prueba nueva) |
| 2 | Alta | `ccam_gimbal.py` + `recibir_iphone.py` (8090/8766/8767) | `socketserver`/`HTTPServer` activan SO_REUSEADDR, que en **Windows deja a dos procesos escuchar el mismo puerto**: un receptor huérfano y uno nuevo se repartían las órdenes del gimbal y la imagen | Arrancar dos receptores con los mismos puertos: el 2.º no fallaba | Arreglado 224d05f (el 2.º ahora falla; comprobado) |
| 3 | Media | `servidor.mjs` | Una excepción sin atrapar (seguidor, orden) mataba el servidor al tiro: receptor y gimbal_ble.py quedaban **huérfanos** con los puertos tomados, y la próxima apertura los usaba como "externos" | Cualquier `throw` en el ciclo de 20 Hz | Arreglado 003ebb1 (try/catch en el ciclo → quieto; `uncaughtException` → salida ordenada con código 1) |
| 4 | Media | receptor `--gimbal` lanzado por servidor.mjs | Repetía la última orden **0,65 s** (valor del Director) si la app se colgaba sin cerrar el socket; con el seguro del iPhone el gimbal podía girar ~0,95 s, no 0,3 como dice el LEEME | App colgada (bucle bloqueado) con el gimbal girando | Arreglado 265455b (`--gimbal-vence`, la app pide 0,3; por defecto 0,65 para el Director; prueba nueva) |
| 5 | Media | `servidor.mjs` HTTP | Sin control de Host: con DNS rebinding una página "del mismo origen" podía mandar `X-Cerritos` (PARAR, mover, ajustes) | `Host: malo.example.com` → antes 200 | Arreglado 0b32946 (→ 403; probado) |
| 6 | Baja | `servidor.mjs` Hijo | Si Python no existe, `spawn` da 'error' sin 'exit': quedaba "corriendo" sin proceso y sin reintento | `--python` a una ruta inexistente | Arreglado 003ebb1 |

## No arreglado (anotado)
- `gimbal_ble.py` y `ccam_gimbal.py` (8767): sin control de Host en `/detener`, `/reanudar`, `/escala` (piden
  `X-Cerritos: 1`; con DNS rebinding se podría DETENER o cambiar la escala, no mover). Mismo arreglo que el #5 si se quiere.
- `leerCuerpo` (servidor.mjs): un cuerpo > 8 KB destruye la conexión y la promesa queda colgada (solo ese pedido).
- `servidor.mjs` escribe al puente sin mirar la contrapresión del socket: si el puente se cuelga sin cerrar, se acumulan
  ~1 KB/s en memoria (irrelevante en un partido).
- Al matar `gimbal_ble.py` con taskkill /F, la última trama quieta depende de que el ciclo de 50 ms alcance a mandarla
  (salir() espera 120 ms antes). Qué hace el gimbal al perder el Bluetooth lo decide su firmware: probar con el real.
- `pagina.html` no se revisó a fondo (solo interfaz; el seguro de 0,3 s del manual está en el servidor).

## Cómo probar
```
cd apps/camara-pc && node tests.mjs                       # 20 pruebas ok
node probar.mjs --sin-detector                            # TODAS OK (puertos 28xxx, sin GPU)
cd ../iphone-obs/windows-python && python -m unittest test_gimbal test_receptor   # 13 ok (2 nuevas)
```
Resultado al terminar (09-11): las tres en verde. `probar.mjs` sin detector: "sin imagen: Suave frena" 291-314 ms.
Para correr desde un worktree nuevo hace falta `apps/gimbal-director/live/node_modules` (aquí: unión a la del worktree
`D:\futbol-bot-gimbal-iphone`, no versionada).

A mano (Bluetooth del PC o iPhone real): con el gimbal girando, cerrar la ventana → quieto; matar el servidor
(`taskkill /PID <servidor> /F`) → quieto a los ≤ 0,3 s; abrir la app de nuevo → no avisa "puente de otro programa".

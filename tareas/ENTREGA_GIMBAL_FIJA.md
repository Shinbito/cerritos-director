# Entrega: el gimbal reencuentra la pelota con la CAMARA FIJA (rama gimbal-camara-fija)

Hecho por Claude el 03-11-2026 (tarea `TAREA_GIMBAL_CAMARA_FIJA.md`). Todo en `apps/gimbal-director/live`, sin GPU.

## Que se hizo
| Archivo | Que hace |
|---|---|
| `camara_fija.mjs` | `EntradaCamaraFija`: pelota en metros `{t_ms,x_m,y_m,visible,conf}`, reloj del iPhone -> local (menor retraso visto + `latencia`), velocidad por minimos cuadrados, prediccion limitada, vence a `edadMax` (0,6 s). Protocolo Cerritos Vivo v1: `decodificarCuadro`/`codificarCuadro`, `Reensamblador` (fragmentos BLE), `ReceptorCamaraFija` (CUADRO en imagen normalizada -> metros con la homografia de 4 esquinas de la camara fija). `FusionCamaraFija`: metros -> mundo del gimbal + **correccion de deriva** (cuando ambos ven la pelota, el residuo va lento a un offset) + `reanclar`. |
| `calibracion_gimbal.mjs` | Modelo metros -> mundo del seguidor. "angulos": gimbal en (cx,cy,h), mundo.x = a + kx·azimut, mundo.y = b + ky·depresion (7 parametros, Levenberg-Marquardt con varios arranques y previo suave ky/kx = 16/9). "homografia" de respaldo. `CalibracionGimbal`: puntos manuales (esquinas, centro, mitades, arcos), ajuste, guardado **por cancha** en `calibracion_gimbal.json`. |
| `lineas_cancha.mjs` | Lineas blancas sin modelo: mascara (clara, poco saturada, mas clara que su entorno y con entorno del color de la cancha), mapa del blanco mas cercano, busqueda por vista + rectas robustas + ICP punto-a-linea global de los 7 parametros. Mismo modelo de cancha que `pipeline/cancha/modelo.py`. Renderer sintetico para pruebas. |
| `barrido_gimbal.mjs` (+ `ajuste_worker.mjs`) | Calibracion AUTOMATICA: grilla en serpentina (7x3 por defecto) alrededor de la pose inicial, orden max 0,25, pausa quieta + foto en cada punto, limites con margen (se detiene si los pasa), tiempo max por punto y total, `detener()`. Ajuste en otro hilo; solo acepta si >= 85 % de las lineas calzan. |
| `prediccion.mjs` | Fusion: si el gimbal no ve la pelota hace >= `fijaTras` (0,5 s) y la camara fija si, apunta ahi (con su velocidad como adelanto, `fijaFeedforward`); estado/fase `camara_fija`/`CAMARA_FIJA`. Una deteccion del gimbal a menos de `radioFija` de ese punto re-engancha al tiro. Sin camara fija: igual que antes. |
| `rutas_camara_fija.mjs` | `POST /pelota_cancha` (JSON o lista), `POST /camara_fija/cuadro` (bytes CUADRO, `?fragmentado=1`), `GET /camara_fija`, `GET /calibracion_gimbal`, `POST /calibracion_gimbal/{punto,borrar,ajustar,reanclar,barrido,detener}` (estos con `X-Cerritos: 1`). |
| `main.mjs` | Integra todo: rutas, fusion en el lazo de 20 Hz, barrido manda las ordenes mientras calibra (estado `calibrando`; se detiene si se cae el puente), `/estado` con `camara_fija` y `calibracion_gimbal`. Panel: fila "CAMARA FIJA · GIMBAL" con punto, Ajustar, Borrar, Reanclar, Calibrar automatico y **DETENER**. `config.json`: bloque `camaraFija`. |
| `publicar.mjs`, `FORMATO_DETECCIONES.md`, `lanzador/seguimiento.mjs` | Estado publico `camara_fija` (la vista muestra "CAMARA FIJA"/"CALIBRANDO"). |
| `simulacion_camara_fija.mjs`, `tests_camara_fija.mjs` | Simulacion con cache y 45 pruebas nuevas. |

## Como probar
- `cd apps/gimbal-director/live && npm test` -> **139 comprobaciones correctas** (94 previas + 45). Lanzador: `node --test --experimental-test-isolation=none apps/lanzador/*.test.mjs` -> 161/161.
- `node simulacion_camara_fija.mjs [cache] --desde 480 --duracion 60 [--lineas]` (cuervos_vs_3_leches, pelota en metros con `cancha_suave`, cegueras de 2 s del detector del gimbal cada 8 s):
  | caso | error medio | fuera de cuadro |
  |---|---|---|
  | sin camara fija | 22,8 % | 14,4 % |
  | con camara fija, calibracion perfecta | 12,4 % | 4,1 % |
  | con 5 puntos manuales | 12,4 % | 4,1 % |
  | manual + origen corrido 0,08 | 12,9 % (deriva estimada 0,07) | 4,1 % |
- En vivo: `curl -X POST -H "Content-Type: application/json" -d '{"t_ms":1234,"x_m":14,"y_m":7.5,"visible":true,"conf":0.9}' http://127.0.0.1:8096/pelota_cancha`.
- Calibrar a mano: apuntar el centro de la imagen del gimbal a 5+ puntos (ideal 7-9: 4 esquinas, centro, mitades) -> "Guardar punto" en cada uno -> "Ajustar y guardar".
- Automatico: con `--gimbal` y el puente conectado, dejar el gimbal mirando el CENTRO de la cancha y apretar "Calibrar automatico" (~1-2 min); DETENER corta el barrido (el seguidor retoma).

## Decisiones
- El TOKQI solo acepta velocidades y no informa angulo: el "angulo" es el giro contado por el seguidor (mundo = imagen + giro, en anchos/altos a zoom normal). Por eso el modelo mapea metros -> ese mundo, y hay reanclar + correccion automatica de deriva (el origen es la pose al arrancar el Director). Si `campoPan/campoTilt` estan mal calibrados, el modelo lo absorbe en kx/ky.
- Modelo de angulos por sobre homografia: con el gimbal cerca del lateral la homografia de 4 esquinas da errores de hasta 0,8 anchos; angulos con 5 puntos ~0,02-0,06, con 9 ~0,01-0,03 (punteria 0,5 %).
- Ajuste por lineas: cada vista se conoce por su giro, asi que no hay incognitas por vista (7 parametros globales). Mascara clasica (sin GPU) en vez del modelo de puntos de `pipeline/cancha`, que es pesado y fue entrenado para la camara de transmision.
- `/pelota_cancha` exige `application/json` (o `X-Cerritos`) para que otra pagina web no pueda inyectar posiciones.

## Que falta / limitaciones
- **Sin probar con gimbal ni iPhone fijo reales.** El transporte USB del iPhone fijo no esta definido: hay `ReceptorCamaraFija.recibir(bytes)` y la ruta `POST /camara_fija/cuadro`; falta el lector del receptor CCAM y `camaraFija.calibracion` (4 esquinas de la camara fija) en config.
- Calibracion automatica: converge en sinteticos si la posicion previa del gimbal (`camaraFija.posicionGimbal` o una calibracion manual previa) esta a ~1,5-2,5 m de la real; con mas error falla (y lo dice, sin guardar). En cuadros reales de cache (`--lineas`) la mascara encuentra 30-40 % de las lineas proyectadas (lineas gastadas, 320 px): falta validarla con imagenes del gimbal real; si no alcanza, usar el manual.
- Suposiciones: gimbal nivelado (sin roll), cancha 28x15 con lineas de basquetbol, zoom normal al calibrar (se compensa la escala si no).
- Quedaron 3 procesos `node run-tests.mjs`/`npm test` colgados de una corrida anterior (PIDs 111980, 88732, 58228); no se pudieron cerrar desde aqui. Las corridas siguientes pasan (12 s).

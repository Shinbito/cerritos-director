# Seguridad del Director — 13-11-2026

## Resumen en 10 líneas

1. Trabajé en `D:/fb-seguridad-director`, rama `seguridad-director`, desde un worktree limpio; sin commits.
2. #5: los puentes iPhone, BLE y TOKQI exigen autenticación antes de recibir velocidades y rechazan HTTP.
3. #6: los auxiliares validan Host, Origin, método y credencial; también corregí las rutas copiadas del receptor.
4. #7: cámara fija exige sesión y MIME principal exacto, tanto para JSON como para cuadros binarios.
5. #12: las subidas exigen HTTPS y un origen autorizado por configuración; la excepción HTTP queda en simulaciones.
6. #13: minuto/segundo deben ser enteros en rango; la vista asigna `.value` y escapa atributos.
7. Pasan 5 pruebas nuevas Node, 6 nuevas Python, las 20 Python existentes y 195 comprobaciones live/gimbal.
8. Batería general: 245 pasan, 6 fallan por `spawnSync ffmpeg EPERM` y 1 queda omitida; los seis fallan también en HEAD.
9. Documenté la credencial compartida, la lista HTTPS, el empaquetado y las pruebas; actualicé notas y Graphify.
10. Falta repetir multimedia sin el bloqueo del entorno, compilar Swift/empaquetados y validar equipos físicos; sin GPU ni servicios reales.

## Cambios y prueba por hallazgo

| Hallazgo | Archivos y comportamiento | Prueba que bloquea el ataque | Configuración |
|---|---|---|---|
| #5, órdenes dentro de HTTP | `apps/iphone-obs/windows-python/ccam_gimbal.py:268`: primera línea autenticada, lectura limitada, rechazo HTTP portado de Cámara PC, un solo controlador; una conexión rechazada no detiene al controlador válido. `apps/gimbal-director/windows/gimbal_ble.py:72`: la misma protección para BLE. `apps/gimbal-director/Sources/TOKQIController/AutomationBridge.swift:67`: credencial compartida y autenticación en `receive`; una línea inválida cierra la conexión y nunca se interpreta su cuerpo como órdenes. `apps/gimbal-director/live/main.mjs:87` y `prueba_gimbal.mjs:52`: envían el saludo antes de velocidades. `live/simular_obs.mjs:20`: también autentica el puente falso y evita registrar el saludo secreto. | `apps/gimbal-director/windows/test_seguridad.py`, casos `test_5_*`: POST con JSON en el cuerpo, HTTP con espacios, JSON sin token, token incorrecto, línea grande, autenticación fragmentada y conexión legítima. El rechazo no cambia pan/tilt ni detiene al dueño válido. `apps/lanzador/seguridad-director.test.mjs`, caso #5: simulador y creación completa/persistente del token. Swift revisado en código; no compilado aquí. | Credencial local compartida, descrita abajo. El protocolo USB CCAM y la app del iPhone no cambian. |
| #6, DNS rebinding | `apps/seguridad-local.mjs:31` y `apps/seguridad_local.py:45`: política común de Host/Origin, métodos y autenticación; también rechaza cabeceras críticas duplicadas. `live/main.mjs:211` y `live/prueba_gimbal.mjs:136`: validación antes del publicador, imágenes, SSE o acciones. `windows/gimbal_ble.py:100` y `windows-python/ccam_gimbal.py:291`: protegen estado/control 8767. Copia adicional en `windows-python/recibir_iphone.py:349`: protege todas las escrituras y rutas del gimbal; mantiene GET de imagen/estado para OBS con Host/Origin válidos. | Node, caso #6: dominio atacante, Origin ajeno/null, puerto incorrecto, preflight, ausencia de sesión, cookie y cliente legítimos. Python, casos `test_6_*`: servidores reales en puertos libres, sin BLE/USB; verifica que DETENER rechazado no cambia estado y que OBS sigue leyendo la foto. | Solo loopback. Clientes nativos usan Bearer; paneles usan cookie de sesión HttpOnly/SameSite=Strict, obtenida al abrir `/`. |
| #7, MIME de cámara fija | `apps/gimbal-director/live/rutas_camara_fija.mjs:22`: sesión obligatoria en todos los POST. Líneas 27/31: MIME principal exacto `application/json` / `application/octet-stream`; ningún encabezado fijo permite saltárselo. Corregida también la ruta binaria que repetía el patrón vulnerable. | Node, caso #7: rechaza `text/plain; application/json` y `text/plain; application/octet-stream`, incluso con credencial. JSON sin sesión y con `X-Cerritos: 1` recibe 403; con sesión y MIME correcto funciona. Cero observaciones/cuadros procesados ante ataques. Actualizados los contratos de `live/tests_camara_fija.mjs`. | Productores HTTP deben mandar Bearer y el Content-Type exacto. Se permiten parámetros normales, como `application/json; charset=utf-8`. |
| #12, subidas firmadas HTTP/destinos ajenos | `apps/lanzador/subida-destinos.mjs:2`: HTTPS, origen exacto configurado, sin usuario/clave/fragmento. `en-vivo-director.mjs:18` y `:145`: valida configuración recuperada/nueva; deshabilita enlaces antiguos inválidos con aviso. `en-vivo-media.mjs:68`: valida antes de leer el archivo y antes de cada GET/PUT/POST; conserva `redirect: 'error'`. `subida-pruebas.mjs:2`: excepción explícita limitada al origen loopback del servidor falso; solo se inyecta desde simulaciones/tests. | Node, caso #12: HTTP, dominio ajeno o con sufijo, puerto distinto, credenciales y fragmentos fallan antes de tocar disco/red. El transporte falso comprueba GET/PUT/POST HTTPS, destino y rechazo de redirecciones. La prueba existente de reanudación HTTP sigue funcionando con la excepción explícita de prueba. | `CERRITOS_SUBIDA_ORIGENES`, lista de orígenes HTTPS exactos separados por comas. Sin lista, no se sube; las cápsulas permanecen locales. |
| #13, atributos de planilla | `apps/lanzador/tiempo-planilla.mjs:1`: valida enteros, minuto 0..180 y segundo 0..59; null/ausente conserva “sin dato”. `liga.mjs:58` y `:133`: valida escrituras y datos recibidos de goles/tarjetas. `planilla-vista.mjs:41`: ya no interpola tiempos en HTML; línea 42 asigna propiedades DOM. También protege período mostrado, plazo y atributos de equipo. `cerritos.mjs:234`: sirve el nuevo módulo de la vista. | Node, caso #13: carga con comillas/atributos, cadenas numéricas, objetos, booleanos, decimales y valores fuera de rango; rechazo al recibir una planilla falsa y asignación segura de `.value` en la vista. Los valores 12:34 y límites válidos se conservan. | Ninguna configuración nueva. La API debe entregar números JSON enteros, no cadenas numéricas. |

También actualicé los clientes de `cerritos.mjs`, `director-api.mjs`, `produccion.mjs`, `vivo.mjs`, `iphones.mjs` y `live/zoom_receptor.mjs` para que sus órdenes legítimas incluyan la credencial. `apps/escritorio/package.json:50` y la sección Mac incluyen ambos módulos compartidos en `apps/`; las excepciones de subida y su simulación no van en el paquete del lanzador.

## Credencial y política local

Por defecto Node, Python y TOKQI leen/crean el mismo archivo `~/.cerritos/control-token`, bajo el usuario que ejecuta las apps. No hace falta copiar un token al iPhone. Se publica completo mediante enlace de archivo, sin reemplazar el de otro proceso que arranque al mismo tiempo. En sistemas POSIX se crea la carpeta con modo 0700 y el archivo con 0600. Los tests usan una credencial de prueba y no crean secretos en el perfil del operador.

Opciones del operador, iguales para todos los procesos:

- `CERRITOS_CONTROL_TOKEN_FILE`: ruta absoluta alternativa al archivo compartido.
- `CERRITOS_CONTROL_TOKEN`: reemplaza el archivo; 32..256 caracteres ASCII, letras, números, `_` o `-`. Debe ser aleatorio y privado. Un valor corto/inválido falla cerrado.
- HTTP nativo: `Authorization: Bearer <token>`. Se conserva `X-Cerritos: 1` donde ya era parte del contrato.
- TCP 8766: primera línea `{"auth":"<token>"}\n`, luego las líneas de velocidades existentes. Sin saludo ya no se aceptan controles antiguos.

Host debe ser `127.0.0.1:<puerto real>` o `localhost:<puerto real>`; ausente, dominio ajeno y puerto distinto se rechazan. Si hay Origin debe coincidir exactamente con HTTP loopback del puerto del servicio, 8099, 8095 o 8096. Origin `null`, páginas externas y solicitudes `Sec-Fetch-Site: cross-site` se rechazan. Solo se permiten GET/POST; no se habilita CORS. Los paneles abren sesión al visitar `/`; las lecturas/API restantes requieren Bearer o cookie. En el receptor de imágenes se permiten GET de foto/MJPEG/estado sin token para OBS, siempre con Host/Origin válidos; sus escrituras y las rutas `/gimbal/` sí requieren autenticación.

Para cambiar la credencial, cerrar todos los auxiliares/TOKQI/lanzador, reemplazar el archivo o variable y volver a abrirlos. Si se usa `CERRITOS_CONTROL_TOKEN` desde una consola, TOKQI abierto desde Finder debe recibir la misma configuración; el archivo compartido evita esa diferencia de entorno. No pegar tokens en URLs ni registrarlos en logs.

## Destinos de subida

Antes de abrir el Director, configurar los orígenes que el operador efectivamente autorice, por ejemplo:

```powershell
$env:CERRITOS_SUBIDA_ORIGENES='https://ligacerritos.cl'
node apps/lanzador/cerritos.mjs
```

El ejemplo no consulta ese sitio. Si el servicio entrega links de otro origen, agregar explícitamente ese origen HTTPS; no agregar automáticamente el host del link recibido. La comparación incluye esquema, nombre y puerto. No hay interruptor de entorno o de la interfaz que habilite HTTP en producción. Los enlaces recuperados que ya no cumplen se deshabilitan en memoria con aviso y deben volver a configurarse.

## Verificación reproducible y límites

Desde la raíz del worktree:

```powershell
node --test --experimental-test-isolation=none apps/lanzador/*.test.mjs
node --test --experimental-test-isolation=none apps/lanzador/seguridad-director.test.mjs
node apps/gimbal-director/live/run-tests.mjs
& D:/futbol-bot/venv/Scripts/python.exe -m unittest discover -s apps/iphone-obs/windows-python -p 'test_*.py'
& D:/futbol-bot/venv/Scripts/python.exe apps/gimbal-director/windows/test_seguridad.py -v
```

Resultados: 245/252 Node generales correctas, seis fallos FFmpeg EPERM y una omitida; 5/5 Node de seguridad; 195 comprobaciones live; 20/20 Python existentes; 6/6 Python de seguridad. Los tests Node/Python se configuran solos con la credencial de prueba. Live usó las dependencias ya instaladas en `D:/futbol-bot/apps/gimbal-director/live/node_modules`, mediante una unión de directorio ignorada por git dentro de este worktree; no se instalaron paquetes ni se modificó ese proyecto.

Los seis fallos se reprodujeron con los tres archivos de pruebas y módulos originales extraídos de `HEAD` (`81d171c`) en una copia local. Afectan: dos casos de en-vivo, dos de linea-editor y dos de linea. Todos fallan al intentar generar medios con `spawnSync ffmpeg EPERM`, antes de validar el cambio. No modifiqué los tests para esconder esos fallos. El respaldo quedó en `apps/lanzador/.local-seguridad-base/` (ignorado); se conservó mediante un traslado reversible porque la política del entorno rechazó su borrado recursivo.

Evidencias completas en `tareas/seguridad-director-{node,regresion,live,python,puentes,base,graphify}.log` (logs locales ignorados). Se comprobó sintaxis Node/Python y el diff; Graphify se actualizó con extracción local, sin LLM. La extracción avisó símbolos no soportados y usó procesamiento secuencial por permisos del entorno.

No se iniciaron servicios del usuario, no hubo solicitudes a VPS/YouTube/ligacerritos.cl, no se usó GPU ni se modificó `pipeline/`. Solo servidores y transportes falsos en loopback con puertos libres. Swift/Xcode y los empaquetados Electron no se compilaron aquí. Queda para Claude/operador repetir la batería multimedia en un entorno que permita FFmpeg, compilar TOKQI y los instaladores, configurar los orígenes reales de subida y comprobar OBS/iPhone/gimbal físicos con las versiones actualizadas.

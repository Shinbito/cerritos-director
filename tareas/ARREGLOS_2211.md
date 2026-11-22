# Arreglos del 22-11-2026 — Director (Windows y Mac), Cámara del PC y Cámara del iPhone

Pedido: «arregla todos los bugs», y después «recuerda sobre todo la app para el Mac y la Cerritos Cámara del iPhone».
Se tomó así: **todo lo que estaba abierto y se puede probar en este PC** se arregla con una prueba que falle antes y pase
después; lo del Mac y del iPhone, que aquí no se puede ejecutar, queda **en ramas listas para compilar en el Mac**, dicho
con todas las letras qué está probado y qué no. La revisión del VAR (15 hallazgos) está en `tareas/REVISION_VAR_2111.md`.

| Qué | Dónde quedó | Probado |
|---|---|---|
| Director | rama `arreglos-2211` (repo `cerritos-director`), worktree `D:\fb-revision-var` | Sí, en Windows (abajo). **En macOS no se ha ejecutado nada.** |
| App para el Mac (Director .dmg) | la misma rama; se compila en el Mac con `RAMA_DIRECTOR=arreglos-2211` | No: falta compilarla y probarla en el Mac |
| Cámara del iPhone | rama `arreglos-camara-2211` (repo `cerritos-camera-ios`), worktree `D:\cerritos-camara-arreglos` | No: **escrito sin compilar**; falta compilar en el Mac y probar en un iPhone |
| Cerritos Cámara (PC) | `D:\Cerritos-entregas\apps-20261122\Cerritos Camara PC` | Sí: arrancada aquí, sin iPhone ni gimbal. Su Autónomo con «Nano 2.0» no tiene modelo (ya pasaba antes; ver abajo) |

## Qué se arregló en el Director

| # | Gravedad | Dónde | Qué pasaba | Cómo se comprobó |
|---|---|---|---|---|
| 1 | **Alta** | `partido-completo.mjs` `guardar` / `paso` | **El Director se quedaba pegado cada 2 s mientras grababa.** Cada lectura del cronómetro guardaba `completo.json` con sincronización forzada a disco, aunque no hubiera cambiado nada. | Perfil de CPU del Director real grabando dos cámaras + prueba `arreglos-2211.test.mjs` + escenario `bucle`. Cifras abajo. |
| 2 | Alta | `en-vivo-media.mjs` `CopiaBuffer.barrer` | El índice de los trozos del búfer copiados a la carpeta del partido también se guardaba bloqueando, con cada trozo (cada 10 s por cámara). | El mismo perfil (0,8 s de 82 s). Ahora `guardarJSONAsinc`. |
| 3 | Media | `en-vivo-director.mjs`, `en-vivo-media.mjs` | Al cerrar un tramo de grabación (cada pausa del partido, **incluida la del VAR**) había tres o cuatro guardados forzados seguidos: hasta 1,3 s sin responder. Dos eran el mismo guardado repetido. | Perfil de CPU + `arreglos-2211.test.mjs`. El registro en vivo ya no se guarda dos veces con lo mismo; el `.json` de la cápsula, la marca del video y la copia de cada trozo ya no ocupan el hilo. |
| 4 | **Alta** | `recibir_iphone.py` | **Dos receptores podían quedarse con el mismo puerto** (en Windows): uno que quedó de una sesión anterior y uno nuevo se repartían la imagen, las órdenes de grabar y el búfer del VAR. | `test_receptor.test_dos_receptores_no_comparten_el_puerto` (fallaba). |
| 5 | Alta (seguridad) | `ccam_gimbal.py` (gimbal vía iPhone, puerto 8766) | **Una página web podía mover el gimbal**: un `fetch` a `127.0.0.1:8766` llegaba como órdenes. | `test_gimbal.test_pedido_http_de_una_pagina_no_mueve_el_gimbal` (dejaba `pan = 1,0`). |
| 6 | Media | `cerritos.mjs` `vigilarIphones` | Con el puerto ya ocupado por un receptor de una sesión anterior, el Director relanzaba el suyo cada 5 s y llenaba el registro (7 veces en 40 s). | Escenario `huerfano` de `probar-var.mjs`. Ahora usa el que ya está y lo avisa una vez. |

### El Director pegado, en cifras (disco D mecánico, dos cámaras grabando)
Se mide el atraso del bucle del Director: cuánto tarda en atender algo. Cada cifra es el peor atraso de una ventana de 2 s.

| Código | Mediana | Ventanas con más de 100 ms | Peor ventana |
|---|---|---|---|
| Antes (`ebcae39`) | **76 ms** | **12 de 35** | 1.037 ms |
| Solo con el arreglo 1 y 2 (tres corridas) | — | 0, 1 y 3 de 36 | 68, 1.401 y 1.257 ms |
| Con todo (`fcbf2d4`) | **9 ms** | **0 de 36** | 61 ms |

- El perfil de «antes»: 4,5 s de cada 82 s bloqueado en `fsync` (3,4 s de `completo.json`, 0,8 s del índice de trozos).
- Las pausas de más de 1 s que quedaban tras el primer arreglo eran las del arreglo 3 (cierre de un tramo).
- **Lo que queda**: el registro en vivo (`en-vivo.json`) se sigue guardando con sincronización en el momento, a propósito:
  es con lo que se recupera un partido tras un corte, y se llama desde muchos lados sin cola. Es un guardado por evento
  real (empieza el partido, se abre o se cierra un tramo). En la última corrida con perfil, el del inicio del partido
  tardó 1,1 s con el disco cargado (fuera de la ventana medida). No es periódico.
- Durante las pruebas del 21-11, con otro programa ocupando el disco y la CPU, el Director llegó a no responder más de
  20 s. Eso se observó, no se midió con perfil: no se puede atribuir entero a este fallo.

### Lo que se descartó midiendo
- Lanzar procesos auxiliares (Python cada 5 s para listar los iPhones, `ffprobe` por trozo): 4–9 ms cada uno.
- El ciclo del cronómetro con un iPhone que no confirma la pausa: lo había anotado como pendiente leyendo el código.
  Medido: el Director ve un cambio del cronómetro en 3,9 s. No se tocó.
- La copia de cada trozo fue mi primera sospecha y estaba equivocada como causa principal (11 ms con el disco libre).
  Con el disco cargado llegó a 144 ms, así que quedó sin bloquear igual (arreglo 3).

## App para el Mac (Director)
Se asumió que «la app para el Mac» es el **Director para Mac** (`Cerritos-*.dmg`). TOKQI Controller se compila de la misma
rama y no se tocó.

- **Cómo se arma**: GitHub no compila (ver «GitHub» abajo); se compila en el Mac con `mac/compilar_apps_mac.sh`. Los valores
  por defecto del script están viejos, así que el comando de esta entrega es (también en `mac/LEEME_MAC.md`):
  ```bash
  cd ~/cerritos-build/director && git fetch origin arreglos-2211 && git checkout -B arreglos-2211 origin/arreglos-2211
  RAMA_DIRECTOR=arreglos-2211 RAMA_CAMARA=arreglos-camara-2211 bash mac/compilar_apps_mac.sh
  ```
- **Qué trae la rama para el Mac**: todos los arreglos del VAR y los de arriba. El VAR usa el mismo código en Windows y en
  Mac (receptor en Python → búfer con ffmpeg → corte anclado); solo cambia el codificador (VideoToolbox), y el corte
  anclado no depende de él.
- **Arreglo del Mac que faltaba**: el 16-11 el Mac dejó en `compilar-mac-1611` un arreglo de `preparar_modelos.sh`
  (TOKQI Controller) que no estaba en `director-final`. Se trajo a esta rama; sin él, compilar desde aquí retrocedía.
- **Empaquetado**: no hay archivos nuevos que la app necesite al correr. Las pruebas del VAR (`pruebas-var/`, con el
  iPhone falso) quedaron fuera del .dmg. El aviso del puerto ocupado dice «Monitor de Actividad» en el Mac.
- **Lo que no se sabe**: con qué versión corre hoy el Mac (en la entrega del 16-11 no hay .dmg), y si las 331 pruebas
  pasan en macOS. `mac/LEEME_MAC.md` le pide al Claude del Mac correrlas antes de entregar.

## Cámara del iPhone
Rama `arreglos-camara-2211` = `compilar-mac-1611` + 1 commit. `compilar-mac-1611` es la rama que quedó del 16-11 al
compilar en el Mac; por las fechas, lo más probable es que la .ipa del 16-11 haya salido de ahí (no hay constancia).
Detalle en `REVISION_2211.md` de ese repo.

- **Revisado para el VAR**: órdenes de grabar y detener, la bandera «grabando» y un detener‑grabar rápido. El iPhone real
  se comporta como el iPhone falso de las pruebas (la bandera cambia en el cuadro siguiente a la orden; cada grabación
  tiene su propio archivo). No se encontró nada del lado del iPhone que explique un VAR fallido.
- **El protocolo no cambió**: la .ipa del 16-11 funciona con el Director nuevo. No es obligatorio reinstalar la cámara
  para tener los arreglos del VAR (sí hay que reinstalarla cada 7 días, por Sideloadly).
- **Escrito, sin compilar**: la app ahora se levanta sola cuando iOS detiene la sesión de cámara por un error o una
  interrupción (llamada, otra app usa la cámara). Antes quedaba parada hasta cerrar y abrir la app. No toca la grabación
  ni el envío por USB; solo corre cuando iOS avisa. Lo que hay que mirar en el iPhone: si iOS manda ese aviso al volver
  del fondo, puede cambiar el texto de estado de la pantalla (cosmético).
- **No se hizo, a propósito**: `movieFragmentInterval` (si la app se cae, el mp4 en curso queda ilegible). Cambia la forma
  de todos los archivos que graba el iPhone; sin un iPhone para probar, arriesga cada grabación por un caso raro.
- **Ojo con el script del Mac**: la cámara es el paso 1 y el script se detiene ante un error. Si el commit nuevo no
  compila y no se arregla rápido, hay que volver a correrlo con `RAMA_CAMARA=compilar-mac-1611` (la rama que ya compiló);
  si no, tampoco sale el Director.

## Cerritos Cámara (PC)
El acceso directo «Cerritos Camara» apuntaba a `D:\futbol-bot-gimbal-iphone\dist\camara\win-unpacked` (empaquetado del
08-11), que **no traía los arreglos de su revisión del 09-11** (gimbal quieto ante un error, página web que mueve el
gimbal, DNS rebinding, puertos exclusivos, seguro de 300 ms). Entre ese empaquetado y la rama `revision-bugs-camara-pc-0911`
solo cambian 4 archivos (`servidor.mjs`, `gimbal_ble.py`, `ccam_gimbal.py`, `recibir_iphone.py`); Electron, `app.asar` y
el detector son idénticos. No hizo falta recompilar: copia del empaquetado + esos archivos.

- Queda en `D:\Cerritos-entregas\apps-20261122\Cerritos Camara PC` y el acceso directo del escritorio apunta ahí.
- Comprobado arrancándola de verdad (puertos de prueba, carpeta de datos aparte): abre su ventana, responde, rechaza un
  `Host` ajeno (403: el arreglo del 09-11), rechaza órdenes sin `X-Cerritos`, y se cierra sin dejar procesos.
  Pruebas de su rama: 20 de control y 13 de Python, todas bien. **Sin iPhone ni gimbal conectados.**
- **Hallazgo aparte, anterior a esta actualización**: arrancadas con el detector, la versión nueva y la del 08-11 dicen
  lo mismo: «sin detector Nano 2.0: No encuentro el modelo v9_2c_nano 448 fp16» (`rfdetr-nano-448-fp16.onnx`). Ese modelo
  no está en ninguna carpeta del PC (nunca se exportó con `Scripts/exportar_onnx.py`), así que **el Autónomo con «Nano 2.0»
  no puede seguir la pelota en la cámara del PC**; con «Medium» sí hay modelo (`D:\futbol-bot\apps\gimbal-director\models`),
  y es el que funcionó el 08-11. No se arregló: exportar el modelo es trabajo del entrenamiento (pesos y GPU).
- Volver atrás: el acceso anterior está guardado en `D:\Cerritos-entregas\apps-20261122\Cerritos Camara (acceso anterior,
  build 08-11).lnk`; el empaquetado del 08-11 sigue intacto en su carpeta.

## Lo que NO se tocó, y por qué
- Director: chequeo de `Host` en los servidores del gimbal y del director de cámaras (8095, 8096, 8767): cargan el
  detector al arrancar y no se pueden probar aquí sin él. Riesgo bajo. Secuencias PNG de las barras de gol que no se
  borran y el texto «Esperando: hay otro partido al aire» tras cancelar: bajos, sin una prueba que los muestre.
- `D:\fb-seguridad-director` (44 archivos sin comitear de otro agente, 13-11): exige una credencial compartida entre el
  Director, el receptor y TOKQI Controller, y probar con el gimbal real. No se copió nada de ahí.
- Cámara Pro (botón de VAR en el iPhone): sigue sin comitear ni compilar en `D:\cerritos-camara-pro` y
  `D:\futbol-bot-director-camara-pro`. Es una función a medio hacer, no un bug.
- Cámara (PC): `Host` en 8767, un cuerpo de más de 8 KB que deja colgado ese pedido, `pagina.html` sin revisar a fondo.

## Para probar con el equipo real (lo que ninguna prueba de aquí cubre)
Con el Director (Windows o Mac), dos iPhones reales y OBS:
1. VAR normal: partido corriendo y grabando, pedir el VAR. El clip muestra la jugada y termina en el momento en que se
   pidió (±1 s). Elegir equipo, MANTIENE o PIERDE, y comprobar que los dos iPhones vuelven a grabar.
2. Con OBS: lo que sale «Al aire» es la jugada de ahora, no la repetición anterior.
3. VAR pedido desde la planilla por el equipo visitante: el Director muestra el lado correcto.
4. Desenchufar un iPhone y pedir el VAR: sale el clip de la otra cámara con el aviso ⚠ de revisar las cámaras.
5. Mientras graba, la ventana del Director responde sin tirones (antes se trababa cada 2 s).
6. Cerrar el Director de golpe y volver a abrirlo: toma imagen igual (si quedó un receptor anterior, lo dice una vez).
7. iPhone (solo con la .ipa de `arreglos-camara-2211`): recibir una llamada grabando; al cortar vuelve la imagen sola.
   Y salir al inicio y volver a la app: el texto de estado sigue siendo el correcto y el Director recupera la imagen.
8. Cámara (PC): abrirla desde el acceso directo con el iPhone y el gimbal: imagen, manual y autónomo.

## GitHub (por qué no compila)
Las compilaciones en GitHub no arrancan: se acabó el tope de gasto de Actions de la cuenta (12 dólares). Lo consumió
`cerritos-analisis-app`: su flujo `compilar.yml` corre **con cada subida a cualquier rama** y cada vez compila el iPhone
en una máquina Mac de GitHub (unos 8 minutos, la máquina cara). El 2 y 3-11 hubo 46 compilaciones completas; desde el
3-11 las 42 siguientes fallan al instante, y por eso tampoco compilaron el Director ni la cámara. Cuando se reinicie el
ciclo vuelve a pasar si no se cambia.

**Arreglado el 22-11 (a pedido del usuario): GitHub ya no compila solo.** Se apagaron en la configuración de GitHub los
tres flujos que compilaban con cada subida. Se hizo ahí y no en los archivos porque cada rama trae su propia copia del
flujo: cambiar `main` no habría detenido las demás ramas.

| Repo | Flujo apagado | Qué compilaba |
|---|---|---|
| `cerritos-analisis-app` | `compilar.yml` | APK, IPA (máquina Mac) y web, con cada subida a cualquier rama |
| `cerritos-director` | `escritorio.yml` | el Director para Mac (dos máquinas Mac) |
| `cerritos-camera-ios` | `ios-ipa.yml` | la .ipa de la cámara (máquina Mac) |

- Comprobado: el estado quedó `disabled_manually` y, con una rama de prueba subida a `cerritos-camera-ios` y a
  `cerritos-analisis-app`, GitHub no lanzó ninguna compilación (en `cerritos-director` solo se comprobó el estado: su
  filtro por carpetas hace que esa prueba no sirva).
- Las corridas rojas viejas siguen en el historial; las subidas nuevas ya no crean ninguna.
- Efecto secundario: la app de los DT ya no recibe un APK de prueba con cada subida (los trabajos baratos de Linux
  viven en el mismo flujo que el de Mac).
- **Siguen activos**: `publicar_apk.yml` y `testflight.yml` (solo con etiquetas `v*` / `ios-v*` o a mano: una etiqueta de
  versión sí compila) y, **sin apagar todavía**, otros flujos que compilan en Mac con una subida: `ios.yml` y
  `camara_ios.yml` en `cerritos-analisis-app`, `escritorio.yml` en `futbol-bot`, `ios.yml` en `liga-cerritos-app` y
  `compilar.yml` en `cerritos-camera`. Gastan del mismo tope. Para apagar uno: `gh workflow disable <archivo> -R Shinbito/<repo>`.
- Un flujo nuevo que alguien agregue en una rama no queda cubierto; el tope de 12 dólares sigue siendo la última barrera.

**Compilar en GitHub a pedido** (cuando haya cupo y el usuario lo decida; ejemplo con la cámara del iPhone):
```bash
gh workflow enable ios-ipa.yml -R Shinbito/cerritos-camera-ios
gh workflow run ios-ipa.yml -R Shinbito/cerritos-camera-ios --ref arreglos-camara-2211
gh run list -R Shinbito/cerritos-camera-ios -w ios-ipa.yml -L 1      # confirmar que la corrida quedó registrada
gh workflow disable ios-ipa.yml -R Shinbito/cerritos-camera-ios      # volver a apagarlo de inmediato
gh run watch <id> -R Shinbito/cerritos-camera-ios && gh run download <id> -R Shinbito/cerritos-camera-ios -D D:\Cerritos-entregas\apps-<fecha>
```
Para el Director: `escritorio.yml`, `-R Shinbito/cerritos-director`, `--ref arreglos-2211`. Esta secuencia no se ha
ejecutado nunca (no se lanzó ninguna compilación): se espera que un flujo apagado no se pueda lanzar y que apagarlo no
cancele una corrida ya registrada, pero eso se confirma recién en la primera compilación real.

## Pruebas
Todo sobre el commit `4fdf943` (el último que toca código; después solo viene este informe), en Windows, con el PC libre:

| Prueba | Resultado |
|---|---|
| Unitarias del Director (`node --test --experimental-test-isolation=none apps/lanzador/*.test.mjs`) | 331 de 331 |
| Python del receptor y del gimbal (`test_gimbal`, `test_receptor`, `test_calidad_usb`) | 23 de 23 |
| De punta a punta (`node apps/lanzador/probar-var.mjs` con los 12 escenarios): Director real, receptor real, ffmpeg real, iPhones y OBS falsos | 125 de 125 |
| Bucle del Director en esa corrida | mediana 18 ms, 0 de 35 ventanas sobre 100 ms, peor 31 ms |
| Cada arreglo falla antes y pasa después | `arreglos-2211.test.mjs` (2 pruebas), `test_receptor`, `test_gimbal`, escenarios `huerfano` y `bucle` |
| Cámara (PC) arrancada de verdad | abre, responde, 403 a `Host` ajeno, cierra limpia |

**No probado en ninguna parte**: nada en macOS; nada con un iPhone real, un gimbal real ni el OBS real; el Swift de la
cámara no se ha compilado; la carga de dos cámaras a 1080p60 reales.

## Estado y vuelta atrás
- **Copia que usas en el PC** (`D:\futbol-bot-director-final`, rama `director-final`): trae todo esto, juntado por avance
  directo desde `ebcae39`. Volver al estado de la mañana (solo arreglos del VAR): `git -C D:\futbol-bot-director-final reset --hard ebcae39`.
  Volver a antes de toda la revisión: `git -C D:\futbol-bot-director-final reset --hard 198ccc0`.
- **GitHub**: subidas las ramas `arreglos-2211` (Director) y `arreglos-camara-2211` (cámara del iPhone). La rama
  `director-final` del remoto **no se tocó** (sigue en `198ccc0`): se sube cuando pruebes un VAR con el equipo real
  (`git -C D:\futbol-bot-director-final push director director-final`).
- **Cámara (PC)**: acceso directo cambiado; el anterior está guardado al lado de la carpeta nueva.
- Worktrees que se conservan: `D:\fb-revision-var` (Director) y `D:\cerritos-camara-arreglos` (cámara del iPhone).

## Commits de la rama `arreglos-2211` (desde `ebcae39`)
1. `04a8b87` Receptor del iPhone: puerto exclusivo en Windows.
2. `6147c9f` Puente del gimbal vía iPhone: una página web ya no puede mover el gimbal; puertos exclusivos.
3. `e9cb3e2` Director: usa el receptor que ya atiende el puerto y lo avisa una vez.
4. `f03aaae` Director: ya no se queda pegado cada 2 s mientras graba.
5. `f1487b3` y `ddfe8c7` Prueba: escenarios `huerfano` y `bucle`, medidor, `--conservar`.
6. `fcbf2d4` Director: menos pausas al cerrar un tramo.
7. `155e585` El arreglo de `preparar_modelos.sh` que el Mac hizo el 16-11.
8. `4fdf943` Para el Mac: `LEEME_MAC.md`, mensajes según el sistema, pruebas fuera del empaquetado.
9. Este informe.

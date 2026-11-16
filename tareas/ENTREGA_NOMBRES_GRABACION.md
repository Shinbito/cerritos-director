# Entrega: nombres de las grabaciones del partido en vivo (10-11-2026)

Ramas (sin mergear, con push):
- Director: `nombres-grabacion` (desde `director-final`), worktree `D:\futbol-bot-nombres-grabacion`.
- App iOS: `nombres-grabacion` (desde `revision-bugs-camara-ios-0911`), worktree `D:\cerritos-camara-nombres`.

Formato único (`partes-modelo.mjs`: `nombreGrabacion`, `limpiarNombre`, `nombreLibre`; igual en Swift y en el simulador Python):

    <fecha> <local> vs <visita> - <1T|2T> parte <n> - <camara>.mp4
    ej. "2026-11-10 Pulmone Sucio vs Cuervos - 1T parte 1 - gimbal iPhone 1.mp4"

Tildes y Ñ se conservan (NFC). `< > : " / \ | ? * % #` y caracteres de control pasan a espacio, los espacios se
juntan, cada equipo se corta a 50 letras y la cámara a 40. Si el nombre ya existe se agrega ` (2)`, ` (3)`… (nunca se
pisa). Sin partido elegido o sin nombres de equipos: queda el nombre de antes. `sugerirPartes` (importación/editor)
reconoce el formato nuevo (`1T parte 2`, también con ` - cámara` y ` (2)`) y los antiguos (`- 1T.mp4`, `- 1T (2).mp4`).

## Por qué el usuario veía nombres sin el partido (diagnóstico)

1. **Causa principal: el receptor del PC no reenviaba el contexto.** `recibir_iphone.py` (director-final) respondía
   **403** a `POST /contexto` (no estaba en su lista de órdenes) y no atendía `/grabaciones*`. El puente
   `puente_archivos.py` existía en el repo iOS pero decía "Falta integrarlo en el receptor". Resultado: el Director
   avisaba "falta contexto de transferencia", el iPhone grababa SIN contexto → `Cerritos-<fecha-hora>.mp4` → Fotos.
2. **Fotos renombraba a IMG_xxxx:** `addResource(..., options: nil)` no fija `originalFilename`.
3. El contexto solo se mandaba justo antes de `/grabar` o `/detener`, un intento de 1,5 s; un 404 se daba por enviado.
4. Con contexto, el archivo en el iPhone se llamaba `cc-<uuid>.mp4` (el nombre bonito era solo informativo).
5. Si el partido llegaba sin equipos, el nombre caía a `Cerritos <fixture> - 1T.mp4` sin aviso.
   (No pude revisar qué .ipa está instalada: hay que verlo en el iPhone, ver "Falta probar".)

## Qué archivo queda con qué nombre

| Grabación | Dónde | Nombre |
|---|---|---|
| iPhone (gimbal o fija) con contexto | iPhone, Documents/Transferencias | `2026-11-10 Pulmone Sucio vs Cuervos - 1T parte 1 - iPhone 1.mp4` (desde que empieza a grabar; el id `cc-…` no cambia) |
| iPhone sin contexto | iPhone → Fotos | `Cerritos-2026-11-10_20-15-00.mp4` (ahora Fotos conserva ese nombre, antes IMG_xxxx) |
| Copiados al PC que se pasan a Fotos a mano | Fotos | el nombre del partido (originalFilename) |
| Copia en el PC (transferencias.mjs) | `<partido>/partido/iPhone 1/` | `… - 1T parte 2 - iPhone 1.mp4`; si hay un archivo suelto igual → ` (2)`; si es otra parte registrada → error de orden como antes |
| Tramos del vivo (en-vivo-media `videoTramo`) | carpeta del tramo | `… - 1T parte n - gimbal iPhone 1.mp4` (n = orden del tramo de esa cámara en el tiempo); corte de señal: `… pieza 2.mp4`; sin partido: `tramo-001-1.mp4` |
| Cápsulas de 7 min de la cámara fija | `camara_fija/capsulas/` | video `… - 2T parte 1 - camara fija iPhone 2.mp4` + `… .json` (lleva `capsula_archivo: "capsula-004-2T"` y por archivo `vps`) |
| Cápsulas en el VPS | link firmado | `901-2026-11-10 Pulmone Sucio vs Cuervos - 2T parte 1 - camara fija iPhone 2.mp4` / `.json` (sin tildes ni Ñ; antes `901-capsula-004-2T-tramo-…`) |
| Enviar al bot | `camara_fija/` | `<carpeta del partido> - camara fija.mp4` (la carpeta ya es `<fecha> <local> vs <visita>`; sin cambio) y `camara_fija.json` |
| OBS (Source Record limpio / programa) | `<partido>/obs/` | `… - 1T parte 1 - OBS limpio 20-15-00.mp4` / `… - 1T parte 2 - OBS programa.mkv`; si OBS ignora el formato, al cerrar se renombra con ` (2)` si ya existe (antes no se renombraba) |
| Clips de goles / VAR / jugadas | carpeta del partido | (antes; ver Correcciones) `GOL 13' Diego Soto.mp4`, `VAR 13' Cuervos.mp4` (+ ` - cámara`), ya dentro de `<fecha> <local> vs <visita>/` y con sufijo ` (2)` (biblioteca.mjs). No los toqué para no cruzarme con el editor de la otra cuenta. |

## Contexto del Director a los iPhones (iphones.mjs, cerritos.mjs, cabina)
- `sincronizarContexto()` cada 2 s: con partido en vivo manda el contexto a cada iPhone conectado que no esté grabando
  (al elegir el partido, al reconectar el iPhone y al cambiar de tiempo). No manda en entretiempo/final (cerraría o
  reabriría el tiempo). Si falla, reintenta con espera creciente (2 s … 60 s) sin frenar las órdenes de grabar.
- Antes de `/grabar` y `/detener`: hasta 3 intentos (timeout 2,5 s).
- La cabina muestra por iPhone "contexto OK: Pulmone Sucio vs Cuervos 1T" o "⚠ SIN CONTEXTO (reintento n)" y un aviso;
  si llega un partido sin equipos, avisa que el video quedará como "Cerritos <fixture>".
- Receptor: `recibir_iphone.py` reenvía `/contexto`, `/grabaciones*` y `/transferencia/estado` al puerto 2346 del iPhone
  por usbmux (`puente_archivos.py`, copiado del repo iOS); con `--directo` al 23461 del iPhone simulado.

## Qué se probó (sin iPhones, sin GPU, sin publicar)
- `node --test --experimental-test-isolation=none apps/lanzador/*.test.mjs`: ver resultado en BITACORA (base 224/224).
  Nuevas: `nombres-grabacion.test.mjs` (tildes, Ñ, NFD, espacios, prohibidos, largos, 2T, VAR/pieza, cápsulas, OBS,
  colisión en la copia al PC, reconocer partes, contexto: reintento, reconexión, cambio de tiempo, entretiempo, cabina)
  y en `obs-grabacion.test.mjs` la colisión al renombrar.
- Simulación de partido (FASE B, `simularPartido` 9+4 min): las 4 cápsulas, sus .json y los 9 archivos del VPS quedaron
  con el nombre nuevo (lista en BITACORA).
- Repo iOS: `python -I -m unittest discover -s Scripts/transferencia` 13/13 (6 nuevas de nombres) y
  `node Scripts/transferencia/probar_con_director.mjs --director D:\futbol-bot-nombres-grabacion` 5/5 con el código real
  del Director: el archivo del iPhone y el del PC quedan `… - 1T parte 1 - iPhone 1.mp4`.
- Receptor real como proceso (`recibir_iphone.py --directo`) + iPhone simulado: `POST /contexto` desde Node → 200 y
  `/transferencia/estado` devuelve `proximo_nombre: "2026-11-10 Pulmón Sucio vs Cuervos - 2T parte 1 - iPhone 2.mp4"`.

## Falta probar con los iPhones reales
1. Compilar la app en el Mac (Xcode 14.2, iOS 15): `git fetch && git checkout nombres-grabacion` en el clon de
   cerritos-camera-ios, abrir `CerritosCamera.xcodeproj`, Product > Archive (o `Scripts/crear_ipa.sh`). Antes, en el Mac:
   `xcrun swiftc -parse-as-library CerritosCamera/Transferencia.swift Scripts/pruebas_transferencia.swift -o /tmp/p && /tmp/p`
   (incluye los casos nuevos de nombres). No se pudo compilar Swift en este PC.
2. Instalar la .ipa nueva en los dos iPhones (confirmar en Ajustes que es la versión nueva: la vieja no tiene /contexto).
3. Con el Director de esta rama: elegir el partido, ver en la cabina "contexto OK" en cada iPhone, grabar 1 min, VAR,
   seguir, entretiempo, 2T. Revisar en Archivos > CerritosCamera > Transferencias los nombres y en el PC
   `<partido>/partido/iPhone N/`. Desenchufar y reenchufar un iPhone: debe volver a "contexto OK".
4. Grabar sin partido elegido: debe quedar `Cerritos-<fecha-hora>.mp4` y en Fotos con ese nombre (no IMG_xxxx).
5. OBS real: que el archivo quede `… - 1T parte 1 - OBS programa.mkv` (o limpio con Source Record).
6. Subida real al VPS con tildes/Ñ en los equipos (los nombres del VPS van sin tildes, pero confirmar que el servidor
   acepta espacios y paréntesis; si no, cambiar solo `vps()` en en-vivo-director.mjs).

## Correcciones tras la revisión de Codex (15-11-2026, `tareas/GPT_REVISION_NOMBRES_CAMARA.md`)
- `\` ahora sí se limpia (`limpiarNombre`; la regex tenía `\|`, que es solo `|`). La carpeta de la cámara en la copia al
  PC se recorta de puntos/espacios y se comprueba que quede dentro de `partido/` (`..` ya lo rechazaba el anuncio).
- OBS (programa): el nombre se elige libre ANTES de `StartRecord` (" (2)", " (3)"… comparando sin extensión) y
  `Output/OverwriteIfExists` se apaga mientras arranca y se restaura (no verificado con OBS real).
- Contexto de los iPhones: un 404 ya no cuenta como enviado (queda "SIN CONTEXTO" y se reintenta con espera creciente);
  se olvida el contexto enviado si el receptor dice `conectado:false` o el puerto desaparece; el mismo contexto se renueva
  cada 30 min (el iPhone lo guarda 4 h); solo se manda con sesión iniciada y nunca el partido demo en modo real
  (`partidoContexto`). Pendiente (iOS): no hay forma de borrar el contexto del iPhone sin cerrar el tiempo.
- Importación: "… parte 1 … pieza 2" va después de la parte 1 con su propio orden (1, 2, 3…), sin cambiar nada si no hay piezas.
- Clips de goles/VAR/jugadas: `<fecha> <local> vs <visita> - GOL 13' Diego Soto.mp4` (sin "1T parte n", para que la
  importación no los tome por partes); sin fecha o sin equipos, como antes.
- iOS (`D:\cerritos-camara-nombres`, sin compilar): al cerrar, el nombre anunciado y el de Fotos es el del archivo reservado
  (con su " (2)"). El mínimo iOS 15 NO se cambió: los modelos CoreML se convierten con `minimum_deployment_target=iOS16`
  (`Scripts/convertir_coreml.py`); bajar el mínimo exige reconvertirlos y compilar en el Mac.

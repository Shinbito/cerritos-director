# Compilar las apps de Cerritos en el Mac (instrucciones para Claude en el Mac)

Si estás corriendo en el Mac del usuario (macOS) y te piden "compilar las apps" o "las instrucciones del Mac",
haz esto. El usuario escribe en español de Chile.

## Compilación del 06-12-2026: Cámara pro + Director para el VAR (léelo primero)
Pedido del dueño: «perfecta compatibilidad con la aplicacion cerritos director» y compilar para el Mac la última versión
«para usar el var». Los valores por defecto del script ya son estas ramas:

```bash
cd ~/cerritos-build/director && git fetch origin director-camara-pro-0612 && git checkout -B director-camara-pro-0612 origin/director-camara-pro-0612
bash mac/compilar_apps_mac.sh      # = RAMA_DIRECTOR=director-camara-pro-0612 RAMA_CAMARA=camara-pro-marcador
```

- **Director (`director-camara-pro-0612`)**: es `arreglos-2211` (VAR del 21-11 y arreglos del 22-11) más el lado Director
  de la Cámara pro: clips de gol/jugada/VAR del iPhone a la Biblioteca y al botón «Repetir al aire» (0,5× o 1×), contexto
  con `{"limpiar":true}`, puente de archivos del receptor. Informe: `tareas/DIRECTOR_CAMARA_PRO_0612.md`.
  En Windows: 355 de 355 pruebas del Director y 5 de 5 del puente. **En macOS no se ha ejecutado nada.** Comprueba:
  1. `git -C ~/cerritos-build/director log --oneline -1` = el commit que dice `D:\_cerritos\AVISOS.md` («DIRECTOR-CAMARA-PRO listo»).
  2. `cd ~/cerritos-build/director && (cd apps/gimbal-director/live && npm ci) && node --test --experimental-test-isolation=none apps/lanzador/*.test.mjs`
     (en Windows: 355 de 355) y `cd apps/iphone-obs/windows-python && python3 -m unittest test_puente_archivos` (5 de 5).
  3. Opcional: `node apps/lanzador/probar-var.mjs` (como abajo, solo probado en Windows).
- **Cámara del iPhone (`camara-pro-marcador`, repo `cerritos-camera-ios`)**: la Cámara pro (interfaz limpia) con el marcador
  de la liga. **Se escribió en Windows sin compilar**: es el paso 1 y con `set -e` un error de Swift detiene todo el script.
  Si no compila y no se arregla rápido, compila solo el Director con `RAMA_CAMARA=arreglos-camara-2211` (la .ipa del 22-11
  funciona con este Director: no tiene clips y el Director lo tolera) y avísale al usuario.
- **Compatibilidad**: el Director nuevo funciona con la cámara vieja (sin clips). La Cámara pro con un Director **viejo**
  (`arreglos-2211` o anterior) NO es segura: ver «Para la cámara» en `D:\_cerritos\AVISOS.md` (`/grabaciones?clips=1`).
  Instala el .dmg nuevo antes de usar la Cámara pro en un partido.
- **Compilar en GitHub en vez del Mac** (lo hace el usuario o el orquestador, con cupo de Actions: estaba bloqueado por
  facturación desde el 11-11). Los flujos siguen apagados; se encienden, se lanzan y se apagan de inmediato:
  ```bash
  gh workflow enable escritorio.yml -R Shinbito/cerritos-director
  gh workflow run escritorio.yml -R Shinbito/cerritos-director --ref director-camara-pro-0612   # .dmg/.zip arm64 + x64
  gh workflow disable escritorio.yml -R Shinbito/cerritos-director
  gh workflow enable ios-ipa.yml -R Shinbito/cerritos-camera-ios
  gh workflow run ios-ipa.yml -R Shinbito/cerritos-camera-ios --ref camara-pro-marcador          # CerritosCamera.ipa
  gh workflow disable ios-ipa.yml -R Shinbito/cerritos-camera-ios
  ```
  Antes hay que subir las dos ramas (`git push director director-camara-pro-0612` desde `D:\futbol-bot`, y
  `camara-pro-marcador` en el repo de la cámara). Los dos flujos tienen `workflow_dispatch` en `main`, que es lo que
  GitHub exige para lanzarlos con `--ref`. `escritorio.yml` (2 máquinas Mac, ~40 min máx. cada una) corre las pruebas
  como informativas y no se detiene si fallan: revisa su resumen.

## Compilación del 22-11-2026: ramas con los arreglos del VAR (anterior)
Para recompilar esa entrega:

```bash
cd ~/cerritos-build/director && git fetch origin arreglos-2211 && git checkout -B arreglos-2211 origin/arreglos-2211
RAMA_DIRECTOR=arreglos-2211 RAMA_CAMARA=arreglos-camara-2211 bash mac/compilar_apps_mac.sh
```

- **Director (`arreglos-2211`)**: trae la revisión del VAR del 21-11 (15 arreglos, `tareas/REVISION_VAR_2111.md`) y los
  arreglos del 22-11 (`tareas/ARREGLOS_2211.md`). Todo se probó en Windows; **en macOS no se ha ejecutado nada**.
  Antes de entregar el .dmg, comprueba en el Mac:
  1. `git -C ~/cerritos-build/director log --oneline -1` muestra el commit que dice el informe del usuario.
  2. Las pruebas: `cd ~/cerritos-build/director && (cd apps/gimbal-director/live && npm ci) && node --test --experimental-test-isolation=none apps/lanzador/*.test.mjs`
     (en Windows: 331 de 331). Si alguna falla solo en el Mac, es un hallazgo: anótalo y avísale al usuario.
  3. Opcional, si hay tiempo: `node apps/lanzador/probar-var.mjs` prueba el VAR de punta a punta con iPhones y OBS falsos
     (~20 min, con el Director y OBS cerrados). Solo se ha corrido en Windows: usa `python3`, ffmpeg y Chrome sin ventana;
     si algo de la prueba no anda en macOS, es un problema de la prueba, no del Director. No la arregles sin avisar.
- **Cámara del iPhone (`arreglos-camara-2211`)**: es `compilar-mac-1611` (la rama que quedó del 16-11 al compilar en el
  Mac) más un commit **escrito en Windows sin compilar** en `CameraService.swift`. Qué revisar si no compila:
  `REVISION_2211.md` en ese repo. **La cámara es el paso 1 y el script se detiene ante un error (`set -e`): si no compila,
  tampoco sale el Director.** Si no se arregla rápido, vuelve a correr todo con `RAMA_CAMARA=compilar-mac-1611` y avísale
  al usuario.
- El protocolo entre el iPhone y el Director no cambió: la .ipa del 16-11 funciona con el Director nuevo.
- Qué probar con el Director del Mac, un iPhone real y OBS: la lista «Para probar con el equipo real» de
  `tareas/ARREGLOS_2211.md`.

## Qué sale
`mac/compilar_apps_mac.sh` deja en el Escritorio del Mac:

| Archivo | Qué es | Repo / rama | Cómo se instala |
|---|---|---|---|
| `CerritosCamera.ipa` | app de cámara del iPhone: **Cámara pro** (clips/VAR al Director, planilla y marcador) sobre gimbal TOKQI + audio + Nano 2.0 + envío al PC + BLE | `Shinbito/cerritos-camera-ios`, rama `camara-pro-marcador` | Sideloadly + Apple ID (dura 7 días) |
| `CerritosDT.ipa` | app de los DTs (Flutter) | `Shinbito/cerritos-analisis-app`, rama `main` | Sideloadly + Apple ID (dura 7 días) |
| `TOKQI Controller.app` | gimbal TOKQI: manual (mouse/teclado/mando) + autónomo con Nano 2.0 o Medium (CoreML), macOS 13+ (SwiftUI, sin dependencias; los modelos los baja con `gh`) | `Shinbito/cerritos-director`, rama `director-camara-pro-0612` (la de `RAMA_DIRECTOR`), carpeta `apps/gimbal-director` (`Scripts/build-app.sh`) | copiarla a Aplicaciones; 1ª vez: clic derecho → Abrir |
| `Cerritos-1.0.0-<arch>.dmg` | Director para este Mac (Electron) | `Shinbito/cerritos-director`, rama `director-camara-pro-0612` | abrir el .dmg y arrastrar a Aplicaciones; 1ª vez: clic derecho → Abrir |

Si TOKQI Controller no compila, el script sigue con el Director y lo avisa al final ("OJO, hubo problemas").

Las ramas se cambian con variables: `RAMA_CAMARA=... RAMA_DT=... RAMA_DIRECTOR=... bash mac/compilar_apps_mac.sh`.

## Pasos
1. Verifica que Xcode esté instalado (`xcodebuild -version`). Si no, pídele al usuario que lo instale desde la
   App Store y lo abra una vez; no se puede instalar desde la terminal.
2. Corre el script desde este repo: `bash mac/compilar_apps_mac.sh`. Necesita:
   - `sudo` una vez (licencia de Xcode): el usuario escribe la clave del Mac, no tú.
   - `gh auth login` en el navegador (los 3 repos son privados): el usuario completa el login, no tú.
   - La primera vez demora 20-40 min (Homebrew, Flutter, CocoaPods, node, ffmpeg, npm ci).
3. Si un paso falla, léelo, arréglalo y vuelve a correr el script (es re-ejecutable: actualiza los repos en
   `~/cerritos-build` y recompila). Arreglos típicos:
   - Flutter/CocoaPods: `flutter doctor`, `cd ~/cerritos-build/dt/ios && pod repo update && pod install`.
   - Xcode de otra versión: `sudo xcode-select -s /Applications/Xcode.app/Contents/Developer`.
   - Director, `npm ci` con binarios nativos (sharp, onnxruntime-node): node 22 (`brew install node@22`).
   - **Si falla la compilación de Swift de Cerritos Camera** (xcodebuild o las pruebas de `Scripts/crear_ipa.sh`):
     la rama `iphone-completa` une gimbal, audio, Nano 2.0, envío al PC y BLE y se armó en Windows sin poder
     compilar. Arréglalo tú en `~/cerritos-build/camara`, en esa misma rama `iphone-completa`: commit en español,
     `git push origin iphone-completa` y vuelve a correr el script. Revisa primero `CerritosCamera/LocalRecorder.swift`,
     `CameraService.swift` (grabación con audio + destino para el PC) y `CerritosCameraApp.swift` (Ajustes).
   - Si arreglas código de otro repo, haz commit en una rama nueva y avísale al usuario; no empujes a `main`.
4. Al final, dile al usuario qué archivos quedaron en el Escritorio y cómo instalarlos (tabla de arriba).

## Notas del Director en el Mac
- Necesita **Google Chrome** instalado (el marcador igual al de Kick se dibuja con Chrome sin ventana) y **ffmpeg**
  (el script lo instala con Homebrew). Codifica con VideoToolbox (motor de medios del Mac).
- La conexión de YouTube y los partidos del PC no se copian: en el Mac hay que poner el cliente OAuth
  (`youtube-client.json`, proyecto Google Cloud `cerritos-dt`) en `~/Library/Application Support/Cerritos/local/`
  y pulsar "Conectar canal de YouTube". El usuario te pasa ese archivo; no lo subas a git.
- Electron 43 a propósito (corre en macOS 12). No lo subas de versión.
- GitHub Actions **no compila solo**: desde el 22-11-2026 los flujos que compilaban con cada subida están apagados a
  propósito en la configuración de GitHub (`Escritorio` en `cerritos-director`, `ios-ipa.yml` en `cerritos-camera-ios`,
  `compilar.yml` en `cerritos-analisis-app`), porque agotaban el tope de gasto de la cuenta. No los vuelvas a encender
  sin que el usuario lo pida. Para compilar en GitHub a pedido: `tareas/ARREGLOS_2211.md`, sección «GitHub».

## TOKQI Controller: qué probar en el Mac (0.2.0, armado en Windows sin compilar)
- `cd ~/cerritos-build/director/apps/gimbal-director && bash Scripts/build-app.sh`. Primero corre dos pruebas sin
  hardware (`Scripts/pruebas_gimbal.swift`, copia del iPhone, y `Scripts/pruebas_tokqi.swift`); si alguna falla, arréglala
  (commit en `director-app`). Si falla `swift build`, revisa primero `VisionAutonoma.swift`, `BLEController.swift` y
  `ContentView.swift` (lo nuevo); los archivos copiados del iPhone (`GimbalMando`, `GimbalSuave`, `VivoDetector`,
  `VivoPostproceso`, `CameraWire`, `GimbalProtocol`) compilan en iOS: si algo de macOS falla ahí, avísale al usuario.
- Modelos: `Scripts/preparar_modelos.sh` baja con `gh` el Nano 2.0 (`Modelos/nano_2_0/RFDETRNano.mlpackage.zip` de
  `cerritos-camera-ios`, rama `iphone-completa`) y el Medium (release `modelos-v1`) y los mete en el `.app`.
- **Velocidad de los detectores** (lo pide el usuario): `bash Scripts/medir_modelos.sh --imagen <un cuadro de la cancha>.jpg`
  imprime carga, primera, p50/p90/máx ms por cuadro y cuadros/s de Nano 2.0 y Medium. El autónomo necesita ≥ 10/s.
  Pega la tabla en `apps/gimbal-director/NOTAS.md` y recomienda el de por defecto (hoy Nano 2.0).
- Con el gimbal: manual (mouse, flechas, mando; "Probar PAN" → `TX PAN 138`), DETENER/Espacio, y autónomo con el
  iPhone en el gimbal por Continuity Camera (sentido: si gira al revés, "Invertir PAN/TILT del autónomo").

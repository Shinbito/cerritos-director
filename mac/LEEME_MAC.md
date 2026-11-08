# Compilar las apps de Cerritos en el Mac (instrucciones para Claude en el Mac)

Si estás corriendo en el Mac del usuario (macOS) y te piden "compilar las apps" o "las instrucciones del Mac",
haz esto. El usuario escribe en español de Chile.

## Qué sale
`mac/compilar_apps_mac.sh` deja en el Escritorio del Mac:

| Archivo | Qué es | Repo / rama | Cómo se instala |
|---|---|---|---|
| `CerritosCamera.ipa` | app de cámara del iPhone **con audio** | `Shinbito/cerritos-camera-ios`, rama `gimbal-puente-audio` | Sideloadly + Apple ID (dura 7 días) |
| `CerritosDT.ipa` | app de los DTs (Flutter) | `Shinbito/cerritos-analisis-app`, rama `main` | Sideloadly + Apple ID (dura 7 días) |
| `Cerritos-1.0.0-<arch>.dmg` | Director para este Mac (Electron) | `Shinbito/cerritos-director`, rama `director-app` | abrir el .dmg y arrastrar a Aplicaciones; 1ª vez: clic derecho → Abrir |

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
   - Si arreglas código de algún repo, haz commit en una rama nueva y avísale al usuario; no empujes a `main`.
4. Al final, dile al usuario qué archivos quedaron en el Escritorio y cómo instalarlos (tabla de arriba).

## Notas del Director en el Mac
- Necesita **Google Chrome** instalado (el marcador igual al de Kick se dibuja con Chrome sin ventana) y **ffmpeg**
  (el script lo instala con Homebrew). Codifica con VideoToolbox (motor de medios del Mac).
- La conexión de YouTube y los partidos del PC no se copian: en el Mac hay que poner el cliente OAuth
  (`youtube-client.json`, proyecto Google Cloud `cerritos-dt`) en `~/Library/Application Support/Cerritos/local/`
  y pulsar "Conectar canal de YouTube". El usuario te pasa ese archivo; no lo subas a git.
- Electron 43 a propósito (corre en macOS 12). No lo subas de versión.
- Las compilaciones en GitHub Actions (workflow `Escritorio`) se cancelan solas (sin minutos de macOS en repos
  privados): por eso se compila en este Mac.

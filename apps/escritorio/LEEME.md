# Cerritos — app de escritorio (Windows y Mac)

App Electron que reemplaza a `Cerritos.exe` + Edge `--app`. Arranca el servidor de
`apps/lanzador/cerritos.mjs` **dentro de la app** (Node embebido de Electron, `ELECTRON_RUN_AS_NODE=1`)
y muestra la interfaz en una ventana propia: sin Edge ni ningún navegador.

## Qué hace

- Arranca `cerritos.mjs --puerto 8099` (sin `--abrir`, así no se lanza Edge), espera a que `/estado` responda y
  recién entonces muestra la ventana (título "Cerritos", icono `build/icon.png`, sin menús, 1500×980; recuerda tamaño,
  posición y maximizado en `ventana.json`).
- Ventanas que abre la interfaz (planilla "↗ Ventana", VAR, "Abrir MP4"): ventanas de la app.
  Enlaces externos (YouTube, ligacerritos.cl, Google): navegador del sistema.
- Login de la liga (Google) y conexión de YouTube: el servidor abre el navegador del sistema como siempre
  (`rundll32` / `open`) y Google vuelve a `http://127.0.0.1:<puerto>/…/callback`, que atiende el servidor de la app.
- Cerrar la ventana = **Salir**: se llama a `/salir` (detiene gimbal, director, receptores de iPhone y ffmpeg) y, si el
  servidor no termina en 6 s, se mata su árbol de procesos (`taskkill /T /F`, o SIGTERM/SIGKILL en Mac).
  El botón **Salir** de la interfaz también cierra la app.
- Instancia única: abrirla otra vez trae al frente la ventana existente.
- Permisos solo para la interfaz local: cámara/micrófono (`getUserMedia`), portapapeles, pantalla completa.
  `<input type=file>` (importar videos), `confirm()` y descargas funcionan como en Chrome.
- Puerto: 8099 por defecto (`--puerto N` o `CERRITOS_PUERTO` para otro inicial). Si está ocupado usa el siguiente libre.
  Si quien lo ocupa es **otro Cerritos** (p. ej. el de `node cerritos.mjs`), la app arranca con `--sin-dispositivos`
  para no pelear por iPhones, gimbal y OBS (puertos fijos 8090+, 8095, 8096) y lo avisa
  (forzar hardware: `CERRITOS_CON_DISPOSITIVOS=1`).

### Diferencias de cerritos.mjs en otro puerto (≠ 8099)

| | 8099 | otro puerto |
|---|---|---|
| Buffer del VAR | `cerritos-var` | `cerritos-var-prueba-<puerto>` (separado) |
| Datos locales | `.local` | `.local` (o `.local-<puerto>` si `--sin-dispositivos`) |
| Callback YouTube | `127.0.0.1:8099/youtube/callback` | `127.0.0.1:<puerto>/…`: funciona (cliente OAuth "de escritorio" acepta cualquier puerto loopback) |
| Login liga (Supabase) | `127.0.0.1:8099/auth/callback` | **solo si esa URL está en la lista de redirecciones de Supabase**; si no, Supabase vuelve a su Site URL y el login no se completa |
| Gimbal/director/iPhones | sí | sí, salvo que arranque `--sin-dispositivos` |

## Dónde guarda los datos (app instalada)

Carpeta del usuario (`userData`): Windows `%APPDATA%\Cerritos`, Mac `~/Library/Application Support/Cerritos`.

- `local/` → lo que antes era `apps/lanzador/.local` (`CERRITOS_LOCAL_DIR`): `youtube-client.json`, tokens,
  `camaras.json`, partidos completos, planilla local. La primera vez se copia desde `D:\futbol-bot\apps\lanzador\.local`
  o `~/futbol-bot/apps/lanzador/.local` (o `CERRITOS_REPO`) si existe.
- `supabase_anon.txt` (clave pública de la liga, necesaria para "Iniciar con Google") y `obs_password.txt`:
  ponerlos aquí (se copian solos desde el repo la primera vez si estaban). En Windows la contraseña de OBS guardada con
  `setx OBS_PASSWORD` sigue funcionando.
- `logs/cerritos.log` (y `.anterior`): salida del servidor.
- `logs/app.log`: pasos de la app con tiempos (arranque, puerto, servidor listo, ventana visible, cierre). Sirve para
  ver qué tarda al abrir o por qué no cerró.
- Abrir Cerritos cuando ya está abierto trae su ventana al frente. Si su servidor no responde en 5 s (quedó a medio
  cerrar o colgado), la app abierta se reinicia sola (queda en `app.log`). Un proceso congelado del todo lo cierra
  Chromium al no contestar.
- `models/` (opcional): modelos ONNX. **No van en el paquete (≈2 GB).** Se buscan en `CERRITOS_MODELOS`,
  `userData/models`, `~/futbol-bot/apps/gimbal-director/models`, `~/Documents/Cerritos/models` y
  `D:/futbol-bot/apps/gimbal-director/models` (Windows, como siempre).
- Clips y videos: igual que antes (`Videos`/`Movies` → `Cerritos`, `Cerritos VAR`).

Corriendo desde el repo (`npm start`) no se usa `local/`: todo queda como con `node cerritos.mjs`.

## Dependencias externas (no incluidas)

- **ffmpeg/ffprobe**: orden de búsqueda: `CERRITOS_FFMPEG`, `resources/ffmpeg/` del paquete, `~/cerritos/bin/`,
  y después el sistema (PATH; en Mac `ffmpeg-full` de Homebrew, `/opt/homebrew/bin` y `/usr/local/bin`, que la app agrega al PATH porque una app
  del Finder no hereda el de la terminal). Sin ffmpeg el VAR queda apagado.
  **Empaquetarlo (opcional)**: antes de compilar, copiar `ffmpeg` y `ffprobe` (`.exe` en Windows) en
  `build/ffmpeg/<mac|win>-<arch>/` (p. ej. `build/ffmpeg/mac-x64/`, `build/ffmpeg/mac-arm64/`, `build/ffmpeg/win-x64/`).
  electron-builder los copia a `resources/ffmpeg/`; si la carpeta no existe, compila sin ffmpeg. La carpeta está en
  `.gitignore`: **no subir binarios a git** (≈80–200 MB y licencia GPL). Mac Intel: binarios estáticos de
  evermeet.cx; Mac M1: Homebrew o un build estático arm64.
- **OBS** con WebSocket (4455), igual que antes.
- **Python** para el receptor de iPhone y el gimbal Bluetooth (Windows: `D:\futbol-bot\venv` o `python`; Mac: `python3`).
- Sí van en el paquete: `apps/lanzador` (sin pruebas ni `.local`), `apps/gimbal-director/live` con su `node_modules`
  (`sharp`, `onnxruntime-node`, `ws`) y los scripts Python del receptor y del gimbal.

## Compilar

Requisitos: Node 22+.

```bash
cd apps/gimbal-director/live && npm ci        # binarios nativos de esta plataforma
cd ../../escritorio && npm ci
npm start                                      # probar desde el repo (npm start -- --puerto 8299 --sin-dispositivos)
npx electron-builder --win --x64               # Windows → dist/Cerritos.exe (portable) y dist/Cerritos-Instalador-1.0.0.exe
npx electron-builder --mac --arm64             # Mac (solo en un Mac) → dist/Cerritos-1.0.0-arm64.dmg/.zip
npx electron-builder --mac --x64
```

Mac sin Mac: workflow `.github/workflows/escritorio.yml` (Actions → *Escritorio* → *Run workflow*). Compila arm64 en
`macos-14` y x64 en `macos-15-intel`, cada uno con sus binarios nativos, y deja los `.dmg`/`.zip` como artefactos.
Si un runner no tiene capacidad, se puede relanzar solo ese trabajo.

Icono: **un solo origen**, `build/icon.png` (hoy el de `tareas/marca/icon-512.png`, 512×512). electron-builder genera
el `.ico` y el `.icns` desde ahí al compilar; para cambiar el logo basta reemplazar ese archivo (mejor 1024×1024).

Electron **43** a propósito: es la última versión que corre en **macOS 12 Monterey** (Electron 44 pide macOS 13;
Electron 38+ pide 12). No subir de 43 mientras se use el MacBook Intel 2015 con macOS 12.

## Instalar

**Windows**: `Cerritos.exe` es portable (doble clic, sin instalar; tarda ~20–30 s en abrir porque cada apertura se
descomprime en una carpeta temporal propia). `Cerritos-Instalador-1.0.0.exe` instala para el usuario con acceso directo en el Escritorio y Inicio.
Sin firma: Windows SmartScreen puede avisar → "Más información" → "Ejecutar de todas formas".

**Mac**: abrir el `.dmg` y arrastrar Cerritos a Aplicaciones. Usar `arm64` en el Mac M1 y `x64` en el MacBook Intel.
Sin firma de Apple (solo ad-hoc): la primera vez clic derecho → Abrir → Abrir, o en Terminal
`xattr -cr /Applications/Cerritos.app`.

## Cierre

Cerrar la ventana, Cmd+Q o "Salir" hacen lo mismo: `/salir` al servidor (apaga gimbal, director, receptores y ffmpeg),
espera hasta 6 s, si no termina lo mata, y la app termina. Respaldo: si `app.exit` no terminara el proceso (pasó en el
Mac Intel con Cmd+Q), `process.exit` a los 1,5 s, y una guardia de 20 s. En macOS la app no queda viva sin ventanas.

## Limitaciones

- Mac **Intel (x64)**: `onnxruntime-node` 1.31 no trae binario para macOS x64, así que el seguimiento automático
  del gimbal y el director con IA (modelos ONNX) no arrancan en ese Mac; la interfaz, planilla, VAR, clips, YouTube y
  Highlight sí funcionan.
- La app de Mac no se probó aquí (se compila en GitHub Actions). Falta probarla en el M1 y en el Intel.
- Si se mata la app a la fuerza (Administrador de tareas), el servidor hijo puede quedar vivo: cerrarlo con
  "Salir" en otra apertura o terminando el proceso `Cerritos.exe` restante.
- Sin firma de código (Windows ni Apple).

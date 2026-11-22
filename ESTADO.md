# Cerritos Director: estado del proyecto (06-11-2026)

App de transmisión de la Liga Cerritos (Chile): Director de cámaras/escenas de OBS, VAR, edición y subida a YouTube,
highlights y seguimiento automático del gimbal. Sirve para retomar en un chat nuevo.

## De dónde sale este repo
- Es el repo `futbol-bot` con su misma historia de git: `main` = rama `director-app` al 03-11-2026 (merge `mac-intel-2`, `74aca66`).
- 06-11-2026: rama `pc/director-2026-11-06` = `director-app` al commit `5b27553` (13 commits nuevos: gimbal vía iPhone,
  editor de línea de tiempo FASE A, FASE B del flujo en vivo, color BT.709 y 5 transiciones). `director-escritorio` y
  `editor-timeline` ya están integradas ahí. Se trabaja en el worktree `D:\futbol-bot-director` del repo futbol-bot.
- Carpetas del bot (`pipeline/`, `etiquetado/`, `evaluacion/`, …) vienen de esa copia; el estado del bot está en `futbol-bot`.

## Primero leer
- `apps/LEEME.md` (mapa de apps), `apps/lanzador/USO.md` (guía de cabina), `apps/lanzador/NOTAS.md`,
  `apps/escritorio/LEEME.md`, `apps/gimbal-director/README.md`.
- Entregas: `tareas/ENTREGA_GPT_DIRECTOR.md`, `tareas/ENTREGA_EDITOR_TIMELINE.md`, `tareas/ENTREGA_DIRECTOR_FASE_B.md`.

## Partes
| Parte | Carpeta | Estado |
|---|---|---|
| Servidor y cabina (Director, YouTube, Highlight, VAR, Planilla) | `apps/lanzador/` | OK. Sin pestaña Gimbal (02-11). |
| App de escritorio Electron (Windows/Mac) | `apps/escritorio/` | OK. Acceso directo «Cerritos Director» en el PC. |
| Seguimiento del gimbal (Node + TOKQI Swift) | `apps/gimbal-director/` | Modo Preciso/Suave en vivo. Modos IA en ramas aparte (no ganan al Suave). |
| Cámaras iPhone por USB (app iOS + receptor Python/plugin OBS) | `apps/iphone-obs/` | Receptor Python probado con iPhone simulado; CCAM-GIMBAL para órdenes al gimbal. |

## Pruebas
```
cd apps/lanzador && node --test *.test.mjs        # 206/206 el 06-11-2026 (~3,5 min)
node apps/lanzador/probar-fase-b.mjs 20 informe.json   # simulación de partido completo (ffmpeg CPU)
node apps/lanzador/probar-var.mjs                      # Director de punta a punta sin hardware (~17 min; Director y OBS cerrados)
```
Revisión del VAR del 21-11-2026 (15 hallazgos, qué quedó sin verificar con hardware): `tareas/REVISION_VAR_2111.md`.
Arreglos del 22-11-2026 fuera del VAR (Director pegado cada 2 s, receptores que compartían puerto, página web que movía
el gimbal, Cerritos Cámara del PC al día), con qué ramas se compila en el Mac (Director y cámara del iPhone) y lo que
quedó sin tocar: `tareas/ARREGLOS_2211.md`. Instrucciones del Mac para esta entrega: `mac/LEEME_MAC.md`.

## Pendientes
1. Probar con los iPhones reales en un partido o amistoso (cortes por USB, subida al VPS real).
2. Reconexión de la transmisión si se cae internet (probar en partido completo).
3. YouTube: el flujo OAuth (loopback + PKCE), la subida y la transmisión en vivo por la API están listos y probados con un Google falso (06-11-2026). Falta que el usuario cree su client_id (`apps/LEEME.md`) y pruebe con el canal real.
4. Decidir si se integra un modo IA del gimbal (ramas `gimbal-red`, `gimbal-ia-r1`, `gimbal-suave-ia` en futbol-bot).
5. Cámara PC (TOKQI con ventana): commit `e355562` en `gimbal-via-iphone` de futbol-bot, aún no integrado.

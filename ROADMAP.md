# Roadmap de Cerritos Director (app de transmisión) — actualizado 06-11-2026

App de transmisión de los partidos de la Liga Cerritos: **Director** (cámaras y escenas de OBS), **VAR** (repetir
jugadas), **YouTube** (armar, compilar y subir el partido), **Highlight** y **seguimiento automático con el gimbal**.
Corre como app de escritorio Electron (Windows/Mac) sobre `apps/lanzador/cerritos.mjs`.

> Este repo nació como copia del repo `futbol-bot` (misma historia de git, rama `director-app`). El roadmap del
> **bot de análisis** (pases, posesión, reporte para el DT) sigue en el repo `futbol-bot`; aquí sólo se sigue la app.

Leyenda: ✅ hecho y probado · 🟡 hecho, falta probar con hardware real · 🔜 siguiente · 🔭 trabajo grande / a decidir.

## 1. Transmisión estable
| Item | Estado | Nota |
|---|---|---|
| App de escritorio Electron sin Edge, instancia única, cierre sin procesos colgados | ✅ | `apps/escritorio/` |
| Portable Windows y app Mac (ffmpeg empaquetado, `CERRITOS_PYTHON`) | ✅ | workflow de escritorio |
| Aviso de transmisión a la liga | ✅ | |
| Reconexión si se cae internet durante un partido completo | 🔜 | probar en un amistoso |
| OBS en Mac Intel (h264 gva) y verificación de que graba | 🟡 | |

## 2. Director
| Item | Estado | Nota |
|---|---|---|
| Cámaras persistentes por UDID (Asignar cámaras), corte bloqueado si falta imagen | ✅ | Director 7 |
| Planilla lateral (goles, tarjetas, cronómetro), fixture con partidos jugados | ✅ | |
| Pestaña Gimbal fuera de la ventana Cerritos (pedido 02-11); control manual en TOKQI | ✅ | el seguimiento sigue arrancando sin ventana |
| Partido automático (FASE B): tramos por planilla, «¿Hago un corte?» cada 7 min, cápsulas al VPS | ✅/🟡 | simulación de 2×20 min OK; falta con iPhones reales |
| Arranca sin IA si onnxruntime no carga | ✅ | |
| Marcador y gráficos con el diseño de la liga | 🟡 | placas OBS según `tareas/DISENO_OBS_VPS.md` |

## 3. VAR
| Item | Estado | Nota |
|---|---|---|
| Búfer y repetición con límites y capas corregidos | ✅ | |
| No se cae con la CPU al 100% (espera por cliente, reconexión de ffmpeg) | ✅ | |
| Exportar la jugada al momento | 🟡 | |

## 4. YouTube y Highlight
| Item | Estado | Nota |
|---|---|---|
| Editor con línea de tiempo tipo Premiere (partido y highlight), compilar y subir con progreso | ✅ | FASE A, `editor-timeline` integrado |
| Línea armada sola al FINALIZAR (inicio, 1T, entretiempo + resumen, 2T, resumen, cierre, marcador quemado) | ✅/🟡 | |
| Highlight del 1T sin VAR, al aire en el entretiempo | ✅/🟡 | |
| 5 transiciones sobrias (escudo + gesto en ámbar) con su generador | ✅ | `apps/lanzador/animaciones/transiciones/` |
| Color BT.709 uniforme en clips del iPhone (arregla «formatos distintos») | ✅ | |
| Highlights Instagram vertical/cuadrado ≤ 90 s | ✅ | sin publicar solos |
| OAuth de escritorio (loopback + PKCE) activado por client_id en la configuración; subir y transmitir en vivo por la API (emisión + RTMP directo a OBS) | ✅/🟡 | 06-11-2026, probado con Google falso (`youtube-oauth.test.mjs`); falta que el usuario cree su client_id (guía en `apps/LEEME.md`) y pruebe con el canal real |

## 5. Gimbal
| Item | Estado | Nota |
|---|---|---|
| Modo Suave (zona central grande) y filtros de pelota falsa, selector Preciso/Suave en vivo | ✅ | |
| Órdenes por el cable USB del iPhone (CCAM-GIMBAL) | 🟡 | |
| Prueba con video pregrabado vs camarógrafo humano | ✅ | `apps/gimbal-director/PRUEBA_VIDEO.md` |
| Modo IA / suave_ia (red de control) | 🔭 | ramas `gimbal-red`, `gimbal-ia-r1`, `gimbal-suave-ia` del repo futbol-bot: no superan al Suave, no integradas |

## 6. Bot en vivo
| Item | Estado | Nota |
|---|---|---|
| «Enviar al bot»: cámara fija completa + `cola-bot.json` | ✅ | |
| Usar la detección del bot en vivo para ayudar al Director/gimbal | 🔭 | |

## Siguiente (sin hardware)
- Pruebas automáticas de la reconexión de la transmisión (simulación de corte de red).

## Necesita al usuario / hardware
- Partido o amistoso con los iPhones reales (cortes por USB, subida al VPS real con `compartir.sh --subida`).
- Crear el client_id de Google Cloud (guía paso a paso en `apps/LEEME.md`), conectar el canal y probar una subida y una transmisión real.
- Decidir si se integra algún modo IA del gimbal (hoy no gana al Suave).

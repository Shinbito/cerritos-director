## Seguridad del Director — 13-11-2026

Puentes TCP iPhone/BLE/TOKQI autenticados antes de recibir velocidades; HTTP rechazado sin afectar al controlador
válido. Paneles 8095/8096 y estado 8767 con Host/Origin/métodos/sesión. Cámara fija exige MIME principal exacto
y sesión en todas sus escrituras. El simulador también consume el saludo sin registrarlo como una orden.
Credencial compartida en `~/.cerritos/control-token`; alternativas CERRITOS_CONTROL_TOKEN_FILE/TOKEN.
195 comprobaciones live, 5 pruebas Node de seguridad y 6 nuevas Python correctas; sin GPU ni equipos físicos.
Swift pendiente de compilar en Mac. Sin commits. Configuración y pruebas: `../../ENTREGA_SEGURIDAD_DIRECTOR.md`.

## 08-11-2026: TOKQI Controller 0.2.0 al día con el gimbal de Cerritos Cámara + autónomo (sin compilar: hecho en Windows)

- Copiados sin cambios del iPhone (iphone-completa bca3947): GimbalProtocol, GimbalMando, GimbalSuave, CameraWire,
  VivoPostproceso, VivoDetector y pruebas_gimbal.swift. Todo pasa por MandoGimbal: límite de velocidad máxima
  (deslizadores, UserDefaults gimbalMaxPan/Tilt), escala 24/18 ajustable 1-100, seguro de 300 ms y DETENER (Espacio).
- Cambio de comportamiento: el manual a fondo ahora es 128±24/±18 (lo probado) y no 128±127.
- Autónomo: AVCaptureDevice (Continuity Camera / capturadora / webcam), Nano 2.0 o Medium en CoreML a 5-15 Hz,
  vista previa con cajas, seguidor Suave del iPhone; el manual gana 2 s.
- build-app.sh: pruebas, modelos (preparar_modelos.sh, fuera de git), NSCameraUsageDescription. Sin entitlements (ad hoc).
- Pendiente en el Mac: compilar, `bash Scripts/medir_modelos.sh` (tabla Nano vs Medium), probar con el gimbal y calibrar
  el sentido (Invertir PAN/TILT del autónomo) y latencias del seguidor (ParametrosSuave.latencia/latenciaCamara).

## 02-11-2026: GPT, tercera pasada vivo (sin commits)

- 12 ONNX Small/Nano exportados (384/448/512, fp32/fp16), comprobados en CPU; clases v4 y SHA256 de modelos/checkpoints.
- 28 mediciones CPU contra v3 448. Nano 448 dia 16/18, 235 ms, RSS 350 MB; noche 14/34 frente a 22/34 Medium.
  Candidato de dia, sin prometer mejora grande o 20-30 det/s en M1. fp16 mas lento y mas RAM en esta CPU.
- 54 candidatos calibrados SOLO en Cuervos, finalistas a 20/25/30. Tabla final: Cuervos 1.8-2.2% fuera;
  Whisky 7.2-8.6%; IMG 2.0-22.3%. Meta <3% NO validada. Config conservada; faltan partidos completos independientes.
- Main y panel admiten livianos; panel guarda para el proximo inicio. Cambio minimo en el lanzador: selector Nano/Small a 448.
- 94 comprobaciones del vivo, 4 casos Python, 18 vectores CCAM y 10 pruebas de partido pasan. Ensayo con servicios
  simulados: Nano 448 CPU, cuadro->orden OBS 350 ms / MJPEG 284 ms, control ~20 Hz. Seleccion de modelo y formato v1 verificados.
- Punto 4 agregado: grabacion local HD1080p60 HEVC a 18 Mbit/s, 4K opcional apagado y calidad real visible.
  Cinco fuentes en Sources verificadas; nueve pruebas Swift preparadas para GitHub, sin ejecutar (no hay Swift/Xcode).
  Swift cambiado: copia al repo iOS pendiente por permisos; ios/Scripts/sincronizar_ios.ps1 prepara ocho archivos con SHA256.
  Guia fisica GitHub/IPA/zoom/60/termica/HEVC en PRUEBA_IPHONE.md.
- Modelos en este worktree (fuera de git): la ruta D:/futbol-bot no es escribible en esta sesion.
  Scripts/entregar_modelos.ps1 deja la copia con verificacion SHA256 preparada para ejecutar fuera del entorno restringido.
- Tablas y JSON: live/bench-resultados/TERCERA_PASADA.md. Detalle en OPTIMIZACION_MAC.md seccion 9.

2026-11-01: prototipo de entrada automática directa, auxiliar OBS/ONNX y simulación de 41 s. 13 comprobaciones correctas. Pendiente: compilar Swift, medir inferencia en Mac y probar tres cámaras y gimbal.

2026-11-02 (GPT, vivo-mac, sin commits): director con una sola sesion ONNX en hilo, MJPEG, predictor y JSON/SSE v1 por camara; sharp=1. 59 comprobaciones correctas. Bench CPU v2/v3/v4 384/416/448/512 dia/noche y 26 modelos fp32/fp16 validados. Ensayo simulado: OBS sin hilo 606 ms / 8.8 ordenes/s -> MJPEG con hilo 299 ms / 20 ordenes/s (v3 384 CPU). Paso a paso y limites en OPTIMIZACION_MAC.md, seccion Hecho por GPT. Siguiente: medir CoreML, memoria y calibracion fisica en el M1; la vista de apps/lanzador no se modifico.

## 02-11-2026: GPT, segunda pasada vivo (sin commits)
- Receptor probado 1803.6 s sin crecimiento de retraso; objetivo USB 60 c/s (54.3 recibidos bajo carga), ventana de tres ACK.
- Telemetria /estado y SSE por orden, zoom dual-wide con busqueda/confirmacion, conversion por zoom de cada cuadro.
- Cola de tensores limitada a 50 ms: CPU v3 384 MJPEG p90 798 -> 566 ms en servicios simulados; control 20 Hz.
- 77 comprobaciones Node, 3 unittest receptor, 18 vectores CCAM. GPU ajena no utilizada.
- Calibracion con partidos: <3% en Cuervos, no en validacion Whisky/IMG. Ajuste agresivo y compensacion visual no activados.
- Small/Nano preparados; pesos finales aun ausentes. Siguiente: ejecutar Scripts/medir_livianos.ps1 cuando existan,
  compilar Swift en Xcode, medir USB/OBS/termica en el M1 y mejorar validacion fuera de Cuervos.
- Numeros, tabla completa y comandos: OPTIMIZACION_MAC.md seccion 8; entrega corta: tareas/ENTREGA_GPT_VIVO.md.

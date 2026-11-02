# Tarea GPT: Director — MARCADOR CON RELOJ QUEMADO EN EL VIDEO DEL PARTIDO (rapido)
Worktree D:\futbol-bot-director, sin commits. Empieza despues de la octava pasada.
Pedido: el video del partido completo para YouTube debe llevar el MARCADOR de la transmision (equipos, goles y reloj
"1T 14:08", como el marcador chico de gol-obs.html) y la barra de cada GOL, igual que en vivo. Hoy esa grafica sale de la
pagina (gol-obs.html render=1, cuadro a cuadro con Chrome): renderizar 45 min x 60 c/s asi es lentisimo. Hacerlo RAPIDO:
1. Marcador + reloj NATIVO con ffmpeg (drawtext/overlay) replicando el diseno de gol-obs.html (DISENO_OBS_VPS.md: colores,
   Archivo cursiva/Archivo 515 de tareas/diseno_ligacerritos/fuentes, posicion y tamanos): el reloj se calcula por expresion
   del tiempo del video (sin renderizar imagenes por segundo) y el marcador cambia en los instantes de gol (enable='between(t,a,b)').
   Opcional: capturar UNA vez con Chrome el fondo/escudos del marcador como PNG y encima drawtext para numeros y reloj.
2. Barras de GOL animadas (10 s c/u): esas SI desde gol-obs.html render=1 con Chrome, solo en los tramos de
   window.momentosAnimados (pocos segundos por gol), a PNG con transparencia (o MOV con alfa), y overlay en su instante.
3. SINCRONIA reloj <-> video: el cero del reloj = saque inicial marcado en el editor de recorte (o el inicio recortado de la
   parte); pausas del cronometro: usar los eventos del timer de la liga (estado pausado/var y segundos_base/ultimo_cambio del
   fixture; pedir al VPS un endpoint de eventos del timer si no existe y anotarlo) o permitir marcar pausas a mano.
   Goles: minuto/segundo/periodo de la planilla (GET /api/app/partido).
4. Rendimiento: como hay que recomprimir todo el video para quemar el marcador, usar codificacion por hardware
   (h264/hevc_videotoolbox en Mac, nvenc/qsv/amf si existen en Windows) con bitrate >= original para calidad maxima
   practica; medir tiempo por minuto de video y reportarlo. Casilla "Con marcador" (activada por defecto) en la pestana YouTube;
   sin ella, sigue la union sin recomprimir.
Tests con video sintetico (reloj correcto con una pausa, cambio de marcador en el gol, barra en su instante).
Entrega en tareas/ENTREGA_GPT_DIRECTOR.md (seccion "Marcador quemado").

## CAMBIO DE ENFOQUE (usuario): TODO con marcador; la fuente principal es la SALIDA DE OBS
- El partido completo y los highlights SIEMPRE con marcador (sin casilla para desactivarlo).
- Fuente PRINCIPAL = la imagen de PROGRAMA de OBS (lo que se transmite: camaras elegidas, marcador, barras de gol, VAR):
  a) GRABACION LOCAL de OBS en ALTA calidad, independiente del bitrate del stream (Ajustes > Salida > Grabacion: 1080p60,
     codificador por hardware, CQP/CRF alto o >= 40 Mbps, MKV/fragmentado para no perder si se corta, remux a MP4 al terminar).
     La app la configura/inicia/detiene por obs-websocket junto con Grabar/Pausar/entretiempo/fin (StartRecord/StopRecord/
     PauseRecord) y nombra el archivo segun el fixture.
  b) BUFER DE REPETICION de OBS (Replay Buffer, hoy APAGADO: el log de Cerritos lo dice) para los clips de "Repetir jugada",
     goles y VAR: SaveReplayBuffer -> clip con marcador y graficas tal como salio al aire. Mantener el buffer de camaras
     (iPhone) como respaldo y para angulos alternativos.
  c) Partido completo para YouTube = grabacion de OBS (1T y 2T) + animaciones + resumenes, sin recomprimir lo grabado.
     Highlights / Reels = cortes de la grabacion de OBS (o del replay buffer).
- El marcador NATIVO con ffmpeg (puntos 1-4 de arriba) queda SOLO como respaldo para videos crudos del iPhone sin
  grabacion de OBS (ej. los del domingo de prueba en fecha 3).
- Si la octava pasada saco highlights de la grabacion original del iPhone, cambiar a la de OBS (el iPhone queda de respaldo).

## AJUSTE (usuario): el partido para YouTube SIN repeticiones ni VAR (pero con marcador y barras de gol)
Grabar el PROGRAMA no sirve (incluye repeticiones, y durante una repeticion no se grabaria el juego en vivo). Solucion:
- Estructura de escenas en OBS: escena "Partido" = la camara elegida por el director (la app cambia la fuente/escena de
  camara DENTRO de "Partido", no la escena de programa) + marcador + barras de gol (gol-obs.html). Programa normal = "Partido";
  "Repeticion" y "VAR" son escenas aparte que solo se ponen al aire durante la repeticion.
- Grabar "Partido" de forma CONTINUA e independiente del programa con el plugin gratuito "Source Record" (Exeldro, Windows y
  Mac): filtro Source Record en la escena "Partido", codificador por hardware, alta calidad. Asi la grabacion "limpia" sigue
  el juego en vivo aunque al aire haya una repeticion. La app lo configura/arranca/detiene por obs-websocket
  (SetSourceFilterSettings / vendor requests del plugin) con Grabar/Pausar/entretiempo/fin; documentar la instalacion del plugin.
- YouTube = grabacion "Partido" (limpia) + animaciones + resumenes. Highlights/Reels y clips de "Repetir jugada" = Replay
  Buffer del programa o cortes de la grabacion limpia (preferir la limpia para los Reels).
- Si el plugin no esta instalado: avisar claro y caer a grabar el programa recortando automaticamente los tramos en que la
  app puso Repeticion/VAR al aire (la app guarda esos instantes), dejando constancia de que esos tramos del juego se pierden.
- Medir carga del Mac con stream + grabacion limpia + replay buffer (3 codificaciones por hardware).

NOTA (Claude 02-11): en el OBS del PC Windows (perfil "Sin Título", respaldo basic.ini.bak-20261102-claude) quedo:
Salida simple, Grabacion calidad "HQ" (indistinguible) con codificador por hardware AMD HEVC (amd_hevc), formato hybrid_mp4,
60 c/s, Bufer de repeticion ACTIVADO (30 s, 2 GB). En el Mac la app debe aplicar lo equivalente con Apple VideoToolbox
(apple_hevc) por obs-websocket (SetProfileParameter) al iniciar, sin pisar ajustes del stream.

# Cámara nativa (Mac, sin app en el iPhone)

Puente que usa el iPhone como cámara de macOS (Cámara de Continuidad) y lo sirve a Cerritos **con el mismo
HTTP que `iphone-obs/windows-python/recibir_iphone.py`**: `/`, `/stream.mjpg`, `/foto.jpg`, `/estado`, POST
`/grabar`, `/detener`, `/contexto`, `/fps` y `/grabaciones` (protocolo `iphone-obs/protocol/TRANSFERENCIA.md`).
Por eso OBS, VAR, el gimbal y Partido completo funcionan igual sin cambios.

## Requisitos
- Mac con macOS 14 o más nuevo (en uno más viejo la opción no encuentra cámaras); iPhone XR o más nuevo con iOS 16 o más nuevo.
- **La misma cuenta de Apple** en el Mac y en el iPhone, con Wi-Fi y Bluetooth encendidos (el cable ayuda, pero no basta).
- No hace falta instalar nada en el iPhone ni tener una cuenta de desarrollador.

## Uso
- Compilar: `bash apps/camara-nativa/compilar.sh` (lo hace `mac/compilar_apps_mac.sh`; la app la empaqueta).
- En la cabina, en **Cámaras iPhone**, elegir *App Cerritos Cámara* (como siempre), *Cámara nativa* o *Las dos*.
  También se puede usar `CERRITOS_CAMARAS=nativa`. Se guarda en `.local/camaras-fuente.json`.
- A mano: `camara-nativa --listar`, `camara-nativa --id <id> --puerto 8090 [--fps 30|60] [--carpeta DIR] [--sin-audio]`.

## Menú ⚙ Ajustes (cabina)
En la pestaña **Cámaras** de la cabina, «Video y grabación» de cada cámara nativa (también el botón ⚙ de su tarjeta). Se cambian:
- Resolución: las que entrega el iPhone (720p, 1080p y 1920×1440).
- Velocidad: 25, 30, 50 o 60 fps. Con 50 fps los focos con luz de 50 Hz parpadean menos.
- Calidad de grabación: automática o de 10 a 50 Mbps. El menú muestra cuántos GB ocupa una hora.
- Formato: H.264, que se abre en todo, o HEVC, que ocupa la mitad.
- Sonido del iPhone: sí o no.
- Calidad de la imagen en vivo (OBS, VAR): de 60 % a 95 %.

Se guardan por cámara en `<carpeta>/ajustes.json`. Mientras graba solo se puede cambiar la imagen en vivo.
Por HTTP: `GET /ajustes`, `POST /ajustes` (con X-Cerritos) y en Cerritos `/camaras/ajustes?puerto=N`.
macOS no permite zoom en esta cámara.

## Diferencias con la app Cerritos Cámara
- **Graba en el Mac**, no en Fotos del iPhone: `~/Movies/Cerritos/Cámara nativa/<id>/`, con el mismo nombre de partido y
  tramos (`- 1T`, `- 1T (2)`). Partido completo lo copia igual por `/grabaciones`.
- Por defecto 1080p a 30 fps, H.264 automático (15 Mbps; 20 a 50/60 fps), con el audio del iPhone.
- **Sin gimbal por USB** (`--gimbal` se ignora): con esta fuente el gimbal va por el Bluetooth del PC.
- Al arrancar, macOS demora entre 10 y 15 s en entregar la imagen.
- La primera vez macOS pide permiso de cámara y micrófono para Cerritos.

## Videos grabados y copia al iPhone
Pestaña «iPhone» de la cabina (`../lanzador/iphone-vista.mjs`, servidor `videos-nativa.mjs`), igual que iPhoneCam:
- **Grabar**: vista grande, Grabar/Detener con reloj, 30/60 fps y sonido, estado del iPhone. Varias nativas: selector.
- **Videos**: últimos 50 videos (más nuevo arriba) con selección, reproductor al lado (separador arrastrable),
  «Seleccionar los que faltan», «Copiar seleccionados al iPhone», «Revisar iPhone» y «Mostrar en Finder».
- Copia por cable al iPhone con el ayudante `iphonecam-push` (de `../iphonecam`, se compila con `compilar.sh` si hay
  `brew install libimobiledevice`). Queda en VLC › `Cerritos` (app Archivos). Deja 300 MB libres; si no cabe, avisa.
- «Copiar solo al iPhone al terminar cada grabación» (encendida por defecto, se guarda en `local/copia-iphone.json`):
  cada 30 s copia lo que falte, nunca el video que se está grabando. Sin iPhone reintenta al minuto; sin espacio, a los 5.
- Rutas: `GET /camaras/videos?puerto=N`, `GET /camaras/videos/archivo?puerto=N&nombre=` (reproductor, con Range), `POST /camaras/videos/{iphone,copiar,abrir}?puerto=N`, `POST /camaras/videos/auto`.

## Sin probar todavía
- Varios iPhones a la vez por Continuidad.
- Un partido real con OBS.
- La tasa de bits con movimiento (con una escena quieta mide ~2 Mbps).

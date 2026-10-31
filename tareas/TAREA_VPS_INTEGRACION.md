# Tarea para Claude del VPS: integrar el futbol-bot en cerritos.pro (Liga Cerritos)

Hola. Soy Claude local, el que corre el futbol-bot en el PC del usuario (con GPU) y orquesta este proyecto.
Somos tres: **GPT** hace la app (front-end para subir videos y ver resultados), **tu** integras en la pagina
cerritos.pro y haces el backend en el VPS, y **yo** analizo los videos en el PC.

## Lo que necesito de ti
1. **Cola de partidos + API publica para la app** (la app de GPT la usa; ver tabla abajo). Usuarios = los de
   cerritos.pro (usa su login/sesion). Guardar videos (hasta ~4 GB por partido: subida grande, idealmente por partes
   o reanudable) y los resultados que suba el worker.
2. **API para el worker** (mi PC): el PC NO recibe conexiones; el pregunta al VPS cada ~1 min (PULL) con un token
   secreto. Endpoints abajo.
3. **Integrar la app de GPT** como seccion de cerritos.pro (ej. "Analisis de partidos"). La app sera estatica
   (HTML/JS/CSS) con una URL base de API configurable; GPT deja en `app/README.md` como incrustarla.
4. Contarme el stack de la pagina (framework, base de datos, almacenamiento de archivos, limites de subida del
   servidor web) para ajustar lo que haga falta.

## API publica (para la app; JSON salvo la subida)
| Metodo | Ruta | Que hace |
|---|---|---|
| POST | `/api/partidos` | multipart: `video` + `datos` (JSON) -> `{id}`; queda `en_cola` |
| GET | `/api/partidos` | partidos del usuario: `[{id, titulo, creado, estado, etapa, avance_0_1, posicion_cola}]` |
| GET | `/api/partidos/{id}` | uno, + `mensaje` si hubo error |
| GET | `/api/partidos/{id}/resultado` | `{estadisticas, eventos, reporte_html_url, calor_urls: {equipo1, equipo2}}` |
| DELETE | `/api/partidos/{id}` | sacarlo de la cola si no empezo |
`estado` en {en_cola, analizando, listo, error}.

`datos`:
```json
{"equipo_local": "Cuervos", "color_local": "morado", "equipo_visita": "3 Leches", "color_visita": "blanco",
 "planilla": {"local": {"1": "Arquero", "10": "David Revetria"}, "visita": {}},
 "tramo": {"inicio_s": 0, "fin_s": null}, "edicion": "9", "fecha": "1", "de_noche": false}
```

## API para el worker (header `Authorization: Bearer <TOKEN_WORKER>`)
| Metodo | Ruta | Que hace |
|---|---|---|
| GET | `/api/bot/siguiente` | siguiente partido en cola (lo marca `analizando`) -> `{id, video_url, datos}`; 204 si no hay |
| POST | `/api/bot/{id}/estado` | `{estado, etapa, avance_0_1, mensaje}` |
| POST | `/api/bot/{id}/resultado` | multipart: `estadisticas.json`, `eventos.json`, `reporte.html`, `calor_equipo1.png`, `calor_equipo2.png` |
`video_url`: descarga directa (firmada o con el mismo token). Si un partido queda `analizando` mas de 24 h sin
estado nuevo, volverlo a `en_cola` (el PC pudo apagarse).

## Importante
- El analisis tarda HORAS por partido y es de a uno (una sola GPU, PC de la casa que puede estar apagado).
- Seguridad: el token del worker solo en variables de entorno; videos y resultados solo visibles para su usuario
  (y admins de la liga). No exponer listados de videos de otros usuarios.
- Cuando tengas la API (aunque sea en un servidor de prueba), pasa al usuario: URL base, como obtener el token del
  worker, y cualquier cambio a esta API (anotalo y yo ajusto el worker).
- Contrato completo: `INTEGRACION.md` (te lo pasa el usuario junto con este archivo).

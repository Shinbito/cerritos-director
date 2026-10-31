# Tarea 2 para GPT (Codex): ajustar la app a la API real y agregar las vistas para el DT

La API de prueba ya existe (la hizo Claude del VPS): `https://liga-web.srv1727399.hstgr.cloud/api`.
Lee de nuevo `INTEGRACION.md` (cambio bastante). Resumen de lo que cambia:

## 1. Subir partido = LINK DE YOUTUBE (forma principal)
- `POST /partidos` con JSON `{datos: {..., youtube_url, partido_fixture_id?}}` -> 201. Sin archivo.
- Validar en la app: youtube.com/watch, youtu.be, youtube.com/live. **Shorts NO** (mensaje: "sube el partido
  completo, no un short"). Mostrar miniatura (https://img.youtube.com/vi/<id>/hqdefault.jpg).
- La subida de archivo queda como opcion secundaria y escondida ("no tengo YouTube"), marcada "proximamente" si
  el VPS aun no la tiene. Los videos son temporales: avisarlo.
- Elegir el partido del fixture (`partido_fixture_id`) es opcional. Maximo 5 partidos en espera por usuario.
- Login: `Authorization: Bearer <access_token de Supabase>` (la pagina ligacerritos.cl ya tiene la sesion;
  la app recibe el token por configuracion o desde `supabase.auth.getSession()` si esta incrustada). En el mock,
  cualquier token sirve.

## 2. Resultado
- `GET /partidos/{id}/resultado` -> `{estadisticas, eventos, analisis, reporte_html_url, calor_urls}`.
  `analisis` viene INLINE (ver formato en INTEGRACION.md; ejemplo real: genera uno nuevo en el mock a partir de
  `app/mock/ejemplo_analisis.json` que te deja Claude local). URLs firmadas (6 h).
- Equipos como `local` / `visita` (no equipo1/equipo2).

## 3. Vistas nuevas (Cerritos Pro), dibujadas por la app con `analisis`
- **Mapa de calor por jugador y por equipo**: `grid` 30x56 (celdas de 0.5 m; x 0-28 m de fondo izq a fondo der,
  y 0-15 m de lateral lejano a lateral de la camara). Dibuja la cancha (linea de area = recta a 4.04 m del fondo,
  cruza todo el ancho; circulo central r=1.8 m; arcos de 3 m).
- **Para el DT** (por equipo): red de pases (nodos = posicion media; grosor = n pases, minimo 2), donde pierde la
  pelota (puntos rojo = le quitaron, amarillo = pase cortado), remates con la jugada que los armo (linea de la
  `cadena` hasta el remate; verde dentro del area, amarillo fuera), y las tablas: sociedades, mas buscados, quien
  pierde mas, perdidas por zona (tercio x carril), recuperaciones por tercio, perdidas cada 5 min, contragolpes
  recibidos, salida del arquero, y `conclusiones` (textos) arriba de todo.
- Si un equipo esta en `analisis.sin_numeros`: no mostrar estadisticas por jugador de ese equipo y poner el aviso
  "Carga los numeros de camiseta en la planilla para ver estadisticas por jugador".
- **Jugadas minuto a minuto**: clic abre el video de YouTube en ese segundo (`https://youtu.be/<id>?t=<seg-3>` o
  reproductor embebido con `start`).
- Marcar los remates como "beta".
Referencia visual: `app/mock/reporte_ejemplo.html` (lo hizo Claude local, pestana "Para el DT").

## Reglas (igual que antes)
Solo `app/`, rama `app`, commits chicos en espanol, sin GPU, sin servicios externos (salvo la miniatura de
YouTube en el navegador), y `app/ESTADO.md` actualizado al final.

# Tarea para GPT (Codex): app para subir videos y ver los analisis — Liga Cerritos

Contexto: lee `AGENTS.md`, `CLAUDE.md` e `INTEGRACION.md` de este repo. El analisis lo hace el futbol-bot (no lo
toques). Tu trabajo es la APP que usa el jugador/delegado de la liga. Despues, Claude del VPS la integra en
la pagina cerritos.pro (de ligacerritos), cuyo stack todavia no conocemos: por eso la app tiene que ser facil de
incrustar.

## Que construir (todo en la carpeta `app/`, rama `app`)
1. **Front-end sin paso de compilacion obligatorio**: HTML + CSS + JavaScript moderno (modulos ES), sin
   dependencias de npm para funcionar (que se pueda servir como archivos estaticos o incrustar en otra pagina).
   Si usas un framework, que el resultado final igual sea `app/dist/` estatico y documentado.
2. Pantallas:
   - **Subir partido**: elegir video (mp4/mov, hasta ~4 GB, con barra de progreso y que se pueda reanudar o al
     menos reintentar), equipo local/visita, color de camiseta de cada uno, de dia/de noche, edicion/fecha,
     planilla opcional (numero -> nombre, por equipo; pegar texto tipo "10 David, 5 Brayan" tambien sirve),
     tramo opcional (desde/hasta en minutos).
   - **Mis partidos**: lista con estado (en cola con posicion, analizando con etapa y avance, listo, error).
     Refresca sola cada ~15 s. Avisar que el analisis tarda HORAS y se hace de a uno.
   - **Resultado**: resumen del partido (posesion total y por bloques de 5 min, pases acertados/errados, remates
     incluidos "de fuera del area", conducciones, recuperaciones), mapas de calor (imagenes), tabla por jugador,
     jugadas minuto a minuto, y boton "ver reporte completo" (abre `reporte_html_url`).
3. **Marca Liga Cerritos**: colores oscuros con acento amarillo/dorado (como el marcador de sus videos), en
   espanol de Chile, simple, que funcione bien en celular.
4. **Servidor de prueba (mock)** en `app/mock/` que implemente la "API publica" de `INTEGRACION.md` con datos
   falsos realistas (usa como ejemplo `app/mock/ejemplo_estadisticas.json`, que te deja Claude local), para que la
   app se pueda probar sin el VPS. Con Python (http.server o FastAPI) o Node, lo que prefieras, documentado.
5. `app/README.md`: como probarla (mock), como configurar la URL base de la API, y como incrustarla en otra
   pagina (para Claude del VPS).

## Reglas
- Solo tocas `app/`. No modificas `pipeline/`, ni datos, ni usas la GPU.
- Commits chicos en la rama `app` con mensajes en espanol.
- No inventes otra API: si necesitas algo que no esta en `INTEGRACION.md`, anotalo en `app/PREGUNTAS.md`.
- Nada de llamar servicios externos ni subir nada a internet.
- Al terminar, deja en `app/ESTADO.md`: que hiciste, como probarlo, que falta.

# Tarea para GPT: rediseñar el "Reporte completo" (reporte.html) al estilo de Cerritos Pro

El reporte lo genera `pipeline/eventos/interactivo.py` (la PLANTILLA HTML/CSS/JS está dentro del archivo).
Se sirve dentro de un iframe con CSP "sandbox allow-scripts" (sin allow-same-origin): nada de localStorage/cookies,
sí se pueden cargar Google Fonts e imágenes por URL. Para probar sin GPU:
`D:\futbol-bot\venv\Scripts\python.exe pipeline/eventos/interactivo.py cuervos_vs_3_leches_0s-1315s__rapido`
corriendo desde D:\futbol-bot-gpt (lee y escribe en D:\futbol-bot-gpt\cache\..., ya copiado ahí). Sólo CPU.

## 1. Diseño (tema oscuro de Cerritos Pro)
Colores (usar como variables CSS):
```
--pro-bg:#111315; --pro-surface:#1F2328; --pro-surface-alt:#181B1F; --pro-border:#3A4047; --pro-divider:#292E34;
--pro-text:#F7F5EF; --pro-text-secondary:#D9D9D4; --pro-text-muted:#8D9295;
--pro-gold-300:#D2B273; --pro-gold-500:#B08A2E; --pro-gold-700:#8C6C2C; --pro-gold-100:#F1E7D0;
--pro-success:#39705A; --pro-success-bg:#17251F; --pro-danger:#9B4545; --pro-danger-bg:#2B1C1D;
--pro-warning:#A07B34; --pro-warning-bg:#2A2418; --pro-info:#526F88; --pro-info-bg:#1B242A;
```
Local = dorado (#B08A2E / #D2B273), visita = gris claro (#D9D9D4 / #8D9295). En barras de comparación el que gana
el dato va pleno y el otro atenuado.
Fuentes: `<link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700;800&family=Space+Mono:wght@400;700&family=Arimo:wght@400;600;700&display=swap" rel="stylesheet">`
- Títulos de sección: 800 30px/1 'Barlow Condensed', MAYÚSCULAS, letter-spacing .01em, #F7F5EF (24px en celular).
  Título de página igual a clamp(26px,4vw,34px).
- Etiquetas (kicker): 700 12px/1 'Space Mono', letter-spacing .14em, MAYÚSCULAS, #D2B273.
- Texto: "Helvetica Neue", Helvetica, Arimo, Arial, sans-serif; 14-15px; #D9D9D4.
- Tarjetas: fondo #1F2328, borde 1px #3A4047, radio 12px, padding 18-22px.
Fila estadística de referencia:
```
.fila{display:grid;grid-template-columns:52px 1fr 52px;align-items:center}
.barras{display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-top:4px}
.barras>div{height:6px;border-radius:3px;background:#292E34;overflow:hidden;display:flex}
.barras .l{justify-content:flex-end}
.barras i{height:100%;background:#8D9295} .barras i.mas{background:#B08A2E}
.beta{font:600 9px 'Space Mono';text-transform:uppercase;color:#D2B273;background:#2A2418;border-radius:4px;padding:2px 4px}
```
- Mapa de calor: escala de color acorde al tema (de fondo oscuro a dorado/rojo; no el arcoíris azul-rojo actual),
  sin cambiar la grilla (NX=14, NY=8 ya está bien, zonas de ~2 m). Las líneas de la cancha en gris suave.
- Responsive: debe verse bien en celular (360 px) y escritorio. Los remates con etiqueta "beta".

## 2. Encabezado con logos
Encabezado tipo "hero": logo local · nombres/marcador · logo visita, y arriba el logo de Cerritos Pro
(https://liga-web.srv1727399.hstgr.cloud/escudo-pro-ig.png). Los logos vienen en un JSON opcional:
`construir(nombre, planilla, logos=None)` y un argumento `--logos logos.json` con `{"local": URL|null, "visita": URL|null}`;
además, si existe `D:\futbol-bot\planillas\<partido>.logos.json` (mismo nombre de partido que la planilla), usarlo.
Si un logo es null o no carga (onerror): círculo con la inicial del equipo. local/visita -> equipo1/equipo2 igual
que la planilla del sitio (ver cómo interactivo.py usa "_local" y R.nombres_equipos).
Para probar crea `planillas/cuervos_vs_3_leches.logos.json` con:
Cuervos (local) https://vbaatmyggrsytncseslz.supabase.co/storage/v1/object/public/logos-equipos/cuervos-csd/logo-1789922433994.png
3 Leches (visita) https://vbaatmyggrsytncseslz.supabase.co/storage/v1/object/public/logos-equipos/tres-leches-fc/logo-1790370895067.png
y agrega en `pipeline/worker.py` (preparar_partido) que escriba ese archivo desde `datos.logo_local` / `datos.logo_visita`.
Las URLs entran por atributo src con escape (nada de armar HTML con strings de datos sin escapar).

## 3. Jugadores que participaron en goles y jugadas de peligro (pedido del usuario)
En la lista de jugadas (minuto a minuto) y en la sección de remates del DT: en cada remate / posible gol / jugada de
peligro mostrar los dorsales de los jugadores que participaron, en orden, ej. "#4 → #10 → #9 (remate)".
El dato ya existe: en `analisis_dt` cada remate trae `cadena` (quién recuperó y quién pasó antes del remate) y `quien`
(el que remató). Llevar esa cadena también a cada jugada de tipo remate/gol en la lista `jugadas` (por segundo/frame
del remate), sin duplicar jugadores seguidos. Respetar la regla sin_numeros (equipo sin números: no mostrar
nombres ni dorsales, sólo "jugador de <equipo>"), como ya hace el código.

## Reglas
- Sólo tocar `pipeline/eventos/interactivo.py`, `pipeline/worker.py` (lo del punto 2) y crear el logos.json de prueba.
- `node --check` sobre el JS extraído del reporte generado no debe dar error; abre el HTML y verifica que se ven
  las pestañas, el mapa de calor por jugador, la red de pases, las jugadas con video y "Para el DT".
- No cambiar los números ni la lógica de estadísticas (sólo presentación + cadena en jugadas).
- No hagas commits. Al final: resumen corto (archivos, qué probaste) y deja una captura en
  `D:\futbol-bot-gpt\reporte_nuevo.png` si puedes (Edge headless: msedge --headless --screenshot).

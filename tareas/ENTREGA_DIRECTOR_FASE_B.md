# Entrega: Director FASE B — flujo en vivo automático (06-11-2026)

Rama `editor-timeline` (worktree `D:\futbol-bot-editor-timeline`), sobre `director-app` con la FASE A mergeada.
**No está mergeada a `director-app`: lo decide el usuario.**

## Qué hace en un partido real
1. **Antes**: en Asignaciones, el iPhone de seguimiento = **gimbal**; el otro = **cámara fija**. En Ajustes, el
   **Link de subida al VPS** (link firmado de `compartir.sh --subida`, puede llevar `{nombre}`) para que las cápsulas de la
   cámara fija se suban solas.
2. **INICIO** en la planilla → graban los dos iPhones. **VAR / ENTRETIEMPO / reloj pausado** cierran el tramo; al seguir
   se abre otro. Todo queda en la caja **«Partido automático»** del Director.
3. **«¿Hago un corte?»** cada 7 min de grabación (no bloquea nada): esperar que la pelota salga y **Sí, cortar** (los dos
   cierran y vuelven a grabar al tiro); **Ahora no** pregunta de nuevo en 1 min. Cada cápsula de la cámara fija se sube
   sola al VPS con su `.json` (fixture, cápsula, inicio/fin, periodo) para que el PC del bot la analice mientras se juega.
4. **Entretiempo** → se arma y compila solo el **highlight del 1T** (goles y jugadas guardadas del 1T, **nunca el VAR**),
   se revisa en la misma línea de tiempo y **Pasar highlight al aire** (escena «Highlight» de OBS; vuelve sola al terminar
   o con **Volver al partido**). Ese mismo clip es el **resumen del entretiempo** del video de YouTube.
5. **FINALIZAR** → la app va sola a la pestaña YouTube con la línea armada: animación de inicio, 1T (cápsulas pegadas sin
   que se note el corte), entretiempo + resumen 1T, 2T, resumen final y cierre; **solo el video del gimbal**, con el
   **marcador quemado** según los goles de la planilla. Pregunta **Subir a YouTube / Seguir editando / Descartar**, con los
   tramos que faltan y los huecos marcados ▲ en la regla. Al subir: barra de progreso y enlace (FASE A).
6. **Enviar al bot** → une la cámara fija completa (sin marcador ni animaciones) en
   `<partido>/camara_fija/<partido> - camara fija.mp4` + `camara_fija.json` (fixture, tramos, pausas por VAR) y deja el
   comando `python pipeline/analizar.py "<video>"` en `.local/cola-bot.json`.
7. **Robustez**: si un iPhone se cae, el otro sigue y el hueco queda marcado; si la app se cierra, al abrirla sigue el mismo
   partido; los trozos del búfer del VAR de cada tramo se copian al PC (`<partido>/.cerritos/pc/`) para armar el partido
   aunque el iPhone no entregue su archivo. La transmisión por Kick (OBS) no se toca.

Módulos: `en-vivo.mjs` (tramos y cápsulas por cámara según el cronómetro), `en-vivo-media.mjs` (copias, subida con
link firmado, OBS, cámara fija), `en-vivo-director.mjs` (integración y rutas `/en-vivo/*`), `en-vivo-vista.mjs` (caja
«Partido automático», aviso de corte, pregunta final), `en-vivo-simulacion.mjs` + `probar-fase-b.mjs` (simulación).
La línea de tiempo y las transiciones (punto 10) reusan el editor de la FASE A.

## Qué se probó
- `node --test --experimental-test-isolation=none apps/lanzador/*.test.mjs`: **199/199** (antes 191; 8 nuevas de la FASE B).
- **Simulación de partido completo** (`node apps/lanzador/probar-fase-b.mjs 20 informe.json`; resultado en
  `tareas/fase_b_simulacion_20min.json`): 2 × 20 min con el reloj simulado, medios sintéticos 160x90 (ffmpeg CPU), OBS
  falso, YouTube simulado y **servidor de subida falso local** (con un corte de conexión a propósito). 6 min reales.
  - aviso de corte a los 7 min y repetido tras «Ahora no»; 1 corte → los dos iPhones cierran y siguen;
  - VAR a los 12 min y entretiempo cierran tramos; caída simulada de la cámara fija en el 2T queda registrada;
  - highlight 1T listo (sin VAR), al aire por OBS y vuelta a «Partido»;
  - línea final: inicio · 1T cáps. 1-3 · entretiempo · resumen1T · 2T · resumenFinal · final; marcador sí; faltan 0;
    compilado de 40 min; pedido «subir» a YouTube simulado;
  - 4 cápsulas de la cámara fija + sus `.json` en el VPS falso (la subida cortada se retomó);
  - «Enviar al bot» con su comando; recuperación del partido al reabrir la app.
- Capturas: `tareas/capturas/fase-b-vivo.png`, `fase-b-corte.png`, `fase-b-final.png`.

## Qué falta
- **Prueba con los iPhones reales** en un partido (o un amistoso): grabar/cortar por USB de verdad, tiempos reales del
  corte (hueco entre cápsulas) y la subida al VPS real con un link de `compartir.sh --subida`.
- Las 5 transiciones con el logo siguen siendo marcadores de posición (`animaciones/transiciones/transicion_1..5`).
- Merge de `editor-timeline` a `director-app`: decisión del usuario.

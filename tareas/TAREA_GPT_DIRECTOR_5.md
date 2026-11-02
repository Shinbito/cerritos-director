# Tarea GPT: Director — QUINTA PASADA (verlo de verdad, pulir y completar)

Worktree D:\futbol-bot-director (rama director-app, base commit 5c3acaa), sin commits. Lee tareas/ENTREGA_GPT_DIRECTOR.md.
OJO: el usuario puede tener la app abierta en el puerto 8099: usa otro puerto (--puerto 8199 --sin-dispositivos y ?demo=1).

1. **Revision visual REAL**: la vez pasada no pudiste ver la interfaz. Consigue capturas: `npx -y puppeteer` o
   `npx -y @puppeteer/browsers install chrome-headless-shell@stable` y un script `apps/lanzador/capturas.mjs` que abra cada
   pantalla en modo demo (principal, planilla abierta, VAR: "quien pidio", reproductor, mantiene/pierde; lista de jugadas,
   editor de recorte, al aire A/B, highlight, ajustes, login) a 1280x800 (MacBook) y 1920x1080 y guarde PNG en
   tareas/capturas/. MIRA las capturas y corrige todo lo que se vea mal: solapes, textos cortados, botones chicos,
   contraste, alineacion, espacios, scroll innecesario. Repite hasta que se vea profesional y parecido a ligacerritos.cl
   (compara con tareas/diseno_ligacerritos/ y una captura de https://ligacerritos.cl/ y partido-detalle.html).
2. Botones de cabina: GRABAR/PAUSAR, VAR, REPETIR JUGADA, AL AIRE grandes, con atajo visible, estado claro (grabando
   rojo pulsante, VAR activo, al aire), confirmacion en acciones destructivas, deshabilitados cuando no aplican.
3. Repeticion desde la 2a camara: en una jugada/gol, elegir camara o "ambas" (una tras otra) para el clip y el al aire.
4. Robustez en partido real: si se cae un iPhone, OBS o internet, la app avisa claro y se recupera sola; nada se pierde
   (clips e indice persisten); probar con fallos simulados.
5. Rendimiento en el Mac (8 GB, M1) y un Mac lento: la vista no debe gastar CPU de mas (medir CPU del navegador y de
   node en modo demo 5 min; limitar redibujos del canvas a lo necesario; nada de timers de 16 ms innecesarios).
6. Atajos de teclado documentados en una ayuda (tecla ?), y USO.md actualizado para el operador (en espanol simple).
Tests node:test para lo nuevo; los 66 existentes deben pasar. Al final reescribe tareas/ENTREGA_GPT_DIRECTOR.md
(que cambio, capturas generadas, pendientes).

## AGREGADO (usuario): boton "ABRIR CARPETA"
En la lista de jugadas/clips (y en el aviso del highlight listo y en VAR), un boton "Abrir carpeta" que abra en el
Finder (Mac: `open <carpeta>` o `open -R <archivo>` para dejarlo seleccionado) / Explorador (Windows:
`explorer /select,"<archivo>"`) la carpeta del partido con los videos. Por clip: "Mostrar en carpeta" (selecciona ese
archivo). Lo ejecuta Node (ruta validada: solo dentro de la carpeta de clips; nunca rutas que mande el navegador sin validar).

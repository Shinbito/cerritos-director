# Tarea GPT: Director — correcciones VISUALES de la planilla (feedback real del usuario)

Sin commits. Empieza despues de TAREA_GPT_DIRECTOR_6.md. Captura del usuario de como se ve HOY la planilla en el panel
(ancho ~440 px): tareas/capturas_admin/app-planilla-usuario-1.png. Referencia de como DEBE verse: capturas de
tareas/capturas_admin/admin-824-*.png. Problemas vistos por Claude en la captura del usuario:
1. Titulo "PLANILLA DEL PARTIDO" cortado arriba (sale del panel).
2. Controles sin estilo y amontonados: texto suelto "CRONOMETRO SIN INICIAR (1° 0:00)", chips de VAR que se parten en
   dos lineas ("Cuervos: VAR DISPONIBLE ↶ Corregir 3 Leches: / VAR DISPONIBLE ↶ Corregir"), botones del cronometro en
   varias filas desparejas, link subrayado "Abrir planilla en otra ventana" pegado a un boton.
3. "Restablecer partido de prueba" aparece en Simulacion (solo en partido PRUEBA APP en modo real; en simulacion,
   "Reiniciar simulacion" chico en ajustes).
4. Sesion/modo/elegir partido ocupan la parte de arriba: moverlos a una barra compacta o a un menu (⚙), dejando arriba lo
   que se usa en el partido.
5. Debe verse como la captura del admin: cabecera NEGRA con el cronometro grande centrado en caja con borde, chips de
   VAR en una fila (pastillas con borde amarillo, "< CORREGIR" al lado), marcador "Cuervos 0 – 0 3 Leches" en Anton
   cursiva blanco con los numeros grandes, y debajo la seccion clara "ALINEACION Y GOLES" en DOS COLUMNAS (en 440 px:
   pestanas Cuervos | 3 Leches, o columnas compactas) con filas de jugador como el admin (N°, nombre, chip negro ⚽ n,
   tarjetas). "+ GOL (AUTOR DESCONOCIDO)" y "+ AUTOGOL" como botones de ancho completo con borde (no gigantes).
6. Botones del cronometro como grupo segmentado de una fila: ▶ INICIAR | ⏸ PAUSAR | ENTRETIEMPO | FINALIZAR.
7. Probar en 3 anchos del panel: 380, 440 y 600 px, y en ventana aparte ("Abrir planilla en otra ventana" = boton secundario
   con icono, no link). Si no puedes capturar con navegador, construye la vista con HTML+CSS que replique la estructura del
   admin y describe en la entrega como queda en cada ancho.
Entrega en tareas/ENTREGA_GPT_DIRECTOR.md (seccion "Planilla visual").
- NO revertir: liga.mjs ya apunta a PRODUCCION por defecto (Claude, 02-11) y los tests usan https://ligacerritos.cl.

## TAMBIEN (quedaron pendientes de la sexta pasada): puntos D y E de TAREA_GPT_DIRECTOR_6.md
D. ventana chica del partido en vivo NEGRA en la escena "Repeticion" de OBS. E. camaras cruzadas (con UN iPhone, Al aire de
"iPhone 2" sacaba la escena del iPhone 1) + pantalla "Asignar camaras" por UDID. Hazlos PRIMERO (son bugs de transmision).

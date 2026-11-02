# Entrega del rediseño Cerritos / Director

02-11-2026. Implementado en `apps/lanzador/`, sin commits.

## Identidad y archivos

Amarillo `#F7B618`, negro `#141414`, gris `#2A2A2A`, rojo `#E5564E`, textos `#D9D6CC` y `#BDB9AE`. Se usaron las referencias locales de `tareas/diseno_ligacerritos/` y `DISENO_OBS_VPS.md`.

`director.html` contiene la estructura; `director.css`, los estilos; `director.mjs`, los controles y cámaras; `planilla-vista.mjs`, la planilla. VAR, editor, biblioteca y reproductor son módulos aparte. `fuentes.css` adapta la hoja oficial y sirve los ocho WOFF2 desde `/fuentes/`: títulos Archivo cursiva 900, etiquetas Archivo 515 y cuerpo Helvetica/Arimo. No requiere internet para tipografías.

## Pantalla principal

Cabecera con escudo, «Cerritos Pro / Cabina de transmisión», título grande cursivo, navegación y Día/Noche. Franja superior amarilla. Primera tarjeta con estado de grabación y conexión, partido, GRABAR [G], PAUSAR [P], VAR [V] y acceso al clip. Grabando muestra un punto rojo pulsante, respetando la preferencia de reducir movimiento.

Dos cámaras en paralelo, marco rojo para la cámara al aire, botones AL AIRE con número de atajo y grabación individual. El indicador de seguimiento conserva flecha/objetivo/predicción y solo informa. Sin cámaras aparece una explicación breve para conectarlas. DEMO muestra dos cámaras simuladas, rotuladas y sin controles de hardware activos. Ajustes y registro quedan plegados debajo.

## Planilla

Columna lateral con cabecera amarilla, modo Simulación/Real y sesión. Ya iniciada, presenta marcador destacado, estado/período, reloj en dos columnas y planteles desplegables. Formulario de jugador, minuto, tiempo y asistencia; GOL ocupa una fila completa y las tarjetas/MVP siguen debajo. Eventos con Deshacer. Selector de fixture y opciones técnicas plegados para dar espacio a las acciones del partido. Conserva el contrato de la API y la sesión privada en Node.

## Biblioteca

Tarjetas de jugadas, goles y VAR con miniatura, nombre legible, período/minuto/cámara, duración y fps medidos. Inclusión en highlight, orden, Lenta, AL AIRE, Editar recorte y Borrar. Indicadores del highlight y de la cola de repeticiones. El editor se abre aparte para no expandir cada tarjeta.

## VAR

Modal propio a pantalla completa. Mensaje inmediato de guardado; pregunta explícita «¿Quién pidió el VAR?» y dos botones grandes con nombres y escudos si están disponibles. Reproductor único grande con controles nativos, selector de velocidad y pestañas de ángulo. Duración configurable también aquí. MANTIENE VAR amarillo y PIERDE VAR rojo, junto a salida opcional a OBS. Los archivos históricos muestran revisión sin decisiones sobre el partido.

## Editor

Diálogo centrado: título, nombre del archivo y vídeo grande; controles estándar y velocidades. Debajo, ocho miniaturas y dos manijas amarillas con borde blanco. Inicio, fin y duración en números grandes; Probar recorte, Guardar y Cancelar. Guardar reemplaza el vídeo y respalda el original en la subcarpeta de metadatos.

## Resoluciones y comprobación

CSS previsto para 1280×800 y 1920×1080. A 1280 la planilla ocupa 340 px; a 1920, 420 px. Las cámaras usan el espacio restante. Diálogos con scroll y ajustes de altura para conservar las acciones del editor en pantallas de 800 px. Controles con foco visible y tamaños de cabina de 60–68 px.

**Pendiente de inspección visual real en ambas resoluciones.** No hay capturas porque el navegador integrado no estaba disponible, Edge falló al iniciar y la revisión automática rechazó usar Opera. Esta sección describe la implementación y sus reglas CSS; no certifica un render que no se pudo observar.

Verificado: 66/66 pruebas Node, 21 comprobaciones live, módulos y fuentes servidos por HTTP y vídeos reales de prueba en CPU. Más evidencia y comandos en [ENTREGA_GPT_DIRECTOR.md](ENTREGA_GPT_DIRECTOR.md).

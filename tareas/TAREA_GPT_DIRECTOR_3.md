# Tarea GPT: Director — TERCERA PASADA (correcciones del usuario tras probar)

Mismo worktree, sin commits. Aplica DESPUES de terminar la segunda pasada (TAREA_GPT_DIRECTOR_2.md). Si ya lo hiciste
distinto, esto manda.

## VAR (el usuario lo probo y "funciona muy mal")
Problemas vistos en su prueba (log y carpeta de clips): apreto VAR 6 veces en 2 min y cada vez creo un clip de 60-120 s
sin que quedara claro que funciono; clips con nombres UUID ilegibles; ~27 c/s.
Flujo pedido:
1. Al apretar VAR (o VAR marcado en la pagina) se saca UN clip de la duracion configurada (por defecto 30 s, ajustable en
   ajustes y tambien en la ventana) de la(s) camara(s), con confirmacion visible inmediata ("VAR: guardando clip...").
   Mientras hay un VAR abierto, otro VAR no crea otro clip (solo enfoca la ventana existente).
2. Se abre una VENTANA NUEVA de VAR (ventana propia del sistema o modal grande a pantalla completa) que pregunta
   EXPLICITAMENTE "¿Quien pidio el VAR?" con dos botones grandes: [Equipo local] [Equipo visitante] (nombres y escudos reales).
   Al elegir se llama cronometro accion var con el lado (o mock).
3. En esa ventana, el reproductor es como YouTube / un reproductor normal: <video> HTML5 grande con controles estandar
   (play/pausa, barra de tiempo arrastrable, volumen, pantalla completa, velocidad 0.25/0.5/1x), mas atajos: espacio,
   flechas +-5 s, coma/punto cuadro a cuadro. Si hay varias camaras, pestanas para cambiar de angulo manteniendo el tiempo.
4. Abajo: [MANTIENE VAR] [PIERDE VAR] grandes -> resolver_var con tenia_razon true/false, cierra la ventana, reanuda el
   partido y vuelve a grabar. Opcion "Poner al aire" para mandar el clip a la escena VAR de OBS.

## Clips (guardado y editor)
- Nombres legibles: carpeta "<fecha> <Local> vs <Visita>" y archivos "GOL 23' Nombre Apellido.mp4",
  "VAR 12' Local.mp4", "Jugada 15'.mp4" (sin caracteres invalidos; si se repite, sufijo (2)). Las miniaturas y el
  indice JSON en una subcarpeta oculta/aparte, no mezclados con los videos. Un recorte reemplaza al clip (el original
  queda en la subcarpeta de respaldo, no como otro archivo suelto).
- Editor de recorte "se ve feisimo": rehacerlo limpio: el video grande arriba con el mismo reproductor normal, debajo una
  linea de tiempo con miniaturas y dos manijas de inicio/fin bien visibles, tiempo de inicio/fin/duracion en grande,
  botones [Probar recorte] [Guardar] [Cancelar]. Estilo ligacerritos: amarillo #F7B618 sobre negro #141414, titulos en
  Archivo cursiva gruesa (ver tareas/DISENO_OBS_VPS.md).
- fps: grabar el buffer al fps real que llegue (ideal 60) sin forzar; mostrar el fps real del clip.
Tests para el flujo VAR nuevo (pedido -> clip unico -> elegir equipo -> revisar -> mantiene/pierde -> reanuda) y nombres de archivo.
Reescribe tareas/ENTREGA_GPT_DIRECTOR.md al final.

// Reglas de botones y avisos, también usadas en las pruebas de fallos.
export function estadoCabina(d = {}, sinControl = false, demo = false) {
 const activo = !!d.flujo?.fase && d.flujo.fase !== 'normal';
 const conectadas = (d.camaras || []).filter(c => c.conectado);
 const avisos = [];
 if (sinControl) avisos.push('El control local no responde. Reconectando… Los clips guardados siguen en disco.');
 if (!demo) {
  for (const c of d.camaras || []) if (!c.conectado) avisos.push(c.nombre + ' desconectado. Revisa el cable y Cerritos Cámara; se reconecta automáticamente.');
  if (!d.obs) avisos.push('OBS desconectado. Abre OBS con WebSocket activo; las cámaras y los clips siguen disponibles.');
  for (const c of d.camaras || []) if (c.conectado && c.contexto && !c.contexto.ok) avisos.push(c.nombre + ' sin contexto del partido (' + (c.contexto.error || 'sin respuesta') + '): su video no llevará el nombre del partido. Se reintenta solo.');
  if (d.errorLiga) avisos.push('Sin conexión con la liga. Se conserva la grabación y el último partido; las anotaciones fallidas deben reintentarse.');
 }
 return {activo, avisos, grabar:sinControl || activo || !conectadas.length || conectadas.every(c=>c.grabando),
  pausar:sinControl || activo || !conectadas.some(c=>c.grabando),
  capturar:sinControl || activo || (!d.var && !d.obs && !demo), aire:sinControl || activo || !d.obs};
}
// Texto corto por iPhone en la cabina: si tiene el partido en vivo para nombrar sus videos.
export function textoContexto(c) {
 if (!c?.conectado || !c.contexto) return '';
 const k = c.contexto;
 return k.ok ? ' · contexto OK: ' + k.partido + ' ' + (k.periodo === 2 ? '2T' : '1T') : ' · ⚠ SIN CONTEXTO del partido (reintento ' + k.intentos + ')';
}

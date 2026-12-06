// La línea útil del error de un proceso hijo (director, gimbal, VAR…): el mensaje, no el stack ni "Node.js v22…".
// Antes se tomaba la última línea con "error|OBS|cerr": la del stack ("at file:///…/Cerritos.app/…") calzaba por la
// ruta de la app y tapaba el mensaje real (p. ej. «Falta clases.json junto al modelo»).
export function lineaError(err){
 const l=String(err||'').split('\n').map(x=>x.trim()).filter(x=>x&&!x.startsWith('at ')&&!/^Node\.js v/.test(x)&&!/^\^+$/.test(x));
 return l.filter(x=>/error|OBS|falta|no encuentro/i.test(x)).pop()||l.pop()||'';
}

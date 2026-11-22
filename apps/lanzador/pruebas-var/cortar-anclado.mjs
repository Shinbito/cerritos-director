// Lo llama probar-var.mjs (escenario `ancla`) en un proceso aparte, con TEMP, USERPROFILE y CERRITOS_PUERTO de la prueba,
// para que var.mjs apunte al búfer y a los clips del Director de prueba y no a los del usuario.
// Corta un clip de VAR "hasta" un instante pasado, como un reintento hecho mucho después del pedido.
//   node cortar-anclado.mjs <minutos> <hasta en ms> <cámara>...
import {sacarClip,BUFFER,CLIPS} from '../var.mjs';
const [minutos,hasta,...camaras]=process.argv.slice(2);
const r=await sacarClip(camaras,Number(minutos),Number(hasta));
console.log(JSON.stringify({...r,BUFFER,CLIPS}));

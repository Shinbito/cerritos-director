// Cierre de los procesos que usan el modelo (main.mjs y prueba_gimbal.mjs). Importar PRIMERO, antes de cargar el modelo.
// En el Mac, al crear la sesion CoreML/Metal, Apple instala su propio manejador de SIGTERM. Si la orden de cerrar llegaba
// sin un manejador de JS puesto (cargando el modelo, o siempre en prueba_gimbal), ese y el de Node se llamaban sin fin:
// el proceso viejo no moria y gastaba un nucleo entero. Visto el 08-12-2026: tres a la vez.
import {borrarPropias} from './temporales_coreml.mjs';
let alTerminar=null,pedido=false;
// Sin pasar por los manejadores; no hay nada que guardar, solo se borra la copia temporal del modelo.
const matarse=()=>{if(process.platform==='darwin')borrarPropias();process.kill(process.pid,'SIGKILL');};
function pedirCierre(){if(pedido)return;pedido=true;
 if(!alTerminar)return matarse();                         // todavia cargando
 setTimeout(matarse,3000).unref();                        // si el cierre normal se traba
 try{alTerminar(matarse);}catch{matarse();}}
for(const s of ['SIGINT','SIGTERM'])process.on(s,pedirCierre);
// f(matarse): cierra lo suyo; puede llamar a matarse() cuando termine o dejar que el proceso acabe solo.
export function alCerrar(f){alTerminar=f;}

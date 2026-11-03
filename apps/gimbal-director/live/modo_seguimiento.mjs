// Modo del seguimiento del gimbal ("preciso" | "suave"): validar y guardar en config.json -> "prediccion": {"modo"}.
// Lo usan main.mjs (POST /seguimiento/modo, cambia en vivo) y el lanzador (selector, persiste aunque el director no corra).
import fs from 'node:fs/promises';
import {nombresModo} from './prediccion.mjs';
export const MODOS_SEGUIMIENTO=nombresModo;
export function validarModo(m){if(!nombresModo.includes(m))throw Error('Modo desconocido: '+m+' (usa '+nombresModo.join(' o ')+')');return m;}
export async function leerModo(archivo){try{const c=JSON.parse(await fs.readFile(archivo,'utf8'));return nombresModo.includes(c.prediccion?.modo)?c.prediccion.modo:'preciso';}catch{return 'preciso';}}
export async function guardarModo(archivo,m){validarModo(m);const c=JSON.parse(await fs.readFile(archivo,'utf8'));
 if(c.prediccion===false)throw Error('config.json usa el seguidor viejo ("prediccion": false): no tiene modos');
 c.prediccion={...(c.prediccion||{}),modo:m};await fs.writeFile(archivo+'.tmp',JSON.stringify(c,null,2)+'\n');await fs.rename(archivo+'.tmp',archivo);return m;}

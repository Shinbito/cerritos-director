// De dónde salen las cámaras iPhone del Director:
//  'app'    = app Cerritos Cámara por USB (recibir_iphone.py, como siempre; por defecto)
//  'nativa' = cámara nativa de macOS (Cámara de Continuidad, sin app en el iPhone): puente apps/camara-nativa
//  'ambas'  = las dos listas juntas (ojo: un mismo iPhone por cable puede aparecer dos veces)
// La cámara nativa sólo existe en el Mac. Los dos puentes hablan igual por HTTP (/stream.mjpg, /estado, /grabar,
// /contexto, /grabaciones…), así que OBS, VAR, gimbal y Partido completo no cambian.
import fs from 'node:fs';
import {resolve} from 'node:path';
export const FUENTES_CAMARA=['app','nativa','ambas'];
export const NOMBRES_FUENTE={app:'App Cerritos Cámara (USB)',nativa:'Cámara nativa (Continuidad)',ambas:'Las dos'};
export function leerFuente(archivo,env={},plataforma=process.platform){
 if(plataforma!=='darwin')return 'app';
 if(FUENTES_CAMARA.includes(env.CERRITOS_CAMARAS))return env.CERRITOS_CAMARAS;
 try{const f=JSON.parse(fs.readFileSync(archivo,'utf8')).fuente;if(FUENTES_CAMARA.includes(f))return f;}catch{}
 return 'app';}
export function guardarFuente(archivo,f,plataforma=process.platform){
 if(!FUENTES_CAMARA.includes(f))throw Error('Fuente de cámaras desconocida (app | nativa | ambas)');
 if(f!=='app'&&plataforma!=='darwin')throw Error('La cámara nativa sólo existe en el Mac.');
 fs.writeFileSync(archivo,JSON.stringify({fuente:f}));return f;}
export const usaApp=f=>f==='app'||f==='ambas';
export const usaNativa=(f,plataforma=process.platform)=>plataforma==='darwin'&&(f==='nativa'||f==='ambas');
// Ejecutable del puente: compilado en el repo (apps/camara-nativa/build) o empaquetado en la app (apps/camara-nativa).
export function rutaCamaraNativa(apps,existe=fs.existsSync){
 for(const r of [resolve(apps,'camara-nativa/build/camara-nativa'),resolve(apps,'camara-nativa/camara-nativa')])if(existe(r))return r;
 return null;}
// Salida de `camara-nativa --listar`: "<id> <nombre>" por línea. El id tiene el mismo formato que un UDID.
export function parsearNativas(texto){
 return String(texto||'').split('\n').map(l=>l.trim().match(/^([0-9A-Fa-f-]{20,})\s+(.+)$/)).filter(Boolean).map(m=>({udid:m[1],nombre:m[2].trim(),nativa:true}));}
export function argsNativa(c,fps=null){
 const a=['--id',c.udid,'--puerto',String(c.puerto)];
 return fps===60||fps===30?[...a,'--fps',String(fps)]:a;}
// Texto del indicador junto a los botones.
export function indicadorFuente(f,{puente,nativas=0,app=0,plataforma=process.platform}={}){
 if(plataforma!=='darwin')return {fuente:'app',mac:false,disponible:false,texto:'Cámaras por la app Cerritos Cámara (la cámara nativa es sólo para Mac)'};
 const partes=[];if(usaApp(f))partes.push(app+' por la app');
 if(usaNativa(f,plataforma))partes.push(puente?nativas+' nativa'+(nativas===1?'':'s'):'cámara nativa sin compilar (bash apps/camara-nativa/compilar.sh)');
 return {fuente:f,mac:true,disponible:!!puente,texto:'Cámaras iPhone: '+partes.join(' · ')};}

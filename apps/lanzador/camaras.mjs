// Identidad física estable. Nunca emparejar cámaras por la posición en una lista.
import fs from 'node:fs';
import {guardarJSON} from './transferencias.mjs';
import {obsPedir} from './var.mjs';
export const pedirOBS=async(t,d)=>{const [r]=await obsPedir([[t,d]]);if(!r.ok)throw Error(r.error);return r.datos;};
export class Asignaciones {
 constructor(archivo){this.archivo=archivo;this.camaras=fs.existsSync(archivo)?JSON.parse(fs.readFileSync(archivo,'utf8')):[];this.conectadas=new Set();}
 detectar(dispositivos){this.conectadas=new Set(dispositivos.map(d=>typeof d==='string'?d:d.udid));for(const d of dispositivos){const udid=typeof d==='string'?d:d.udid;if(!this.camaras.some(c=>c.udid===udid)){let n=1;while(this.camaras.some(c=>c.puerto===8089+n))n++;this.camaras.push({udid,dispositivo:d.nombre||udid,id:'iphone'+n,nombre:'iPhone '+n,escena:'Cámara '+n,fuente:'IPhone '+n,puerto:8089+n,gimbal:n===1});this.guardar();}}return this.lista();}
 lista(){return this.camaras.map(c=>({...c,conectado:this.conectadas.has(c.udid)}));}
 guardar(){guardarJSON(this.archivo,this.camaras);}
 asignar(lista){if(!Array.isArray(lista)||lista.length!==this.camaras.length)throw Error('Faltan cámaras en la asignación.');const vistas=new Set();const nueva=lista.map(d=>{const antes=this.camaras.find(c=>c.udid===d.udid);if(!antes||vistas.has(d.udid))throw Error('UDID desconocido o repetido.');vistas.add(d.udid);for(const k of ['nombre','escena','fuente'])if(typeof d[k]!=='string'||!d[k].trim()||d[k].length>100)throw Error('Nombre de cámara inválido.');return {...antes,nombre:d.nombre.trim(),escena:d.escena.trim(),fuente:d.fuente.trim(),gimbal:!!d.gimbal};});for(const k of ['escena','fuente'])if(new Set(nueva.map(c=>c[k])).size!==nueva.length)throw Error('Cada cámara necesita escena y fuente propias.');if(nueva.filter(c=>c.gimbal).length!==1)throw Error('Elige una sola cámara para seguimiento.');this.camaras=nueva;this.guardar();return this.lista();}
}
export {unirCamaras} from './camaras-modelo.mjs';
// ¿Esta fuente de OBS (navegador o multimedia) muestra la cámara del puerto dado?
export async function mismaCamara(item,puerto,pedir){
 if(!['browser_source','ffmpeg_source'].includes(item.inputKind))return false;
 try{const {inputSettings:s={}}=await pedir('GetInputSettings',{inputName:item.sourceName});return new RegExp('//(127\\.0\\.0\\.1|localhost):'+puerto+'(/|$)').test(String(s.url||s.input||''));}catch{return false;}
}
// c.audio (receptor de la app Cerritos Cámara): esta fuente trae el micrófono del iPhone al mezclador de OBS. Sólo suena la
// página con ?audio=1, así otra fuente o vista del mismo puerto no lo duplica. La cámara nativa queda igual que siempre.
export async function prepararCamara(c,pedir=pedirOBS,fuentes=[]){
 const {scenes}=await pedir('GetSceneList');if(!scenes.some(s=>s.sceneName===c.escena))await pedir('CreateScene',{sceneName:c.escena});
 const {inputs}=await pedir('GetInputList');const input=inputs.find(i=>i.inputName===c.fuente),inputSettings={url:`http://127.0.0.1:${c.puerto}/${c.audio?'?audio=1':''}`,width:1920,height:1080,shutdown:false,restart_when_active:false,...(c.audio?{reroute_audio:true}:{})};
 if(!input)await pedir('CreateInput',{sceneName:c.escena,inputName:c.fuente,inputKind:'browser_source',inputSettings,sceneItemEnabled:true});
 else if(input.inputKind==='browser_source')await pedir('SetInputSettings',{inputName:c.fuente,inputSettings,overlay:true});
 const {sceneItems}=await pedir('GetSceneItemList',{sceneName:c.escena});let id=sceneItems.find(i=>i.sourceName===c.fuente)?.sceneItemId;
 // Se apagan las otras fuentes de esa cámara en la escena: las de otra asignación y también las que leen el mismo puerto
 // con otro nombre (al renombrar la fuente quedaba la vieja encendida y la cámara se veía dos veces, con doble carga).
 for(const i of sceneItems)if(i.sourceName!==c.fuente&&i.sceneItemEnabled!==false&&(fuentes.includes(i.sourceName)||await mismaCamara(i,c.puerto,pedir)))await pedir('SetSceneItemEnabled',{sceneName:c.escena,sceneItemId:i.sceneItemId,sceneItemEnabled:false});
 if(id==null)id=(await pedir('CreateSceneItem',{sceneName:c.escena,sourceName:c.fuente,sceneItemEnabled:true})).sceneItemId;
 const {baseWidth,baseHeight}=await pedir('GetVideoSettings');await pedir('SetSceneItemTransform',{sceneName:c.escena,sceneItemId:id,sceneItemTransform:{alignment:5,boundsAlignment:0,boundsType:'OBS_BOUNDS_SCALE_INNER',boundsWidth:baseWidth,boundsHeight:baseHeight,positionX:0,positionY:0,rotation:0,cropLeft:0,cropRight:0,cropTop:0,cropBottom:0}});
 await pedir('SetSceneItemEnabled',{sceneName:c.escena,sceneItemId:id,sceneItemEnabled:true});
}

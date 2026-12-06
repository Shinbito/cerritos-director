import fs from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {Transferencias,copiarAnuncioDeReceptor,guardarJSON} from './transferencias.mjs';

// Mismo HTTP USB y bloques/SHA/acuse que el video principal. No se abren puertos nuevos.
export function metadatosClipCamara(d){
 const c=d?.clip;
 if(!c||!['gol','jugada','var'].includes(c.tipo)||typeof c.id!=='string'||c.id!==d.id||
    !/^[A-Za-z0-9_-]{1,150}$/.test(c.id)||String(c.contexto?.fixture)!==String(d.fixture)||c.contexto?.periodo!==d.periodo||
    !Number.isInteger(c.minuto)||c.minuto<0||c.minuto>180||!Number.isInteger(c.segundo)||c.segundo<0||c.segundo>59||
    !Number.isFinite(c.duracion)||c.duracion<=0||c.duracion>90||!Number.isFinite(c.fps)||c.fps<1||c.fps>120||
    (c.revision!=null&&(!Number.isSafeInteger(c.revision)||c.revision<1))||
    (c.jugador!=null&&(typeof c.jugador!=='string'||c.jugador.length>120)))throw Error('Metadatos del clip de cámara inválidos.');
 return {tipo:c.tipo,minuto:c.minuto,segundo:c.segundo,periodo:d.periodo,seg:c.minuto*60+c.segundo,
  duracion:c.duracion,duracionOriginal:c.duracion,fps:c.fps,camara:d.camara,
  jugador:c.jugador?{nombre:c.jugador}:null,rotulo:c.tipo==='gol'?'GOL de '+(c.jugador||'Autor por definir'):c.tipo==='var'?'VAR':'Jugada',
  origenCamara:createHash('sha256').update([d.id,String(d.sha256).toLowerCase(),d.camara].join('|')).digest('hex'),desdeCamara:true,revisionCamara:c.revision??1};
}

export class ClipsCamara {
 constructor({puertos,partido,biblioteca,fetchFn=fetch,log=()=>{}}){
  Object.assign(this,{puertos,partido,biblioteca,fetch:fetchFn,log});this.trabajando=false;this.prioridad=false;this.transferencias=new Map();this.errores=new Map();
 }
 async tick(){
  if(this.trabajando)return;this.trabajando=true;
  try{
   const p=this.partido();if(!p?.fixture_id)return;
   for(const puerto of this.puertos()){
    if(!Number.isInteger(puerto)||puerto<8090||puerto>8098)continue;
    try{
     // ?clips=1: este Director entiende los clips (clip_revision en el ACK). Un Director viejo pide /grabaciones a secas y la
     // cámara no debe mostrarle clips: los tomaría por "1T parte 1" y su ACK sin clip_revision recibiría 409 en cada vuelta.
     const r=await this.fetch(`http://127.0.0.1:${puerto}/grabaciones?clips=1`,{redirect:'error',signal:AbortSignal.timeout(1800)});
     if(r.status===404)continue;if(!r.ok)throw Error('HTTP '+r.status);
     const lista=await r.json();if(!Array.isArray(lista)||lista.length>2000)throw Error('Lista de clips inválida.');
     for(const d of lista.filter(d=>d.clip&&String(d.fixture)===String(p.fixture_id))){
      // Un clip con metadatos malos (p. ej. duración 0 o NaN si la exportación del iPhone falló) se salta con un aviso
      // una sola vez: no frena los clips que vienen detrás en la misma lista.
      let meta;try{meta=metadatosClipCamara(d);}catch(e){const k='clip '+String(d.id).slice(0,160);if(!this.errores.has(k)){this.log('Clips iPhone '+puerto+': '+e.message+' ('+String(d.id).slice(0,60)+')');this.errores.set(k,e.message);}continue;}
      this.prioridad=true;
      const b=this.biblioteca(p),clave=String(p.fixture_id)+'|'+puerto;
      if(!this.transferencias.has(clave))this.transferencias.set(clave,new Transferencias(resolve(b.dir,'.cerritos/clips-camara',String(puerto)),p.fixture_id));
      const t=this.transferencias.get(clave);
      await copiarAnuncioDeReceptor(puerto,d,t,{fetchFn:this.fetch,alConfirmar:async a=>{
       let clip=b.lista().clips.find(c=>c.origenCamara===meta.origenCamara);
       if(!clip){clip=b.guardar([{ruta:t.ruta(a),camara:d.camara,duracion:meta.duracion,fps:meta.fps}],meta);
        this.log('Clip del iPhone listo para repetir: '+clip.rotulo);}
       else if((clip.revisionCamara??1)<meta.revisionCamara)clip=b.reclasificarCamara(clip.id,meta);
       guardarJSON(b.archivo(b.auxiliar('clips-camara/'+meta.origenCamara+'.json')),{...d,clipBiblioteca:clip.id});
      }});
      for(const a of t.lista().filter(a=>a.completo))if(fs.existsSync(t.ruta(a)))fs.rmSync(t.ruta(a));
      this.prioridad=false;
     }
     this.errores.delete(puerto);
    }catch(e){this.prioridad=false;if(this.errores.get(puerto)!==e.message){this.log('Clips iPhone '+puerto+': '+e.message);this.errores.set(puerto,e.message);}}
   }
  }finally{this.prioridad=false;this.trabajando=false;}
 }
 iniciar(){if(this.timer)return;this.timer=setInterval(()=>this.tick().catch(e=>this.log('Clips: '+e.message)),1000);this.timer.unref?.();}
 detener(){clearInterval(this.timer);this.timer=null;}
}

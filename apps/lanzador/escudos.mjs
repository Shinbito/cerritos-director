// Escudos publicos de la liga. Sin sesiones de usuario; cache para no repetir consultas.
import {claveAnon} from './oauth.mjs';
export const normalizarEquipo=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
export function crearEscudos({fetchFn=fetch,anon=claveAnon(),ahora=Date.now}={}){
 let cache={},vence=0,pendiente=null;
 return async function escudos(){
  if(ahora()<vence)return cache;if(pendiente)return pendiente;
  pendiente=(async()=>{
   try{
    let clave=anon;
    if(!clave){const r=await fetchFn('https://ligacerritos.cl/cerritos-datos.js',{signal:AbortSignal.timeout(4000)});if(r.ok)clave=(await r.text()).match(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/)?.[0];}
    if(!clave)return cache;
    const r=await fetchFn('https://vbaatmyggrsytncseslz.supabase.co/rest/v1/logos_equipos?select=equipo,logo_url',{headers:{apikey:clave},signal:AbortSignal.timeout(4000)});
    if(!r.ok)return cache;const lista=await r.json();
    for(const e of lista)if(/^https:\/\//.test(e.logo_url||''))cache[normalizarEquipo(e.equipo)]=e.logo_url;
   }catch{}finally{vence=ahora()+600000;}
   return cache;
  })().finally(()=>pendiente=null);return pendiente;
 };
}

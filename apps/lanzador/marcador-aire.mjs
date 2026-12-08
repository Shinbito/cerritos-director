// Marcador en vivo de OBS con el partido que está cargado en el Director (también la práctica y los partidos elegidos a mano).
// Es la misma página de la liga (gol-obs.html): sólo se le cambia de dónde lee los datos. La página sola no conoce la práctica
// y quedaba vacía al aire.
import fs from 'node:fs';import {resolve} from 'node:path';
import {URL_MARCADOR} from './marcador-html.mjs';import {datosBarras} from './fuente-partido.mjs';import {normalizarEquipo} from './escudos.mjs';
const API='https://vbaatmyggrsytncseslz.supabase.co/rest/v1/rpc/goles_obs';
const ESTADOS={sin_iniciar:'no_iniciado'};
// La práctica y los respaldos, con la misma forma que goles_obs().
export function datosLocales(p,planilla,{escudos={},ahora=Date.now()}={}){if(!p)return {ok:false};const d=datosBarras(p,planilla),logo=n=>escudos[normalizarEquipo(n)]||null,iso=new Date(ahora).toISOString();
 const creado=id=>{const g=(planilla?.goles||[]).find(g=>g.id===id)||(planilla?.tarjetas||[]).find(t=>t.id===id),t=typeof g?.creado==='number'?g.creado:Date.parse(g?.creado);return new Date(Number.isFinite(t)?t:0).toISOString();};
 const cambio=typeof p.ultimo_cambio==='string'&&/^\d{4}-/.test(p.ultimo_cambio)?Date.parse(p.ultimo_cambio):NaN;
 const seg=Number.isFinite(p.segundos)?p.segundos:(Number(p.segundos_base)||0)+(p.estado==='corriendo'&&Number.isFinite(cambio)?Math.max(0,(ahora-cambio)/1000):0);
 return {...d,ahora_servidor:iso,logo_local:p.logo_local||logo(d.local),logo_visitante:p.logo_visita||p.logo_visitante||logo(d.visitante),
  goles:d.goles.map(g=>({...g,creado:creado(g.id),logo:logo(g.equipo)})),tarjetas_eventos:d.tarjetas_eventos.map(t=>({...t,creado:creado(t.id),logo:logo(t.equipo)})),
  reloj:{estado:ESTADOS[p.estado]||p.estado||'no_iniciado',periodo:p.periodo||1,segundos_base:Math.floor(seg),ultimo_cambio:iso}};}
export class MarcadorAire{
 constructor({partido,liga,escudos=async()=>({}),anon=()=>null,dir,url=URL_MARCADOR,fetchFn=fetch,ahora=Date.now,log=()=>{}}){Object.assign(this,{partido,liga,escudos,anon,url,fetch:fetchFn,ahora,log});this.copia=resolve(dir,'marcador-pagina.html');this.ultimo=null;this.oficial=null;}
 // La última página buena queda guardada: sin internet el marcador igual abre.
 async pagina(){let h=null;try{const r=await this.fetch(this.url,{signal:AbortSignal.timeout(6000)});if(r.ok){h=await r.text();if(!h.includes('goles_obs'))h=null;}}catch{}
  if(h)try{fs.writeFileSync(this.copia,h);}catch{}else try{h=fs.readFileSync(this.copia,'utf8');}catch{return '<!doctype html><meta http-equiv="refresh" content="5">';}
  const base='<base href="'+new URL('.',this.url).href+'"><script>{const f=window.fetch.bind(window);window.fetch=(u,o)=>String(u).includes("/rpc/goles_obs")?f(location.origin+"/marcador-aire/datos",{cache:"no-store"}):f(u,o);}</script>';
  return /<head[^>]*>/i.test(h)?h.replace(/<head[^>]*>/i,m=>m+base):base+h;}
 async locales(p){let pl=null;try{pl=await this.liga.plantel(p.fixture_id);}catch{}return datosLocales(p,pl,{escudos:await this.escudos().catch(()=>({})),ahora:this.ahora()});}
 async leer(){const p=this.partido();if(this.liga.mock&&p)return this.locales(p);
  const clave=this.anon(),elegido=this.liga.fixtureElegido;
  if(clave)try{const u=new URL(API);u.search=new URLSearchParams({apikey:clave,...(elegido!=null?{p_fixture:String(elegido)}:{})});const r=await this.fetch(u,{redirect:'error',signal:AbortSignal.timeout(5000)});
   if(r.ok){const d=await r.json();if(d?.ok){this.oficial=String(d.fixture_id);return d;}if(!p)return d||{ok:false};}}catch{}
  if(!p)return {ok:false};
  if(this.oficial===String(p.fixture_id))throw Error('La liga no respondió.');// la página conserva lo último que mostró
  return this.locales(p);}
 datos(){if(this.ultimo&&(this.ultimo.pendiente||this.ahora()-this.ultimo.t<900))return this.ultimo.promesa;const n=this.ultimo={pendiente:true};n.promesa=this.leer().finally(()=>{n.pendiente=false;n.t=this.ahora();});return n.promesa;}
}
export async function atenderMarcador(q,r,{marcador}){const ruta=new URL(q.url,'http://127.0.0.1').pathname;if(q.method!=='GET'||!['/marcador-aire','/marcador-aire/datos'].includes(ruta))return false;
 try{const html=ruta==='/marcador-aire',c=html?await marcador.pagina():JSON.stringify(await marcador.datos());r.writeHead(200,{'Content-Type':(html?'text/html':'application/json')+'; charset=utf-8','Cache-Control':'no-store'});r.end(c);}
 catch(e){r.writeHead(503,{'Content-Type':'application/json'});r.end(JSON.stringify({error:e.message}));}return true;}

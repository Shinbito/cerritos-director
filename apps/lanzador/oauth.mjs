// Google con PKCE segun tareas/API_LIGA_VPS.md. Nunca envia tokens al navegador local.
import {randomBytes,createHash} from 'node:crypto';import fs from 'node:fs';
const SUPABASE='https://vbaatmyggrsytncseslz.supabase.co/auth/v1/';
const CALLBACK='http://127.0.0.1:8099/auth/callback';
export function claveAnon(){if(process.env.CERRITOS_SUPABASE_ANON)return process.env.CERRITOS_SUPABASE_ANON.trim();try{return fs.readFileSync(new URL('./supabase_anon.txt',import.meta.url),'utf8').trim();}catch{return '';}}
export class GooglePKCE {
 #pendiente=null;
 constructor(liga,{anon=claveAnon(),fetchFn=fetch,ahora=Date.now,callback=CALLBACK}={}){this.liga=liga;this.anon=anon;this.fetch=fetchFn;this.ahora=ahora;this.callbackUrl=callback;}
 iniciar(){if(!this.anon)throw Error('Falta CERRITOS_SUPABASE_ANON o apps/lanzador/supabase_anon.txt (clave pública).');
  const verifier=randomBytes(32).toString('base64url');this.#pendiente={verifier,hasta:this.ahora()+300000};
  const u=new URL('authorize',SUPABASE);u.search=new URLSearchParams({provider:'google',redirect_to:this.callbackUrl,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'s256'}).toString();return u.href;
 }
 cancelar(){this.#pendiente=null;}
 async callback({code,error,error_description}){
  const p=this.#pendiente;this.#pendiente=null;
  if(error)throw Error(error_description||'Google canceló el inicio de sesión.');
  if(!p||p.hasta<this.ahora())throw Error('El inicio de Google venció o no fue solicitado. Vuelve a iniciarlo desde Cerritos.');
  if(typeof code!=='string'||!code||code.length>1000)throw Error('Google no entregó un código válido.');
  const r=await this.fetch(new URL('token?grant_type=pkce',SUPABASE).href,{method:'POST',headers:{apikey:this.anon,'Content-Type':'application/json'},body:JSON.stringify({auth_code:code,code_verifier:p.verifier}),redirect:'error',signal:AbortSignal.timeout(8000)});
  const d=await r.json();if(!r.ok)throw Error(d.error_description||'No se pudo canjear el código de Google.');
  return this.liga.aceptarSesion(d);
 }
}

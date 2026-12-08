// Revisión VAR en su propia ventana. Página liviana: sin cámaras en vivo ni planilla. Queda abierta entre un VAR y otro.
import {iniciarRevisionVar} from '/var-vista.mjs';
import {CANDADO,CANAL} from '/ventana-var.mjs';
const $=id=>document.getElementById(id);let ultimo={},faseAntes='normal',fallo=false;
function error(e){const m=$('mensaje');m.hidden=false;m.textContent=e.message||e;clearTimeout(error.t);error.t=setTimeout(()=>m.hidden=true,9000);}
async function api(url,datos){const r=await fetch(url,datos===undefined?{signal:AbortSignal.timeout(30000)}:{method:'POST',headers:{'X-Cerritos':'1','Content-Type':'application/json'},body:JSON.stringify(datos),signal:AbortSignal.timeout(120000)});
 const t=await r.text();let j;try{j=JSON.parse(t);}catch{j={ok:r.ok,error:r.ok?null:t};}if(!r.ok||j?.error)throw Error(j.error||'No se pudo completar la acción.');if(url==='/var-aire/iniciar'||url==='/var-aire/terminar')ultimo.varAire=j.activo;return j;}
const duracion=()=>Number(localStorage.varSegundos)||30;
async function configurar(s){if(!Number.isFinite(s)||s<3||s>600)throw Error('Elige entre 3 y 600 segundos.');await api('/var/config?min='+s/60,{});localStorage.varSegundos=s;}
const visor=iniciarRevisionVar({api,error,ventana:true,activo:()=>ultimo.flujo,partido:()=>ultimo.datosPartido||{},configurar,duracion,puedeEmitir:()=>!fallo&&!!ultimo.obs,analisis:()=>!!ultimo.varAire});
// Si se cierra la ventana mientras se transmite el análisis, el público vuelve al partido.
addEventListener('pagehide',()=>{if(ultimo.varAire)fetch('/var-aire/terminar',{method:'POST',headers:{'X-Cerritos':'1'},body:'{}',keepalive:true});});
navigator.locks.request(CANDADO,()=>new Promise(()=>{}));
new BroadcastChannel(CANAL).onmessage=e=>{if(e.data?.clip)visor.abrir(e.data.clip).catch(error);};
async function leer(){try{ultimo=await api('/estado');fallo=false;const fase=ultimo.flujo?.fase||'normal';visor.actualizar(ultimo.flujo);if(fase!=='normal'&&faseAntes==='normal')await visor.abrir();faseAntes=fase;}catch(e){if(!fallo)error(Error('Sin respuesta del Director: '+e.message));fallo=true;}}
await leer();const clip=new URLSearchParams(location.search).get('clip');
if(clip||faseAntes==='normal')await visor.abrir(clip||undefined).catch(error);
(async()=>{for(;;){await new Promise(r=>setTimeout(r,700));await leer();}})();

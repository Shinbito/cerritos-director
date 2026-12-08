// Pestaña YouTube en su propia ventana (para editar en otra pantalla). Página liviana: sin cámaras, VAR ni planilla.
import {iniciarCompleto} from '/completo-vista.mjs';
import {CANDADO} from '/ventana-youtube.mjs';
const $=id=>document.getElementById(id);
function error(e){const m=$('mensaje');m.hidden=false;m.textContent=e.message||e;clearTimeout(error.t);error.t=setTimeout(()=>m.hidden=true,9000);
 const d=document.querySelector('dialog[open]');if(d){let a=d.querySelector('.error-modal');if(!a){a=document.createElement('p');a.className='error-modal aviso';a.setAttribute('role','alert');d.prepend(a);}a.textContent=e.message||e;}}
async function api(url,datos){
 const body=datos===undefined?undefined:JSON.stringify(datos);
 // keepalive: el último guardado llega aunque se cierre la ventana (el navegador lo permite hasta 64 KB).
 const r=await fetch(url,body===undefined?{signal:AbortSignal.timeout(30000)}:{method:'POST',headers:{'X-Cerritos':'1','Content-Type':'application/json'},body,
  ...(url==='/partido-completo/linea/guardar'&&body.length<30000?{keepalive:true}:{signal:AbortSignal.timeout(120000)})});
 const texto=await r.text();let json;try{json=JSON.parse(texto);}catch{json={ok:r.ok,error:r.ok?null:texto};}
 if(!r.ok||json?.error)throw Error(json.error||'No se pudo completar la acción.');return json;}
// Un solo editor a la vez: el candado se suelta solo al cerrar la ventana (aunque se cierre mal).
const espera=setTimeout(()=>$('esperaYoutube').hidden=false,800);
navigator.locks.request(CANDADO,()=>{clearTimeout(espera);$('esperaYoutube').hidden=true;
 const completo=iniciarCompleto({api,error});addEventListener('pagehide',()=>{completo.guardarYa();});
 return new Promise(()=>{});});

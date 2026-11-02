import fs from 'node:fs';
import {resolve,basename} from 'node:path';
import {Transferencias,recibirDeReceptor,guardarJSON} from './transferencias.mjs';
import {nombreSeguro} from './biblioteca.mjs';
import {editarPartido,carpetaAnimaciones} from './partido-edicion.mjs';
import {abrirCarpeta} from './var.mjs';
import {metadatosYoutube,SubidaYoutube} from './youtube.mjs';
export class PartidosCompletos {
 constructor({produccion,liga,oauth,partido,seleccionado,puertos,dir=resolve('apps/lanzador/.local'),log=()=>{},unir=editarPartido,recibir=recibirDeReceptor,subidor}={}){
  Object.assign(this,{produccion,liga,oauth,partido,seleccionado,puertos,dir,log,unir,recibir});this.trabajos=new Map();this.ocupado=false;this.timer=null;
  this.subidor=subidor||new SubidaYoutube({oauth});this.registro=resolve(dir,'partidos-completos.json');
  if(fs.existsSync(this.registro))try{const lista=JSON.parse(fs.readFileSync(this.registro,'utf8'));if(!Array.isArray(lista))throw Error('Formato inválido.');for(const p of lista)try{this.abrir(p,false);}catch(e){this.log('No se pudo recuperar un partido completo: '+e.message);}}catch(e){this.registroOmitido=true;this.log('Registro de partidos dañado; se conserva el archivo para recuperarlo. '+e.message);}
 }
 abrir(p=this.seleccionado?.()||this.partido(),registrar=true){
  if(!p?.fixture_id)throw Error('Elige un partido.');const id=String(p.fixture_id);if(this.trabajos.has(id))return this.trabajos.get(id);
  const b=this.produccion.biblioteca(p);p={...b.lista().partido,...(String(this.liga.actual?.fixture_id)===String(p.fixture_id)?this.liga.actual:{}),...p};b.finalizar(p);const ruta=resolve(b.dir,'.cerritos/completo.json');
  const d=fs.existsSync(ruta)?JSON.parse(fs.readFileSync(ruta,'utf8')):{partido:p,config:{automatico:false,highlight:false,analizar:false,privacidad:'unlisted',playlist:'',camara:''},pedidos:{},estado:'Esperando videos',youtube:{},highlightYoutube:{}};
  const j={b,ruta,d,t:new Transferencias(b.dir,p.fixture_id)};this.trabajos.set(id,j);
  if(registrar&&!this.registroOmitido)guardarJSON(this.registro,[...this.trabajos.values()].map(j=>j.d.partido));return j;
 }
 guardar(j){guardarJSON(j.ruta,j.d);}
 seguro(j){return {fixture_id:j.d.partido.fixture_id,partido:j.d.partido,config:j.d.config,estado:j.d.estado,error:j.d.error||null,archivos:j.t.lista(),unido:j.d.unido?{nombre:basename(j.d.unido.archivo),metodo:j.d.unido.metodo,duracion:j.d.unido.duracion}:null,youtube:j.d.youtube.video||null,highlightYoutube:j.d.highlightYoutube.video||null,analisis:j.d.analisis||null,progreso:j.progreso||null};}
 estado(){const j=this.abrir();return {actual:this.seguro(j),trabajos:[...this.trabajos.values()].map(j=>this.seguro(j)),oauth:this.oauth.estado()};}
 configurar(d){const j=this.abrir(),c=j.d.config;
  if('privacidad'in d&&!['private','unlisted','public'].includes(d.privacidad))throw Error('Privacidad inválida.');
  if(d.playlist&&!/^[\w-]{1,150}$/.test(d.playlist))throw Error('Playlist inválida.');
  if(d.camara&& !/^[\w .()-]{1,161}$/.test(d.camara))throw Error('Cámara inválida.');
  for(const k of ['automatico','highlight','analizar'])if(k in d)c[k]=!!d[k];for(const k of ['privacidad','playlist','camara'])if(k in d)c[k]=d[k];
  if(d.analizar===false)j.d.analisisIntentado=false;
  if('animaciones'in d){if(typeof d.animaciones!=='string'||d.animaciones.length>1000)throw Error('Carpeta inválida.');c.animaciones=d.animaciones;}
  for(const k of ['resumenSegundos','cierreSegundos'])if(k in d){const n=Number(d[k]);if(!Number.isFinite(n)||n<0||n>30)throw Error('Duración inválida.');c[k]=n;}
  c.highlight=false;
  j.d.error=null;j.d.reintentos=0;this.guardar(j);return this.seguro(j);
 }
 pedir(accion){if(!['recibir','unir','subir'].includes(accion))throw Error('Acción inválida.');const j=this.abrir();if(accion!=='recibir'&&j.d.partido.estado!=='finalizado')throw Error('Espera a que termine el partido.');if(accion==='unir'){if(this.ocupado)throw Error('Espera a que termine el trabajo actual.');j.d.unido=null;if(j.d.youtube.video){j.d.publicaciones=[...(j.d.publicaciones||[]),j.d.youtube.video];j.d.youtube={};j.d.youtubeRegistrado=false;j.d.analisis=null;j.d.analisisIntentado=false;}}j.d.pedidos[accion]=true;j.d.error=null;j.d.reintentos=0;j.d.estado='En espera';this.guardar(j);this.tick().catch(e=>this.log(e.message));return this.seguro(j);}
 carpeta(){abrirCarpeta(this.abrir().b.dir);return {ok:true};}
 cierreSegundos(id){return this.trabajos.get(String(id))?.d.config.cierreSegundos??Number(process.env.CERRITOS_CIERRE_SEG??5);}
 paso(t){
  if(t?.fixture_id){const existente=this.trabajos.get(String(t.fixture_id));if(existente||t.estado==='finalizado'){const j=existente||this.abrir(t);j.d.partido={...j.d.partido,...t};if(String(this.liga.actual?.fixture_id)===String(t.fixture_id))j.d.planilla={fixture_id:t.fixture_id,equipos:structuredClone(this.liga.equipos),goles:structuredClone(this.liga.goles),tarjetas:structuredClone(this.liga.tarjetas),marcador_manual:this.liga.extras?.[String(t.fixture_id)]?.marcador_manual||null};this.guardar(j);}}
  if(this.actual&&this.alAire(this.actual))this.actual.control?.abort(Error('Esperando: hay otro partido al aire.'));
 }
 alAire(j){const p=this.partido();return p&&String(p.fixture_id)!==String(j.d.partido.fixture_id)&&['corriendo','pausado','var','entretiempo'].includes(p.estado);}
 async antes(j){if(this.alAire(j))throw Error('Esperando: hay otro partido al aire.');j.control?.signal.throwIfAborted();}
 async tick(){if(this.ocupado)return;this.ocupado=true;
  try{for(const j of this.trabajos.values()){
   const d=j.d,c=d.config,pedidos=d.pedidos;if(!c.automatico&&!Object.values(pedidos).some(Boolean)||d.reintentos>=6||d.proximo>Date.now())continue;
   if(this.alAire(j)){d.estado='Esperando: hay otro partido al aire';this.guardar(j);continue;}
   this.actual=j;j.control=new AbortController();
   try{
    if(c.automatico||pedidos.recibir){d.estado='Recibiendo videos';this.guardar(j);const puertos=this.puertos();if(!puertos.length&&pedidos.recibir)throw Error('No hay receptores de iPhone conectados.');for(const puerto of puertos)await this.recibir(puerto,j.t,{esperar:()=>this.antes(j)});pedidos.recibir=false;}
    if(d.partido.estado!=='finalizado'){d.estado='Esperando fin del partido';continue;}
    const archivos=j.t.lista().filter(a=>a.completo),camara=c.camara||archivos[0]?.camara;
    const tiempos=[1,2].map(periodo=>archivos.filter(a=>a.camara===camara&&a.periodo===periodo).sort((a,b)=>a.segmento-b.segmento));
    const completos=tiempos.every(a=>a.length&&a.at(-1).ultimo_del_periodo&&a.every((a,i)=>a.segmento===i+1));
    if(d.unido&&pedidos.unir)pedidos.unir=false;
    if(!d.unido&&(c.automatico||pedidos.unir||pedidos.subir)){
     if(!completos){d.estado='Esperando 1T y 2T completos de la misma cámara';continue;}
     // Dos copias del mismo segmento necesitan elección antes de unir.
     if(tiempos.some(ts=>new Set(ts.map(a=>a.segmento)).size!==ts.length))throw Error('Hay segmentos repetidos; revisa la cámara de origen.');
     await this.antes(j);d.estado='Uniendo partido';this.guardar(j);
     const salida=resolve(j.b.dir,nombreSeguro(basename(j.b.dir)+' - Partido completo')+'.mp4');
     d.unido=await this.unir(tiempos.flat().map(a=>j.t.ruta(a)),salida,{signal:j.control.signal,biblioteca:j.b,periodos:tiempos.flat().map(a=>a.periodo),animaciones:c.animaciones||carpetaAnimaciones(),resumenSegundos:c.resumenSegundos??5});pedidos.unir=false;
    }
    if(d.unido&&(c.automatico||pedidos.subir)){
     await this.antes(j);d.estado='Subiendo a YouTube';this.guardar(j);
     const sesion=this.oauth.estado();if(sesion.conectado===false||sesion.configurado===false)throw Error('Configura el cliente OAuth y conecta el canal de YouTube.');
     const planilla=d.planilla||(String(this.liga.actual?.fixture_id)===String(d.partido.fixture_id)?await this.liga.plantel(d.partido.fixture_id):null);
     if(!planilla)throw Error('Carga la planilla de este partido antes de subir.');d.planilla=planilla;
     const subir=async(archivo,estado,highlight)=>{const anterior=this.subidor.progreso;this.subidor.progreso=p=>{j.progreso=p;};try{return await this.subidor.subir(archivo,metadatosYoutube(d.partido,planilla,{privacidad:c.privacidad,highlight}),estado,{guardar:()=>this.guardar(j),signal:j.control.signal,antesBloque:()=>this.antes(j),playlist:c.playlist||null});}finally{this.subidor.progreso=anterior;}};
     await subir(d.unido.archivo,d.youtube,false);
     if(!d.youtubeRegistrado){await this.liga.registrarYoutube(d.partido,d.youtube.video,metadatosYoutube(d.partido,planilla).snippet.title);d.youtubeRegistrado=true;this.guardar(j);}
     if(c.analizar&&!d.analisis){if(d.youtube.video.privacidad==='private')throw Error('El video es privado; el bot necesita un enlace público o no listado.');if(d.analisisIntentado)throw Error('Envío al bot sin confirmación: revisa la cola antes de reintentar. Si no aparece, desmarca y vuelve a marcar Enviar al bot.');d.analisisIntentado=true;this.guardar(j);d.analisis=await this.liga.encolarAnalisis(d.partido,d.youtube.video.url);this.guardar(j);}
     pedidos.subir=false;d.estado='Listo';c.automatico=false;
    }else if(d.unido)d.estado='Partido unido, listo para subir';
   }catch(e){if(this.alAire(j)||j.control.signal.aborted){d.estado='Esperando: hay otro partido al aire';}else{d.error=e.message;d.estado='Requiere atención';d.reintentos=(d.reintentos||0)+1;d.proximo=Date.now()+Math.min(60000,2000*2**d.reintentos);if(!c.automatico)d.pedidos={};this.log('Partido completo: '+e.message);}}
   finally{this.guardar(j);this.actual=null;j.control=null;}
  }}finally{this.ocupado=false;}
 }
 iniciar(){this.timer=setInterval(()=>this.tick().catch(e=>this.log(e.message)),5000);this.timer.unref();}
 cerrar(){clearInterval(this.timer);this.actual?.control?.abort();}
}

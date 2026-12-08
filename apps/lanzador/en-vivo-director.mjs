import {validarDestinoSubida} from './subida-destinos.mjs';
// FASE B: une el cronómetro de la planilla, los dos iPhones, la copia en el PC, el editor con línea de tiempo y OBS.
// Se llama en cada vuelta del vigilante del partido (cerritos.mjs) con la lectura del timer. Todo lo pesado (copias,
// ffmpeg, subidas) corre en segundo plano y de a uno (RAM justa); nada bloquea la grabación ni el VAR.
import fs from 'node:fs';import {resolve,basename} from 'node:path';
import {RegistroVivo,armarLineaPartido,armarHighlight} from './en-vivo.mjs';
import {CopiaBuffer,videoTramo,subirFirmado,linkPara,highlightAlAire,volverDelHighlight,prepararBot} from './en-vivo-media.mjs';
import {guardarJSON,guardarJSONAsinc} from './transferencias.mjs';
import {nombreSeguro} from './biblioteca.mjs';
const TOLERANCIA_ORIGINAL_MS=20000;
export class EnVivo{
 constructor({completos,editor,dir,log=()=>{},camaras=()=>[],bufferDe=()=>null,cortarGrabacion=async()=>{},obs=null,ahora=Date.now,
  validarDestino=validarDestinoSubida,subir=subirFirmado,videoDe=videoTramo,bot=prepararBot,linkBot=null,colaBot=null,esperaCopiaMs=40000}){
  Object.assign(this,{completos,editor,dir,log,camaras,bufferDe,cortarGrabacion,obs,ahora,validarDestino,subir:(link,archivo)=>subir(link,archivo,{validarDestino}),videoDe,bot,esperaCopiaMs,colaBot:colaBot||resolve(dir,'cola-bot.json')});
  this.archivo=resolve(dir,'en-vivo.json');this.archivoConfig=resolve(dir,'en-vivo-config.json');
  let d=null;try{if(fs.existsSync(this.archivo))d=JSON.parse(fs.readFileSync(this.archivo,'utf8'));}catch(e){this.log('En vivo: registro dañado, se empieza de cero ('+e.message+').');}
  this.registro=new RegistroVivo(d);this.copias=new Map();this.trabajando=false;this.errores=[];this.escenaAntes=null;this.alAire=false;
  this.config={link:null,...(()=>{try{return JSON.parse(fs.readFileSync(this.archivoConfig,'utf8'));}catch{return {};}})()};if(linkBot)this.config.link=linkBot;
  if(this.config.link)try{this.validarDestino(this.config.link);}catch(e){this.config.link=null;this.log('En vivo: link de subida deshabilitado: '+e.message);}
  if(d&&d.fixture_id!=null&&d.estado!=='finalizado')this.log(`En vivo: se recuperó el partido en curso (fixture ${d.fixture_id}, ${d.tramos.length} tramo(s)).`);
 }
 get d(){return this.registro.d;}
 // Sigue siendo un guardado con fsync en el momento (es el registro con que se recupera un partido tras un corte), pero
 // no se repite si nada cambió: paso() y capsulaFija() lo llamaban dos veces seguidas con lo mismo.
 guardar(){const texto=JSON.stringify(this.d);if(texto===this.guardado&&fs.existsSync(this.archivo))return;guardarJSON(this.archivo,this.d);this.guardado=texto;}
 aviso(t){this.errores.unshift(new Date(this.ahora()).toLocaleTimeString('es-CL')+' '+t);this.errores.length=Math.min(this.errores.length,20);this.log('En vivo: '+t);}
 trabajo(){const d=this.d;if(d.fixture_id==null)return null;const j=this.completos.trabajos.get(String(d.fixture_id))||this.completos.abrir({fixture_id:d.fixture_id,...d.partido});return j;}
 copia(nombre){if(!this.copias.has(nombre)){const j=this.trabajo(),origen=this.bufferDe(nombre);if(!j||!origen)return null;this.copias.set(nombre,new CopiaBuffer({origen,destino:resolve(j.b.dir,'.cerritos/pc',nombreSeguro(nombre)),ahora:this.ahora}));}return this.copias.get(nombre);}
 // ---- cada 2 s, desde el vigilante del partido ----
 paso(t,{grabar=null,terminado=false}={}){
  const antes=this.d.fixture_id,ev=this.registro.paso({t,grabar,camaras:this.camaras(),ahora:this.ahora(),terminado});
  if(this.d.fixture_id!==antes){this.copias.clear();this.d.subidas={};this.d.videos={};}
  if(ev.length)this.guardar();
  for(const e of ev){
   if(e.tipo==='nuevo'){const j=this.trabajo();if(j){this.completos.elegido=j.d.partido;}this.log('En vivo: partido '+e.fixture_id+' (grabación según la planilla).');}
   if(e.tipo==='desconectada')this.aviso(e.camara+' se desconectó: el otro celular sigue; el hueco queda marcado.');
   if(e.tipo==='reconectada')this.log('En vivo: '+e.camara+' volvió.');
   if(e.tipo==='tramo-cerrado'&&e.rol==='fija'){this.d.subidas||={};this.d.subidas[e.n]={estado:'esperando copia',desde:this.ahora()};}
   // sin tramos (no se grabó nada, p. ej. una instancia sin dispositivos) no se compila ni se arma nada
   if(e.tipo==='entretiempo')this.d.highlight1T=this.d.tramos.length?{estado:'pendiente'}:{estado:'sin video',error:'no se grabó nada en el 1T'};
   if(e.tipo==='finalizado'){this.d.armado=this.d.tramos.length?{estado:'pendiente'}:{estado:'sin video',error:'No se grabó video: no había celulares conectados.',faltan:[],huecos:[]};const j=this.trabajo();if(j)this.completos.elegido=j.d.partido;}
  }
  // al empezar el 2T el highlight vuelve a ser el final (el del 1T queda guardado en «Highlight 1T.mp4»)
  if(t?.estado==='corriendo'&&t.periodo===2){const j=this.completos.trabajos.get(String(this.d.fixture_id));if(j?.d.lineaHighlight?.alcance==='1T'&&j.compilacion?.estado!=='trabajando'){j.d.lineaHighlight.alcance='final';this.completos.guardar(j);}}
  if(ev.length)this.guardar();
  this.trabajar().catch(e=>this.aviso(e.message));
  return ev;
 }
 // ---- segundo plano, de a una cosa ----
 async trabajar(){if(this.trabajando)return;this.trabajando=true;
  this.copiar().catch(e=>this.aviso('Copia: '+e.message));
  try{const d=this.d;if(d.fixture_id==null)return;
   for(const [n,s] of Object.entries(d.subidas||{}))if(['esperando copia','error'].includes(s.estado)&&!(s.estado==='error'&&this.ahora()<(s.proximo||0)))await this.capsulaFija(Number(n));
   if(d.highlight1T?.estado==='pendiente')await this.highlight1T();
   if(d.armado?.estado==='pendiente')await this.armarFinal();
   if(d.armado?.estado==='listo'&&!d.armado.resumenFinal)await this.resumenFinal();
   if(d.final?.decision==='subir')await this.subirYoutube();
  }finally{this.trabajando=false;}}
 // La copia corre aparte (el búfer se recicla en 10 min: no puede esperar a un highlight o a una subida).
 async copiar(){if(this.copiando)return;this.copiando=true;try{const abiertos=new Map();for(const tr of this.d.tramos){const l=abiertos.get(tr.camara)||[];l.push({desde_ms:tr.inicio_ms,hasta_ms:tr.fin_ms==null?null:tr.fin_ms});abiertos.set(tr.camara,l);}
  // sólo se copian cámaras con tramos recientes (los cerrados hace más de 1 min ya están completos)
  for(const [nombre,l] of abiertos){if(!l.some(x=>x.hasta_ms==null||this.ahora()-x.hasta_ms<90000))continue;const c=this.copia(nombre);if(!c)continue;try{await c.barrer(l);}catch(e){this.aviso('Copia de '+nombre+': '+e.message);}}}finally{this.copiando=false;}}
 // Piezas de video de un tramo (desde la copia del PC), con cache en el registro.
 // parte = orden del tramo de esa cámara dentro del tiempo (1T parte 1, 2…); el nombre lleva el partido en vivo.
 async videosTramo(tr,dir){const c=this.copia(tr.camara);if(!c)return [];const parte=this.d.tramos.filter(t=>t.camara===tr.camara&&t.periodo===tr.periodo&&t.n<=tr.n).length||1;
  const ps=await this.videoDe(c,tr,dir,{partido:this.d.partido?{fixture_id:this.d.fixture_id,...this.d.partido}:null,parte});this.d.videos||={};this.d.videos[tr.n]=ps;return ps;}
 copiaCompleta(tr){const c=this.copia(tr.camara);if(!c)return true;const ultimo=c.datos.segmentos.at(-1);return (ultimo&&ultimo.fin_ms>=tr.fin_ms)||this.ahora()-tr.fin_ms>this.esperaCopiaMs;}
 // Cápsula de la cámara fija terminada: video + .json en camara_fija/capsulas y, si hay link, subida al VPS.
 async capsulaFija(n){const d=this.d,s=d.subidas[n],tr=d.tramos.find(t=>t.n===n),j=this.trabajo();if(!tr||!j)return;
  if(s.estado==='esperando copia'&&!this.copiaCompleta(tr))return;
  try{const dir=resolve(j.b.dir,'camara_fija/capsulas');const ps=await this.videosTramo(tr,dir);if(!ps.length)throw Error('sin video copiado de la cámara fija');
   // .json local con el nombre del partido ("<fecha> <local> vs <visita> - 1T parte n - camara fija iPhone 2.json"); en el VPS
   // los nombres van sin tildes ni Ñ y con el fixture delante (antes: capsula-003-1T); cada archivo del .json dice su nombre en el VPS.
   const legado=`capsula-${String(tr.capsula).padStart(3,'0')}-${tr.periodo}T`,primero=basename(ps[0].ruta).replace(/\.mp4$/i,'');
   const base=/^tramo-\d+-\d+$/.test(primero)?legado:primero.replace(/ pieza \d+$/,''),vps=n=>`${d.fixture_id}-`+n.normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^\w .()-]/g,'_');
   const meta={fixture_id:d.fixture_id,partido:d.partido,capsula:tr.capsula,tramo:tr.n,camara:tr.camara,periodo:tr.periodo,inicio:new Date(tr.inicio_ms).toISOString(),fin:new Date(tr.fin_ms).toISOString(),inicio_ms:tr.inicio_ms,fin_ms:tr.fin_ms,motivo_fin:tr.motivo,
    desconexiones:tr.desconexiones,pausas_var:d.pausas.filter(p=>p.tipo==='var'&&p.desde>=tr.inicio_ms-1000&&p.desde<=tr.fin_ms+1000),archivos:ps.map(p=>({archivo:basename(p.ruta),vps:vps(basename(p.ruta)),desde_ms:p.desde_ms,duracion:p.duracion})),capsula_archivo:legado};
   const json=resolve(dir,base+'.json');await guardarJSONAsinc(json,meta);
   if(!this.config.link){s.estado='guardada';s.archivo=ps.map(p=>p.ruta);s.aviso='Sin link de subida del VPS: queda en camara_fija/capsulas.';this.guardar();return;}
   s.estado='subiendo';this.guardar();const res=[];
   for(const p of ps){const r=await this.subir(linkPara(this.config.link,vps(basename(p.ruta))),p.ruta);res.push(r);}
   await this.subir(linkPara(this.config.link,vps(base+'.json')),json);
   Object.assign(s,{estado:'subida',archivo:ps.map(p=>p.ruta),vps:res.map(r=>r.nombre||null),fin:this.ahora(),error:null});this.log(`En vivo: cápsula ${tr.capsula} de la cámara fija subida al VPS.`);
  }catch(e){s.estado='error';s.error=e.message;s.intentos=(s.intentos||0)+1;s.proximo=this.ahora()+Math.min(300000,15000*2**s.intentos);this.aviso(`Cápsula ${tr.capsula} (cámara fija): ${e.message}`);}
  finally{this.guardar();}}
 // Highlight del 1T: goles y jugadas guardadas del 1T (nunca el VAR), en la MISMA línea del highlight, compilado solo.
 async highlight1T(){const d=this.d,h=d.highlight1T,j=this.trabajo();if(!j)return;
  if(this.completos.ocupado)return;
  try{const piezas=await this.editor.piezas(j),items=armarHighlight(this.editor.mediosHighlight(j),{periodo:1,transicion:n=>piezas.transiciones?.[n-1]?.duracion||1});
   if(!items.some(it=>it.tipo==='clip')){h.estado='sin jugadas';h.aviso='No hay goles ni jugadas guardadas del 1T.';return;}
   const dl=this.editor.datos(j);dl.lineaHighlight={items,opciones:{},alcance:'1T'};this.completos.guardar(j);
   h.estado='compilando';this.guardar();await this.editor.compilar(d.fixture_id,'highlight');await this.editor.ultimo;
   const c=j.d.ultimaCompilacion;if(c?.estado!=='listo')throw Error(c?.mensaje||'no se pudo compilar');
   Object.assign(h,{estado:'listo',archivo:j.d.highlight1T?.archivo,duracion:j.d.highlight1T?.duracion});this.log('En vivo: highlight del 1T listo («Pasar highlight al aire»).');
  }catch(e){h.estado='error';h.error=e.message;this.aviso('Highlight del 1T: '+e.message);}finally{this.guardar();}}
 // Medios del gimbal para cada tramo: el original del iPhone si llegó (o se importó), si no la copia del PC.
 async mediosGimbal(j){const d=this.d,dir=resolve(j.b.dir,'.cerritos/pc/tramos'),medios=this.editor.medios(j),usados=new Set(),r=new Map();
  const gimbal=this.registro.tramos({rol:'gimbal'});
  for(const tr of gimbal){
   const original=medios.find(m=>!usados.has(m.id)&&m.origen!=='pc-copia'&&(m.creado_ms||m.inicio_unix_ms)&&Math.abs((m.creado_ms||m.inicio_unix_ms)-tr.inicio_ms)<=TOLERANCIA_ORIGINAL_MS);
   if(original){usados.add(original.id);r.set(tr.n,[{medio:original,inicio:0,fin:original.duracion,desde_ms:tr.inicio_ms,origen:'iphone'}]);continue;}
   const ps=await this.videosTramo(tr,dir),lista=[];
   for(const p of ps){const m0=await this.editor.registrar(j,p.ruta,'pc-copia'),m=this.editor.datos(j).linea.medios.find(x=>x.id===m0.id)||m0;Object.assign(m,{creado_ms:p.desde_ms,periodo:tr.periodo,tramo:tr.n,nombre:`${tr.periodo}T cápsula ${tr.capsula} (copia PC)`});lista.push({medio:m,inicio:0,fin:m.duracion,desde_ms:p.desde_ms,origen:'pc'});}
   r.set(tr.n,lista);}
  this.completos.guardar(j);return r;}
 async armarFinal(){const d=this.d,a=d.armado,j=this.trabajo();if(!j)return;
  // espera a que la copia del PC tenga el último trozo (o 40 s)
  if(this.registro.tramos().some(tr=>!this.copiaCompleta(tr)))return;
  if(this.completos.ocupado)return;
  try{a.estado='armando';this.guardar();
   const mapa=await this.mediosGimbal(j),piezas=await this.editor.piezas(j),dur=k=>piezas[k]?.duracion||null;
   const {items,faltan,huecos}=armarLineaPartido(this.registro,tr=>mapa.get(tr.n)||[],{inicio:dur('inicio'),final:dur('final'),entretiempo:piezas.entretiempo?.duracion||4,resumen1T:dur('resumen1T'),resumenFinal:dur('resumenFinal')});
   const dl=this.editor.datos(j);if(j.d.youtube?.video)throw Error('Este partido ya está en YouTube.');
   dl.linea.items=items;dl.linea.opciones={...dl.linea.opciones,inicio:!!piezas.inicio,final:!!piezas.final,marcador:true};dl.linea.huecos=huecos;dl.linea.faltan=faltan;dl.linea.automatica={creado:new Date(this.ahora()).toISOString(),tramos:this.registro.tramos({rol:'gimbal'}).length};
   j.d.unido=null;j.d.pedidos={};this.completos.elegido=j.d.partido;this.completos.guardar(j);
   Object.assign(a,{estado:'listo',clips:items.filter(i=>i.tipo==='clip').length,faltan,huecos,resumenFinal:!!dur('resumenFinal')});
   this.log(`En vivo: partido armado en la línea de tiempo (${a.clips} clip(s)${faltan.length?', faltan '+faltan.length+' tramo(s)':''}${huecos.length?', '+huecos.length+' hueco(s)':''}).`);
  }catch(e){a.estado='error';a.error=e.message;this.aviso('Armar el partido: '+e.message);}finally{this.guardar();}}
 // Highlight final (todo el partido, sin VAR) y su pieza «Resumen final» antes de la animación de cierre.
 async resumenFinal(){const d=this.d,a=d.armado,j=this.trabajo();if(!j||this.completos.ocupado)return;if(a.resumenFinalIntentado)return;a.resumenFinalIntentado=true;
  try{const piezas=await this.editor.piezas(j),items=armarHighlight(this.editor.mediosHighlight(j),{transicion:n=>piezas.transiciones?.[n-1]?.duracion||1});
   if(!items.some(it=>it.tipo==='clip')){a.resumenFinal='sin jugadas';return;}
   const dl=this.editor.datos(j);dl.lineaHighlight={items,opciones:{},alcance:'final'};this.completos.guardar(j);
   await this.editor.compilar(d.fixture_id,'highlight');await this.editor.ultimo;if(j.d.ultimaCompilacion?.estado!=='listo')throw Error(j.d.ultimaCompilacion?.mensaje||'no se pudo compilar');
   const p2=await this.editor.piezas(j),durR=p2.resumenFinal?.duracion;if(!durR)throw Error('sin duración');
   const {crearAnimacion}=await import('./linea-modelo.mjs');const l=dl.linea.items.filter(it=>it.animacion!=='resumenFinal'),k=l.findIndex(it=>it.animacion==='final');l.splice(k<0?l.length:k,0,crearAnimacion('resumenFinal',durR));
   if(!j.d.youtube?.video&&j.compilacion?.estado!=='trabajando'){dl.linea.items=l;j.d.unido=null;this.completos.guardar(j);}a.resumenFinal=true;this.log('En vivo: resumen final (highlight) pegado antes del cierre.');
  }catch(e){a.resumenFinal='error';this.aviso('Resumen final: '+e.message);}finally{this.guardar();}}
 // «¿Subir a YouTube?» => compila la línea (con marcador) y sube con la barra de progreso de siempre.
 async subirYoutube(){const d=this.d,f=d.final,j=this.trabajo();if(!j)return;if(f.subida==='pedida'||f.subida==='error')return;
  if(j.d.youtube?.video){f.subida='pedida';this.guardar();return;}
  if(this.completos.ocupado)return;
  try{if(d.armado?.estado!=='listo')return;
   if(!(j.d.unido?.fuente?.tipo==='linea')){if(j.compilacion?.estado==='trabajando')return;if(f.compilado==='error')return;
    if(f.compilado!=='iniciado'){f.compilado='iniciado';this.guardar();await this.editor.compilar(d.fixture_id,'partido');await this.editor.ultimo;}
    if(!(j.d.unido?.fuente?.tipo==='linea')){f.compilado='error';throw Error(j.d.ultimaCompilacion?.mensaje||'no se pudo compilar el partido');}}
   this.completos.pedir('subir');f.subida='pedida';this.log('En vivo: partido compilado; subiendo a YouTube.');
  }catch(e){f.subida='error';f.error=e.message;this.aviso('Subir a YouTube: '+e.message);}finally{this.guardar();}}
 // ---- órdenes del operador ----
 async cortar(){const r=this.registro.cortar({camaras:this.camaras(),ahora:this.ahora()});for(const tr of r.cerrados)if(tr.rol==='fija'){this.d.subidas||={};this.d.subidas[tr.n]={estado:'esperando copia',desde:this.ahora()};}
  this.guardar();try{await this.cortarGrabacion();}catch(e){this.aviso('Corte: '+e.message+' (la copia del PC sigue sin hueco).');}this.log(`En vivo: corte hecho, cápsula ${r.capsula}.`);this.trabajar().catch(e=>this.aviso(e.message));return {ok:true,capsula:r.capsula};}
 posponer(){this.registro.posponer(this.ahora());this.guardar();return {ok:true};}
 decidir(decision){this.registro.decidir(decision);if(decision==='subir'){this.d.final.subida=null;this.d.final.compilado=null;}this.guardar();this.log('En vivo: '+({subir:'subir a YouTube',seguir:'seguir editando',descartar:'descartado (no se sube)'}[decision]));this.trabajar().catch(e=>this.aviso(e.message));return this.estado();}
 rearmar(){if(!this.d.final)throw Error('El partido todavía no termina.');this.d.armado={estado:'pendiente'};this.guardar();this.trabajar().catch(e=>this.aviso(e.message));return {ok:true};}
 archivoHighlight(){const j=this.trabajo();if(!j)return null;const h=j.b.lista().highlight;
  if(this.d.estado!=='finalizado'&&j.d.highlight1T?.archivo)return j.d.highlight1T.archivo;return h?.estado==='listo'&&h.ruta?h.ruta:j.d.highlight1T?.archivo||null;}
 async pasarAlAire(){if(!this.obs?.listo())throw Error('OBS no está conectado.');const archivo=this.archivoHighlight();const antes=await highlightAlAire(this.obs.pedir,archivo);if(antes)this.escenaAntes=antes;this.alAire=true;this.log('En vivo: highlight al aire ('+basename(archivo)+').');return {ok:true,archivo:basename(archivo)};}
 async volver(){if(!this.obs?.listo())throw Error('OBS no está conectado.');await volverDelHighlight(this.obs.pedir,this.escenaAntes);this.alAire=false;this.escenaAntes=null;return {ok:true};}
 async enviarAlBot(){const d=this.d,j=this.trabajo();if(!j)throw Error('No hay partido.');if(this.registro.tramos({rol:'fija'}).some(t=>t.fin_ms==null))throw Error('La cámara fija sigue grabando: espera el final del partido o del tramo.');
  const dir=resolve(j.b.dir,'camara_fija/capsulas'),archivos={};for(const tr of this.registro.tramos({rol:'fija'}))archivos[tr.n]=d.videos?.[tr.n]?.every(p=>fs.existsSync(p.ruta))?d.videos[tr.n]:await this.videosTramo(tr,dir);
  const info=await this.bot({dir:j.b.dir,nombre:basename(j.b.dir),registro:this.registro,archivos,cola:this.colaBot});d.bot={listo:info.bot.listo,video:info.bot.video,comando:info.bot.comando};this.guardar();this.log('En vivo: cámara fija lista para el bot: '+info.bot.video);return d.bot;}
 configurar({link}={}){if(link!==undefined){if(link)this.validarDestino(link);this.config.link=link||null;guardarJSON(this.archivoConfig,this.config);}return {link:!!this.config.link};}
 estado(){const r=this.registro.resumen(this.ahora()),d=this.d;
  return {...r,armado:d.armado||null,subidas:d.subidas||{},bot:d.bot||null,errores:this.errores.slice(0,8),alAire:this.alAire,linkBot:!!this.config.link,
   tramosDetalle:d.tramos.map(t=>({n:t.n,camara:t.camara,rol:t.rol,periodo:t.periodo,capsula:t.capsula,segundos:Math.round(((t.fin_ms??this.ahora())-t.inicio_ms)/1000),motivo:t.motivo,caidas:t.desconexiones.length})),
   highlightArchivo:(()=>{try{const f=this.archivoHighlight();return f?basename(f):null;}catch{return null;}})()};}
}
export async function atenderEnVivo(q,r,{envivo,servirVideo}){
 const u=new URL(q.url,'http://127.0.0.1');if(!u.pathname.startsWith('/en-vivo/'))return false;const ruta=u.pathname.slice(9);
 const json=(d,c=200)=>{r.writeHead(c,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});r.end(JSON.stringify(d));};
 try{
  if(q.method==='GET'&&ruta==='estado')return json(envivo.estado()),true;
  // El mismo archivo que saldría al aire, para revisarlo antes en la pestaña Director.
  if(q.method==='GET'&&ruta==='highlight'){const f=envivo.archivoHighlight();if(!f)return json({error:'Todavía no hay un highlight.'},404),true;return servirVideo(q,r,f),true;}
  if(q.method!=='POST'||q.headers['x-cerritos']!=='1')return json({error:'Orden local no autorizada.'},403),true;
  let raw='';for await(const b of q){raw+=b;if(raw.length>8000)throw Error('Solicitud demasiado grande.');}const d=raw?JSON.parse(raw):{};
  if(ruta==='cortar')json(await envivo.cortar());
  else if(ruta==='posponer')json(envivo.posponer());
  else if(ruta==='decidir')json(envivo.decidir(d.decision));
  else if(ruta==='rearmar')json(envivo.rearmar());
  else if(ruta==='al-aire')json(await envivo.pasarAlAire());
  else if(ruta==='volver')json(await envivo.volver());
  else if(ruta==='enviar-bot')json(await envivo.enviarAlBot());
  else if(ruta==='config')json(envivo.configurar(d));
  else json({error:'Ruta desconocida.'},404);
 }catch(e){json({error:e.message},400);}
 return true;
}

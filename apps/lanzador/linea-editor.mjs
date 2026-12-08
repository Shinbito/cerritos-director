// Editor con línea de tiempo (pestaña YouTube y Highlight): videos del PC, línea del partido y del highlight,
// compilación con progreso y subida. Se apoya en PartidosCompletos (mismo trabajo por fixture, misma subida a YouTube).
import fs from 'node:fs';import {resolve,basename,extname} from 'node:path';import {createHash} from 'node:crypto';
import {nombreSeguro} from './biblioteca.mjs';
import {guardarJSON} from './transferencias.mjs';
import {exportarTrabajo,partidoDe} from './compilados.mjs';
import {MesaTrabajo} from './mesa-trabajo.mjs';import os from 'node:os';
import {sondearCompleto} from './partido-media.mjs';
import {medirCalidad} from './calidad.mjs';
import {carpetaAnimaciones} from './partido-edicion.mjs';
import {configMarcador,leerTimer,firmaMarcador,datosBarras,tarjetasPartido,LARGO_1T} from './fuente-partido.mjs';
import {golesEnLinea,relojEnLinea,cambioGol} from './goles-linea.mjs';
import {sondear} from './media.mjs';
import {abrirCDP,navegadorInstalado,renderOficial} from './diseno.mjs';
import {metadatosYoutube} from './youtube.mjs';
import {highlightDeGoles,traerDeOriginales,filtrarPorEquipo} from './highlight-auto.mjs';
import {aplicarTarjetas,deducirPendientes,aplicarPendientes,listaPendientes,noPermite,motivoRechazo} from './goles-pendientes.mjs';
import {crearClip,validarLinea,periodos,periodosPorMedio,gruposReloj,ajusteValido,velocidadSubida,TRANSICIONES,crearAnimacion,nuevoId,velVolDe,conPiezasHighlight,duracionTotal} from './linea-modelo.mjs';
import {compilarLinea,crearProxy,miniatura,piezasDisponibles,gpuOcupada,LOGO,ffmpegProgreso,crearVertical,formaOnda} from './linea-media.mjs';
import {contenidoResumen,generarResumen,buscarEstadisticas,golesObs,firmaResumen,RESUMEN_S} from './animacion-resumen.mjs';
import {claveAnon} from './oauth.mjs';
import {URL_MARCADOR,familiaCodec} from './marcador-html.mjs';
import {elegirCodificador} from './marcador-nativo.mjs';
import {SCRIPT_PAGINA,relojEn,unirDatos} from './marcador-estado.mjs';
const firmaLinea=l=>createHash('sha1').update(JSON.stringify([l.items,l.opciones,l.ajustesReloj||{}])).digest('hex').slice(0,12);
// Tramos [inicio,fin] de un video que usa la línea (unidos y ordenados por tiempo del video).
export function tramosUsados(items,medio){const l=items.filter(it=>it.tipo==='clip'&&it.medio===medio).map(it=>({inicio:+it.inicio,fin:+it.fin})).sort((a,b)=>a.inicio-b.inicio),out=[];
 for(const t of l){const u=out.at(-1);if(u&&t.inicio<=u.fin+.05)u.fin=Math.max(u.fin,t.fin);else out.push({...t});}return out;}
import {LOGO_LIGA} from './animacion-resumen.mjs';
// gol-obs.html para la vista previa: la del sitio (10 min en memoria) con <base> al sitio y el script de estado.
let paginaCache=null;
export async function paginaMarcador({fetchFn=fetch}={}){
 if(paginaCache&&Date.now()-paginaCache.t<600000)return paginaCache.html;let html=null;
 try{const r=await fetchFn(URL_MARCADOR,{signal:AbortSignal.timeout(6000)});if(r.ok)html=await r.text();}catch{}
 const local=resolve(import.meta.dirname,'../../tareas/diseno_ligacerritos/gol-obs.html');if(!html&&fs.existsSync(local))html=fs.readFileSync(local,'utf8');
 if(!html)return '<!doctype html><title>Sin marcador</title>';
 const base=new URL('.',URL_MARCADOR).href;html=html.replace(/<head>/i,`<head><base href="${base}">`).replace(/<\/body>/i,`<script>${SCRIPT_PAGINA}</script></body>`);
 paginaCache={t:Date.now(),html};return html;}
const VIDEO=/\.(mov|mp4|m4v|mkv|mpg|mpeg|ts|mts|m2ts|avi|wmv|vob|webm)$/i;
// Entretiempo: 8 s (alcanza para leer la placa oficial del resumen del 1T, como en Kick).
const ENTRETIEMPO_S=8,TRANSICION_S=1;
// El video del partido va con el marcador en la imagen por defecto (se puede desmarcar).
const opcionesBase={inicio:true,final:true,resumen:true,entretiempo:true,exacto:false,marcador:true};
// Marcas para el highlight (pestaña YouTube): cada una apunta a un punto de un video original (medio + segundo tv) con
// su protagonista (local, visita o ambos). No son items de la línea; se guardan aparte en d.linea.marcasHighlight.
// Devuelve una lista limpia o lanza un error claro (en español). Máximo 200 marcas.
const PROTAGONISTAS=['local','visita','ambos'];
export function validarMarcas(marcas){
 if(!Array.isArray(marcas))throw Error('Las marcas deben ser una lista.');
 if(marcas.length>200)throw Error('Demasiadas marcas: el máximo es 200.');
 return marcas.map(m=>{
  const protagonista=String(m?.protagonista||'');
  if(!PROTAGONISTAS.includes(protagonista))throw Error('Protagonista de la marca inválido: usa local, visita o ambos.');
  const medio=String(m?.medio||'').trim();if(!medio)throw Error('A la marca le falta el video (medio).');
  const tv=Number(m?.tv);if(!Number.isFinite(tv)||tv<0)throw Error('El tiempo (tv) de la marca es inválido.');
  const marca={id:String(m?.id||'').trim()||nuevoId(),medio,tv:Math.round(tv*10)/10,protagonista};
  if(m?.nombre!=null){const n=String(m.nombre).trim();if(n)marca.nombre=n.slice(0,80);}
  return marca;});}
// Equipo del clip guardado en el Director: en un gol, el que lo sumó (autogol = el otro lado).
const ladoClip=c=>{const l=c.jugador?.lado||c.lado;if(!['local','visita'].includes(l))return {};return {protagonista:c.en_contra&&c.jugador?(l==='local'?'visita':'local'):l};};
export class EditorLinea{
 constructor({completos,log=()=>{},sonda=sondearCompleto,compilarFn=compilarLinea,proxy=crearProxy,foto=miniatura,renderizar=renderOficial,generarResumenFn=generarResumen,obsFn=golesObs,archivoCola=completos?.dir?resolve(completos.dir,'cola-compilacion.json'):null}){Object.assign(this,{completos,log,sonda,compilarFn,proxy,foto,renderizar,generarResumenFn,obsFn,archivoCola});this.duraciones=new Map();this.fotos=Promise.resolve();this.enCola=0;this.restaurarCola();
  this.mesa=new MesaTrabajo({archivo:completos?.dir?resolve(completos.dir,'mesa-trabajo.json'):null,log});
  if(this.mesa.nueva)this.mesa.sembrar([...(completos?.trabajos?.values?.()||[])].flatMap(j=>j.d?.linea?.medios||[]));}
 // ---------- Mesa de trabajo (mesa-trabajo.mjs): videos importados, comunes a todos los partidos ----------
 // Partidos cuya línea de tiempo (partido o highlight) usa el video.
 usadoEn(id){const out=[];for(const j of this.completos.trabajos?.values?.()||[]){const d=j.d||{};if([...(d.linea?.items||[]),...(d.lineaHighlight?.items||[])].some(it=>it.medio===id)){const p=d.partido||{};out.push((p.equipo_local||'?')+' vs '+(p.equipo_visitante||'?'));}}return out;}
 mesaEstado(j=null){const propios=new Set(j?this.datos(j).linea.medios.map(m=>m.id):[]);return this.mesa.lista().map(m=>({...m,usadoEn:this.usadoEn(m.id),enPartido:propios.has(m.id)}));}
 async agregarDesdeMesa(fixture,ids){if(!Array.isArray(ids)||!ids.length||ids.length>200)throw Error('Elige uno o más videos de la mesa.');const rutas=[],errores=[];
  for(const id of ids){const m=this.mesa.buscar(id);if(!m)errores.push(String(id)+': ya no está en la mesa');else if(!fs.existsSync(m.ruta))errores.push(m.nombre+': el archivo ya no existe ('+m.ruta+')');else rutas.push(m.ruta);}
  const r=rutas.length?await this.agregarRutas(fixture,rutas):{agregados:[],errores:[]};return {agregados:r.agregados,errores:[...errores,...r.errores]};}
 // Archivo borrado: también sale de «Videos del partido» donde estaba (no está en ninguna línea: quitar() lo exige);
 // si no, la lista de vistas livianas hacía statSync de un archivo que ya no existe.
 quitarDeMesa({id,confirmado=false,borrarArchivo=false}={}){const r=this.mesa.quitar(id,{usadoEn:this.usadoEn(id),confirmado:!!confirmado,borrarArchivo:!!borrarArchivo});
  if(r.ok&&borrarArchivo)for(const j of this.completos.trabajos?.values?.()||[]){const l=j.d?.linea;if(l?.medios?.some(m=>m.id===id)){l.medios=l.medios.filter(m=>m.id!==id);try{this.completos.guardar(j);}catch{}}}return r;}
 async miniaturaMesa(id){const m=this.mesa.buscar(id);if(!m||!fs.existsSync(m.ruta))return null;const dir=this.completos?.dir?resolve(this.completos.dir,'mesa-miniaturas'):resolve(os.tmpdir(),'cerritos-mesa-miniaturas');
  const ruta=resolve(dir,`${m.id}-${Math.round(fs.statSync(m.ruta).mtimeMs)}.jpg`);if(fs.existsSync(ruta))return ruta;if(this.enCola>40)throw Error('Demasiadas miniaturas pendientes.');this.enCola++;
  const tarea=this.fotos.then(()=>fs.existsSync(ruta)?ruta:this.foto(m.ruta,ruta,Math.min(1,(m.duracion||2)/2)));this.fotos=tarea.catch(()=>{}).finally(()=>this.enCola--);return tarea;}
 // Cola persistente (bug #9 de REVISION_BUGS_DIRECTOR_0911): la cola entre partidos, la «una más» del mismo partido y
 // la compilación en curso se escriben en <datos locales>/cola-compilacion.json en cada cambio. Al abrir la app: lo que
 // esperaba en cola vuelve a la cola y parte solo; lo que estaba compilando queda «interrumpida» (no se relanza solo:
 // si la compilación tumbó la app, no se repite en cada arranque). Sin carpeta de datos (pruebas) no se escribe nada.
 guardarCola(){if(this.cerrando||!this.archivoCola)return;const enCurso=[],siguientes=[];
  for(const j of this.completos.trabajos?.values?.()||[]){const fx=String(j.d?.partido?.fixture_id);if(j.compilacion?.estado==='trabajando')enCurso.push({fixture:fx,tipo:j.compilacion.tipo});if(j.cola)siguientes.push({fixture:fx,tipo:j.cola});}
  try{guardarJSON(this.archivoCola,{version:1,guardado:new Date().toISOString(),cola:this.colaGlobal||[],siguientes,enCurso});}catch(e){this.log('Cola de compilación: no se pudo guardar ('+e.message+').');}}
 restaurarCola(){const ruta=this.archivoCola;if(!ruta||!fs.existsSync(ruta))return;let g;
  try{g=JSON.parse(fs.readFileSync(ruta,'utf8'));if(!g||typeof g!=='object'||Array.isArray(g))throw Error('formato inválido');}
  catch(e){this.log('Cola de compilación dañada: se ignora y se guarda aparte ('+e.message+').');try{fs.renameSync(ruta,ruta+'.danado');}catch{}return;}
  const buscar=fx=>this.completos.trabajos?.get?.(String(fx)),lista=x=>Array.isArray(x)?x:[],tipoOk=t=>t==='partido'||t==='highlight';
  for(const x of lista(g.enCurso)){const j=buscar(x?.fixture);if(!j||!tipoOk(x.tipo))continue;
   j.compilacion={tipo:x.tipo,estado:'interrumpida',mensaje:'Compilación interrumpida: se cerró la app mientras compilaba. Vuelve a compilar.'};j.d.ultimaCompilacion=j.compilacion;try{this.completos.guardar?.(j);}catch{}}
  const cola=[];for(const x of [...lista(g.cola),...lista(g.siguientes)]){const fx=String(x?.fixture),j=buscar(fx);
   if(!j||!tipoOk(x.tipo)){this.log('Cola de compilación: se descarta '+fx+' ('+(j?'tipo desconocido':'partido desconocido')+').');continue;}
   if(cola.some(y=>y.fixture===fx))continue;cola.push({fixture:fx,tipo:x.tipo});
   j.compilacion={tipo:x.tipo,estado:'en_cola',porcentaje:0,etapa:'en cola',detalle:'En cola desde antes de cerrar la app: empieza sola cuando no haya otro trabajo',inicio:new Date().toISOString()};}
  this.colaGlobal=cola;if(cola.length){this.log('Cola de compilación recuperada: '+cola.length+' pendiente(s).');this.programarCola();}this.guardarCola();}
 // Al salir de la app: se deja de escribir la cola (la cancelación que provoca el cierre no debe vaciarla) y no se arranca nada más.
 cerrar(){this.cerrando=true;if(this.timerCola){clearInterval(this.timerCola);this.timerCola=null;}}
 // Placas oficiales de gol-obs.html (resumen del 1T y del partido). Si no hay Chrome/Edge o conexión, se sigue sin ellas.
 // Ahora primero van las ANIMACIONES de resumen con estadísticas (logo Liga Cerritos, animacion-resumen.mjs); las placas
 // oficiales quedan de respaldo si no se pudieron generar.
 async placas(j,signal){let out={};try{out=await this.animacionesResumen(j,{signal});}catch(e){if(signal?.aborted)throw e;this.log('Animaciones de resumen: '+e.message);}
  if(out.entretiempo&&out.final)return out;
  try{const r=await this.renderizar(j.b,[],{resumenes:true,signal});if(r?.ok)return {entretiempo:out.entretiempo||r.entretiempo,final:out.final||r.final};this.log('Placas oficiales: '+(r?.mensaje||'sin respuesta'));}catch(e){if(signal?.aborted)throw e;this.log('Placas oficiales: '+e.message);}return out;}
 // Datos del partido para el resumen: goles_obs del VPS (los mismos de Kick: escudos, nombres cortos, autores,
 // asistencias, tarjetas) o, sin conexión / en Simulación, la planilla del Director.
 async datosResumen(j){const p=j.d.partido,planilla=await this.completos.planillaDe(j).catch(()=>null);
  const obs=await this.obsFn(p.fixture_id,{anon:claveAnon(),local:p.equipo_local,visita:p.equipo_visitante}).catch(()=>null);
  let datos=obs||(planilla?{...datosBarras(p,planilla),tarjetas:this.tarjetasPlanilla(p,planilla)}:null);
  // 16-11: los GOLES del resumen salen de la planilla del proyecto (con las correcciones hechas en el editor, aunque la
  // liga aún no las acepte); del sitio se usa lo demás (cortos, tarjetas, estadísticas).
  if(obs&&planilla)datos=unirDatos(obs,datosBarras(p,planilla));
  // al leer el partido desde el fixture la figura viene en el podio (puesto 1), no en `mvp`
  let mvp=null;const figura=planilla?.mvp??planilla?.podio?.find(x=>+x.puesto===1)?.jugador_id;if(figura!=null)for(const eq of Object.values(planilla.equipos||{})){const x=(eq.jugadores||[]).find(x=>String(x.id)===String(figura));if(x)mvp=x.nombre;}
  return {datos,mvp};}
 tarjetasPlanilla(p,planilla){const m=new Map();for(const t of tarjetasPartido(p,planilla)){const k=t.lado+'|'+t.jugador;
  const x=m.get(k)||{equipo:t.equipo,jugador:t.jugador,amarillas:0,roja:false};if(t.tipo==='roja')x.roja=true;else x.amarillas++;m.set(k,x);}return [...m.values()];}
 // Genera (o reusa) entretiempo y final en <partido>/.cerritos/animaciones/. Necesita Chrome/Edge (CPU, sin ventana).
 async animacionesResumen(j,{signal}={}){const nav=navegadorInstalado();if(!nav)throw Error('No hay Chrome/Edge para dibujar las animaciones de resumen.');
  const {datos,mvp}=await this.datosResumen(j);if(!datos)throw Error('Sin datos del partido (planilla o VPS) para el resumen.');
  const out={};signal?.throwIfAborted();
  // los dos a la vez (cada uno con su Chrome): la mitad de la espera. Si uno falla se espera al otro antes de avisar.
  const r=await Promise.allSettled(['entretiempo','final'].map(async modo=>{const est=buscarEstadisticas(j.b.dir,modo);const c=contenidoResumen(datos,{modo,estadisticas:est?.datos,mvp:modo==='final'?mvp:null,partido:j.d.partido});
   const f=resolve(j.b.dir,'.cerritos/animaciones',`${modo}-${firmaResumen(c,RESUMEN_S)}.mp4`);
   if(!fs.existsSync(f))await this.generarResumenFn(c,f,{conectar:()=>abrirCDP(nav),correr:(args,o={})=>ffmpegProgreso(args,{...o,signal}),signal,log:this.log});
   out[modo]=f;}));const mal=r.find(x=>x.status==='rejected');if(mal)throw mal.reason;
  this.datos(j).animacionesResumen=out;this.completos.guardar(j);return out;}
 resumenGenerado(j,modo){const f=j.d.animacionesResumen?.[modo];return f&&fs.existsSync(f)?f:null;}
 trabajo(fixture){const c=this.completos;if(fixture!=null&&fixture!==''){const j=c.trabajos.get(String(fixture));if(!j)throw Error('Partido desconocido: vuelve a cargarlo.');return j;}return c.abrir();}
 datos(j){const d=j.d;d.linea||={medios:[],items:[],opciones:{...opcionesBase}};d.linea.opciones={...opcionesBase,...d.linea.opciones};d.linea.marcasHighlight||=[];d.lineaHighlight||={items:[],opciones:{}};return d;}
 // Videos del partido: los del PC (en su lugar) y las partes ya copiadas con "Importar videos del partido".
 medios(j){const d=this.datos(j);const partes=j.t.lista().filter(a=>a.completo&&a.duracion>0).map(a=>({id:'parte-'+a.id.slice(0,16),ruta:j.t.ruta(a),nombre:a.nombre,duracion:a.duracion,periodo:a.periodo,origen:'parte',calidad:a.calidad||null,bytes:a.bytes}));
  return [...d.linea.medios.filter(m=>!partes.some(p=>p.ruta===m.ruta)),...partes];}
 // Highlight: goles y jugadas guardadas del partido, nunca el VAR.
 // Video del partido ya compilado desde la línea, como un medio más del highlight («Exportar highlight» corta de aquí:
 // trae el marcador quemado). Su id cambia con cada compilación: un highlight armado sobre un compilado viejo no se
 // mezcla con el nuevo (los tiempos serían otros).
 compilado(j){const u=j.d.unido;if(!u?.archivo||u.fuente?.tipo!=='linea'||!(u.duracion>0)||!fs.existsSync(u.archivo))return null;
  const id='partido-'+createHash('sha1').update(String(u.archivo).toLowerCase()+'|'+(u.creado||'')+'|'+(u.firma||'')).digest('hex').slice(0,12),g=j.d.lineaHighlight?.goles;
  return {id,ruta:u.archivo,nombre:'Partido compilado',duracion:Number(u.duracion),origen:'compilado',orden:-1,periodo:1,incluir:false,goles:g?.medio===id?g.lista||[]:[]};}
 // itemsRef: los items que van a referenciar los medios (por defecto los guardados del highlight). Se usa al armar
 // «Traer highlight» para validar contra los videos ORIGINALES que esos items nuevos van a usar (sin mutar la línea).
 mediosHighlight(j,itemsRef=null){const cm=this.compilado(j);
  // velVolDe(c): expone velocidad/volumen_db del clip de biblioteca en el medio, para que crearClip los herede al
  // agregarlo a la línea del highlight (y el compilado los aplique). Se omiten cuando están en su valor por defecto.
  const base=[...(cm?[cm]:[]),...j.b.lista().clips.filter(c=>c.tipo!=='var'&&c.archivo&&fs.existsSync(j.b.archivo(c.archivo))).map(c=>({id:'clip-'+c.id,clip:c.id,ruta:j.b.archivo(c.archivo),nombre:c.rotulo||basename(c.archivo,extname(c.archivo)),duracion:Number(c.duracion)||0,tipo:c.tipo,incluir:!!c.incluir,orden:c.orden??0,periodo:c.periodo||1,origen:'clip',...velVolDe(c),...ladoClip(c)})).filter(m=>m.duracion>0)];
  // Videos ORIGINALES del partido traídos con «Traer highlight»: los clips de la línea del highlight que apuntan a un
  // video del partido lo incluyen aquí (origen 'partido'), para cortarlos al compilar el highlight. No entran al armado
  // automático (highlight-auto.elegibles los excluye por su origen).
  const items=itemsRef||j.d.lineaHighlight?.items||[],refs=new Set(items.filter(it=>it.tipo==='clip').map(it=>it.medio)),hay=new Set(base.map(m=>m.id));
  const traidos=refs.size?this.medios(j).filter(m=>refs.has(m.id)&&!hay.has(m.id)&&fs.existsSync(m.ruta)).map(m=>({id:m.id,ruta:m.ruta,nombre:m.nombre,duracion:Number(m.duracion)||0,periodo:m.periodo||1,origen:'partido',incluir:false})).filter(m=>m.duracion>0):[];
  return [...base,...traidos];}
 async duracion(ruta){if(!ruta)return null;const st=fs.statSync(ruta),k=ruta+':'+st.mtimeMs;if(!this.duraciones.has(k)){const d=await this.sonda(ruta);this.duraciones.set(k,Number(d.format?.duration)||0);}return this.duraciones.get(k);}
 async piezas(j){const dir=j.d.config.animaciones||carpetaAnimaciones(),p=piezasDisponibles(dir),r={carpeta:dir,logo:!!LOGO};
  for(const k of ['inicio','final','entretiempo'])r[k]=p[k]?{duracion:await this.duracion(p[k]).catch(()=>null),archivo:basename(p[k])}:k==='entretiempo'?{duracion:ENTRETIEMPO_S,archivo:null}:null;
  // Entretiempo con estadísticas generado para este partido (manda sobre entretiempo.* al compilar).
  const gen=this.resumenGenerado(j,'entretiempo');if(gen)r.entretiempo={duracion:RESUMEN_S,archivo:basename(gen),generado:true};
  const fin=this.resumenGenerado(j,'final');r.resumenPartido={duracion:RESUMEN_S,archivo:fin?basename(fin):null};
  for(const [k,f] of Object.entries(this.resumenes(j)))r[k]=f&&fs.existsSync(f)?{duracion:await this.duracion(f).catch(()=>null),archivo:basename(f)}:null;
  r.transiciones=await Promise.all(p.transiciones.map(async(f,i)=>({numero:i+1,duracion:f?await this.duracion(f).catch(()=>TRANSICION_S):TRANSICION_S,archivo:f?basename(f):null})));
  return r;}
 // Highlight del 1T (entretiempo) y final: se pegan como piezas fijas en la línea del partido.
 resumenes(j){const h=j.b.lista().highlight;return {resumen1T:j.d.highlight1T?.archivo||null,resumenFinal:h?.estado==='listo'&&h.ruta?h.ruta:null};}
 async estado(fixture){const j=this.trabajo(fixture),d=this.datos(j);
  return {fixture_id:d.partido.fixture_id,partido:d.partido,medios:this.medios(j).map(({ruta,...m})=>({...m,carpeta:ruta.replace(/[\\/][^\\/]*$/,'')})),mediosHighlight:this.mediosHighlight(j).map(({ruta,...m})=>m),piezas:await this.piezas(j),
   linea:{items:d.linea.items,opciones:d.linea.opciones,huecos:d.linea.huecos||[],faltan:d.linea.faltan||[],automatica:d.linea.automatica||null,marcasHighlight:d.linea.marcasHighlight||[]},lineaHighlight:{items:d.lineaHighlight.items,opciones:d.lineaHighlight.opciones,alcance:d.lineaHighlight.alcance||'final',revision:d.lineaHighlight.revision||0,exportado:d.lineaHighlight.exportado||null},highlight1T:d.highlight1T?{archivo:basename(d.highlight1T.archivo),creado:d.highlight1T.creado,duracion:d.highlight1T.duracion}:null,
   animacion:j.animacion||null,privacidad:d.config?.privacidad||'unlisted',compilacion:j.compilacion||d.ultimaCompilacion||null,subida:j.progreso||null,subidaHighlight:j.progresoHighlight||null,estado:d.estado,error:d.error||null,
   unido:d.unido?{nombre:basename(d.unido.archivo),duracion:d.unido.duracion,creado:d.unido.creado,linea:d.unido.fuente?.tipo==='linea',marcas:d.unido.marcas||[],cambiado:!!d.unido.firma&&d.unido.firma!==firmaLinea(d.linea)}:null,cola:j.cola||null,mesa:this.mesaEstado(j),mesaActiva:this.mesa.estado(),otraCompilacion:(()=>{const o=this.completos.actual;if(!o||o===j||o.compilacion?.estado!=='trabajando')return null;const p=o.d?.partido||{};return {partido:(p.equipo_local||'')+' vs '+(p.equipo_visitante||''),porcentaje:o.compilacion.porcentaje,detalle:o.compilacion.detalle,restante:o.compilacion.restante};})(),
   highlight:j.b.lista().highlight||null,youtube:d.youtube.video||null,highlightYoutube:d.highlightYoutube.video||null,oauth:this.completos.oauth.estado(),gpu:gpuOcupada()};}
 // Registra videos del PC por su ruta (app de escritorio): no se copian, se usan en su lugar.
 async agregarRutas(fixture,rutas){const j=this.trabajo(fixture),d=this.datos(j);if(!Array.isArray(rutas)||!rutas.length||rutas.length>200)throw Error('Elige uno o más videos.');const nuevos=[],errores=[];
  for(const r of rutas){try{if(typeof r!=='string'||!VIDEO.test(r))throw Error('no es un video MOV/MP4');const ruta=resolve(r);if(!fs.statSync(ruta).isFile())throw Error('no existe');nuevos.push(await this.registrar(j,ruta));}catch(e){errores.push(basename(String(r))+': '+e.message);}}
  this.completos.guardar(j);return {agregados:nuevos.map(m=>m.id),errores};}
 // Importar = a la mesa de trabajo. No entra a ningún partido ni a la línea hasta que se agrega desde la mesa.
 async importarAMesa(rutas){if(!Array.isArray(rutas)||!rutas.length||rutas.length>200)throw Error('Elige uno o más videos.');const agregados=[],errores=[];
  for(const r of rutas){try{if(typeof r!=='string'||!VIDEO.test(r))throw Error('no es un video MOV/MP4');const ruta=resolve(r);if(!fs.statSync(ruta).isFile())throw Error('no existe');const m=await this.describir(ruta);this.mesa.agregar(m);agregados.push(m.id);}catch(e){errores.push(basename(String(r))+': '+e.message);}}
  return {agregados,errores};}
 async describir(ruta,origen='pc'){const st=fs.statSync(ruta),id='pc-'+createHash('sha1').update(ruta.toLowerCase()).digest('hex').slice(0,14);
  const info=await this.sonda(ruta),v=info.streams.find(s=>s.codec_type==='video');if(!v)throw Error('no tiene video');const duracion=Number(v.duration||info.format?.duration);if(!(duracion>0))throw Error('sin duración');
  const creado=Date.parse(info.format?.tags?.creation_time||v.tags?.creation_time||'');
  return {id,ruta,nombre:basename(ruta),duracion,bytes:st.size,modificado:st.mtimeMs,origen,calidad:medirCalidad(info),hevc:v.codec_name==='hevc',...(Number.isFinite(creado)?{creado_ms:creado}:{})};}
 async registrar(j,ruta,origen='pc'){const d=this.datos(j),m=await this.describir(ruta,origen),id=m.id;
  const i=d.linea.medios.findIndex(x=>x.id===id);if(i>=0)d.linea.medios[i]={...d.linea.medios[i],...m};else d.linea.medios.push(m);this.mesa?.agregar(m);return m;}
 quitarMedio(fixture,id){const j=this.trabajo(fixture),d=this.datos(j);if(d.linea.items.some(it=>it.medio===id))throw Error('Ese video está en la línea de tiempo: quita primero sus clips.');d.linea.medios=d.linea.medios.filter(m=>m.id!==id);this.completos.guardar(j);return {ok:true};}
 // Navegador sin acceso a rutas: el video se copia por bloques a la carpeta del partido (.cerritos/linea/importados).
 async bloque(fixture,nombre,offset,total,cuerpo){const j=this.trabajo(fixture);nombre=nombreSeguro(basename(String(nombre||'')).replace(/\.[^.]+$/,''))+(extname(String(nombre||'')).toLowerCase()||'.mp4');if(!VIDEO.test(nombre))throw Error('Sólo videos MOV/MP4.');
  const dir=resolve(j.b.dir,'.cerritos/linea/importados'),ruta=resolve(dir,nombre),parcial=ruta+'.parcial';fs.mkdirSync(dir,{recursive:true});
  // Sin total válido el primer bloque «terminaba» el archivo (ahora<NaN es false) y se registraba un video cortado.
  if(!Number.isSafeInteger(total)||total<=0||!Number.isSafeInteger(offset)||offset<0||!cuerpo?.length||offset+cuerpo.length>total)throw Error('Bloque inválido.');
  const actual=fs.existsSync(parcial)?fs.statSync(parcial).size:0;if(offset!==actual)return {offset:actual};
  const fd=fs.openSync(parcial,'a');try{fs.writeSync(fd,cuerpo);if((actual+cuerpo.length)%(64*1024**2)<cuerpo.length)fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
  const ahora=actual+cuerpo.length;if(ahora<total)return {offset:ahora};
  // Otro video con el mismo nombre ya importado (puede estar en la línea): no se pisa, se usa «nombre (2).mp4».
  // Si es el mismo (mismo tamaño: se volvió a importar) se reusa el que ya estaba.
  let destino=ruta;for(let n=2;fs.existsSync(destino)&&fs.statSync(destino).size!==ahora;n++)destino=ruta.replace(/(\.[^.\/]+)$/,` (${n})$1`);
  if(fs.existsSync(destino))fs.rmSync(parcial,{force:true});else fs.renameSync(parcial,destino);const m=await this.registrar(j,destino,'copiado');this.completos.guardar(j);return {offset:ahora,listo:true,id:m.id};}
 medio(j,id,highlight=false){const m=(highlight?this.mediosHighlight(j):this.medios(j)).find(m=>m.id===id)||this.medios(j).find(m=>m.id===id)||this.mediosHighlight(j).find(m=>m.id===id);if(!m)throw Error('Video desconocido.');return m;}
 rutaProxy(j,m){return resolve(j.b.dir,'.cerritos/linea/proxy',m.id+'-'+Math.round(fs.statSync(m.ruta).mtimeMs)+'.mp4');}
 archivoVideo(fixture,id,proxy){const j=this.trabajo(fixture),m=this.medio(j,id);if(proxy){const p=this.rutaProxy(j,m);if(fs.existsSync(p))return p;}return m.ruta;}
 // Miniaturas: una a la vez (RAM justa) y en cache por segundo redondeado a 2 s.
 async miniatura(fixture,id,t){const j=this.trabajo(fixture),m=this.medio(j,id);t=Math.max(0,Math.min(m.duracion-.05,Math.round((+t||0)/2)*2));
  const ruta=resolve(j.b.dir,'.cerritos/linea/miniaturas',`${m.id}-${t}.jpg`);if(fs.existsSync(ruta))return ruta;
  if(this.enCola>40)throw Error('Demasiadas miniaturas pendientes.');this.enCola++;
  const tarea=this.fotos.then(()=>fs.existsSync(ruta)?ruta:this.foto(m.ruta,ruta,t));this.fotos=tarea.catch(()=>{}).finally(()=>this.enCola--);return tarea;}
 // Forma de onda de un video (una a la vez, en la misma fila que las miniaturas). null si no tiene audio.
 async onda(fixture,id){const j=this.trabajo(fixture),m=this.medio(j,id),st=fs.statSync(m.ruta);const ruta=resolve(j.b.dir,'.cerritos/linea/ondas',`${m.id}-${Math.round(st.mtimeMs)}.png`);if(fs.existsSync(ruta))return ruta;
  const info=await this.sonda(m.ruta).catch(()=>null);if(!info?.streams?.some(s=>s.codec_type==='audio'))return null;
  const tarea=this.fotos.then(()=>fs.existsSync(ruta)?ruta:formaOnda(m.ruta,ruta,{duracion:m.duracion}));this.fotos=tarea.catch(()=>{});return tarea;}
 pieza(fixture,clave){const j=this.trabajo(fixture);if(/^resumen(1T|Final)$/.test(clave)){const f=this.resumenes(j)[clave];return f&&fs.existsSync(f)?f:null;}if(clave==='entretiempo'||clave==='resumenPartido'){const g=this.resumenGenerado(j,clave==='entretiempo'?'entretiempo':'final');if(g)return g;}const p=piezasDisponibles(j.d.config.animaciones||carpetaAnimaciones());const m=/^transicion_([1-5])$/.exec(clave);const f=m?p.transiciones[m[1]-1]:p[clave];if(!f)return null;return f;}
 proxyEstado(j){return j.proxys||(j.proxys={});}
 pedirProxy(fixture,id){const j=this.trabajo(fixture),m=this.medio(j,id),destino=this.rutaProxy(j,m),estado=this.proxyEstado(j);if(fs.existsSync(destino))return {estado:'listo'};if(estado[id]?.estado==='trabajando'||estado[id]?.estado==='en_cola')return {estado:estado[id].estado,porcentaje:estado[id].porcentaje||0};
  // Una vista liviana a la vez (CPU y RAM), pero las demás quedan EN COLA y parten solas: antes la segunda (p. ej. el 2T
  // de un partido largo) se rechazaba con «espera que termine», la vista se tragaba el error y nunca se creaba.
  if(this.proxyActivo){(this.colaProxy||=[]).push({fixture,id});estado[id]={estado:'en_cola',porcentaje:0};return {estado:'en_cola',porcentaje:0};}
  const control=new AbortController();estado[id]={estado:'trabajando',porcentaje:0,control};this.proxyActivo=true;
  const siguiente=()=>{this.proxyActivo=false;while(this.colaProxy?.length){const x=this.colaProxy.shift();try{const e=this.proxyEstado(this.trabajo(x.fixture));if(e[x.id]?.estado!=='en_cola')continue;delete e[x.id];this.pedirProxy(x.fixture,x.id);return;}catch(e){this.log('Vista liviana en cola: '+e.message);}}};
  this.proxy(m.ruta,destino,{duracion:m.duracion,signal:control.signal,alAvance:f=>estado[id].porcentaje=Math.round(f*1000)/10}).then(()=>estado[id]={estado:'listo',porcentaje:100},e=>{estado[id]={estado:'error',mensaje:e.message};this.log('Vista liviana: '+e.message);}).finally(siguiente);
  return {estado:'trabajando',porcentaje:0};}
 proxys(fixture){const j=this.trabajo(fixture),r={};for(const m of this.medios(j)){const e=this.proxyEstado(j)[m.id];r[m.id]=fs.existsSync(this.rutaProxy(j,m))?{estado:'listo'}:e?{estado:e.estado,porcentaje:e.porcentaje,mensaje:e.mensaje}:null;}return r;}
 // Se puede guardar mientras compila: la compilación usa la foto de la línea que tomó al empezar.
 guardar(fixture,{tipo='partido',items,opciones={}}){const j=this.trabajo(fixture),d=this.datos(j),compilando=j.compilacion?.estado==='trabajando';
  const highlight=tipo==='highlight',medios=highlight?this.mediosHighlight(j):this.medios(j),limpia=validarLinea(items,medios),dest=highlight?d.lineaHighlight:d.linea;
  const ops={};for(const k of ['inicio','final','resumen','entretiempo','exacto','marcador','jugadas','vertical','transiciones'])if(k in opciones)ops[k]=!!opciones[k];
  // highlight automático: segundos antes/después del gol y duración objetivo (0 = libre)
  for(const [k,min,max] of [['antes',1,60],['despues',0,30],['objetivo',0,1800],['transicion',0,TRANSICIONES]])if(k in opciones){const n=Number(opciones[k]);if(Number.isFinite(n))ops[k]=Math.min(max,Math.max(min,Math.round(n*10)/10));}
  const antes=JSON.stringify([dest.items,dest.opciones]);dest.items=limpia;dest.opciones={...dest.opciones,...ops};
  if(!highlight&&!compilando&&antes!==JSON.stringify([dest.items,dest.opciones])&&d.unido?.fuente?.tipo==='linea'){if(d.youtube.video)throw Error('Este partido ya se subió a YouTube: no se cambia la versión publicada.');d.unido=null;d.pedidos={};}
  this.completos.guardar(j);return {ok:true,items:limpia.length};}
 // Marcas para armar el highlight por equipo (pestaña YouTube): se guardan aparte de los items, en d.linea.marcasHighlight.
 // Recibe la lista completa {marcasHighlight:[...]} (crear o borrar = guardar la lista nueva). Valida y guarda.
 guardarMarcas(fixture,{marcasHighlight=[]}={}){const j=this.trabajo(fixture),d=this.datos(j);
  d.linea.marcasHighlight=validarMarcas(marcasHighlight);this.completos.guardar(j);return {ok:true,marcasHighlight:d.linea.marcasHighlight};}
 // extra (opcional, sólo para «Armar highlight de <equipo>»): {equipo:'local'|'visita', items:[...], salida:'Highlight <Equipo>.mp4'}.
 // Con extra se compila ESE subconjunto de clips a un archivo propio, sin tocar Highlight.mp4 ni el estado del highlight
 // completo (no marca j.b.highlight, no exporta a la carpeta de la fecha, no hace la versión vertical). Reusa la misma
 // infraestructura (c.ocupado, progreso en j.compilacion, compilarLinea).
 async compilar(fixture,tipo='partido',extra=null){const c=this.completos,j=this.trabajo(fixture),d=this.datos(j),highlight=tipo==='highlight',porEquipo=extra?.equipo||null;
  // Ya compila este partido: se encola UNA compilación más, que toma la línea como esté cuando le toque.
  if(j.compilacion?.estado==='trabajando'){j.cola=tipo;this.guardarCola();this.log('Compilación encolada ('+tipo+').');return {...j.compilacion,encolado:true};}
  // Otro trabajo en curso (la compilación de OTRO partido, una unión o una subida): queda en cola y parte sola.
  if(c.ocupado){const otro=c.actual,nombre=otro?.d?.partido?(otro.d.partido.equipo_local+' vs '+otro.d.partido.equipo_visitante):'el trabajo actual',fx=String(d.partido.fixture_id??fixture);
   this.colaGlobal=(this.colaGlobal||[]).filter(x=>x.fixture!==fx);this.colaGlobal.push({fixture:fx,tipo});
   j.compilacion={tipo,estado:'en_cola',porcentaje:0,etapa:'en cola',detalle:'En cola: empieza sola cuando termine '+nombre,inicio:new Date().toISOString()};this.guardarCola();this.programarCola();this.log('Compilación en cola ('+fx+'): espera a '+nombre+'.');
   return {...j.compilacion,encolado:true};}
  // Si este partido seguía en la cola (p. ej. recuperada al abrir la app) y se compila ya, sale de la cola: no se compila dos veces.
  {const fx=String(d.partido.fixture_id??fixture);if(this.colaGlobal?.some(x=>x.fixture===fx))this.colaGlobal=this.colaGlobal.filter(x=>x.fixture!==fx);}
  if(!highlight)c.editable(j);
  // FOTO de la línea en este momento: se puede seguir editando y guardando mientras compila.
  const lineaViva=highlight?d.lineaHighlight:d.linea,linea=JSON.parse(JSON.stringify(lineaViva)),firma=firmaLinea(lineaViva);let medios=highlight?this.mediosHighlight(j):this.medios(j);let items=validarLinea(porEquipo?extra.items:linea.items,medios);
  // Partido: reloj y tiempo por CLIP (gruposReloj): cada grupo de clips de un archivo lleva su propio marcador quemado.
  if(!highlight){const g=gruposReloj(items,medios);items=g.items;medios=g.medios;}if(!items.some(it=>it.tipo==='clip'))throw Error('Agrega al menos un clip a la línea de tiempo.');
  // Líneas guardadas antes del bloque «Resumen del partido» (o armadas solas): se agrega antes de la animación final.
  if(!highlight&&linea.opciones?.resumen!==false&&!items.some(it=>it.animacion==='resumenPartido')){const k=items.findIndex(it=>it.animacion==='final');items.splice(k<0?items.length:k,0,{...crearAnimacion('resumenPartido',RESUMEN_S),nombre:'Resumen del partido (estadísticas)'});}
  // Se reserva el trabajo ANTES de esperar la planilla: si no, un doble clic (o dos partidos a la vez) pasaba los
  // chequeos de arriba durante ese await y partían dos compilaciones sobre el mismo archivo de salida.
  c.ocupado=true;c.actual=j;j.control=new AbortController();j.compilacion={tipo,...(porEquipo?{equipo:porEquipo,equipoNombre:extra.nombre}:{}),estado:'trabajando',porcentaje:0,etapa:'preparando',detalle:'Revisando los videos',restante:null,inicio:new Date().toISOString()};this.guardarCola();
  // Marcador por defecto: si el partido no tiene planilla (goles) se compila sin él y queda el aviso.
  let avisoMarcador=null,quemar=null;this.avisoMarcador=null;
  try{if(!highlight&&linea.opciones.marcador){try{quemar=await this.quemador(j,items,{...(linea.ajustesReloj||{})},medios);}catch(e){if(!/planilla/i.test(e.message))throw e;avisoMarcador='Sin marcador: '+e.message;this.log(avisoMarcador);}}
   j.control.signal.throwIfAborted();}
  catch(e){const cancelado=j.control?.signal.aborted;j.cola=null;c.ocupado=false;c.actual=null;j.control=null;j.compilacion=cancelado?{tipo,estado:'cancelado',mensaje:'Compilación cancelada.'}:null;this.guardarCola();if(cancelado)return j.compilacion;throw e;}
  const alcance1T=highlight&&!porEquipo&&linea.alcance==='1T';
  const salida=porEquipo?resolve(j.b.dir,extra.salida):highlight?resolve(j.b.dir,alcance1T?'Highlight 1T.mp4':'Highlight.mp4'):resolve(j.b.dir,nombreSeguro(basename(j.b.dir)+' - Partido completo')+'.mp4');
  if(!highlight){d.unido=null;d.pedidos={};}d.estado=highlight?d.estado:'Compilando la línea de tiempo';c.guardar(j);
  const trabajo=(async()=>{try{
    if(!highlight)j.compilacion={...j.compilacion,detalle:'Preparando las placas oficiales (resumen del 1T y del partido)'};
    const placas=highlight?{}:await this.placas(j,j.control.signal);
    const r=await this.compilarFn({items,medios,salida,modo:highlight?'highlight':'partido',exacto:!!linea.opciones.exacto,quemar,animaciones:d.config.animaciones||carpetaAnimaciones(),signal:j.control.signal,periodos:periodos(items),resumenes:this.resumenes(j),placas,alProgreso:p=>{j.compilacion={...j.compilacion,...p};}});
    if(alcance1T){d.highlight1T={archivo:salida,creado:new Date().toISOString(),duracion:r.duracion,clips:items.filter(it=>it.tipo==='clip').length};}
    else if(highlight&&!porEquipo){j.b.highlight({estado:'listo',archivo:basename(salida),ruta:salida,creado:new Date().toISOString(),clips:items.filter(it=>it.tipo==='clip').length,fps:60,diseno:'linea de tiempo',obsoleto:false,aviso:null,fuentes:['linea']});}
    // Versión vertical 9:16 para redes (Instagram/TikTok): la misma edición, fondo desenfocado y la cancha entera al centro.
    if(highlight&&!porEquipo&&linea.opciones?.vertical){const sv=salida.replace(/\.mp4$/i,' vertical 9x16.mp4');j.compilacion={...j.compilacion,porcentaje:99,etapa:'codificando',detalle:'Versión vertical 9:16 para redes',restante:null};
     await crearVertical(salida,sv,{signal:j.control.signal,duracion:r.duracion,alAvance:f=>{j.compilacion={...j.compilacion,detalle:`Versión vertical 9:16 para redes · ${Math.round(f*100)} %`};}});r.vertical=sv;}
    // Sólo el PARTIDO deja su video como «unido». (Antes este else colgaba del if de la versión vertical: compilar un
    // highlight sin «vertical» reemplazaba el video del partido por Highlight.mp4 y lo dejaba «listo para subir».)
    else if(!highlight){d.unido={archivo:salida,metodo:'linea de tiempo',duracion:r.duracion,duraciones:r.duraciones,calidad:r.calidad,marcas:r.marcas,creado:new Date().toISOString(),fuente:{tipo:'linea',texto:'Línea de tiempo del editor'+(linea.opciones.marcador?' con marcador':'')},recortes:[],avisos:[],firma};d.estado='Partido unido, listo para subir';d.error=null;}
    // También en la carpeta común de la fecha (compilados.mjs): «Edición 9 / Fecha 6 / Liga Cerritos 9°edición ｜ Fecha 6° ｜
    // A vs B.mp4» y «Highlight A vs B.mp4». Enlace duro: no ocupa espacio; el video sigue en la carpeta del partido.
    // El highlight por equipo NO va a la carpeta común de la fecha (no pisa «Highlight A vs B.mp4»): queda sólo en la
    // carpeta del partido. El resto (partido y highlight completo) sí se exporta como siempre.
    let ex={},exV=null;
    if(!porEquipo){const tipoEx=highlight?(alcance1T?'highlight1T':'highlight'):'partido',pEx=partidoDe(j);
     ex=await exportarTrabajo({raiz:j.b.raiz,partido:pEx,archivo:salida,tipo:tipoEx,log:this.log});
     exV=r.vertical?await exportarTrabajo({raiz:j.b.raiz,partido:pEx,archivo:r.vertical,tipo:tipoEx,vertical:true,log:this.log}):null;
     if(!highlight&&d.unido&&ex.exportado)d.unido.exportado=ex.exportado.relativa;}
    j.compilacion={...j.compilacion,estado:'listo',porcentaje:100,restante:0,archivo:basename(salida),...(r.vertical?{vertical:basename(r.vertical)}:{}),...(ex.exportado?{exportado:ex.exportado.relativa}:{}),duracion:r.duracion,fin:new Date().toISOString(),avisos:[avisoMarcador,highlight?null:this.avisoMarcador,highlight||placas.final?null:'Sin placas oficiales (resumen 1T y del partido): revisa Chrome/Edge y la conexión',ex.aviso,exV?.aviso].filter(Boolean)};
   }catch(e){const cancelado=j.control?.signal.aborted;j.compilacion={...j.compilacion,estado:cancelado?'cancelado':'error',mensaje:cancelado?'Compilación cancelada.':e.message};if(!highlight)d.estado=cancelado?'Compilación cancelada':'Requiere atención';if(!cancelado)this.log('Compilar línea: '+e.message);}
   finally{d.ultimaCompilacion=j.compilacion;c.ocupado=false;c.actual=null;j.control=null;c.guardar(j);this.guardarCola();
    if(j.cola&&!this.cerrando){const t=j.cola;j.cola=null;try{await this.compilar(fixture,t);await this.ultimo;}catch(e){this.log('Compilación encolada: '+e.message);}}}})();
  this.ultimo=trabajo;return j.compilacion;}
 // Cola entre partidos: revisa cada 3 s y arranca la siguiente cuando no hay otro trabajo.
 programarCola(){if(this.timerCola)return;this.timerCola=setInterval(async()=>{const c=this.completos;if(!this.colaGlobal?.length){clearInterval(this.timerCola);this.timerCola=null;return;}if(c.ocupado||this.arrancando||this.cerrando)return;
  const x=this.colaGlobal.shift();this.guardarCola();this.arrancando=true;try{const j=this.trabajo(x.fixture);if(j.compilacion?.estado==='en_cola')j.compilacion=null;await this.compilar(x.fixture,x.tipo);}catch(e){this.log('Compilación en cola: '+e.message);try{const j=this.trabajo(x.fixture);j.compilacion={tipo:x.tipo,estado:'error',mensaje:e.message};}catch{}}finally{this.arrancando=false;}},3000);this.timerCola.unref?.();}
 cancelar(fixture){const j=this.trabajo(fixture);if(j.compilacion?.estado==='en_cola'){const fx=String(j.d.partido.fixture_id);this.colaGlobal=(this.colaGlobal||[]).filter(x=>x.fixture!==fx);j.compilacion={...j.compilacion,estado:'cancelado',mensaje:'Compilación cancelada.'};this.guardarCola();return {ok:true};}if(j.compilacion?.estado!=='trabajando'&&!j.progresoHighlight?.activo)throw Error('No hay nada que cancelar.');j.cola=null;this.guardarCola();j.control?.abort(Error('Cancelado por el usuario.'));return {ok:true};}
 // Marcador quemado por video (se guarda en .cerritos/marcador y se reusa si no cambió nada), igual que la fuente «iPhone + marcador».
 // Configuración del marcador de un video de la línea (reloj + goles en segundos del video). La usan el quemado y la
 // vista previa, así lo que se ve al editar es lo que sale. El ajuste manual del reloj (por video) manda.
 // lista = medios a usar (con los grupos virtuales de gruposReloj); m.reloj = ajuste del clip/grupo, que manda sobre el
 // ajuste viejo por archivo (ajustesReloj[medio], que queda como valor por defecto de los proyectos anteriores).
 cfgMarcador(j,items,planilla,eventos,m,periodo,ajustes=null,lista=null){const medios=lista||this.medios(j),orden=[];for(const it of items)if(it.tipo==='clip'&&!orden.includes(it.medio))orden.push(it.medio);
  // videos anteriores del MISMO tiempo según la línea (periodo manual o entretiempo), no según el nombre del archivo
  const pm=periodosPorMedio(items),ids=orden.slice(0,orden.indexOf(m.id)).filter(id=>(pm[id]||1)===periodo),previas=ids.map(id=>medios.find(x=>x.id===id)).filter(Boolean).map((x,i)=>({id:x.id,periodo,segmento:i+1,duracion:x.duracion}));
  const a={id:m.id,periodo,segmento:previas.length+1,duracion:m.duracion,...(m.creado_ms?{inicio_unix_ms:m.creado_ms}:{})};
  // Lo que la línea usa de este video: el reloj parte al inicio de lo usado y no corre en lo cortado entre clips.
  const usado=tramosUsados(items,m.id),huecos=usado.slice(1).map((u,i)=>({desde:usado[i].fin,hasta:u.inicio}));
  // Sin cronómetro: sigue donde terminó el video anterior del mismo tiempo (su reloj al final de lo usado; respeta su
  // ajuste manual). Así el 2.º, 3.º... video del 2T no vuelve a 0:00.
  let continuar=null;const prev=ids.at(-1)&&medios.find(x=>x.id===ids.at(-1));
  if(prev){const pc=this.cfgMarcador(j,items,planilla,eventos,prev,periodo,ajustes,medios).cfg,fin=tramosUsados(items,prev.id).at(-1)?.fin??prev.duracion;continuar={saque:usado[0]?.inicio||0,base:relojEn(fin,pc)};}
  else if(usado[0]?.inicio)continuar={saque:usado[0].inicio,base:0};
  return {a,cfg:configMarcador(a,{partido:j.d.partido,planilla,eventos,previas,ajuste:ajusteValido(m.reloj)?m.reloj:(ajustes||this.datos(j).linea.ajustesReloj||{})[m.base||m.id]||null,continuar,huecos})};}
 async marcadorPrevia(fixture){const j=this.trabajo(fixture),d=this.datos(j),planilla=await this.completos.planillaDe(j).catch(()=>null);
  if(!planilla)return {ok:false,mensaje:'Sin planilla del partido: el marcador necesita los goles (carga el partido desde el fixture).'};
  // proyecto anterior al registro de pendientes: se deducen una vez contra la liga (si hay sesión y responde)
  if(!d.golesDeducidos)await this.deducirGolesPendientes(j);
  const g=gruposReloj(d.linea.items,this.medios(j)),items=g.items,eventos=leerTimer(j.b.dir),per=periodos(items),porMedio={};
  for(const it of items)if(it.tipo==='clip'&&!porMedio[it.medio]){const m=g.medios.find(x=>x.id===it.medio);if(m)porMedio[m.id]=this.cfgMarcador(j,items,planilla,eventos,m,per[it.id]||1,null,g.medios).cfg;}
  const obs=this.medios(j).filter(m=>this.esObs(j,m)).map(m=>m.id);
  return {ok:true,local:j.d.partido.equipo_local||'Local',visita:j.d.partido.equipo_visitante||'Visita',porMedio,obs,datos:datosBarras(j.d.partido,planilla),ajustes:d.linea.ajustesReloj||{},grupos:g.grupoDe,largo1t:LARGO_1T,goles:this.golesLinea(j,items,porMedio,planilla),tarjetas:this.tarjetasLinea(j,items,porMedio,planilla),pendientes:this.pendientesGoles(j)};}
 // Goles de la planilla sobre la línea del partido (líneas amarillas): instante de la línea, autor y equipo.
 golesLinea(j,items,porMedio,planilla){const eq=planilla?.equipos||{},nombres={};for(const e of Object.values(eq))for(const x of e.jugadores||[])nombres[x.id]=x.nombre;
  const nombreEquipo=l=>l==='visita'?j.d.partido.equipo_visitante:j.d.partido.equipo_local;
  return golesEnLinea(items,porMedio,planilla?.goles||[],{largo1t:LARGO_1T,nombres}).map(({gol,...x})=>({...x,equipo:nombreEquipo(x.autor),suma:nombreEquipo(x.lado)}));}
 // Tarjetas sobre la línea, igual que los goles. Sin hora conocida: t null (se ubican con «Fue aquí»).
 tarjetasLinea(j,items,porMedio,planilla){const l=tarjetasPartido(j.d.partido,planilla),pos=golesEnLinea(items,porMedio,l,{largo1t:LARGO_1T});
  return l.map((x,i)=>({...x,t:x.minuto==null?null:pos[i].t,movida:!!j.d.tarjetasTiempo?.[String(x.id)],enLiga:!!j.d.tarjetasTiempo?.[String(x.id)]?.enLiga,...(x.minuto==null?{motivo:'sin minuto en la planilla'}:pos[i].t==null?{motivo:pos[i].motivo}:{})}));}
 // Reloj del partido en el instante t de la línea (para mover goles y tarjetas).
 async relojLinea(fixture,t,que){if(!Number.isFinite(t))throw Error('Tiempo inválido.');const j=this.trabajo(fixture),prev=await this.marcadorPrevia(fixture);if(!prev.ok)throw Error(prev.mensaje);const v=relojEnLinea(gruposReloj(this.datos(j).linea.items,this.medios(j)).items,prev.porMedio,t,{largo1t:LARGO_1T});
  if(!v)throw Error('Pon el cabezal sobre un video del partido (no en una animación).');if(!v.corre)throw Error('En ese punto el reloj del partido está detenido (pausa, VAR o antes del saque): elige el momento '+que+' con el reloj corriendo.');return {periodo:v.periodo,minuto:v.minuto,segundo:v.segundo};}
 // Nuevo tiempo de una tarjeta desde el instante t de la línea. Como los goles: sin confirmado devuelve el cambio; confirmado lo
 // guarda en la liga y en el proyecto. Si la liga no lo acepta (o no hay sesión) queda en el proyecto y se dice el motivo.
 async moverTarjeta(fixture,{tarjeta_id,t,confirmado=false}={}){const j=this.trabajo(fixture),d=this.datos(j),planilla=await this.completos.planillaDe(j).catch(()=>null);
  const x=(planilla?.tarjetas||[]).find(x=>String(x.id)===String(tarjeta_id));if(!x)throw Error('Esa tarjeta ya no está en la planilla: recarga el partido.');
  if(d.youtube?.video)throw Error('Este partido ya se subió a YouTube: el video publicado no cambia.');
  const nuevo=await this.relojLinea(fixture,t==null?NaN:+t,'de la tarjeta');
  const cambio={antes:{minuto:x.minuto??null,segundo:x.segundo??null,periodo:x.periodo??null},nuevo};if(!confirmado)return {confirmar:true,cambio};
  let motivo=null;try{if(!this.completos.liga?.tiempoTarjeta)throw Error('la liga no está disponible');await this.completos.liga.tiempoTarjeta({fixture_id:d.partido.fixture_id,id:x.id,tipo:x.tipo,...nuevo});}catch(e){motivo=String(e.message||e).slice(0,200);this.log('Tarjeta '+x.id+': queda sólo en el proyecto ('+motivo+').');}
  (d.tarjetasTiempo||={})[String(x.id)]={...nuevo,...(motivo?{}:{enLiga:true})};d.planilla={...planilla,tarjetas:planilla.tarjetas.map(y=>y===x?{...y,...nuevo,movida:true}:y)};if(d.unido?.fuente?.tipo==='linea'){d.unido=null;d.pedidos={};}
  this.completos.guardar(j);return {ok:true,nuevo,solo_local:!!motivo,motivo};}
 // «El gol fue aquí»: nuevo tiempo del gol desde el instante t de la línea (o minuto/segundo/periodo directos).
 // Sin confirmado devuelve el cambio (valor anterior y nuevo) para preguntar; con confirmado:true lo escribe en la
 // planilla de la liga (Liga.tiempoGol) y actualiza la copia del partido (marcador quemado, resúmenes y highlight).
 async corregirGol(fixture,{gol_id,t,minuto,segundo,periodo,confirmado=false}={}){const j=this.trabajo(fixture),d=this.datos(j),c=this.completos;
  const planilla=await c.planillaDe(j).catch(()=>null);if(!planilla)throw Error('Sin planilla del partido: cárgalo desde el fixture para corregir goles.');
  const g=(planilla.goles||[]).find(x=>String(x.id)===String(gol_id));if(!g)throw Error('Ese gol ya no está en la planilla: recarga el partido.');
  let nuevo;if(t!=null)nuevo=await this.relojLinea(fixture,+t,'del gol');
  else nuevo={periodo:+periodo,minuto:+minuto,segundo:+segundo};
  if(![1,2].includes(nuevo.periodo)||!Number.isInteger(nuevo.minuto)||nuevo.minuto<0||nuevo.minuto>180||!Number.isInteger(nuevo.segundo)||nuevo.segundo<0||nuevo.segundo>59)throw Error('Tiempo del gol inválido.');
  const cambio=cambioGol(g,nuevo);if(!confirmado||cambio.igual)return {confirmar:!cambio.igual,cambio};
  if(d.youtube?.video)throw Error('Este partido ya se subió a YouTube: el video publicado no cambia (corrige el gol en la planilla si hace falta).');
  // 16-11: el servidor de la liga todavía no acepta cambiar el minuto de un gol que ya tiene autor (PATCH /app/gol/{id}
  // solo completa el autor y responde 409 "Ese gol ya tiene autor"). Mientras no se actualice, la corrección queda en la
  // copia de este partido (video, marcador quemado y resúmenes), se ANOTA como pendiente (d.golesPendientes,
  // goles-pendientes.mjs) y se avisa que la planilla de la liga no cambió.
  const reg=(d.golesPendientes||={});let r=null,soloLocal=null;
  try{r=await c.liga.tiempoGol({fixture_id:d.partido.fixture_id,id:g.id,...nuevo});}
  catch(e){if(!noPermite(e))throw e;soloLocal=e.message;}
  const corregida={...planilla,goles:(planilla.goles||[]).map(x=>String(x.id)===String(g.id)?{...x,...nuevo}:x)};let reenviados=[];
  if(soloLocal){reg[g.id]={...nuevo,antes:reg[g.id]?.antes||cambio.antes,cuando:new Date().toISOString()};d.planilla=corregida;}
  else{delete reg[g.id];
   // copia del partido: se vuelve a leer de la liga. Los OTROS goles corregidos que la liga todavía no tiene conservan su
   // tiempo (antes esta relectura los devolvía al tiempo viejo de la liga, y con ellos marcador quemado y resúmenes).
   let nueva=null;try{nueva=(await c.liga.consultarPartido(d.partido.fixture_id))?.planilla||null;}catch{}
   if(nueva?.goles?.some(x=>String(x.id)===String(g.id))){d.golesPendientes=deducirPendientes(corregida.goles,nueva.goles,reg,{deducir:!d.golesDeducidos});d.golesDeducidos=true;d.planilla=aplicarTarjetas(aplicarPendientes(nueva,d.golesPendientes),d.tarjetasTiempo);}else d.planilla=corregida;
   d.planilla.goles=d.planilla.goles.map(x=>String(x.id)===String(g.id)?{...x,...nuevo}:x);
   // la liga ya acepta: de paso se envían los que habían quedado pendientes en este partido (sin preguntar)
   if(Object.keys(d.golesPendientes).length)try{reenviados=(await this.enviarPendientes(j)).enviados;}catch(e){this.log('Goles pendientes: '+e.message);}}
  if(d.unido?.fuente?.tipo==='linea'){d.unido=null;d.pedidos={};}
  const quedan=Object.keys(d.golesPendientes||{}).length;
  this.log(`Gol ${g.id}: ${cambio.antes.minuto}:${String(cambio.antes.segundo).padStart(2,'0')} (${cambio.antes.periodo}T) -> ${nuevo.minuto}:${String(nuevo.segundo).padStart(2,'0')} (${nuevo.periodo}T) ${soloLocal?'solo en este proyecto (la liga no lo aceptó: '+soloLocal+')':'en la planilla'}${reenviados.length?' · además entraron a la liga '+reenviados.length+' pendiente(s)':''}.`);
  c.guardar(j);return {ok:true,cambio,gol:r?.gol||null,pendientes:quedan,...(reenviados.length?{reenviados:reenviados.map(x=>x.texto)}:{}),...(soloLocal?{solo_local:true,aviso:'Corregido en este proyecto (video, marcador y resúmenes). La planilla de la liga todavía no permite cambiar el minuto de un gol con autor: '+soloLocal}:{})};}
 // ---------- goles corregidos que la liga todavía no tiene ----------
 pendientesGoles(j){const p=j.d.partido||{};return listaPendientes(j.d.golesPendientes,j.d.planilla,{local:p.equipo_local||'Local',visita:p.equipo_visitante||'Visita'});}
 // Pone el registro al día contra la liga (sin tocar la planilla del proyecto). En un proyecto anterior al registro deduce,
 // una sola vez, los pendientes comparando sus goles con los de la liga. Sin sesión/conexión no hace nada (se reintenta).
 async deducirGolesPendientes(j,{forzar=false,espera=4000}={}){const d=j.d,liga=this.completos.liga;if(!liga?.consultarPartido||!d.planilla?.goles)return false;
  if(liga.mock){d.golesDeducidos=true;return false;}if(!forzar&&(d.golesDeducidos||Date.now()-(j.deducirIntento||0)<60000))return false;j.deducirIntento=Date.now();
  if(liga.estadoSesion&&!liga.estadoSesion().conectado)return false;
  let nueva=null;try{nueva=(await Promise.race([liga.consultarPartido(d.partido.fixture_id),new Promise((_,no)=>setTimeout(()=>no(Error('la liga no respondió')),espera).unref?.())]))?.planilla||null;}catch(e){this.log('Goles pendientes: no se pudo consultar la liga ('+e.message+').');return false;}
  if(!nueva?.goles)return false;const antes=JSON.stringify(d.golesPendientes||{});
  d.golesPendientes=deducirPendientes(d.planilla.goles,nueva.goles,d.golesPendientes||{},{deducir:!d.golesDeducidos});d.golesDeducidos=true;
  if(antes!==JSON.stringify(d.golesPendientes))this.log('Goles corregidos en este proyecto que la liga no tiene: '+(Object.keys(d.golesPendientes).join(', ')||'ninguno')+'.');
  this.completos.guardar(j);return true;}
 // Envía uno por uno los pendientes a la liga. Los que entran salen del registro. No cambia la planilla del proyecto ni el
 // video compilado (los tiempos del proyecto ya son esos). Un error que no es «la liga no lo permite» corta el envío.
 async enviarPendientes(j){const d=j.d,c=this.completos,reg=(d.golesPendientes||={}),enviados=[],fallidos=[];
  for(const p of this.pendientesGoles(j)){const x=reg[p.id];
   try{await c.liga.tiempoGol({fixture_id:d.partido.fixture_id,id:p.id,minuto:x.minuto,segundo:x.segundo,periodo:x.periodo});delete reg[p.id];enviados.push(p);}
   catch(e){fallidos.push({...p,motivo:motivoRechazo(e),la_liga_no_permite:noPermite(e)});if(!noPermite(e))break;}}
  c.guardar(j);return {enviados,fallidos,pendientes:Object.keys(reg).length};}
 // Botón «Enviar goles corregidos a la liga (N)»: sin `confirmado` devuelve la lista para preguntar. Se permite aunque el
 // partido ya esté en YouTube: sólo corrige la planilla/página de la liga; el video no cambia.
 async enviarGolesPendientes(fixture,{confirmado=false}={}){const j=this.trabajo(fixture);
  await this.deducirGolesPendientes(j,{forzar:true,espera:8000});const lista=this.pendientesGoles(j);
  if(!lista.length)return {ok:true,nada:true,enviados:[],fallidos:[],pendientes:0,mensaje:'No hay goles corregidos pendientes: la liga ya tiene los mismos tiempos.'};
  if(!confirmado)return {ok:false,confirmar:true,lista};
  const r=await this.enviarPendientes(j);
  this.log(`Goles corregidos a la liga: entraron ${r.enviados.length} de ${lista.length}`+(r.fallidos.length?' · no entró: '+r.fallidos.map(f=>f.nombre+' ('+f.motivo+')').join('; '):'')+'.');
  return {ok:true,...r};}
 // Genera en segundo plano las animaciones de resumen (para verlas en la vista previa antes de compilar).
 // releer:true = primero se vuelve a leer el partido en la liga. Si ya había una generándose, se hace otra al terminar (la
 // que corre partió con los datos anteriores). j.animacion = lo que ve el usuario: trabajando, listo (con aviso) o error.
 prepararAnimaciones(fixture,{releer=false}={}){const j=this.trabajo(fixture);if(j.animando){j.animarOtra={releer:releer||!!j.animarOtra?.releer};return {estado:'trabajando'};}
  j.animacion={estado:'trabajando',desde:Date.now()};
  j.animando=(async()=>{let pedido={releer},aviso=null;try{while(pedido){j.animarOtra=null;if(pedido.releer){const m=await this.completos.releerPlanilla?.(j);aviso=m?'No se pudo leer la liga ('+m+'): se usaron los datos guardados.':null;}
     await this.animacionesResumen(j);pedido=j.animarOtra;}j.animacion={estado:'listo',fin:Date.now(),segundos:Math.round((Date.now()-j.animacion.desde)/100)/10,aviso};}
   catch(e){j.animarOtra=null;j.animacion={estado:'error',fin:Date.now(),mensaje:e.message};this.log('Animaciones de resumen: '+e.message);}finally{j.animando=null;}})();return {estado:'trabajando'};}
 // "En el segundo video_s de este video el reloj marca reloj_s" (null = volver al cálculo automático).
 // Con `item`: el ajuste (y el tiempo 1T/2T, `periodo`) es SÓLO de ese clip; los otros clips del mismo archivo no cambian
 // (al dividir, la parte nueva hereda el ajuste porque es una copia del clip). Si el archivo tenía el ajuste viejo por
 // archivo, se copia a sus otros clips (se siguen viendo igual) y se borra. Sin `item`: el ajuste viejo por archivo.
 ajustarReloj(fixture,{medio,item,video_s,reloj_s,periodo}){const j=this.trabajo(fixture),d=this.datos(j);
  if(item!=null){const it=d.linea.items.find(x=>x.id===item&&x.tipo==='clip');if(!it)throw Error('Ese clip ya no está en la línea: vuelve a intentarlo.');
   if(reloj_s!=null&&(!(+video_s>=0)||!(+reloj_s>=0)||+reloj_s>60*60))throw Error('Tiempo inválido.');if(periodo!=null&&![1,2].includes(+periodo))throw Error('Tiempo (1T/2T) inválido.');
   const viejo=d.linea.ajustesReloj?.[it.medio];if(viejo){for(const x of d.linea.items)if(x.tipo==='clip'&&x.medio===it.medio&&x!==it&&!ajusteValido(x.reloj))x.reloj={...viejo};delete d.linea.ajustesReloj[it.medio];}
   if(reloj_s==null)delete it.reloj;else it.reloj={video_s:Math.round(+video_s*10)/10,reloj_s:Math.round(+reloj_s)};
   if(periodo==null)delete it.periodoManual;else it.periodoManual=+periodo;
   if(d.unido?.fuente?.tipo==='linea'&&!d.youtube?.video){d.unido=null;d.pedidos={};}this.completos.guardar(j);return {ok:true,items:d.linea.items,ajustes:d.linea.ajustesReloj||{}};}
  if(!this.medios(j).some(m=>m.id===medio))throw Error('Video desconocido.');
  d.linea.ajustesReloj||={};if(reloj_s==null)delete d.linea.ajustesReloj[medio];else{if(!(+video_s>=0)||!(+reloj_s>=0)||+reloj_s>60*60)throw Error('Tiempo inválido.');d.linea.ajustesReloj[medio]={video_s:Math.round(+video_s*10)/10,reloj_s:Math.round(+reloj_s)};}
  if(d.unido?.fuente?.tipo==='linea'&&!d.youtube.video){d.unido=null;d.pedidos={};}
  this.completos.guardar(j);return {ok:true,ajustes:d.linea.ajustesReloj};}
 // Grabación de OBS (limpia o programa): ya trae el marcador de Kick. Se reconoce por el índice de OBS del partido,
 // por el nombre por defecto de OBS (2026-11-08 10-15-30.mp4) o porque el usuario la marcó (m.obs).
 navegador(){return navegadorInstalado();}
 esObs(j,m){if(m.obs!=null)return !!m.obs;const n=basename(m.ruta||'');if(/^\d{4}-\d{2}-\d{2}[ _]\d{2}-\d{2}-\d{2}/.test(n))return true;
  try{const idx=JSON.parse(fs.readFileSync(resolve(j.b.dir,'.cerritos/obs-grabacion.json'),'utf8'));return (idx.segmentos||[]).some(s=>s.archivo&&resolve(String(s.archivo)).toLowerCase()===resolve(m.ruta).toLowerCase());}catch{return false;}}
 async quemador(j,items,ajustes=null,lista=null){const medios=lista||this.medios(j);let codecFijo=null,formatoFijo=null;const c=this.completos,planilla=await c.planillaDe(j);if(!planilla)throw Error('El marcador necesita la planilla del partido (goles): carga el partido desde el fixture o desmarca «Marcador en la imagen».');
  const eventos=leerTimer(j.b.dir);
  // rango {inicio, fin}: lo que la línea usa de ese video (o grupo de reloj). Se quema SÓLO ese tramo y se devuelve
  // {ruta, desde}: el video quemado empieza en `desde` del original (linea-media descuenta ese desfase al cortar).
  return async(m,{periodo,correr,signal,rango=null})=>{if(this.esObs(j,m)){this.log('Marcador: '+m.nombre+' es una grabación de OBS (ya trae el marcador): no se le agrega otro.');return m.ruta;}
   const {a,cfg}=this.cfgMarcador(j,items,planilla,eventos,m,periodo,ajustes,medios);
   // Un solo codificador para todos los videos del partido (se unen por copia: mismo codec obligatorio).
   codecFijo??=await elegirCodificador({correr:args=>correr(args,{signal})});const fam=familiaCodec(codecFijo);
   // Formato de referencia = el del primer video del partido (fps y audio): los demás se ajustan al quemarlos.
   // El audio de referencia es el del primer video QUE TENGA audio: los videos sin audio (la cámara del iPhone antes
   // de la versión con micrófono) reciben una pista de silencio para que el partido se pueda unir por copia.
   if(!formatoFijo){const ids=[...new Set(items.filter(it=>it.tipo==='clip').map(it=>it.medio))],ms=ids.map(id=>medios.find(x=>x.id===id)).filter(Boolean);
    try{const d0=await this.sonda(ms[0].ruta),v=d0.streams.find(x=>x.codec_type==='video'),[n,q=1]=String(v?.r_frame_rate||'60').split('/').map(Number);formatoFijo={fps:Math.round(n/q)||60};
     for(const mm of ms){const au=(await this.sonda(mm.ruta).catch(()=>null))?.streams?.find(x=>x.codec_type==='audio');if(au){formatoFijo.ar=Number(au.sample_rate)||48000;formatoFijo.ac=Number(au.channels)||2;break;}}}
    catch{formatoFijo={fps:60};}}
   // Marcador = la misma página de OBS/Kick (marcador-html.mjs). «-kick» en el nombre: no reusa quemados del marcador viejo.
   const dir=resolve(j.b.dir,'.cerritos/marcador'),firma=firmaMarcador(a,cfg);fs.mkdirSync(dir,{recursive:true});
   const entero=!rango||!(rango.fin>rango.inicio)||(rango.inicio<=.001&&rango.fin>=m.duracion-.05),ini=entero?0:Math.max(0,Math.floor(rango.inicio*1000)/1000),fin=entero?m.duracion:Math.min(m.duracion,Math.ceil(rango.fin*1000)/1000);
   const salida=resolve(dir,m.id+'-'+firma+(entero?'':`-r${Math.round(ini*1000)}_${Math.round(fin*1000)}`)+'-kick.mp4');
   // Caché: cualquier quemado de este video con la misma configuración que CUBRA el rango pedido (el video entero o un
   // rango igual o más amplio). Si el clip se alargó fuera de lo quemado, no sirve y se quema de nuevo.
   const candidatos=[],pre=m.id+'-'+firma;for(const f of fs.readdirSync(dir)){if(!f.startsWith(pre))continue;const x=/^(?:-r(\d+)_(\d+))?-(kick|nativo)\.mp4$/.exec(f.slice(pre.length));if(!x)continue;
    const d=x[1]==null?0:+x[1]/1000,h=x[2]==null?Infinity:+x[2]/1000;if(d<=ini+.0011&&h>=fin-.0011)candidatos.push({ruta:resolve(dir,f),desde:d,largo:h-d,nativo:x[3]==='nativo'});}
   candidatos.sort((p,q)=>(p.nativo-q.nativo)||(p.largo-q.largo));
   // Caché: se reusa sólo si es de la misma familia de codec que el resto (si no, se vuelve a quemar ESTE video).
   // Y sólo si su audio calza con el del partido (un quemado sin audio o con otra frecuencia no se une por copia).
   for(const cand of candidatos){if(cand.nativo&&this.navegador())continue;if(!(fs.statSync(cand.ruta).size>0))continue;const ss=(await this.sonda(cand.ruta).catch(()=>null))?.streams||[],v=ss.find(s=>s.codec_type==='video'),au=ss.find(s=>s.codec_type==='audio');
    const audioOk=!formatoFijo.ar||(au&&au.codec_name==='aac'&&Number(au.sample_rate)===Number(formatoFijo.ar)&&Number(au.channels)===Number(formatoFijo.ac));
    if(v&&familiaCodec(v.codec_name)===fam&&audioOk)return {ruta:cand.ruta,desde:cand.desde};this.log('Marcador: '+m.nombre+(audioOk?' estaba quemado en '+(v?.codec_name||'?')+' y el partido va en '+fam:' estaba quemado '+(au?'con otro audio':'sin audio'))+': se vuelve a quemar.');fs.rmSync(cand.ruta,{force:true});}
   const parcial=salida.replace(/\.mp4$/,'.parcial.mp4'),nav=this.navegador();
   try{const r=await c.marcador(m.ruta,parcial,cfg,{correr:args=>correr(args,{signal}),sonda:sondear,conectar:nav?()=>abrirCDP(nav):null,datos:datosBarras(j.d.partido,planilla),log:this.log,codec:codecFijo,formato:formatoFijo,sondaCompleta:this.sonda,rango:entero?(rango?.cortes?.length?{inicio:0,fin:m.duracion,cortes:rango.cortes}:null):{inicio:ini,fin,cortes:rango.cortes||[]}});
    // El respaldo nativo (sin Chrome/Edge) quema el video entero: se guarda como tal (sin rango en el nombre).
    const nativo=r?.motor==='nativo',desde=nativo?0:Number(r?.desde)||0,hasta=Number(r?.hasta),porRango=!nativo&&Number.isFinite(hasta)&&(desde>0||hasta<m.duracion-.05);
    const final=resolve(dir,m.id+'-'+firma+(porRango?`-r${Math.round(desde*1000)}_${Math.round(hasta*1000)}`:'')+(nativo?'-nativo.mp4':'-kick.mp4'));if(nativo)this.avisoMarcador='El marcador de '+m.nombre+' salió con el respaldo nativo (no idéntico al de Kick): '+(r.aviso||'sin Chrome/Edge');fs.renameSync(parcial,final);return {ruta:final,desde};}
   catch(e){fs.rmSync(parcial,{force:true});throw Error('No se pudo quemar el marcador en '+m.nombre+': '+e.message);}};}
 // «Exportar highlight»: un clip por gol sacado del video YA COMPILADO del partido (`antes` s antes y `despues` s después
 // de cada gol), armado en la línea del highlight y compilado por el camino de siempre (Highlight.mp4, transiciones,
 // vertical 9:16, subir a YouTube). Sin `confirmado`, si ya hay un highlight armado devuelve {confirmar} para preguntar.
 // compilar:false = sólo armar (para retocar los clips en la pestaña Highlight antes de compilar).
 async exportarHighlight(fixture,{antes=10,despues=5,equipo=null,confirmado=false,compilar=true}={}){const j=this.trabajo(fixture),d=this.datos(j);
  if(equipo!=null&&!['local','visita'].includes(equipo))throw Error('Equipo inválido.');if(equipo&&this.completos.ocupado&&this.completos.actual!==j)throw Error('Espera a que termine el trabajo del otro partido.');
  if(j.compilacion?.estado==='trabajando'||j.compilacion?.estado==='en_cola')throw Error(j.compilacion.tipo==='highlight'?'El highlight ya se está compilando.':'Espera a que termine de compilar el video del partido.');
  const u=d.unido,cm=this.compilado(j);
  if(!u||u.fuente?.tipo!=='linea')throw Error('Primero compila el video del partido («Compilar video»): el highlight se corta de ese video.');
  if(!cm)throw Error('No encuentro el video compilado ('+basename(u.archivo||'')+'): vuelve a compilar el video.');
  if(u.firma&&u.firma!==firmaLinea(d.linea))throw Error('La línea de tiempo cambió después de compilar: vuelve a compilar el video y después exporta el highlight.');
  const prev=await this.marcadorPrevia(fixture);if(!prev.ok)throw Error(prev.mensaje);const clips=d.linea.items.filter(it=>it.tipo==='clip'),nombreLado=l=>l==='visita'?d.partido.equipo_visitante||'Visita':l==='local'?d.partido.equipo_local||'Local':'Ambos';
  // las jugadas marcadas con ⭐ entran igual que los goles
  const marcadas=(d.linea.marcasHighlight||[]).map(m=>{const c=clips.find(c=>c.medio===m.medio&&m.tv>=c.inicio&&m.tv<=c.fin);return {id:m.id,marca:true,lado:m.protagonista,nombre:m.nombre||'Jugada marcada ('+nombreLado(m.protagonista)+')',tv:m.tv,t:c?0:null,item:c?.id,motivo:'su video ya no está en la línea'};});
  const todas=[...prev.goles,...marcadas];if(!todas.length)throw Error('La planilla de este partido no tiene goles ni hay jugadas marcadas.');
  const jugadas=equipo?todas.filter(g=>g.lado===equipo||g.lado==='ambos'):todas;if(!jugadas.length)throw Error(nombreLado(equipo)+' no tiene goles ni jugadas marcadas en este partido.');
  const p=await this.piezas(j),r=highlightDeGoles({goles:jugadas,clips,marcas:u.marcas||[],medio:cm,antes,despues,transicion:n=>p.transiciones?.[n-1]?.duracion||1});
  this.transicionar(j,r,p);const avisos=r.omitidos.map(o=>`${o.nombre}: ${o.motivo}`);
  if(!r.clips)throw Error('Ningún gol se pudo ubicar en el video compilado. '+avisos.join('; '));
  const soloGoles=r.goles.filter(g=>!g.marca),resumen={clips:r.clips,goles:soloGoles.length,marcas:r.goles.length-soloGoles.length,omitidos:r.omitidos,avisos,total:r.total,antes:r.antes,despues:r.despues};
  // Por equipo: archivo propio «Highlight <Equipo>.mp4»; no toca el highlight armado en la pestaña Highlight.
  if(equipo){const nombre=nombreLado(equipo);return {ok:true,equipo,...resumen,compilacion:compilar?await this.compilar(fixture,'highlight',{equipo,nombre,items:r.items,salida:'Highlight '+nombreSeguro(nombre)+'.mp4'}):null};}
  if(d.lineaHighlight.items.some(it=>it.tipo==='clip')&&!confirmado)return {ok:false,confirmar:true,...resumen,mensaje:`Ya hay un highlight armado (${d.lineaHighlight.items.filter(it=>it.tipo==='clip').length} clips). ¿Reemplazarlo por ${r.clips} clip${r.clips===1?'':'s'} de los goles (${r.antes} s antes y ${r.despues} s después)?`};
  d.lineaHighlight.items=validarLinea(r.items,this.mediosHighlight(j));d.lineaHighlight.opciones={...d.lineaHighlight.opciones,antes:r.antes,despues:r.despues};delete d.lineaHighlight.alcance;
  d.lineaHighlight.goles={medio:cm.id,lista:soloGoles};d.lineaHighlight.revision=(d.lineaHighlight.revision||0)+1;d.lineaHighlight.exportado={creado:new Date().toISOString(),...resumen};
  this.completos.guardar(j);this.log(`Highlight desde el partido: ${r.clips} clip(s), ${r.goles.length} gol(es), ${r.total} s`+(avisos.length?' · sin '+avisos.join('; '):''));
  let compilacion=null;if(compilar)compilacion=await this.compilar(fixture,'highlight');
  return {ok:true,...resumen,compilacion};}
 // A una línea recién armada: transiciones elegidas en la pestaña Highlight y animaciones de inicio y cierre.
 transicionar(j,r,p){r.items=conPiezasHighlight(r.items,j.d.lineaHighlight?.opciones,p);r.total=Math.round(duracionTotal(r.items)*100)/100;return r;}
 // «Traer highlight» (fase A): arma la línea del highlight con un clip por GOL de la planilla y por MARCA manual,
 // cortado de los VIDEOS ORIGINALES de la línea del partido (NO hace falta compilar antes). `antes`/`despues` = segundos
 // antes y después de cada gol/marca. Cada clip lleva su `protagonista` (gol = lado que anotó; marca = el elegido). Sólo
 // ARMA la línea del highlight (orden cronológico, con transiciones); la compilación la hace el botón «Compilar
 // highlight». Sin `confirmado`, si ya hay un highlight armado devuelve {confirmar} para preguntar.
 async traerHighlight(fixture,{antes=8,despues=4,confirmado=false}={}){const j=this.trabajo(fixture),d=this.datos(j);
  if(j.compilacion?.estado==='trabajando'||j.compilacion?.estado==='en_cola')throw Error(j.compilacion.tipo==='highlight'?'El highlight ya se está compilando.':'Espera a que termine de compilar el video del partido.');
  const prev=await this.marcadorPrevia(fixture);if(!prev.ok)throw Error(prev.mensaje);
  const marcas=d.linea.marcasHighlight||[];
  if(!prev.goles.length&&!marcas.length)throw Error('La planilla no tiene goles y no hay marcas de highlight: no hay nada que traer.');
  const rot=g=>`Gol ${g.minuto??'?'}'${g.jugador?' '+g.jugador:''}${g.equipo?' ('+g.equipo+')':''}`;
  const goles=prev.goles.map(g=>({id:g.id,medio:g.medio,tv:g.tv,lado:g.lado,nombre:rot(g)}));
  const mk=marcas.map(m=>({id:m.id,medio:m.medio,tv:m.tv,protagonista:m.protagonista,nombre:m.nombre||('Jugada marcada ('+m.protagonista+')')}));
  const p=await this.piezas(j),r=traerDeOriginales({goles,marcas:mk,medios:this.medios(j),antes,despues,transicion:n=>p.transiciones?.[n-1]?.duracion||1});
  this.transicionar(j,r,p);const avisos=r.omitidos.map(o=>`${o.nombre||'Una jugada'}: ${o.motivo}`);
  if(!r.clips)throw Error('No se pudo traer ningún clip de los goles ni de las marcas. '+avisos.join('; '));
  const resumen={clips:r.clips,goles:prev.goles.length,marcas:marcas.length,omitidos:r.omitidos,avisos,total:r.total,antes:r.antes,despues:r.despues};
  if(d.lineaHighlight.items.some(it=>it.tipo==='clip')&&!confirmado)return {ok:false,confirmar:true,...resumen,mensaje:`Ya hay un highlight armado (${d.lineaHighlight.items.filter(it=>it.tipo==='clip').length} clips). ¿Reemplazarlo por ${r.clips} clip${r.clips===1?'':'s'} traído${r.clips===1?'':'s'} de los goles y marcas (${r.antes} s antes y ${r.despues} s después)?`};
  // valida contra los medios del highlight CON los videos originales que los items nuevos van a usar (sin mutar la línea)
  d.lineaHighlight.items=validarLinea(r.items,this.mediosHighlight(j,r.items));
  d.lineaHighlight.opciones={...d.lineaHighlight.opciones,antes:r.antes,despues:r.despues};
  delete d.lineaHighlight.alcance;delete d.lineaHighlight.goles;
  d.lineaHighlight.revision=(d.lineaHighlight.revision||0)+1;d.lineaHighlight.exportado={creado:new Date().toISOString(),origen:'traido',...resumen};
  this.completos.guardar(j);this.log(`Traer highlight: ${r.clips} clip(s) de ${prev.goles.length} gol(es) y ${marcas.length} marca(s), ${r.total} s`+(avisos.length?' · sin '+avisos.join('; '):''));
  return {ok:true,...resumen};}
 // «Traer lo elegido en Director»: los clips marcados en el Resumen del Director, enteros y en orden, cada uno con su protagonista
 // (en los goles, el equipo que lo anotó); después se cambia clip por clip.
 async traerDirector(fixture,{confirmado=false}={}){const j=this.trabajo(fixture),d=this.datos(j);
  if(j.compilacion?.estado==='trabajando'||j.compilacion?.estado==='en_cola')throw Error('Espera a que termine de compilar.');
  const medios=this.mediosHighlight(j),elegidos=medios.filter(m=>m.origen==='clip'&&m.incluir).sort((a,b)=>(a.orden??0)-(b.orden??0));if(!elegidos.length)throw Error('No hay jugadas elegidas en el Director para este partido.');
  const antes=d.lineaHighlight.items.filter(it=>it.tipo==='clip').length;if(antes&&!confirmado)return {ok:false,confirmar:true,mensaje:`Ya hay un highlight armado (${antes} clips). ¿Reemplazarlo por los ${elegidos.length} elegidos en el Director?`};
  const p=await this.piezas(j),items=elegidos.map(m=>({...crearClip(m),...(m.protagonista?{protagonista:m.protagonista}:{})})),r=this.transicionar(j,{items},p);
  d.lineaHighlight.items=validarLinea(r.items,medios);delete d.lineaHighlight.alcance;delete d.lineaHighlight.goles;d.lineaHighlight.revision=(d.lineaHighlight.revision||0)+1;this.completos.guardar(j);this.log('Highlight: '+elegidos.length+' clip(s) elegidos en el Director.');return {ok:true,clips:elegidos.length,total:r.total};}
 // «Armar highlight de <equipo>» (fase B): compila DIRECTO un video con sólo los clips de un equipo del highlight ya
 // armado (protagonista === equipo || 'ambos'). Toma d.lineaHighlight.items, los filtra con filtrarPorEquipo, y compila
 // ese subconjunto por el MISMO camino que «Compilar highlight» (compilar modo highlight) a un archivo propio
 // «Highlight <Equipo>.mp4». NO sobrescribe Highlight.mp4 ni cambia d.lineaHighlight (el subconjunto va por `extra`, no
 // se guarda). Si no queda ningún clip de ese equipo, error claro.
 async compilarHighlightEquipo(fixture,{equipo}={}){const j=this.trabajo(fixture),d=this.datos(j);
  if(equipo!=='local'&&equipo!=='visita')throw Error('Elige el equipo del highlight (local o visita).');
  if(j.compilacion?.estado==='trabajando'||j.compilacion?.estado==='en_cola')throw Error(j.compilacion.tipo==='highlight'?'El highlight ya se está compilando.':'Espera a que termine de compilar el video del partido.');
  if(this.completos.ocupado)throw Error('Espera a que termine el trabajo actual.');
  const nombre=equipo==='visita'?(d.partido.equipo_visitante||'Visita'):(d.partido.equipo_local||'Local');
  const p=await this.piezas(j),{items}=this.transicionar(j,{items:filtrarPorEquipo(d.lineaHighlight.items||[],equipo)},p);
  if(!items.some(it=>it.tipo==='clip'))throw Error('No hay clips de '+nombre+' en el highlight.');
  const salida='Highlight '+nombreSeguro(nombre)+'.mp4';
  this.log(`Armar highlight de ${nombre}: ${items.filter(it=>it.tipo==='clip').length} clip(s) -> ${salida}`);
  return this.compilar(fixture,'highlight',{equipo,items,salida,nombre});}
 // Highlight a YouTube (el partido usa la acción «subir» de siempre). Progreso con MB, velocidad y enlace final.
 subirHighlight(fixture,{privacidad}={}){const c=this.completos,j=this.trabajo(fixture),d=this.datos(j),h=j.b.lista().highlight;
  if(c.ocupado)throw Error('Espera a que termine el trabajo actual.');if(!h?.ruta||h.estado!=='listo'||!fs.existsSync(h.ruta))throw Error('Primero compila el highlight.');
  const s=c.oauth.estado();if(!s.configurado||!s.conectado)throw Error('Configura el cliente OAuth y conecta el canal de YouTube.');
  if(d.highlightYoutube.video&&d.highlightYoutube.archivo===h.ruta+':'+h.creado)return {video:d.highlightYoutube.video};
  if(d.highlightYoutube.archivo!==h.ruta+':'+h.creado)d.highlightYoutube={archivo:h.ruta+':'+h.creado};
  c.ocupado=true;j.control=new AbortController();const total=fs.statSync(h.ruta).size,muestras=[];j.progresoHighlight={activo:true,estado:'subiendo',bytes:0,total,...velocidadSubida([],total)};
  (async()=>{const anterior=c.subidor.progreso;try{const planilla=await c.planillaDe(j);c.subidor.progreso=p=>{muestras.push({bytes:p.bytes,t:Date.now()});if(muestras.length>400)muestras.shift();j.progresoHighlight={activo:true,estado:'subiendo',bytes:p.bytes,total:p.total,...velocidadSubida(muestras,p.total)};};
    const v=await c.subidor.subir(h.ruta,metadatosYoutube(d.partido,planilla,{privacidad:privacidad||d.config.privacidad,highlight:true}),d.highlightYoutube,{guardar:()=>c.guardar(j),signal:j.control.signal});
    j.progresoHighlight={activo:false,estado:'listo',bytes:total,total,porcentaje:100,video:v};
   }catch(e){j.progresoHighlight={...j.progresoHighlight,activo:false,estado:j.control?.signal.aborted?'cancelado':'error',mensaje:e.message};this.log('Subir highlight: '+e.message);}
   finally{c.subidor.progreso=anterior;c.ocupado=false;j.control=null;c.guardar(j);}})();
  return j.progresoHighlight;}
}
// Rutas /partido-completo/linea/* (las órdenes POST exigen la cabecera X-Cerritos, igual que el resto del Director).
export async function atenderLinea(q,r,{editor,servirVideo,abrirCarpeta}){
 const u=new URL(q.url,'http://127.0.0.1');if(!u.pathname.startsWith('/partido-completo/linea/'))return false;const ruta=u.pathname.slice('/partido-completo/linea/'.length),f=u.searchParams.get('fixture');
 const json=(d,c=200)=>{r.writeHead(c,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});r.end(JSON.stringify(d));};
 try{
  if(q.method==='GET'){
   if(ruta==='estado')return json(await editor.estado(f)),true;
   if(ruta==='proxys')return json(editor.proxys(f)),true;
   if(ruta==='mesa')return json({medios:editor.mesaEstado(f?editor.trabajo(f):null),activa:editor.mesa.estado(),guardadas:editor.mesa.guardadas()}),true;
   if(ruta==='mesa/guardadas')return json({guardadas:editor.mesa.guardadas(),activa:editor.mesa.estado()}),true;
   if(ruta==='mesa/miniatura'){const p=await editor.miniaturaMesa(u.searchParams.get('id'));if(!p){r.writeHead(404);r.end();return true;}r.writeHead(200,{'Content-Type':'image/jpeg','Cache-Control':'max-age=86400'});r.end(fs.readFileSync(p));return true;}
   if(ruta==='marcador')return json(await editor.marcadorPrevia(f)),true;
   // La página del marcador de OBS/Kick, servida desde la app (mismo origen que el editor: el iframe se maneja
   // desde la vista previa). Contenido = ligacerritos.cl/gol-obs.html (copia local si no hay conexión).
   if(ruta==='gol-obs.html'){const h=await paginaMarcador();r.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});r.end(h);return true;}
   if(ruta==='video')return servirVideo(q,r,editor.archivoVideo(f,u.searchParams.get('medio'),u.searchParams.get('proxy')==='1')),true;
   if(ruta==='pieza'){const p=editor.pieza(f,u.searchParams.get('clave'));if(!p){r.writeHead(404);r.end();return true;}servirVideo(q,r,p);return true;}
   if(ruta==='logo'){const f=fs.existsSync(LOGO_LIGA)?LOGO_LIGA:LOGO;if(!f){r.writeHead(404);r.end();return true;}r.writeHead(200,{'Content-Type':'image/png','Cache-Control':'max-age=3600'});r.end(fs.readFileSync(f));return true;}
   if(ruta==='onda'){const p=await editor.onda(f,u.searchParams.get('medio'));if(!p){r.writeHead(204);r.end();return true;}r.writeHead(200,{'Content-Type':'image/png','Cache-Control':'max-age=86400'});r.end(fs.readFileSync(p));return true;}
   if(ruta==='miniatura'){const p=await editor.miniatura(f,u.searchParams.get('medio'),Number(u.searchParams.get('t')));r.writeHead(200,{'Content-Type':'image/jpeg','Cache-Control':'max-age=86400'});r.end(fs.readFileSync(p));return true;}
   json({error:'Ruta desconocida.'},404);return true;}
  if(q.method!=='POST'||q.headers['x-cerritos']!=='1')return json({error:'Orden local no autorizada.'},403),true;
  const bloque=ruta==='bloque',limite=bloque?4*1024**2+1024:2*1024**2;let n=0;const partes=[];for await(const b of q){n+=b.length;if(n>limite)throw Error('Solicitud demasiado grande.');partes.push(b);}const cuerpo=Buffer.concat(partes);
  if(bloque)return json(await editor.bloque(f,u.searchParams.get('nombre'),Number(u.searchParams.get('offset')),Number(u.searchParams.get('total')),cuerpo)),true;
  const d=cuerpo.length?JSON.parse(cuerpo.toString()):{},fx=d.fixture_id??f;
  if(ruta==='agregar')json(await editor.agregarRutas(fx,d.rutas));
  else if(ruta==='quitar-medio')json(editor.quitarMedio(fx,d.id));
  else if(ruta==='mesa/agregar')json(await editor.agregarDesdeMesa(fx,d.ids));
  else if(ruta==='mesa/quitar')json(editor.quitarDeMesa(d));
  // Mesas guardadas: sin nombre = «Guardar» (Ctrl+S) de la mesa activa.
  else if(ruta==='mesa/guardar')json(d.nombre==null?editor.mesa.guardarActiva():editor.mesa.guardarComo(d.nombre,{sobrescribir:!!d.sobrescribir}));
  else if(ruta==='mesa/cargar')json(editor.mesa.cargarMesa(d.clave,{modo:d.modo||'reemplazar',descartar:!!d.descartar}));
  else if(ruta==='mesa/nueva')json(editor.mesa.nuevaMesa({descartar:!!d.descartar}));
  else if(ruta==='mesa/renombrar')json(editor.mesa.renombrarMesa(d.clave,d.nombre));
  else if(ruta==='mesa/borrar-guardada')json(editor.mesa.borrarMesa(d.clave));
  else if(ruta==='guardar')json(editor.guardar(fx,d));
  else if(ruta==='marcas')json(editor.guardarMarcas(fx,d));
  else if(ruta==='compilar')json(await editor.compilar(fx,d.tipo));
  else if(ruta==='compilar-equipo')json(await editor.compilarHighlightEquipo(fx,d));
  else if(ruta==='cancelar')json(editor.cancelar(fx));
  else if(ruta==='proxy')json(editor.pedirProxy(fx,d.id));
  else if(ruta==='ajuste-reloj')json(editor.ajustarReloj(fx,d));
  else if(ruta==='gol-tiempo')json(await editor.corregirGol(fx,d));
  else if(ruta==='goles-pendientes')json(await editor.enviarGolesPendientes(fx,d));
  else if(ruta==='animaciones')json(editor.prepararAnimaciones(fx,{releer:!!d.releer}));
  else if(ruta==='tarjeta-tiempo')json(await editor.moverTarjeta(fx,d));
  else if(ruta==='mesa/importar')json(await editor.importarAMesa(d.rutas));
  else if(ruta==='exportar-highlight')json(await editor.exportarHighlight(fx,d));
  else if(ruta==='traer-highlight')json(await editor.traerHighlight(fx,d));
  else if(ruta==='traer-director')json(await editor.traerDirector(fx,d));
  else if(ruta==='subir-highlight')json(editor.subirHighlight(fx,d));
  else if(ruta==='carpeta'){abrirCarpeta(editor.trabajo(fx).b.dir);json({ok:true});}
  else json({error:'Ruta desconocida.'},404);
 }catch(e){if(!r.headersSent)json({error:e.message},400);else r.end();}
 return true;
}

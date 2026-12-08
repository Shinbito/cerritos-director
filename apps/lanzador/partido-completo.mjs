import fs from 'node:fs';
import {resolve,basename} from 'node:path';
import {Transferencias,recibirDeReceptor,guardarJSON} from './transferencias.mjs';
import {nombreSeguro} from './biblioteca.mjs';
import {editarPartido,carpetaAnimaciones,buscarAnimacion} from './partido-edicion.mjs';
import {abrirCarpeta} from './var.mjs';
import {metadatosYoutube,SubidaYoutube} from './youtube.mjs';
import {sondearCompleto} from './partido-media.mjs';
import {prepararParte,tramosConservados} from './partes-media.mjs';
import {nombreParte,validarPartes} from './partes-modelo.mjs';
import {exportarTrabajo,partidoDe,datosCompilado} from './compilados.mjs';
import {medirCalidad} from './calidad.mjs';
import {fuentePartido,prepararSegmentoObs,configMarcador,leerTimer,firmaMarcador,datosBarras,FUENTES_PARTIDO} from './fuente-partido.mjs';
import {quemarMarcadorHtml} from './marcador-html.mjs';
import {ejecutar,sondear} from './media.mjs';
import {velocidadSubida} from './linea-modelo.mjs';
import {abrirCDP,navegadorInstalado} from './diseno.mjs';
import {deducirPendientes,aplicarPendientes,aplicarTarjetas} from './goles-pendientes.mjs';
// Recomprimir con el marcador puede acortar el video en un cuadro: el recorte guardado no debe quedar fuera.
const ajustarEdicion=(e,dur)=>!Number.isFinite(dur)||!(e.fin>dur)?e:{...e,fin:dur,quitar:(e.quitar||[]).map(q=>({...q,fin:Math.min(q.fin,dur)})).filter(q=>q.fin>q.inicio)};
export class PartidosCompletos {
 constructor({produccion,liga,oauth,partido,seleccionado,puertos,dir=resolve('apps/lanzador/.local'),log=()=>{},unir=editarPartido,recibir=recibirDeReceptor,subidor,sonda=sondearCompleto,preparar=prepararParte,fuente=fuentePartido,marcador=quemarMarcadorHtml,correr=ejecutar,prepararObs=prepararSegmentoObs}={}){
  Object.assign(this,{produccion,liga,oauth,partido,seleccionado,puertos,dir,log,unir,recibir,sonda,preparar,elegirFuente:fuente,marcador,correr,prepararObs});this.trabajos=new Map();this.ocupado=false;this.timer=null;
  this.subidor=subidor||new SubidaYoutube({oauth});this.registro=resolve(dir,'partidos-completos.json');
  if(fs.existsSync(this.registro))try{const lista=JSON.parse(fs.readFileSync(this.registro,'utf8'));if(!Array.isArray(lista))throw Error('Formato inválido.');for(const p of lista)try{this.abrir(p,false);}catch(e){this.log('No se pudo recuperar un partido completo: '+e.message);}}catch(e){this.registroOmitido=true;this.log('Registro de partidos dañado; se conserva el archivo para recuperarlo. '+e.message);}
 }
 abrir(p=this.elegido||this.seleccionado?.()||this.partido(),registrar=true){
  if(!p?.fixture_id)throw Error('Elige un partido.');const id=String(p.fixture_id);if(this.trabajos.has(id))return this.trabajos.get(id);
  const b=this.produccion.biblioteca(p);p={...b.lista().partido,...(String(this.liga.actual?.fixture_id)===String(p.fixture_id)?this.liga.actual:{}),...p};p.fecha||=new Date().toLocaleDateString('sv-SE');b.finalizar(p);const ruta=resolve(b.dir,'.cerritos/completo.json');
  const d=fs.existsSync(ruta)?JSON.parse(fs.readFileSync(ruta,'utf8')):{partido:p,config:{automatico:false,highlight:false,analizar:false,privacidad:'unlisted',playlist:'',camara:'',fuente:'auto'},pedidos:{},estado:'Esperando videos',youtube:{},highlightYoutube:{}};
  // Al reabrir la app nada está corriendo: un estado «en curso» guardado es de un cierre a medias (si no, quedaba
  // «Compilando la línea de tiempo» para siempre). Los pedidos pendientes se retoman solos en tick().
  if(/^(Compilando|Uniendo|Quemando|Recibiendo|Subiendo)/.test(d.estado||''))d.estado=/^Compilando/.test(d.estado)?'Compilación interrumpida (se cerró la app): vuelve a compilar':d.config?.automatico||Object.values(d.pedidos||{}).some(Boolean)?'En espera':'Interrumpido al cerrar la app: vuelve a pedirlo';
  const j={b,ruta,d,t:new Transferencias(b.dir,p.fixture_id,{partido:d.partido})};this.trabajos.set(id,j);
  if(registrar&&!this.registroOmitido)guardarJSON(this.registro,[...this.trabajos.values()].map(j=>j.d.partido));return j;
 }
 // Solo se escribe si algo cambió. paso() llama aquí cada 2 s con la lectura del cronómetro, casi siempre sin novedades:
 // escribir siempre (con fsync, en el hilo principal) dejaba al Director sin responder 100-330 ms cada 2 s durante
 // todo el partido en un disco mecánico (3,4 s de cada 82 s, medido con un perfil de CPU).
 guardar(j){const texto=JSON.stringify(j.d);if(j.guardado===texto&&fs.existsSync(j.ruta))return;guardarJSON(j.ruta,j.d);j.guardado=texto;}
 // De dónde sale el video del partido: OBS limpio / OBS programa / iPhone + marcador (fuente-partido.mjs).
 fuenteDe(j){return this.elegirFuente(j.b.dir,j.d.partido.fixture_id,{preferir:j.d.config.fuente||'auto'});}
 resumenFuente(j){try{const f=this.fuenteDe(j);return {tipo:f.tipo,modo:f.modo||null,texto:f.esperando||f.faltan||f.texto,aviso:f.aviso||null,esperando:!!f.esperando,falta:!!f.faltan,partes:f.segmentos?.map(s=>s.nombre)||null};}catch(e){return {tipo:null,texto:'No se pudo revisar la grabación de OBS: '+e.message};}}
 // Toda planilla que llega de la liga entra por aquí: los goles corregidos en el proyecto que la liga todavía no tiene
 // (goles-pendientes.mjs) conservan su tiempo; releer la planilla no deshace las correcciones. deducir: en un proyecto
 // anterior al registro, los pendientes se deducen una vez comparando proyecto y liga (no en vivo: ahí manda la liga).
 ponerPlanilla(j,planilla,{deducir=true}={}){const d=j.d;
  if(planilla?.goles){const viejo=deducir&&!d.golesDeducidos&&!!d.planilla;d.golesPendientes=deducirPendientes(d.planilla?.goles,planilla.goles,d.golesPendientes||{},{deducir:viejo});if(deducir||!d.planilla)d.golesDeducidos=true;
   if(viejo&&Object.keys(d.golesPendientes).length)this.log('Goles corregidos en este proyecto que la liga no tiene: '+Object.keys(d.golesPendientes).join(', ')+' (se conservan; quedan pendientes de enviar).');
   planilla=aplicarPendientes(planilla,d.golesPendientes);}
  planilla=aplicarTarjetas(planilla,d.tarjetasTiempo);
  d.planilla=planilla;return planilla;}
 // Vuelve a leer el partido en la liga (goles, tarjetas, figura, resultado). Devuelve null o el motivo si no se pudo.
 async releerPlanilla(j){const d=j.d,id=d.partido.fixture_id,liga=this.liga;if(!liga?.consultarPartido)return 'la liga no está disponible';
  if(liga.mock)return String(liga.actual?.fixture_id)===String(id)?(this.ponerPlanilla(j,(await liga.consultarPartido(id)).planilla),null):'el Director está en modo simulación';
  let t;try{const r=await Promise.race([liga.consultarPartido(id),new Promise((_,no)=>{t=setTimeout(()=>no(Error('la liga no respondió en 12 s')),12000);})]);
   const antes=d.planilla;for(const [k,v] of Object.entries(r.partido||{}))if(v!=null&&!['estado','periodo'].includes(k))d.partido[k]=v;
   this.ponerPlanilla(j,{...r.planilla,marcador_manual:r.planilla.marcador_manual??antes?.marcador_manual??null});this.guardar(j);return null;}
  catch(e){return e.message;}finally{clearTimeout(t);}}
 async planillaDe(j){const d=j.d;if(!d.planilla&&String(this.liga.actual?.fixture_id)===String(d.partido.fixture_id))this.ponerPlanilla(j,await this.liga.plantel(d.partido.fixture_id));return d.planilla||null;}
 // Marcador quemado en una parte cruda del iPhone (se guarda en .cerritos/marcador y se reusa si no cambió nada).
 async conMarcador(j,a,cfg){const dir=resolve(j.b.dir,'.cerritos/marcador'),clave=a.id.slice(0,16);fs.mkdirSync(dir,{recursive:true});const salida=resolve(dir,clave+'-'+firmaMarcador(a,cfg)+'-kick.mp4');
  if(fs.existsSync(salida)&&fs.statSync(salida).size>0)return {archivo:salida,reusado:true,estimado:cfg.estimado};
  for(const f of fs.readdirSync(dir))if(f.startsWith(clave+'-'))fs.rmSync(resolve(dir,f),{force:true});
  const parcial=salida.replace(/\.mp4$/,'.parcial.mp4'),nav=navegadorInstalado(),signal=j.control?.signal;
  try{const r=await this.marcador(j.t.ruta(a),parcial,cfg,{correr:args=>this.correr(args,{signal}),sonda:sondear,conectar:nav?()=>abrirCDP(nav):null,datos:datosBarras(j.d.partido,j.d.planilla),log:this.log});const final=r?.motor==='nativo'?salida.replace(/-kick\.mp4$/,'-nativo.mp4'):salida;fs.renameSync(parcial,final);return {archivo:final,...r,estimado:cfg.estimado};}
  catch(e){fs.rmSync(parcial,{force:true});throw Error('No se pudo quemar el marcador en '+(a.nombre||a.id)+': '+e.message);}}
 // Trabajo que se pierde si se cierra la app AHORA (lo usa el aviso al cerrar de la app de escritorio). Se mira lo que
 // corre en memoria, no el texto guardado: un «Compilando…» que quedó en disco tras un cierre forzado no es trabajo vivo.
 trabajoActivo(j){const c=j.compilacion,h=j.progresoHighlight;
  if(c?.estado==='trabajando')return (/^highlight/.test(c.tipo)?'compilando el highlight':'compilando el partido')+(Number.isFinite(c.porcentaje)?' ('+Math.round(c.porcentaje)+' %)':'');
  if(c?.estado==='en_cola')return 'compilación en cola (se retoma sola al volver a abrir)';if(h?.activo)return 'subiendo el highlight a YouTube';
  if(this.actual===j)return String(j.d.estado||'trabajando').toLowerCase();return null;}
 seguro(j){return {fixture_id:j.d.partido.fixture_id,partido:j.d.partido,config:j.d.config,estado:j.d.estado,trabajoActivo:this.trabajoActivo(j),error:j.d.error||null,archivos:j.t.lista().map(({info,...a})=>a),fuente:this.resumenFuente(j),unido:j.d.unido?{nombre:basename(j.d.unido.archivo),creado:j.d.unido.creado,metodo:j.d.unido.metodo,fuente:j.d.unido.fuente||null,duracion:j.d.unido.duracion,calidad:j.d.unido.calidad,recortes:j.d.unido.recortes,marcas:j.d.unido.marcas||[],avisos:j.d.unido.avisos||[]}:null,youtube:j.d.youtube.video||null,highlightYoutube:j.d.highlightYoutube.video||null,analisis:j.d.analisis||null,progreso:j.progreso||null};}
 async elegir({fixture_id,fecha}){const {partido:p,planilla}=await this.liga.consultarPartido(fixture_id);if(fecha&&!/^\d{4}-\d{2}-\d{2}$/.test(fecha))throw Error('Fecha inválida.');p.fecha=p.fecha||fecha||new Date().toLocaleDateString('sv-SE');const j=this.abrir(p);if(this.ocupado&&this.actual===j)throw Error('Espera a que termine el trabajo.');j.d.partido={...j.d.partido,...p};this.ponerPlanilla(j,planilla);j.t.partido=j.d.partido;j.b.finalizar(j.d.partido);this.elegido=j.d.partido;this.guardar(j);return this.seguro(j);}
 editable(j){if(this.actual===j)throw Error('Espera a que termine el trabajo actual.');if(j.d.youtube.video)throw Error('El partido ya está publicado; conserva esta versión.');}
 invalidar(j){j.d.unido=null;j.d.pedidos={};j.d.config.automatico=false;j.d.revision=(j.d.revision||0)+1;this.guardar(j);}
 async importar(d){const j=this.abrir();this.editable(j);nombreParte(j.d.partido,d);if(j.t.lista().some(a=>a.camara===d.camara&&a.periodo===d.periodo&&a.segmento===d.segmento&&a.nombre_original!==d.nombre))throw Error('Ya hay otra parte en ese tiempo y orden.');this.invalidar(j);return j.t.importar(d);}
 async confirmar(id,j=this.abrir()){const ack=await j.t.confirmar(id),a=j.t.buscar(id);if(!a.info){const info=await this.sonda(j.t.ruta(a)),duracion=Number(info.streams.find(s=>s.codec_type==='video')?.duration||info.format?.duration),edicion=tramosConservados(duracion);a.info=info;a.calidad=medirCalidad(info);a.duracion=duracion;a.edicion=edicion;j.t.guardar();}return ack;}
 async editarParte(d){const j=this.abrir();this.editable(j);const a=j.t.buscar(d.id);if(!a.completo)throw Error('Espera a que termine la copia.');if(!a.duracion)await this.confirmar(a.id,j);a.edicion=tramosConservados(a.duracion,d);j.t.guardar();this.invalidar(j);return this.seguro(j);}
 ordenar(d){const j=this.abrir();this.editable(j);const a=j.t.buscar(d.id);if(![1,2].includes(d.periodo)||!Number.isInteger(d.segmento)||d.segmento<1)throw Error('Tiempo u orden inválido.');if(j.t.lista().some(b=>b.id!==a.id&&b.camara===a.camara&&b.periodo===d.periodo&&b.segmento===d.segmento))throw Error('Ese orden está ocupado. Usa un número libre para intercambiar.');const nuevo={...a,periodo:d.periodo,segmento:d.segmento};nombreParte(j.d.partido,nuevo);Object.assign(a,nuevo);if(a.completo)j.t.nombrar(a);for(const p of [1,2]){const partes=j.t.datos.archivos.filter(b=>b.camara===a.camara&&b.periodo===p).sort((a,b)=>a.segmento-b.segmento);for(const b of partes)b.ultimo_del_periodo=b===partes.at(-1);}j.t.guardar();this.invalidar(j);return this.seguro(j);}
 plan(){const j=this.abrir(),fuente=this.fuenteDe(j);if(fuente.tipo==='obs'&&fuente.segmentos)return this.planObs(j,fuente);const archivos=j.t.lista().filter(a=>a.completo&&a.camara===(j.d.config.camara||j.t.lista().find(a=>a.completo)?.camara));const orden=validarPartes(archivos),items=[];const animaciones=j.d.config.animaciones||carpetaAnimaciones();for(const [i,a] of orden.entries()){for(const t of (a.edicion||{tramos:[{inicio:0,fin:a.duracion}]}).tramos)items.push({tipo:'video',id:a.id,nombre:a.nombre,inicio:t.inicio,fin:t.fin});if(a.periodo!==orden[i+1]?.periodo&&(j.d.config.resumenSegundos??5)>0)items.push({tipo:'resumen',nombre:a.periodo===1?'Resumen 1T oficial':'Resumen final oficial',segundos:j.d.config.resumenSegundos??5});}if(buscarAnimacion(animaciones,'inicio'))items.unshift({tipo:'animacion',nombre:'Animación de inicio',segundos:'según archivo'});if(buscarAnimacion(animaciones,'final'))items.push({tipo:'animacion',nombre:'Animación final',segundos:'según archivo'});return {fixture_id:j.d.partido.fixture_id,items,animaciones,revision:j.d.revision||0,fuente:this.resumenFuente(j)};}
 planObs(j,fuente){const items=[],animaciones=j.d.config.animaciones||carpetaAnimaciones(),seg=fuente.segmentos,resumen=j.d.config.resumenSegundos??5;
  for(const [i,s] of seg.entries()){items.push({tipo:'obs',nombre:s.nombre,modo:s.modo,quitados:s.modo==='programa'?s.quitar.length:0});if(s.periodo!==seg[i+1]?.periodo&&resumen>0)items.push({tipo:'resumen',nombre:s.periodo===1?'Resumen 1T oficial':'Resumen final oficial',segundos:resumen});}
  if(buscarAnimacion(animaciones,'inicio'))items.unshift({tipo:'animacion',nombre:'Animación de inicio',segundos:'según archivo'});if(buscarAnimacion(animaciones,'final'))items.push({tipo:'animacion',nombre:'Animación final',segundos:'según archivo'});
  return {fixture_id:j.d.partido.fixture_id,items,animaciones,revision:j.d.revision||0,fuente:this.resumenFuente(j)};}
 // Sin partido elegido igual se listan los trabajos (el aviso al cerrar los necesita aunque no haya partido en pantalla).
 estado(){let actual=null,error=null;try{actual=this.seguro(this.abrir());}catch(e){error=e.message;}return {actual,error,trabajos:[...this.trabajos.values()].map(j=>this.seguro(j)),oauth:this.oauth.estado()};}
 configurar(d){const j=this.abrir(),c=j.d.config;
  const montaje=['animaciones','resumenSegundos','camara','fuente'].some(k=>k in d&&String(d[k])!==String(c[k]??(k==='resumenSegundos'?5:k==='fuente'?'auto':'')));if(montaje){this.editable(j);this.invalidar(j);}
  if('privacidad'in d&&!['private','unlisted','public'].includes(d.privacidad))throw Error('Privacidad inválida.');
  if(d.playlist&&!/^[\w-]{1,150}$/.test(d.playlist))throw Error('Playlist inválida.');
  if(d.camara&& !/^[\w .()-]{1,161}$/.test(d.camara))throw Error('Cámara inválida.');
  if('fuente'in d&&!FUENTES_PARTIDO.includes(d.fuente))throw Error('Fuente inválida.');
  for(const k of ['automatico','highlight','analizar'])if(k in d)c[k]=!!d[k];for(const k of ['privacidad','playlist','camara','fuente'])if(k in d)c[k]=d[k];
  if(d.analizar===false)j.d.analisisIntentado=false;
  if('animaciones'in d){if(typeof d.animaciones!=='string'||d.animaciones.length>1000)throw Error('Carpeta inválida.');c.animaciones=d.animaciones;}
  for(const k of ['resumenSegundos','cierreSegundos'])if(k in d){const n=Number(d[k]);if(!Number.isFinite(n)||n<0||n>30)throw Error('Duración inválida.');c[k]=n;}
  c.highlight=false;
  j.d.error=null;j.d.reintentos=0;this.guardar(j);return this.seguro(j);
 }
 pedir(accion){if(!['recibir','unir','subir','previsualizar'].includes(accion))throw Error('Acción inválida.');const j=this.abrir();if(this.ocupado&&this.actual===j)throw Error('Espera a que termine el trabajo actual.');if(accion!=='recibir'&&!(accion==='subir'&&j.d.unido?.fuente?.tipo==='linea')&&j.d.partido.estado!=='finalizado'&&j.d.partido.estado_partido!=='finalizado')throw Error('Espera a que termine el partido.');if(accion==='unir'||accion==='previsualizar'){if(this.ocupado)throw Error('Espera a que termine el trabajo actual.');this.editable(j);j.d.unido=null;if(accion==='previsualizar'){j.d.config.automatico=false;j.d.pedidos={};}}j.d.pedidos[accion]=true;j.d.error=null;j.d.reintentos=0;j.d.proximo=0;j.d.estado='En espera';this.guardar(j);this.tick().catch(e=>this.log(e.message));return this.seguro(j);}
 // «Subir los partidos de la fecha» (08-12-2026): pone en cola la subida de TODOS los partidos completos ya compilados
 // de la misma edición y fecha que el partido elegido; suben uno tras otro (tick). Sólo partidos, no highlights.
 // Devuelve {fecha, encolados:[nombres], omitidos:[{partido, motivo}]}.
 pedirFecha(){
  const clave=j=>datosCompilado(partidoDe(j))?.carpetas.join(' / ')||null,fecha=clave(this.abrir());
  if(!fecha)throw Error('El partido elegido no tiene edición y fecha de la liga.');
  const sesion=this.oauth.estado();if(sesion.conectado===false||sesion.configurado===false)throw Error('Configura el cliente OAuth y conecta el canal de YouTube.');
  const encolados=[],omitidos=[];
  for(const j of this.trabajos.values()){if(clave(j)!==fecha)continue;const d=j.d,p=partidoDe(j),nombre=(p.equipo_local||'Local')+' vs '+(p.equipo_visitante||'Visita');
   const motivo=d.youtube?.video?'ya está en YouTube':(d.pedidos?.subir&&!d.error)||this.actual===j?'ya está en la cola':!d.unido?.archivo||!fs.existsSync(d.unido.archivo)?'falta compilarlo'
    :d.partido.estado!=='finalizado'&&d.partido.estado_partido!=='finalizado'&&d.unido.fuente?.tipo!=='linea'?'el partido no ha terminado'
    :!d.planilla&&String(this.liga.actual?.fixture_id)!==String(d.partido.fixture_id)?'falta cargar su planilla (elígelo una vez)':null;
   if(motivo){omitidos.push({partido:nombre,motivo});continue;}
   d.pedidos.subir=true;d.error=null;d.reintentos=0;d.proximo=0;d.estado='En espera';this.guardar(j);encolados.push(nombre);}
  if(!encolados.length)throw Error('No hay partidos por subir en '+fecha+(omitidos.length?': '+omitidos.map(o=>o.partido+' ('+o.motivo+')').join('; '):'')+'.');
  this.tick().catch(e=>this.log(e.message));return {fecha,encolados,omitidos};}
 carpeta(){abrirCarpeta(this.abrir().b.dir);return {ok:true};}
 cierreSegundos(id){return this.trabajos.get(String(id))?.d.config.cierreSegundos??Number(process.env.CERRITOS_CIERRE_SEG??5);}
 paso(t){
  if(t?.fixture_id){const existente=this.trabajos.get(String(t.fixture_id));if(existente||t.estado==='finalizado'){const j=existente||this.abrir(t);j.d.partido={...j.d.partido,...t};j.t.partido=j.d.partido;if(String(this.liga.actual?.fixture_id)===String(t.fixture_id))this.ponerPlanilla(j,{fixture_id:t.fixture_id,equipos:structuredClone(this.liga.equipos),goles:structuredClone(this.liga.goles),tarjetas:structuredClone(this.liga.tarjetas),marcador_manual:this.liga.extras?.[String(t.fixture_id)]?.marcador_manual||null},{deducir:false});this.guardar(j);}}
  if(this.actual&&this.alAire(this.actual))this.actual.control?.abort(Error('Esperando: hay otro partido al aire.'));
 }
 alAire(j){const p=this.partido();return p&&String(p.fixture_id)!==String(j.d.partido.fixture_id)&&['corriendo','pausado','var','entretiempo'].includes(p.estado);}
 async antes(j){if(this.alAire(j))throw Error('Esperando: hay otro partido al aire.');j.control?.signal.throwIfAborted();
  // Ceder entre bloques de 4 MiB a los clips que se necesitan al aire.
  while(this.clipsPrioritarios?.()){await new Promise(r=>setTimeout(r,50));j.control?.signal.throwIfAborted();}
 }
 async tick(){if(this.ocupado)return;this.ocupado=true;
  try{for(const j of this.trabajos.values()){
   const d=j.d,c=d.config,pedidos=d.pedidos;if(!c.automatico&&!Object.values(pedidos).some(Boolean)||d.reintentos>=6||d.proximo>Date.now())continue;
   if(this.alAire(j)){d.estado='Esperando: hay otro partido al aire';this.guardar(j);continue;}
   this.actual=j;j.control=new AbortController();
   try{
    if(c.automatico||pedidos.recibir){d.estado='Recibiendo videos';this.guardar(j);const puertos=this.puertos();if(!puertos.length&&pedidos.recibir)throw Error('No hay receptores de iPhone conectados.');for(const puerto of puertos)await this.recibir(puerto,j.t,{esperar:()=>this.antes(j)});pedidos.recibir=false;}
    for(const a of j.t.lista().filter(a=>a.completo))if(!a.info)await this.confirmar(a.id,j);
    // Video armado en la línea de tiempo del editor: se sube aunque el fixture no esté marcado finalizado (jornadas pasadas).
    if(d.partido.estado!=='finalizado'&&d.partido.estado_partido!=='finalizado'&&!(d.unido?.fuente?.tipo==='linea'&&pedidos.subir)){d.estado='Esperando fin del partido';continue;}
    const archivos=j.t.lista().filter(a=>a.completo),camara=c.camara||archivos[0]?.camara;
    const tiempos=[1,2].map(periodo=>archivos.filter(a=>a.camara===camara&&a.periodo===periodo).sort((a,b)=>a.segmento-b.segmento));
    const completos=tiempos.every(a=>a.length&&a.at(-1).ultimo_del_periodo&&a.every((a,i)=>a.segmento===i+1));
    if(d.unido&&pedidos.unir)pedidos.unir=false;
    if(!d.unido&&(c.automatico||pedidos.unir||pedidos.subir||pedidos.previsualizar)){
     const fuente=this.fuenteDe(j);
     if(fuente.esperando){d.estado=fuente.esperando;continue;}
     if(fuente.faltan)throw Error(fuente.faltan+' Elige «iPhone + marcador» o «Automática».');
     if(fuente.tipo==='obs'){
      // OBS ya trae el marcador: se une la grabación tal cual (limpia) o sin las repeticiones (programa), sin recomprimir.
      await this.antes(j);d.estado='Uniendo partido (grabación de OBS)';this.guardar(j);
      const salida=resolve(j.b.dir,nombreSeguro(basename(j.b.dir)+' - Partido completo')+'.mp4'),preparadas=[];
      try{for(const s of fuente.segmentos){await this.antes(j);preparadas.push(await this.prepararObs(s,resolve(j.b.dir,'.cerritos'),{correr:this.correr,sonda:this.sonda,signal:j.control.signal}));}
       d.unido=await this.unir(preparadas.map(a=>a.archivo),salida,{signal:j.control.signal,biblioteca:j.b,periodos:fuente.segmentos.map(s=>s.periodo),animaciones:c.animaciones||carpetaAnimaciones(),resumenSegundos:c.resumenSegundos??5});
       d.unido.creado=new Date().toISOString();d.unido.recortes=preparadas.map(({archivo,temporal,...r})=>r);d.unido.fuente={tipo:'obs',modo:fuente.modo,texto:fuente.texto};d.unido.avisos=[...(d.unido.avisos||[]),...(fuente.aviso?[fuente.aviso]:[])];
      }finally{for(const a of preparadas)if(a.temporal)fs.rmSync(a.archivo,{force:true});}
      pedidos.unir=false;pedidos.previsualizar=false;
     }else{
     if(!completos){d.estado='Esperando 1T y 2T completos de la misma cámara';continue;}
     // Dos copias del mismo segmento necesitan elección antes de unir.
     if(tiempos.some(ts=>new Set(ts.map(a=>a.segmento)).size!==ts.length))throw Error('Hay segmentos repetidos; revisa la cámara de origen.');
     // Sin grabación de OBS: el marcador es obligatorio y se quema en cada parte cruda antes de recortarla.
     if(!await this.planillaDe(j))throw Error('Carga la planilla de este partido antes de unir: el marcador del video necesita los goles.');
     await this.antes(j);d.estado='Uniendo partido';this.guardar(j);
     const salida=resolve(j.b.dir,nombreSeguro(basename(j.b.dir)+' - Partido completo')+'.mp4'),eventos=leerTimer(j.b.dir),marcadores=[];
     const preparadas=[];try{for(const a of tiempos.flat()){await this.antes(j);const cfg=configMarcador(a,{partido:d.partido,planilla:d.planilla,eventos,previas:tiempos[a.periodo-1].filter(b=>b.segmento<a.segmento)});d.estado=`Quemando marcador · ${a.periodo}T parte ${a.segmento}`;this.guardar(j);const m=await this.conMarcador(j,a,cfg);marcadores.push(m);d.estado='Uniendo partido';this.guardar(j);const temporal=resolve(j.b.dir,'.cerritos',a.id+'-editado.mp4');const edicion=a.edicion?.fin!=null?ajustarEdicion(a.edicion,Number((await this.sonda(m.archivo)).format?.duration)):a.edicion||{};const r=await this.preparar(m.archivo,temporal,edicion,{signal:j.control.signal});preparadas.push({...r,temporal,parte:a.nombre,marcador:m.codec||(m.reusado?'reusado':null)});}
      d.unido=await this.unir(preparadas.map(a=>a.archivo),salida,{signal:j.control.signal,biblioteca:j.b,periodos:tiempos.flat().map(a=>a.periodo),animaciones:c.animaciones||carpetaAnimaciones(),resumenSegundos:c.resumenSegundos??5});d.unido.calidad={...d.unido.calidad,originales:tiempos.flat().map(a=>a.calidad)};d.unido.creado=new Date().toISOString();d.unido.recortes=preparadas.map(({archivo,temporal,...r})=>r);d.unido.fuente={tipo:'iphone',modo:'marcador',texto:fuente.texto};d.unido.avisos=[...(d.unido.avisos||[]),...(fuente.aviso?[fuente.aviso]:[]),...(marcadores.some(m=>m.estimado)?['Reloj del marcador estimado (sin registro del timer de la liga): revísalo en la vista previa.']:[])];
     }finally{for(const a of preparadas)if(a.metodo!=='original')fs.rmSync(a.archivo,{force:true});}pedidos.unir=false;pedidos.previsualizar=false;
     }
     // También en la carpeta común de la fecha (compilados.mjs); un fallo ahí solo avisa, no frena la subida.
     if(d.unido){const ex=await exportarTrabajo({raiz:j.b.raiz,partido:partidoDe(j),archivo:d.unido.archivo,tipo:'partido',log:this.log});
      if(ex.exportado)d.unido.exportado=ex.exportado.relativa;if(ex.aviso)d.unido.avisos=[...(d.unido.avisos||[]),ex.aviso];}
    }
    if(d.unido&&(c.automatico||pedidos.subir)){
     await this.antes(j);d.estado='Subiendo a YouTube';this.guardar(j);
     const sesion=this.oauth.estado();if(sesion.conectado===false||sesion.configurado===false)throw Error('Configura el cliente OAuth y conecta el canal de YouTube.');
     let planilla=d.planilla||(String(this.liga.actual?.fixture_id)===String(d.partido.fixture_id)?await this.liga.plantel(d.partido.fixture_id):null);
     if(!planilla)throw Error('Carga la planilla de este partido antes de subir.');if(planilla!==d.planilla)planilla=this.ponerPlanilla(j,planilla);
     const subir=async(archivo,estado,highlight)=>{const anterior=this.subidor.progreso,muestras=[];this.subidor.progreso=p=>{muestras.push({bytes:p.bytes,t:Date.now()});if(muestras.length>400)muestras.shift();j.progreso={...p,...velocidadSubida(muestras,p.total),estado:'subiendo'};};try{return await this.subidor.subir(archivo,metadatosYoutube(highlight?d.partido:partidoDe(j),planilla,{privacidad:c.privacidad,highlight,estructura:!highlight}),estado,{guardar:()=>this.guardar(j),signal:j.control.signal,antesBloque:()=>this.antes(j),playlist:c.playlist||null});}finally{this.subidor.progreso=anterior;}};
     await subir(d.unido.archivo,d.youtube,false);
     if(!d.youtubeRegistrado){await this.liga.registrarYoutube(d.partido,d.youtube.video,metadatosYoutube(partidoDe(j),planilla,{estructura:true}).snippet.title);d.youtubeRegistrado=true;this.guardar(j);}
     if(c.analizar&&!d.analisis){if(d.youtube.video.privacidad==='private')throw Error('El video es privado; el bot necesita un enlace público o no listado.');if(d.analisisIntentado)throw Error('Envío al bot sin confirmación: revisa la cola antes de reintentar. Si no aparece, desmarca y vuelve a marcar Enviar al bot.');d.analisisIntentado=true;this.guardar(j);d.analisis=await this.liga.encolarAnalisis(d.partido,d.youtube.video.url);this.guardar(j);}
     pedidos.subir=false;d.estado='Listo';j.progreso={...(j.progreso||{}),estado:'listo',porcentaje:100,video:d.youtube.video};c.automatico=false;fs.rmSync(resolve(j.b.dir,'.cerritos/marcador'),{recursive:true,force:true});
    }else if(d.unido)d.estado='Partido unido, listo para subir';
   }catch(e){if(this.alAire(j)||j.control.signal.aborted){d.estado='Esperando: hay otro partido al aire';}else{d.error=e.message;d.estado='Requiere atención';d.reintentos=(d.reintentos||0)+1;d.proximo=Date.now()+Math.min(60000,2000*2**d.reintentos);if(!c.automatico)d.pedidos={};this.log('Partido completo: '+e.message);}}
   finally{this.guardar(j);this.actual=null;j.control=null;}
  }}finally{this.ocupado=false;}
 }
 iniciar(){this.timer=setInterval(()=>this.tick().catch(e=>this.log(e.message)),5000);this.timer.unref();}
 cerrar(){clearInterval(this.timer);this.actual?.control?.abort();}
}

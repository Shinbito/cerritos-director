// Fuente del video del partido completo (pestaña YouTube):
//  1. Grabación LIMPIA de OBS (Source Record, escena Partido con marcador): se une tal cual, sin recomprimir.
//  2. Grabación del PROGRAMA de OBS (sin el plugin): se quitan las repeticiones/VAR con listaConcat(), sin recomprimir.
//  3. Sin grabación de OBS: videos crudos del iPhone + marcador quemado con ffmpeg (quemarMarcador). El marcador es
//     obligatorio en YouTube: si no se puede quemar, el partido no se une.
// obs-grabacion.mjs escribe el índice <carpeta del partido>/.cerritos/obs-grabacion.json; marcador-nativo.mjs el timer.
import fs from 'node:fs';import {resolve,basename} from 'node:path';import {createHash} from 'node:crypto';
import {segmentosPartido,listaConcat} from './obs-grabacion.mjs';
import {relojEn,videoDeReloj} from './marcador-nativo.mjs';
import {marcadorGoles,sumaGol,autorGol} from './goles.mjs';
export const FUENTES_PARTIDO=['auto','obs','iphone'];
const TEXTO={limpia:'Grabación LIMPIA de OBS (Source Record, con marcador): se une sin recomprimir.',programa:'Grabación del PROGRAMA de OBS (con marcador): se quitan repeticiones y VAR sin recomprimir.',mixta:'Grabación de OBS (con marcador), parte limpia y parte del programa: se une sin recomprimir.',iphone:'Videos del iPhone con marcador quemado por ffmpeg (se recomprime el partido).'};
function indiceObs(dir){try{return JSON.parse(fs.readFileSync(resolve(dir,'.cerritos/obs-grabacion.json'),'utf8')).segmentos||[];}catch{return [];}}
// preferir: 'auto' (OBS si tiene 1T y 2T; si no, iPhone), 'obs' (exige OBS), 'iphone' (siempre iPhone + marcador)
export function fuentePartido(dir,fixture,{preferir='auto',existe=fs.existsSync,segmentos=segmentosPartido}={}){
 const iphone=aviso=>({tipo:'iphone',modo:'marcador',texto:TEXTO.iphone,aviso:aviso||null,segmentos:null});
 if(preferir==='iphone')return iphone('Elegiste los videos del iPhone.');
 const todos=indiceObs(dir).filter(s=>String(s.fixture)===String(fixture));
 if(!todos.length){if(preferir==='obs')return {tipo:'obs',faltan:'No hay grabación de OBS de este partido.',texto:'OBS',segmentos:null};return iphone('Sin grabación de OBS de este partido.');}
 // OBS sigue grabando (cierre de 5 s del 2T, o Cerritos se cerró sin detenerla): esperar antes de caer al iPhone.
 const abiertos=todos.filter(s=>!s.fin);
 if(abiertos.length)return {tipo:'obs',esperando:`Esperando que OBS cierre la grabación del ${abiertos[0].periodo===2?'2T':'1T'} (si OBS ya no graba, elige «iPhone + marcador»).`,texto:'OBS',segmentos:null};
 const s=segmentos(dir,fixture),faltan=[1,2].filter(p=>!s[p].length||s[p].some(x=>!existe(x.archivo)));
 if(faltan.length){const msg=`La grabación de OBS no tiene ${faltan.map(p=>p+'T').join(' ni ')} completo en disco.`;return preferir==='obs'?{tipo:'obs',faltan:msg,texto:'OBS',segmentos:null}:iphone(msg+' Se usan los iPhone con marcador.');}
 const lista=[...s[1],...s[2]],modos=new Set(lista.map(x=>x.modo)),modo=modos.size>1?'mixta':[...modos][0];
 const quitados=lista.reduce((n,x)=>n+(x.modo==='programa'?x.quitar?.length||0:0),0);
 return {tipo:'obs',modo,texto:TEXTO[modo]+(quitados?` ${quitados} tramo(s) de repetición/VAR fuera.`:''),aviso:modo==='limpia'?null:'Sin Source Record: los tramos del juego tapados por repeticiones o VAR se pierden.',segmentos:lista.map(x=>({archivo:x.archivo,periodo:x.periodo,modo:x.modo,quitar:x.quitar||[],nombre:basename(x.archivo)}))};
}
// Segmento de OBS listo para unir. Limpio o sin tramos: el archivo tal cual. Programa: concat con inpoint/outpoint (copia).
export async function prepararSegmentoObs(seg,dirTrabajo,{correr,sonda,signal}={}){
 if(seg.modo!=='programa'||!seg.quitar?.length)return {archivo:seg.archivo,metodo:'original',parte:seg.nombre,temporal:false};
 const info=await sonda(seg.archivo),duracion=Number(info.streams?.find(s=>s.codec_type==='video')?.duration||info.format?.duration);
 if(!Number.isFinite(duracion)||duracion<=0)throw Error('No se pudo medir la grabación de OBS '+seg.nombre+'.');
 fs.mkdirSync(dirTrabajo,{recursive:true});const id=createHash('sha1').update(seg.archivo).digest('hex').slice(0,10),lista=resolve(dirTrabajo,'obs-'+id+'.txt'),salida=resolve(dirTrabajo,'obs-'+id+'-sin-repeticiones.mp4');
 fs.writeFileSync(lista,listaConcat([{...seg,duracion}]));
 try{await correr(['-f','concat','-safe','0','-i',lista,'-map','0:v:0','-map','0:a?','-c','copy','-movflags','+faststart',salida],{signal});}finally{fs.rmSync(lista,{force:true});}
 return {archivo:salida,metodo:'programa sin repeticiones (copia)',parte:seg.nombre,temporal:true,quitados:seg.quitar.length};
}

// ---------- Marcador para un video crudo del iPhone ----------
export const LARGO_1T=Number(process.env.CERRITOS_LARGO_1T)||23*60;
export function leerTimer(dir){try{const l=JSON.parse(fs.readFileSync(resolve(dir,'.cerritos/timer.json'),'utf8'));return Array.isArray(l)?l:[];}catch{return [];}}
const instante=e=>{const c=Date.parse(e.ultimo_cambio);return Number.isFinite(c)?c:e.t;};
// Reloj de la liga en un instante (ms unix) según los cambios guardados por RegistroTimer.
export function relojTimer(eventos,periodo,ms){
 const ev=eventos.filter(e=>(e.periodo||1)===periodo&&instante(e)<=ms).sort((a,b)=>instante(a)-instante(b)),e=ev.at(-1);if(!e)return null;
 const base=Number(e.segundos_base)||0;return e.estado==='corriendo'?{reloj:base+Math.max(0,(ms-instante(e))/1000),corre:true,estado:e.estado}:{reloj:base,corre:false,estado:e.estado};
}
// a: parte del iPhone {periodo,segmento,duracion,inicio_unix_ms?,edicion?}; previas: partes anteriores del mismo tiempo.
// Devuelve la config de quemarMarcador (saque/base/pausas/fin en segundos del video, reloj del tiempo desde 00:00).
export function relojParte(a,{eventos=[],previas=[],largo1t=LARGO_1T}={}){
 const periodo=a.periodo===2?2:1,dur=Number(a.duracion)||0,I=a.inicio_unix_ms;const dominio=b=>periodo===2&&b>=largo1t-60?largo1t:0;
 if(Number.isFinite(I)&&eventos.some(e=>(e.periodo||1)===periodo)){
  const en=s=>I+s*1000,inicio=relojTimer(eventos,periodo,I);let saque=null,base=0;
  const dentro=eventos.filter(e=>(e.periodo||1)===periodo||['entretiempo','finalizado'].includes(e.estado)).filter(e=>instante(e)>I&&instante(e)<=en(dur)).sort((a,b)=>instante(a)-instante(b));
  if(inicio?.corre){saque=0;base=inicio.reloj;}else{const c=dentro.find(e=>e.estado==='corriendo'&&(e.periodo||1)===periodo);if(c){saque=(instante(c)-I)/1000;base=Number(c.segundos_base)||0;}}
  if(saque!==null){const off=dominio(base),pausas=[];let abierta=null,fin=null,textoFin=null;
   for(const e of dentro.filter(e=>(instante(e)-I)/1000>saque)){const t=(instante(e)-I)/1000;
    if(['pausado','var'].includes(e.estado)&&!abierta)abierta={desde:t,tipo:e.estado==='var'?'var':'pausa'};
    else if(e.estado==='corriendo'&&abierta){pausas.push({...abierta,hasta:t});abierta=null;}
    else if(['entretiempo','finalizado'].includes(e.estado)){if(abierta)pausas.push({...abierta,hasta:t});abierta=null;fin=t;textoFin=e.estado==='entretiempo'?'ENTRETIEMPO':'FINAL';break;}}
   if(abierta)pausas.push({...abierta,hasta:dur+1});
   return {periodo,saque,base:Math.max(0,base-off),pausas,...(fin!=null?{fin,textoFin}:{}),estimado:false};}
 }
 // Sin registro del timer (partido grabado sin Cerritos): el saque es el inicio del recorte y cada pausa del iPhone
 // cerró un archivo, así que el reloj sigue donde terminó la parte anterior del mismo tiempo.
 const conservado=p=>p.edicion?.tramos?p.edicion.tramos.reduce((s,t)=>s+t.fin-t.inicio,0):Number(p.duracion)||0;
 return {periodo,saque:a.edicion?.inicio||0,base:previas.reduce((s,p)=>s+conservado(p),0),pausas:[],estimado:true};
}
// Goles de la planilla (equipo/lado = equipo del autor; un autogol suma al rival: goles.mjs) repartidos en la parte:
// los anteriores van al marcador inicial; los de la parte, en su segundo del video.
export function golesParte(goles,cfg,{duracion,largo1t=LARGO_1T}={}){
 const previos={local:0,visita:0},enParte=[],fin=relojEn(duracion,cfg);
 for(const g of goles||[]){const lado=sumaGol(g),mitad=g.periodo||(g.minuto>=23?2:1);
  if(mitad<cfg.periodo){previos[lado]++;continue;}if(mitad>cfg.periodo||g.minuto==null)continue;
  const s=(g.minuto||0)*60+(g.segundo||0)-(mitad===2?largo1t:0);
  if(s<(cfg.base||0))previos[lado]++;else if(s<=fin+1)enParte.push({g,lado,s,t:videoDeReloj(s,cfg)});}
 return {previos,goles:enParte.map(x=>({lado:x.lado,t:x.t})),planilla:enParte.map(x=>({...x.g,lado:x.lado,equipo:x.lado,en_contra:false,autogol:false,periodo:x.g.periodo||cfg.periodo}))};
}
// Tarjetas de la planilla, una por una. Sin hora conocida (0:00 y sin mover en el editor) minuto = null: no sale barra en el video.
export function tarjetasPartido(p,planilla){const cuenta=new Map();
 return (planilla?.tarjetas||[]).map(t=>{let lado=['local','visita'].includes(t.lado)?t.lado:['local','visita'].includes(t.equipo)?t.equipo:null,jug=null;
  for(const l of lado?[lado]:['local','visita']){const x=(planilla.equipos?.[l]?.jugadores||[]).find(x=>String(x.id)===String(t.jugador_id));if(x){jug=x;lado=l;break;}}
  const tipo=t.tipo==='roja'?'roja':'amarilla',k=lado+'|'+t.jugador_id,n=tipo==='amarilla'?(cuenta.get(k)||0)+1:0;if(n)cuenta.set(k,n);const hay=t.minuto!=null&&(t.movida||(+t.minuto||0)*60+(+t.segundo||0)>0);
  return {id:t.id,tipo,lado:lado||'local',equipo:lado==='visita'?p.equipo_visitante:p.equipo_local,jugador:jug?.nombre||'Jugador',minuto:hay?+t.minuto:null,segundo:hay?+t.segundo||0:null,periodo:[1,2].includes(+t.periodo)?+t.periodo:(+t.minuto||0)>=LARGO_1T/60?2:1,...(n?{numero_amarilla:n}:{})};});}
// datos para la página oficial de las barras de gol (gol-obs.html cargarDatos)
// Resultado: el corregido a mano o el del partido, pero nunca menos que los goles anotados (el guardado al cargar el partido
// puede ser un 0-0 viejo).
export function datosBarras(p,planilla){const cuenta=marcadorGoles(planilla?.goles||[]),manual=planilla?.marcador_manual,eq=planilla?.equipos||{},nombre=l=>l==='visita'?p.equipo_visitante:p.equipo_local,jugador=(id,l)=>(eq[l]?.jugadores||[]).find(j=>String(j.id)===String(id))?.nombre||null;
 return {ok:true,fixture_id:p.fixture_id,local:p.equipo_local,visitante:p.equipo_visitante,goles_local:manual?.local??Math.max(p.goles_local||0,cuenta.local),goles_visitante:manual?.visita??Math.max(p.goles_visitante||0,cuenta.visita),etapa:p.etapa||'',fase:p.fase||'',largo_1t:LARGO_1T,tarjetas:[],tarjetas_eventos:tarjetasPartido(p,planilla),jugadas:[],
  goles:(planilla?.goles||[]).map(g=>{const l=sumaGol(g),autor=autorGol(g);return {id:g.id,equipo:nombre(l),equipo_jugador:nombre(autor),jugador:jugador(g.jugador_id,autor),asistencia:jugador(g.asistencia_id,autor),autogol:!!g.en_contra,minuto:g.minuto||0,segundo:g.segundo||0,periodo:g.periodo||1};})};}
// ajuste (opcional, del editor): {video_s, reloj_s} = "en el segundo video_s de este video el reloj marca reloj_s".
// Sirve cuando el video viene cortado y el reloj calculado queda corrido: manda sobre el timer y lo estimado.
// continuar (opcional, del editor): {saque, base} = sin cronómetro de la liga, el reloj sigue donde terminó el video
// anterior del mismo tiempo (saque = inicio de lo usado de este video). huecos: tramos del video que la línea no usa
// (cortados): el reloj no corre en ellos (sólo en reloj estimado o ajustado a mano).
export function configMarcador(a,{partido,planilla,eventos,previas,largo1t=LARGO_1T,ajuste=null,continuar=null,huecos=[]}){
 let reloj=relojParte(a,{eventos,previas,largo1t});
 // Ajuste manual = ANCLA: el reloj vale reloj_s en video_s y corre igual hacia adelante Y HACIA ATRÁS (9:40 en el
 // ancla -> 9:39 un segundo antes...) hasta 0:00; no se detiene en el ancla. Las pausas del cronómetro y lo cortado
 // por la línea (huecos) no cuentan en ninguna dirección.
 if(ajuste&&Number.isFinite(+ajuste.video_s)&&Number.isFinite(+ajuste.reloj_s)){const v=Math.max(0,+ajuste.video_s),r=Math.max(0,+ajuste.reloj_s);
  const pausas=[...(reloj.pausas||[]),...huecos.filter(h=>h.hasta>h.desde).map(h=>({desde:h.desde,hasta:h.hasta,tipo:'corte'}))],cero={saque:0,base:0,pausas},activo=relojEn(v,cero);
  let saque=0,base=r-activo;if(base<0){saque=videoDeReloj(activo-r,cero);base=0;}
  reloj={periodo:reloj.periodo,saque,base,pausas,...(reloj.fin!=null&&reloj.fin>v?{fin:reloj.fin,textoFin:reloj.textoFin}:{}),estimado:false,manual:true};}
 else if(reloj.estimado&&continuar&&Number.isFinite(+continuar.base))reloj={...reloj,saque:Math.max(0,+continuar.saque||0),base:Math.max(0,+continuar.base)};
 if(reloj.estimado&&huecos.length)reloj={...reloj,pausas:[...(reloj.pausas||[]),...huecos.filter(h=>h.hasta>reloj.saque).map(h=>({desde:Math.max(h.desde,reloj.saque),hasta:h.hasta,tipo:'corte'}))]};
 const g=golesParte(planilla?.goles,reloj,{duracion:Number(a.duracion)||0,largo1t});
 const tj=golesParte(tarjetasPartido(partido,planilla).filter(t=>t.minuto!=null).map(t=>({...t,equipo:t.lado})),reloj,{duracion:Number(a.duracion)||0,largo1t}).planilla;
 return {local:partido.equipo_local||'Local',visita:partido.equipo_visitante||'Visita',...reloj,goles:g.goles,previos:g.previos,...(g.planilla.length?{golesPlanilla:g.planilla}:{}),...(tj.length?{tarjetasPlanilla:tj}:{})};
}
// 'color709-1' (16-11): versión del quemado. Antes un origen HDR del iPhone (10 bits HLG/BT.2020) salía con los colores
// cambiados (cancha azul, etiqueta de matriz «gbr»); al cambiar la versión no se reutilizan esos videos guardados.
export const firmaMarcador=(a,cfg)=>createHash('sha1').update(JSON.stringify([a.id,a.sha256,cfg,'color709-1'])).digest('hex').slice(0,10);

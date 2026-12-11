import {tiempoPlanilla} from './tiempo-planilla.mjs';
// Contrato: tareas/API_LIGA_VPS.md. PRUEBA comparte la base REAL: mock por defecto.
// TODO(VPS): primera prueba autorizada con admin; aun no existe rol planillero.
// TODO(VPS): validar escrituras autorizadas en los fixtures PRUEBA APP 855/856/857.
import {sumaGol} from './goles.mjs';import {claveAnon} from './oauth.mjs';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import {guardarJSON} from './transferencias.mjs';
// Produccion por defecto (VPS 02-11-2026: misma API y misma base que prueba). CERRITOS_LIGA_URL=https://liga-web.srv1727399.hstgr.cloud/api/app/ para el sitio de prueba.
// Ojo: prueba y produccion escriben en la MISMA base; lo que aisla las pruebas son los partidos PRUEBA APP (855-857).
const BASE=process.env.CERRITOS_LIGA_URL||'https://ligacerritos.cl/api/app/';
// La cola de analisis (/api/partidos) solo existe en el sitio de prueba del VPS.
const BASE_COLA='https://liga-web.srv1727399.hstgr.cloud/api/app/';

export class Liga {
 #sesion=null;#renovando=null;#version=0;
 constructor({mock=process.env.CERRITOS_LIGA_MOCK!=='0',fetchFn=fetch,ahora=Date.now,archivoLocal=null,archivoSesion=null}={}) {
  this.mock=mock;this.archivoSesion=archivoSesion;this.fetch=fetchFn;this.ahora=ahora;this.fixtureElegido=null;
  this.actual={fixture_id:'demo-cerritos',es_prueba:true,equipo_local:'Cuervos',equipo_visitante:'3 Leches',estado:'sin_iniciar',periodo:1,ultimo_cambio:'0'};
  this.equipos={local:{nombre:'Cuervos',jugadores:[{id:'l1',numero:1,nombre:'Arquero local'},{id:'l10',numero:10,nombre:'Diego Soto'},{id:'l7',numero:7,nombre:'Matías Rojas'}]},
   visita:{nombre:'3 Leches',jugadores:[{id:'v1',numero:1,nombre:'Arquero visita'},{id:'v9',numero:9,nombre:'Pablo Díaz'},{id:'v5',numero:5,nombre:'Luis Vera'}]}};
  this.goles=[];this.tarjetas=[];this.elegido=null;this.cambio=0;this.podio=[];this.archivoLocal=archivoLocal;this.extras=archivoLocal&&fs.existsSync(archivoLocal)?JSON.parse(fs.readFileSync(archivoLocal,'utf8')):{};
 }
 estadoSesion(){return {simulado:this.mock,conectado:!!this.#sesion,usuario:this.#sesion?.email||null,baseRealCompartida:!this.mock};}
 usarModo(simulado){if(typeof simulado!=='boolean')throw Error('Modo inválido.');this.logout({olvidar:false});this.mock=simulado;this.fixtureElegido=null;if(simulado){const d=new Liga({mock:true});this.actual=d.actual;this.equipos=d.equipos;this.relojBase=0;this.relojDesde=null;this.goles=[];this.tarjetas=[];this.elegido=null;}return this.estadoSesion();}
 async aceptarSesion(tokens){
  if(!tokens.access_token||!tokens.refresh_token)throw Error('La sesión de Google está incompleta.');
  this.mock=false;const version=++this.#version;this.#guardarSesion({...tokens,usuario:{email:tokens.user?.email||''}});
  try{const d=await this.#http('yo');const u=d.usuario||d;if(version!==this.#version)throw Error('La sesión se cerró.');if(!u.admin||u.puede_planillar===false)throw Error('Google inició sesión, pero la cuenta no es administradora.');this.#sesion.email=u.email||tokens.user?.email||'';return this.estadoSesion();}
  catch(e){this.logout();throw e;}
 }
 // Aviso a la liga: la transmision del partido empezo (en_vivo:true) o termino (false). Solo con sesion admin real.
 async transmisionEstado({partido_id,en_vivo,url_youtube}){if(this.mock)return {simulado:true};return this.#http('transmision/estado','POST',{partido_id,en_vivo:!!en_vivo,...(url_youtube?{url_youtube}:{})});}
 async partidos({pruebas=false}={}){this.#acceso();if(this.mock)return [{id:this.actual.fixture_id,equipo_local:this.actual.equipo_local,equipo_visitante:this.actual.equipo_visitante,es_prueba:true}];// Todos los partidos (tambien los ya jugados) via la ruta de la etapa 7; si el servidor no la tiene, la jornada actual.
 try{const d=await this.#http('analisis/partidos'+(pruebas?'?pruebas=1':''));if(Array.isArray(d?.partidos))return d.partidos;}catch(e){if(e.status!==404&&e.status!==403)throw e;}
 return this.#http('partidos-hoy'+(pruebas?'?pruebas=1':''));}
 async consultarPartido(id){
  this.#acceso();if(!this.mock&&(!Number.isInteger(Number(id))||Number(id)<=0))throw Error('Fixture inválido.');
  let copia=this;if(!this.mock){copia=new Liga({mock:true});copia.#normalizar(await this.#http('partido?fixture_id='+encodeURIComponent(id)));}else this.#fixture(id);
  return structuredClone({partido:copia.actual,planilla:{fixture_id:copia.actual.fixture_id,equipos:copia.equipos,goles:copia.goles,tarjetas:copia.tarjetas,podio:copia.podio}});
 }
 async elegirPartido(id){this.#acceso();if(this.mock){if(id!==null)this.#fixture(id);}else if(id!==null&&(!Number.isInteger(Number(id))||Number(id)<=0))throw Error('Fixture inválido.');const anterior=this.fixtureElegido;this.fixtureElegido=id===null?null:(this.mock?id:Number(id));try{return await this.partidoActual();}catch(e){this.fixtureElegido=anterior;throw e;}}
 async resetPrueba(fixture_id){this.#escritura();this.#fixture(fixture_id);if(!this.mock){if(!this.actual.es_prueba)throw Error('Solo se puede restablecer un partido PRUEBA APP.');await this.#http('prueba/reset','POST',{fixture_id,borrar:false});}this.goles=[];this.tarjetas=[];this.elegido=null;this.podio=[];this.actual.estado='sin_iniciar';this.relojBase=0;this.relojDesde=null;delete this.actual.segundos_base;delete this.extras[String(fixture_id)];if(this.archivoLocal)guardarJSON(this.archivoLocal,this.extras);return {ok:true};}
 async registrarYoutube(p,video,titulo){this.#escritura();if(this.mock)return {ok:true,simulado:true};return this.#http('partido/youtube','POST',{fixture_id:p.fixture_id,youtube_id:video.id,titulo});}
 async login(email,clave){
  if(!email?.trim()||!clave)throw Error('Escribe correo y clave.');
  const version=++this.#version;
  if(!this.mock){const s=await this.#http('login','POST',{email:email.trim(),password:clave},false);if(version!==this.#version)throw Error('El inicio de sesión se canceló.');
   if(!s.usuario?.admin||!s.usuario?.puede_planillar)throw Error('La cuenta no tiene permiso de administrador para planillar.');this.#guardarSesion(s);
  }else this.#sesion={email:email.trim()};
  return this.estadoSesion();
 }
 // Cerrar sesión borra también la sesión guardada en disco; cambiar de modo (usarModo) no la borra.
 logout({olvidar=true}={}){this.#version++;this.#sesion=null;if(olvidar&&this.archivoSesion)fs.rmSync(this.archivoSesion,{force:true});return this.estadoSesion();}
 // Sesión guardada (08-12-2026): al abrir el Director se retoma la sesión de la liga sin volver a entrar con Google.
 // En disco queda SOLO la renovación y el correo (archivoSesion, permisos privados), nunca la clave ni el token de acceso.
 // Si la liga rechaza la renovación (vencida o revocada) se borra; si no hay internet se conserva para otro intento.
 async restaurarSesion(){
  if(!this.archivoSesion||this.#sesion)return this.estadoSesion();
  let g;try{g=JSON.parse(fs.readFileSync(this.archivoSesion,'utf8'));}catch{return this.estadoSesion();}
  if(typeof g?.refresh_token!=='string'||!g.refresh_token)return this.estadoSesion();
  const antes=this.mock,version=++this.#version;this.mock=false;this.#sesion={access:null,refresh:g.refresh_token,email:g.email||'',vence:0};
  try{await this.#renovar();const d=await this.#http('yo'),u=d.usuario||d;if(version!==this.#version)throw Error('La sesión se cerró.');
   if(!u.admin||u.puede_planillar===false)throw Object.assign(Error('La cuenta guardada ya no es administradora.'),{status:403});
   this.#sesion.email=u.email||this.#sesion.email;this.#persistir();return this.estadoSesion();}
  catch(e){if(version===this.#version){this.logout({olvidar:[400,401,403].includes(e.status)});this.mock=antes;}throw e;}
 }
 #persistir(){if(this.archivoSesion&&this.#sesion?.refresh)try{guardarJSON(this.archivoSesion,{refresh_token:this.#sesion.refresh,email:this.#sesion.email||''});}catch{}}
 #acceso(){if(!this.mock&&!this.#sesion)throw Error('Inicia sesión en la liga.');}
 #escritura(){this.#acceso();if(!this.#sesion)throw Error('Inicia la sesión simulada para practicar la planilla.');}
 #fixture(id){if(id!==this.actual.fixture_id)throw Error('El partido cambió. Actualiza la planilla.');}
 #jugador(id){for(const [equipo,e] of Object.entries(this.equipos)){const j=e.jugadores.find(j=>j.id===id);if(j)return {...j,equipo};}throw Error('Jugador fuera del plantel.');}
 #tiempo(minuto,periodo){if(minuto!=null&&(!Number.isInteger(minuto)||minuto<0||minuto>180))throw Error('Minuto inválido.');if(periodo!=null&&![1,2].includes(periodo))throw Error('Período inválido.');}
 async partidoActual(){this.#acceso();if(!this.mock){const d=await this.#http('partido'+(this.fixtureElegido===null?'':'?fixture_id='+encodeURIComponent(this.fixtureElegido)));if(!d)return null;this.#normalizar(d);}const p=structuredClone(this.actual);if(this.mock)p.segundos=this.#relojSimulado();return p;}
 async plantel(fixture){this.#acceso();if(!this.mock)this.#normalizar(await this.#http('partido?fixture_id='+encodeURIComponent(fixture)));this.#fixture(fixture);const e=this.extras[String(fixture)]||{},equipos=structuredClone(this.equipos);if(this.mock)for(const eq of Object.values(equipos))for(const j of eq.jugadores)Object.assign(j,e.jugadores?.[j.id]||{});return structuredClone({fixture_id:fixture,equipos,goles:this.goles,tarjetas:this.tarjetas,mvp:this.elegido,podio:this.podio,arqueros:e.arqueros||{},estado_partido:e.estado_partido||this.actual.estado_partido,marcador_manual:e.marcador_manual||null,campos_locales:!this.mock});}
 async gol({fixture_id,jugador_id=null,lado,asistencia_id=null,minuto=null,segundo=null,periodo=1,en_contra=false}){
  this.#escritura();this.#fixture(fixture_id);this.#tiempo(minuto,periodo);if(segundo!=null&&(!Number.isInteger(segundo)||segundo<0||segundo>59))throw Error('Segundo inválido.');const j=jugador_id?this.#jugador(jugador_id):null;if(!j&&!['local','visita'].includes(lado))throw Error('Elige el equipo del gol.');
  if(asistencia_id){const a=this.#jugador(asistencia_id);if(!j||a.id===j.id||a.equipo!==j.equipo||en_contra)throw Error('La asistencia debe ser de otro jugador del mismo equipo.');}
  if(!this.mock){const d=await this.#http('gol','POST',{fixture_id,...(j?{jugador:jugador_id}:{lado}),...(asistencia_id?{asistencia:asistencia_id}:{}),...(minuto==null?{}:{minuto}),...(segundo==null?{}:{segundo}),periodo,en_contra});return {id:d.gol.id,...d};}
  const r={id:randomUUID(),fixture_id,jugador_id,asistencia_id,minuto,segundo,periodo,en_contra:!!en_contra,equipo:j?j.equipo:lado,creado:this.ahora(),pendiente_hasta:j?null:this.ahora()+180000};
  this.goles.push(r);return structuredClone(r);
 }
 async deshacerGol(id){this.#escritura();if(!this.mock)return this.#http('gol/'+encodeURIComponent(id),'DELETE');const i=this.goles.findIndex(g=>g.id===id);if(i<0)throw Error('Gol no encontrado.');this.goles.splice(i,1);return {ok:true};}
 async tarjeta({fixture_id,jugador_id,tipo,minuto=null,periodo=1}){
  this.#escritura();this.#fixture(fixture_id);this.#tiempo(minuto,periodo);this.#jugador(jugador_id);
  if(!['amarilla','roja'].includes(tipo))throw Error('Elige amarilla o roja.');
  if(!this.mock)return this.#http('tarjeta','POST',{fixture_id,jugador:jugador_id,tipo});
  const r={id:randomUUID(),fixture_id,jugador_id,tipo,minuto,periodo};this.tarjetas.push(r);return structuredClone(r);
 }
 async deshacerTarjeta(id){this.#escritura();const i=this.tarjetas.findIndex(t=>t.id===id);if(i<0)throw Error('Tarjeta no encontrada.');if(!this.mock){const t=this.tarjetas[i];const ultima=this.tarjetas.filter(x=>x.jugador_id===t.jugador_id&&x.tipo===t.tipo).sort((a,b)=>Number(b.id)-Number(a.id))[0];if(ultima.id!==t.id)throw Error('Primero deshaz la última tarjeta de ese tipo para el jugador.');return this.#http('tarjeta','DELETE',{fixture_id:this.actual.fixture_id,jugador:t.jugador_id,tipo:t.tipo});}this.tarjetas.splice(i,1);return {ok:true};}
 async mvp({fixture_id,jugador_id,puesto=1}){this.#escritura();this.#fixture(fixture_id);if(![1,2,3].includes(puesto))throw Error('Puesto inválido.');if(jugador_id!==null)this.#jugador(jugador_id);if(jugador_id&&this.podio.some(p=>p.jugador_id===jugador_id&&p.puesto!==puesto))throw Error('El jugador ya tiene otro puesto.');const anterior=puesto===1?this.elegido:this.podio.find(p=>p.puesto===puesto)?.jugador_id||null;
  if(!this.mock)await this.#http('mvp',jugador_id===null?'DELETE':'POST',{fixture_id,puesto,...(jugador_id===null?{}:{jugador:jugador_id})});
  this.podio=this.podio.filter(p=>p.puesto!==puesto);if(jugador_id)this.podio.push({puesto,jugador_id});if(puesto===1)this.elegido=jugador_id;return {jugador_id,anterior};}
 async completarGol({id,fixture_id,jugador_id,asistencia_id=null,minuto,segundo,periodo,en_contra}){
  this.#escritura();this.#fixture(fixture_id);if(!this.mock)await this.plantel(fixture_id);const g=this.goles.find(g=>String(g.id)===String(id));if(!g)throw Error('Gol no encontrado.');
  const j=this.#jugador(jugador_id),contra=en_contra??g.en_contra;if(sumaGol({equipo:j.equipo,en_contra:contra})!==sumaGol(g))throw Error('El autor no corresponde al equipo del gol.');
  if(asistencia_id){const a=this.#jugador(asistencia_id);if(a.equipo!==j.equipo||a.id===j.id||contra)throw Error('Asistencia inválida.');}this.#tiempo(minuto,periodo);if(segundo!=null&&(!Number.isInteger(segundo)||segundo<0||segundo>59))throw Error('Segundo inválido.');
  if(!this.mock){if(minuto!==undefined||segundo!==undefined||periodo!==undefined||en_contra!==undefined)throw Error('TODO VPS: falta edición de tiempo/autogol en la API.');await this.#http('gol/'+encodeURIComponent(id),'PATCH',{jugador:jugador_id,asistencia:asistencia_id});}
  Object.assign(g,{jugador_id,asistencia_id,pendiente_hasta:null,equipo:j.equipo},minuto===undefined?{}:{minuto},segundo===undefined?{}:{segundo},periodo===undefined?{}:{periodo},en_contra===undefined?{}:{en_contra});return structuredClone(g);
 }
 // Corrige SOLO el tiempo de un gol (minuto/segundo del reloj de la liga y 1T/2T), desde el editor de video: "el gol
 // fue aquí". Real: PATCH /api/app/gol/{id} {minuto,segundo,periodo} (la misma ruta que completa el autor). Simulación:
 // se cambia en memoria. No toca autor, asistencia ni equipo.
 async tiempoGol({fixture_id,id,minuto,segundo,periodo}){
  this.#escritura();if(id==null||id==='')throw Error('Falta el gol.');this.#tiempo(minuto,periodo);
  if(!Number.isInteger(minuto)||!Number.isInteger(segundo)||segundo<0||segundo>59)throw Error('Minuto o segundo inválido.');if(![1,2].includes(periodo))throw Error('Período inválido.');
  if(!this.mock){const d=await this.#http('gol/'+encodeURIComponent(id),'PATCH',{fixture_id:Number(fixture_id),minuto,segundo,periodo});const g=this.goles.find(g=>String(g.id)===String(id));if(g&&String(this.actual.fixture_id)===String(fixture_id))Object.assign(g,{minuto,segundo,periodo});return {ok:true,gol:d?.gol||{id,minuto,segundo,periodo}};}
  this.#fixture(fixture_id);const g=this.goles.find(g=>String(g.id)===String(id));if(!g)throw Error('Gol no encontrado en la planilla.');Object.assign(g,{minuto,segundo,periodo});return {ok:true,gol:structuredClone(g)};
 }
 // Minuto de una tarjeta: igual que la página del partido (partido-detalle.html), que actualiza tarjetas_eventos con la
 // sesión del administrador. /api/app no tiene esa ruta. Se exige fixture y tipo para no tocar otra fila si el id no calza.
 async tiempoTarjeta({fixture_id,id,tipo,minuto,segundo,periodo},{anon=claveAnon()}={}){
  this.#escritura();if(id==null||id==='')throw Error('Falta la tarjeta.');this.#tiempo(minuto,periodo);
  if(!Number.isInteger(minuto)||!Number.isInteger(segundo)||segundo<0||segundo>59)throw Error('Minuto o segundo inválido.');if(![1,2].includes(periodo))throw Error('Período inválido.');
  const local=()=>{const t=this.tarjetas.find(t=>String(t.id)===String(id));if(t)Object.assign(t,{minuto,segundo,periodo});return t;};
  if(this.mock){this.#fixture(fixture_id);if(!local())throw Error('Tarjeta no encontrada en la planilla.');return {ok:true};}
  if(!anon)throw Error('falta la clave pública de la liga (supabase_anon.txt) en este computador');if(!/^\d+$/.test(String(id))||!['amarilla','roja'].includes(tipo))throw Error('Tarjeta inválida.');
  if(this.#sesion.vence-this.ahora()<300000)await this.#renovar();
  const u=new URL('https://vbaatmyggrsytncseslz.supabase.co/rest/v1/tarjetas_eventos');u.search=new URLSearchParams({id:'eq.'+id,fixture_id:'eq.'+Number(fixture_id),tipo:'eq.'+tipo,select:'id'});
  const r=await this.fetch(u.href,{method:'PATCH',headers:{apikey:anon,Authorization:'Bearer '+this.#sesion.access,'Content-Type':'application/json',Prefer:'return=representation'},body:JSON.stringify({minuto,segundo,periodo}),redirect:'error',signal:AbortSignal.timeout(8000)});
  const d=await r.json().catch(()=>null);if(!r.ok)throw Error(d?.message||'la liga respondió HTTP '+r.status);if(!Array.isArray(d)||d.length!==1)throw Error('la liga no encontró esa tarjeta o tu cuenta no puede editarla');
  if(String(this.actual?.fixture_id)===String(fixture_id))local();return {ok:true};
 }
 // Alineación y N° de camiseta en la liga: las mismas tablas y filas que la página del partido (partido-detalle.html)
 // con la sesión del administrador. /api/app no tiene esas rutas. «Jugó» = fila en estadisticas_partido_jugador;
 // el número vive en planillas_equipos.numero_camiseta (por edición, como en el sitio).
 async #rest(tabla,method,params,body,{anon=claveAnon(),prefer='return=representation'}={}){
  if(!anon)throw Error('falta la clave pública de la liga (supabase_anon.txt) en este computador');
  if(this.#sesion.vence-this.ahora()<300000)await this.#renovar();
  const u=new URL('https://vbaatmyggrsytncseslz.supabase.co/rest/v1/'+tabla);u.search=new URLSearchParams(params);
  const r=await this.fetch(u.href,{method,headers:{apikey:anon,Authorization:'Bearer '+this.#sesion.access,'Content-Type':'application/json',Prefer:prefer},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.timeout(8000)});
  const d=await r.json().catch(()=>null);if(!r.ok)throw Error(d?.message||'la liga respondió HTTP '+r.status);return d;
 }
 async alineacionLiga({fixture_id,jugador_id,numero,jugo,accion},opciones={}){
  const j=this.#jugador(jugador_id),lado=j.equipo,eq=this.equipos[lado],x=eq.jugadores.find(x=>x.id===jugador_id),fid=Number(fixture_id);
  if(accion==='numero'){
   if(!/^\d+$/.test(String(jugador_id)))throw Error('Este jugador no está en la planilla de la edición: su número sólo se puede poner desde el admin del sitio.');
   const d=await this.#rest('planillas_equipos','PATCH',{id:'eq.'+jugador_id,select:'id'},{numero_camiseta:numero},opciones);
   if(!Array.isArray(d)||d.length!==1)throw Error('la liga no encontró a ese jugador o tu cuenta no puede editarlo');x.numero=numero;return {ok:true,solo_local:false};
  }
  if(!x.normalizado)throw Error('Jugador sin nombre normalizado.');
  if(jugo){await this.#rest('estadisticas_partido_jugador','POST',{on_conflict:'fixture_id,jugador_normalizado'},{fixture_id:fid,equipo:eq.nombre,jugador_normalizado:x.normalizado,jugador_nombre:x.nombre},{...opciones,prefer:'resolution=ignore-duplicates,return=minimal'});}
  else{const f={fixture_id:'eq.'+fid,jugador_normalizado:'eq.'+x.normalizado};await this.#rest('estadisticas_partido_jugador','DELETE',f,undefined,{...opciones,prefer:'return=minimal'});await this.#rest('portero_turnos','DELETE',f,undefined,{...opciones,prefer:'return=minimal'});}
  x.jugo=!!jugo;return {ok:true,solo_local:false};
 }
 async datosLocales({fixture_id,accion,jugador_id,numero,jugo,lado,estado,local,visita},opciones){
  this.#escritura();this.#fixture(fixture_id);const e=this.extras[String(fixture_id)]||{jugadores:{},arqueros:{}};
  if(!this.mock&&['numero','alineacion'].includes(accion)){this.#jugador(jugador_id);
   if(accion==='numero'&&numero!==null&&(!Number.isInteger(numero)||numero<0||numero>99))throw Error('N° camiseta inválido.');
   if(accion==='alineacion'&&!jugo&&(this.goles.some(g=>g.jugador_id===jugador_id)||this.tarjetas.some(t=>t.jugador_id===jugador_id)))throw Error('Un jugador con goles o tarjetas no se puede desmarcar.');
   return this.alineacionLiga({fixture_id,jugador_id,numero,jugo,accion},opciones);}
  if(['numero','alineacion'].includes(accion)){this.#jugador(jugador_id);e.jugadores[jugador_id]??={};if(accion==='numero'){if(numero!==null&&(!Number.isInteger(numero)||numero<0||numero>99))throw Error('N° camiseta inválido.');e.jugadores[jugador_id].numero=numero;}else{if(!jugo&&(this.goles.some(g=>g.jugador_id===jugador_id)||this.tarjetas.some(t=>t.jugador_id===jugador_id)))throw Error('Un jugador con goles o tarjetas no se puede desmarcar.');e.jugadores[jugador_id].jugo=!!jugo;}}
  else if(accion==='arquero'){if(!['local','visita'].includes(lado))throw Error('Equipo inválido.');if(jugador_id&&this.#jugador(jugador_id).equipo!==lado)throw Error('Arquero fuera del equipo.');(e.arqueros[lado]??=[]).push({jugador_id:jugador_id||null,minuto:Math.floor((this.actual.segundos||0)/60)});}
  else if(accion==='deshacerArquero'){if(!['local','visita'].includes(lado))throw Error('Equipo inválido.');e.arqueros[lado]?.pop();}
  else if(accion==='marcador'){if(![local,visita].every(n=>Number.isInteger(n)&&n>=0&&n<=99))throw Error('Marcador inválido.');e.marcador_manual={local,visita};}
  else if(accion==='estadoPartido'){if(!['no_jugado','en_vivo','finalizado','suspendido'].includes(estado))throw Error('Estado inválido.');e.estado_partido=estado;}
  else if(accion==='var'){if(!['local','visita'].includes(lado))throw Error('Equipo inválido.');this.actual['var_'+(lado==='visita'?'visitante':lado)+'_disponible']=!!estado;}
  else throw Error('Acción de planilla desconocida.');
  this.extras[String(fixture_id)]=e;if(this.archivoLocal)guardarJSON(this.archivoLocal,this.extras);return {ok:true,solo_local:!this.mock};
 }
 async encolarAnalisis(p,youtube_url){this.#escritura();if(this.mock)return {id:randomUUID(),simulado:true};const u=new URL(youtube_url);if(u.protocol!=='https:'||!['youtu.be','www.youtube.com'].includes(u.hostname))throw Error('Link de YouTube inválido.');await this.#renovarSiHaceFalta();const datos={youtube_url,equipo_local:p.equipo_local,equipo_visita:p.equipo_visitante,edicion:p.edicion,partido_fixture_id:p.fixture_id};const form=new FormData();form.set('datos',JSON.stringify(datos));const r=await this.fetch(new URL('../partidos',BASE_COLA),{method:'POST',headers:{Authorization:'Bearer '+this.#sesion.access},body:form,redirect:'error',signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('La cola de análisis no respondió (HTTP '+r.status+').');return r.json();}
 async #renovarSiHaceFalta(){if(this.#sesion.vence-this.ahora()<300000)await this.#renovar();}
 async cambiarEstado(estado,opciones={}){if(!(this.mock&&opciones.interno))this.#escritura();if(!['corriendo','pausado','var','entretiempo','finalizado'].includes(estado))throw Error('Estado inválido.');
  if(!this.mock){if(this.actual.estado===estado)return structuredClone(this.actual);let accion=this.actual.estado==='var'&&['corriendo','pausado'].includes(estado)?'resolver_var':estado==='corriendo'?(this.actual.estado==='entretiempo'?'iniciar_2t':this.actual.estado==='sin_iniciar'?'iniciar_1t':'reanudar'):{pausado:'pausar',var:'var',entretiempo:'entretiempo',finalizado:'finalizar'}[estado];
   if(accion==='var'&&!['local','visita'].includes(opciones.lado))throw Error('Elige el equipo que pide VAR.');
   if(accion==='resolver_var'&&typeof opciones.tenia_razon!=='boolean')throw Error('Indica si el equipo tenía razón en el VAR.');
   const d=await this.#http('cronometro','POST',{fixture_id:this.actual.fixture_id,accion,...(accion==='var'?{lado:opciones.lado}:{}),...(accion==='resolver_var'?{tenia_razon:opciones.tenia_razon}:{})});this.actual={...this.actual,...d.timer};return structuredClone(this.actual);}
  // Reloj de la simulación: la liga real manda los segundos; aquí no los llevaba nadie y la planilla quedaba en 0:00.
  // Se acumula lo corrido al salir de «corriendo» y cada tiempo parte de 0:00.
  this.relojBase=this.#relojSimulado();this.relojDesde=estado==='corriendo'?this.ahora():null;
  if(this.actual.estado==='entretiempo'&&estado==='corriendo'){this.actual.periodo=2;this.relojBase=0;}
  this.actual.segundos_base=this.relojBase;
  // El campo de la visita es var_visitante_disponible (el de la liga real y el que lee la planilla), no var_visita_…
  if(estado==='var')this.actual.var_equipo_activo=opciones.lado||'local';else if(this.actual.estado==='var'&&typeof opciones.tenia_razon==='boolean'){this.actual['var_'+(this.actual.var_equipo_activo==='visita'?'visitante':'local')+'_disponible']=opciones.tenia_razon;this.actual.var_equipo_activo=null;}
  this.actual.estado=estado;this.actual.ultimo_cambio=String(++this.cambio);return this.partidoActual();
 }
 #relojSimulado(){return Math.floor((this.relojBase||0)+(this.actual.estado==='corriendo'&&this.relojDesde?Math.max(0,(this.ahora()-this.relojDesde)/1000):0));}
 #guardarSesion(s){this.#sesion={access:s.access_token,refresh:s.refresh_token||this.#sesion?.refresh,email:s.usuario?.email||this.#sesion?.email||'',vence:s.expires_at?(typeof s.expires_at==='number'?s.expires_at*1000:Date.parse(s.expires_at)):this.ahora()+(s.expires_in||3600)*1000};this.#persistir();}
 async #renovar(){if(!this.#renovando)this.#renovando=(async()=>{const version=this.#version;const s=await this.#http('refrescar','POST',{refresh_token:this.#sesion.refresh},false);if(version!==this.#version)throw Error('La sesión se cerró.');this.#guardarSesion(s);})().finally(()=>this.#renovando=null);return this.#renovando;}
 async #http(ruta,method='GET',body,autenticado=true,reintentar=true){
  if(autenticado){this.#acceso();if(this.#sesion.vence-this.ahora()<300000)await this.#renovar();}
  const url=new URL(ruta,BASE);if(url.origin!==new URL(BASE).origin||!url.pathname.startsWith('/api/app/'))throw Error('Destino de liga inválido.');
  const token=autenticado?this.#sesion.access:null;
  const r=await this.fetch(url.href,{method,headers:{...(body?{'Content-Type':'application/json'}:{}),...(autenticado?{Authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(8000)});
  // Una respuesta sin JSON (p. ej. 404 de una ruta que el VPS aun no tiene) se informa con su codigo HTTP.
  const d=await r.json().catch(e=>{if(r.ok)throw e;return {};});if(r.status===401&&autenticado&&reintentar){this.#acceso();if(token===this.#sesion.access)await this.#renovar();return this.#http(ruta,method,body,true,false);}
  if(!r.ok)throw Object.assign(Error(d.mensaje||d.error||'La liga no respondió (HTTP '+r.status+').'),{status:r.status});return d;
 }
 #normalizar(d){
  if(!d?.fixture)throw Error('No hay partido disponible.');
  const jugador=j=>String(j.id??j.jugador);const equipos={};for(const lado of ['local','visita']){const e=d[lado];equipos[lado]={nombre:e.equipo,logo:e.logo||e.escudo||null,jugadores:e.plantel.map(j=>({id:jugador(j),nombre:j.nombre,numero:j.numero_camiseta??j.numero,jugo:!!j.jugo,es_arquero:!!j.es_arquero,normalizado:j.jugador}))};}
  const id=(nombre,lado)=>{const es=lado?[equipos[lado]]:Object.values(equipos);return es.flatMap(e=>e.jugadores).find(j=>j.normalizado===nombre||j.nombre===nombre)?.id||nombre;};
  this.equipos=equipos;this.actual={fixture_id:d.fixture.id,edicion:d.fixture.edicion,goles_local:d.fixture.goles_local,goles_visitante:d.fixture.goles_visitante,fase:d.fixture.fase,etapa:d.fixture.etapa,estado_partido:d.fixture.estado_partido,fecha:d.fixture.fecha_hora?.slice(0,10),es_prueba:!!d.fixture.es_prueba,equipo_local:d.local.equipo,equipo_visitante:d.visita.equipo,logo_local:d.local.logo||d.local.escudo||null,logo_visita:d.visita.logo||d.visita.escudo||null,estado:'sin_iniciar',periodo:1,...d.timer};
  this.goles=(d.goles||[]).map(g=>({...g,...tiempoPlanilla(g),equipo:g.lado,jugador_id:g.jugador?id(g.jugador,g.lado):null,asistencia_id:g.asistencia?id(g.asistencia,g.lado):null,pendiente_hasta:g.autor_pendiente_hasta?Date.parse(g.autor_pendiente_hasta):null}));
  this.tarjetas=(d.tarjetas||[]).map(t=>({...t,...tiempoPlanilla(t),jugador_id:id(t.jugador_normalizado)}));this.podio=(d.mvp||[]).map(m=>({puesto:m.puesto,jugador_id:id(m.jugador_normalizado)}));const m=this.podio.find(m=>m.puesto===1);this.elegido=m?.jugador_id||null;
 }
}
export const liga=new Liga();
export const login=(...a)=>liga.login(...a),partidoActual=(...a)=>liga.partidoActual(...a),plantel=(...a)=>liga.plantel(...a),gol=(...a)=>liga.gol(...a),deshacerGol=(...a)=>liga.deshacerGol(...a),tarjeta=(...a)=>liga.tarjeta(...a),deshacerTarjeta=(...a)=>liga.deshacerTarjeta(...a),mvp=(...a)=>liga.mvp(...a),cambiarEstado=(...a)=>liga.cambiarEstado(...a);

// Contrato: tareas/API_LIGA_VPS.md. PRUEBA comparte la base REAL: mock por defecto.
// TODO(VPS): primera prueba autorizada con admin; aun no existe rol planillero.
// TODO(VPS): validar escrituras autorizadas en los fixtures PRUEBA APP 855/856/857.
import {randomUUID} from 'node:crypto';
const BASE='https://liga-web.srv1727399.hstgr.cloud/api/app/';

export class Liga {
 #sesion=null;#renovando=null;#version=0;
 constructor({mock=process.env.CERRITOS_LIGA_MOCK!=='0',fetchFn=fetch,ahora=Date.now}={}) {
  this.mock=mock;this.fetch=fetchFn;this.ahora=ahora;this.fixtureElegido=null;
  this.actual={fixture_id:'demo-cerritos',es_prueba:true,equipo_local:'Cuervos',equipo_visitante:'3 Leches',estado:'sin_iniciar',periodo:1,ultimo_cambio:'0'};
  this.equipos={local:{nombre:'Cuervos',jugadores:[{id:'l1',numero:1,nombre:'Arquero local'},{id:'l10',numero:10,nombre:'Diego Soto'},{id:'l7',numero:7,nombre:'Matías Rojas'}]},
   visita:{nombre:'3 Leches',jugadores:[{id:'v1',numero:1,nombre:'Arquero visita'},{id:'v9',numero:9,nombre:'Pablo Díaz'},{id:'v5',numero:5,nombre:'Luis Vera'}]}};
  this.goles=[];this.tarjetas=[];this.elegido=null;this.cambio=0;
 }
 estadoSesion(){return {simulado:this.mock,conectado:!!this.#sesion,usuario:this.#sesion?.email||null,baseRealCompartida:!this.mock};}
 usarModo(simulado){if(typeof simulado!=='boolean')throw Error('Modo inválido.');this.logout();this.mock=simulado;this.fixtureElegido=null;if(simulado){const d=new Liga({mock:true});this.actual=d.actual;this.equipos=d.equipos;this.goles=[];this.tarjetas=[];this.elegido=null;}return this.estadoSesion();}
 async aceptarSesion(tokens){
  if(!tokens.access_token||!tokens.refresh_token)throw Error('La sesión de Google está incompleta.');
  this.mock=false;const version=++this.#version;this.#guardarSesion({...tokens,usuario:{email:tokens.user?.email||''}});
  try{const d=await this.#http('yo');const u=d.usuario||d;if(version!==this.#version)throw Error('La sesión se cerró.');if(!u.admin||u.puede_planillar===false)throw Error('Google inició sesión, pero la cuenta no es administradora.');this.#sesion.email=u.email||tokens.user?.email||'';return this.estadoSesion();}
  catch(e){this.logout();throw e;}
 }
 async partidos({pruebas=false}={}){this.#acceso();if(this.mock)return [{id:this.actual.fixture_id,equipo_local:this.actual.equipo_local,equipo_visitante:this.actual.equipo_visitante,es_prueba:true}];return this.#http('partidos-hoy'+(pruebas?'?pruebas=1':''));}
 async elegirPartido(id){this.#acceso();if(this.mock){if(id!==null)this.#fixture(id);}else if(id!==null&&(!Number.isInteger(Number(id))||Number(id)<=0))throw Error('Fixture inválido.');const anterior=this.fixtureElegido;this.fixtureElegido=id===null?null:(this.mock?id:Number(id));try{return await this.partidoActual();}catch(e){this.fixtureElegido=anterior;throw e;}}
 async resetPrueba(fixture_id){this.#escritura();this.#fixture(fixture_id);if(this.mock){this.goles=[];this.tarjetas=[];this.elegido=null;this.actual.estado='sin_iniciar';return {ok:true};}if(!this.actual.es_prueba)throw Error('Solo se puede restablecer un partido PRUEBA APP.');return this.#http('prueba/reset','POST',{fixture_id,borrar:false});}
 async login(email,clave){
  if(!email?.trim()||!clave)throw Error('Escribe correo y clave.');
  const version=++this.#version;
  if(!this.mock){const s=await this.#http('login','POST',{email:email.trim(),password:clave},false);if(version!==this.#version)throw Error('El inicio de sesión se canceló.');
   if(!s.usuario?.admin||!s.usuario?.puede_planillar)throw Error('La cuenta no tiene permiso de administrador para planillar.');this.#guardarSesion(s);
  }else this.#sesion={email:email.trim()};
  return this.estadoSesion();
 }
 logout(){this.#version++;this.#sesion=null;return this.estadoSesion();}
 #acceso(){if(!this.mock&&!this.#sesion)throw Error('Inicia sesión en la liga.');}
 #escritura(){this.#acceso();if(!this.#sesion)throw Error('Inicia la sesión simulada para practicar la planilla.');}
 #fixture(id){if(id!==this.actual.fixture_id)throw Error('El partido cambió. Actualiza la planilla.');}
 #jugador(id){for(const [equipo,e] of Object.entries(this.equipos)){const j=e.jugadores.find(j=>j.id===id);if(j)return {...j,equipo};}throw Error('Jugador fuera del plantel.');}
 #tiempo(minuto,periodo){if(minuto!=null&&(!Number.isFinite(minuto)||minuto<0||minuto>180))throw Error('Minuto inválido.');if(periodo!=null&&![1,2].includes(periodo))throw Error('Período inválido.');}
 async partidoActual(){this.#acceso();if(!this.mock){const d=await this.#http('partido'+(this.fixtureElegido===null?'':'?fixture_id='+encodeURIComponent(this.fixtureElegido)));if(!d)return null;this.#normalizar(d);}return structuredClone(this.actual);}
 async plantel(fixture){this.#acceso();if(!this.mock)this.#normalizar(await this.#http('partido?fixture_id='+encodeURIComponent(fixture)));this.#fixture(fixture);return structuredClone({fixture_id:fixture,equipos:this.equipos,goles:this.goles,tarjetas:this.tarjetas,mvp:this.elegido});}
 async gol({fixture_id,jugador_id,asistencia_id=null,minuto=null,periodo=1,en_contra=false}){
  this.#escritura();this.#fixture(fixture_id);this.#tiempo(minuto,periodo);const j=this.#jugador(jugador_id);
  if(asistencia_id){const a=this.#jugador(asistencia_id);if(a.id===j.id||a.equipo!==j.equipo||en_contra)throw Error('La asistencia debe ser de otro jugador del mismo equipo.');}
  if(!this.mock){const d=await this.#http('gol','POST',{fixture_id,jugador:jugador_id,...(asistencia_id?{asistencia:asistencia_id}:{}),...(minuto==null?{}:{minuto}),periodo,en_contra});return {id:d.gol.id,...d};}
  const r={id:randomUUID(),fixture_id,jugador_id,asistencia_id,minuto,periodo,en_contra:!!en_contra,equipo:en_contra?(j.equipo==='local'?'visita':'local'):j.equipo};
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
 async mvp({fixture_id,jugador_id}){this.#escritura();this.#fixture(fixture_id);if(jugador_id!==null)this.#jugador(jugador_id);const anterior=this.elegido;
  if(!this.mock)await this.#http('mvp',jugador_id===null?'DELETE':'POST',{fixture_id,puesto:1,...(jugador_id===null?{}:{jugador:jugador_id})});
  this.elegido=jugador_id;return {jugador_id,anterior};}
 async cambiarEstado(estado,opciones={}){if(!(this.mock&&opciones.interno))this.#escritura();if(!['corriendo','pausado','var','entretiempo','finalizado'].includes(estado))throw Error('Estado inválido.');
  if(!this.mock){if(this.actual.estado===estado)return structuredClone(this.actual);let accion=this.actual.estado==='var'&&['corriendo','pausado'].includes(estado)?'resolver_var':estado==='corriendo'?(this.actual.estado==='entretiempo'?'iniciar_2t':this.actual.estado==='sin_iniciar'?'iniciar_1t':'reanudar'):{pausado:'pausar',var:'var',entretiempo:'entretiempo',finalizado:'finalizar'}[estado];
   if(accion==='var'&&!['local','visita'].includes(opciones.lado))throw Error('Elige el equipo que pide VAR.');
   if(accion==='resolver_var'&&typeof opciones.tenia_razon!=='boolean')throw Error('Indica si el equipo tenía razón en el VAR.');
   const d=await this.#http('cronometro','POST',{fixture_id:this.actual.fixture_id,accion,...(accion==='var'?{lado:opciones.lado}:{}),...(accion==='resolver_var'?{tenia_razon:opciones.tenia_razon}:{})});this.actual={...this.actual,...d.timer};return structuredClone(this.actual);}
  if(this.actual.estado==='entretiempo'&&estado==='corriendo')this.actual.periodo=2;
  if(estado==='var')this.actual.var_equipo_activo=opciones.lado||'local';else if(this.actual.estado==='var'&&typeof opciones.tenia_razon==='boolean'){this.actual['var_'+(this.actual.var_equipo_activo||'local')+'_disponible']=opciones.tenia_razon;this.actual.var_equipo_activo=null;}
  this.actual.estado=estado;this.actual.ultimo_cambio=String(++this.cambio);return this.partidoActual();
 }
 #guardarSesion(s){this.#sesion={access:s.access_token,refresh:s.refresh_token,email:s.usuario.email,vence:s.expires_at?(typeof s.expires_at==='number'?s.expires_at*1000:Date.parse(s.expires_at)):this.ahora()+(s.expires_in||3600)*1000};}
 async #renovar(){if(!this.#renovando)this.#renovando=(async()=>{const version=this.#version;const s=await this.#http('refrescar','POST',{refresh_token:this.#sesion.refresh},false);if(version!==this.#version)throw Error('La sesión se cerró.');this.#guardarSesion(s);})().finally(()=>this.#renovando=null);return this.#renovando;}
 async #http(ruta,method='GET',body,autenticado=true,reintentar=true){
  if(autenticado){this.#acceso();if(this.#sesion.vence-this.ahora()<300000)await this.#renovar();}
  const url=new URL(ruta,BASE);if(url.origin!==new URL(BASE).origin||!url.pathname.startsWith('/api/app/'))throw Error('Destino de liga inválido.');
  const token=autenticado?this.#sesion.access:null;
  const r=await this.fetch(url.href,{method,headers:{...(body?{'Content-Type':'application/json'}:{}),...(autenticado?{Authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(8000)});
  const d=await r.json();if(r.status===401&&autenticado&&reintentar){this.#acceso();if(token===this.#sesion.access)await this.#renovar();return this.#http(ruta,method,body,true,false);}
  if(!r.ok)throw Error(d.mensaje||d.error||'La liga no respondió (HTTP '+r.status+').');return d;
 }
 #normalizar(d){
  if(!d?.fixture)throw Error('No hay partido disponible.');
  const jugador=j=>String(j.id??j.jugador);const equipos={};for(const lado of ['local','visita']){const e=d[lado];equipos[lado]={nombre:e.equipo,logo:e.logo||e.escudo||null,jugadores:e.plantel.map(j=>({id:jugador(j),nombre:j.nombre,numero:j.numero,normalizado:j.jugador}))};}
  const id=(nombre,lado)=>{const es=lado?[equipos[lado]]:Object.values(equipos);return es.flatMap(e=>e.jugadores).find(j=>j.normalizado===nombre||j.nombre===nombre)?.id||nombre;};
  this.equipos=equipos;this.actual={fixture_id:d.fixture.id,edicion:d.fixture.edicion,fecha:d.fixture.fecha_hora?.slice(0,10),es_prueba:!!d.fixture.es_prueba,equipo_local:d.local.equipo,equipo_visitante:d.visita.equipo,logo_local:d.local.logo||d.local.escudo||null,logo_visita:d.visita.logo||d.visita.escudo||null,estado:'sin_iniciar',periodo:1,...d.timer};
  this.goles=(d.goles||[]).map(g=>({...g,equipo:g.lado,jugador_id:id(g.jugador),asistencia_id:g.asistencia?id(g.asistencia):null}));
  this.tarjetas=(d.tarjetas||[]).map(t=>({...t,jugador_id:id(t.jugador_normalizado)}));const m=(d.mvp||[]).find(m=>m.puesto===1);this.elegido=m?id(m.jugador_normalizado):null;
 }
}
export const liga=new Liga();
export const login=(...a)=>liga.login(...a),partidoActual=(...a)=>liga.partidoActual(...a),plantel=(...a)=>liga.plantel(...a),gol=(...a)=>liga.gol(...a),deshacerGol=(...a)=>liga.deshacerGol(...a),tarjeta=(...a)=>liga.tarjeta(...a),deshacerTarjeta=(...a)=>liga.deshacerTarjeta(...a),mvp=(...a)=>liga.mvp(...a),cambiarEstado=(...a)=>liga.cambiarEstado(...a);

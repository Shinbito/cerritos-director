// Demo aislada por pestaña: ninguna orden llega al hardware ni a la liga.
export function crearDemoApi() {
 const partido={fixture_id:'demo-5',fecha:'2026-11-02',equipo_local:'Cuervos',equipo_visitante:'3 Leches',estado:'corriendo',periodo:1,es_prueba:true};
 const equipos={local:{nombre:'Cuervos',jugadores:[{id:'l10',numero:10,nombre:'Diego Soto'},{id:'l7',numero:7,nombre:'Matías Rojas'}]},visita:{nombre:'3 Leches',jugadores:[{id:'v9',numero:9,nombre:'Pablo Díaz'},{id:'v5',numero:5,nombre:'Luis Vera'}]}};
 let conectado=false,grabando=true,lado=null,fase='normal',highlight=null,diseno='A',emitiendo=false,numero=2,camaraAire='iPhone 1',ignoradas=[],automatico=false,modoSeguimiento='preciso';
 const config={segundos:15,demora:5,autoGoles:false,diseno:'A'};
 const goles=[{id:'g1',equipo:'local',jugador_id:'l10',minuto:13}];
 const nuevo=(tipo,id)=>({id,tipo,rotulo:tipo==='gol'?'GOL de #10 Diego Soto, min 13':tipo==='var'?'VAR 13′':'Jugada 13′',creado:'2026-11-02T12:00:00Z',minuto:13,periodo:1,camara:'iPhone 1',duracion:12,duracionOriginal:12,fps:30,incluir:tipo!=='var',orden:numero++,archivo:'demo.mp4',archivos:[{camara:'iPhone 1',archivo:'demo.mp4',duracion:12,fps:30},{camara:'iPhone 2',archivo:'demo.mp4',duracion:12,fps:30}]});
 const clips=[nuevo('gol','gol-demo'),nuevo('jugada','jugada-demo')];
 const tarjetas=[],podio=[],arqueros={};for(const e of Object.values(equipos))for(const j of e.jugadores)j.jugo=true;
 const completo={fixture_id:partido.fixture_id,partido,config:{automatico:false,highlight:false,analizar:false,privacidad:'unlisted',playlist:'',camara:''},estado:'Esperando videos · DEMO',archivos:[],youtube:null,highlightYoutube:null};
 const flujo=()=>({fase,lado,clip:fase==='normal'?null:{bibliotecaId:'var-demo'},error:''});
 return async function api(ruta,d) {
  const u=new URL(ruta,'http://demo'),r=u.pathname;
  let resultado={ok:true};
  if(r==='/estado')resultado={camarasIgnoradas:[...ignoradas],director:{auto:automatico,escena:camaraAire,det:0,camaras:[1,2].map(i=>({id:'iPhone '+i,alAire:camaraAire==='iPhone '+i}))},flujo:flujo(),datosPartido:partido,grabando,camaras:[1,2].map(i=>({nombre:'iPhone '+i,puerto:8089+i,conectado:true,grabando,fps:30})),iphones:2,obs:true,var:2,grabacion:{motivo:partido.estado==='entretiempo'?'PAUSADO - ENTRETIEMPO':'Demo aislada'},partido:'DEMO · Cuervos vs 3 Leches',auto:{grabar:true,var:true},registro:[],modelo:'v3',modoSeguimiento};
  else if(r==='/seguimiento/modo')modoSeguimiento=u.searchParams.get('m')==='suave'?'suave':'preciso';
  else if(r==='/estudio/estado')resultado={conectado:true,programa:'Partido',escenas:['Partido','Cámara 1','Cámara 2','Repeticion'],alAire:['Partido',camaraAire.replace('iPhone','Cámara')],fuentes:u.searchParams.get('escena')?[{id:1,nombre:'Marcador',visible:true},{id:2,nombre:'Cámara',visible:true}]:null,audio:[{nombre:'Micrófono',mudo:false,db:-8}],transicion:{actual:'Corte',lista:['Corte','Desvanecimiento'],duracion:300},transmision:{activa:false},bloqueo:null};
  else if(r==='/estudio/aire'){if(d.camara)camaraAire=d.camara;resultado={ok:true,antes:'Partido',programa:'Partido'};}
  else if(r==='/control/director/cortar')camaraAire=u.searchParams.get('id');
  else if(r==='/control/director/modo')automatico=u.searchParams.get('auto')==='true';
  else if(r==='/grabacion/orden')grabando=d.orden==='grabar';
  else if(r==='/var/clip'){fase='listo';lado=null;grabando=false;if(!clips.some(c=>c.id==='var-demo'))clips.push(nuevo('var','var-demo'));}
  else if(r==='/var/equipo')lado=d.lado;
  else if(r==='/var/reanudar'){fase='normal';grabando=true;}
  else if(r==='/var/reproducir')fase='reproduciendo';
  else if(r==='/clips/lista')resultado={clips,highlight,config,carpeta:'DEMO / Cuervos vs 3 Leches',repeticion:{fase:emitiendo?'AL AIRE · diseño '+diseno:'normal',pendientes:0}};
  else if(r==='/clips/config')Object.assign(config,d);
  else if(r==='/clips/guardar')clips.push(nuevo('jugada','jugada-'+numero));
  else if(r==='/clips/aire'){emitiendo=true;diseno=d.diseno||config.diseno;}
  else if(r==='/clips/actualizar')Object.assign(clips.find(c=>c.id===d.id),d);
  else if(r==='/clips/editar')clips.find(c=>c.id===d.id).propuesta={inicio:d.inicio,fin:d.fin};
  else if(r==='/clips/confirmar'){const c=clips.find(c=>c.id===d.id);c.duracion=c.propuesta.fin-c.propuesta.inicio;c.propuesta=null;}
  else if(r==='/clips/borrar'){const i=clips.findIndex(c=>c.id===d.id);if(i>=0)clips.splice(i,1);}
  else if(r==='/clips/highlight')highlight={estado:'listo',archivo:'demo.mp4',ruta:'DEMO / Highlight.mp4'};
  else if(r==='/clips/instagram')highlight={...highlight,instagram:{estado:'listo',archivo:'demo.mp4',ruta:'DEMO / Instagram.mp4',formato:d.formato}};
  else if(r==='/clips/carpeta'||r==='/partido-completo/carpeta')resultado={simulado:true};
  else if(r==='/camaras/ignorar'){ignoradas=ignoradas.filter(x=>x!==d.udid);if(d.ignorar)ignoradas.push(d.udid);resultado={ignoradas:[...ignoradas]};}
  else if(r==='/camaras/asignaciones')resultado=[1,2].map(i=>({id:'iphone'+i,udid:'DEMO-'+i,dispositivo:'Teléfono de ejemplo '+i,nombre:'iPhone '+i,escena:'Cámara '+i,fuente:'IPhone '+i,puerto:8089+i,gimbal:i===1,conectado:true}));
  else if(r==='/partido-completo/estado')resultado={actual:completo,trabajos:[completo],oauth:{configurado:false,conectado:false}};
  else if(r==='/partido-completo/config')Object.assign(completo.config,d);
  else if(r==='/partido-completo/accion'){completo.estado=d.accion==='recibir'?'Videos recibidos · DEMO':d.accion==='unir'?'Partido unido · DEMO':'Subida simulada · DEMO';}
  else if(r==='/youtube/conectar')throw Error('La demo no conecta canales. Sal de ?demo=1 para configurar YouTube.');
  else if(r==='/liga/planilla')resultado={sesion:{conectado,simulado:true,usuario:'Operador · DEMO'},partido,planilla:{equipos,goles,tarjetas,podio,arqueros,mvp:null}};
  else if(r==='/liga/login')conectado=true;
  else if(r==='/liga/logout')conectado=false;
  else if(r==='/liga/escudos')resultado={};
  else if(r==='/liga/partidos')resultado=[{id:partido.fixture_id,...partido}];
  else if(r==='/liga/estado'){if(partido.estado==='entretiempo'&&d.estado==='corriendo')partido.periodo=2;partido.estado=d.estado;if(d.estado==='entretiempo'||d.estado==='finalizado')grabando=false;else if(d.estado==='corriendo')grabando=true;}
  else if(r==='/liga/gol')goles.push({id:'g'+numero++,equipo:d.jugador_id?(d.jugador_id.startsWith('l')?'local':'visita'):d.lado,pendiente_hasta:d.jugador_id?null:Date.now()+180000,...d});
  else if(r==='/liga/completarGol')Object.assign(goles.find(g=>g.id===d.id),d,{pendiente_hasta:null});
  else if(r==='/liga/deshacerGol'){const i=goles.findIndex(g=>g.id===d.id);if(i>=0)goles.splice(i,1);}
  else if(r==='/liga/tarjeta')tarjetas.push({id:'t'+numero++, ...d});
  else if(r==='/liga/deshacerTarjeta'){const i=tarjetas.findIndex(g=>g.id===d.id);if(i>=0)tarjetas.splice(i,1);}
  else if(r==='/liga/mvp'){const i=podio.findIndex(m=>m.puesto===d.puesto);if(i>=0)podio.splice(i,1);if(d.jugador_id)podio.push(d);}
  else if(r==='/liga/datosLocales'){const j=Object.values(equipos).flatMap(e=>e.jugadores).find(j=>j.id===d.jugador_id);if(d.accion==='numero')j.numero=d.numero;else if(d.accion==='alineacion')j.jugo=d.jugo;else if(d.accion==='arquero')(arqueros[d.lado]??=[]).push(d);else if(d.accion==='deshacerArquero')arqueros[d.lado]?.pop();}
  else if(r==='/liga/modo'&&!d.simulado)throw Error('Sal de ?demo=1 para usar la liga real.');
  else if(r==='/auth/google')throw Error('En DEMO usa el inicio de sesión simulado.');
  else if(r==='/salir')throw Error('Cierra esta pestaña para salir de la demo.');
  return structuredClone(resultado);
 };
}

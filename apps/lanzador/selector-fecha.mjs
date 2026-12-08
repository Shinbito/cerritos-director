// Elegir partido POR FECHA (pestaña YouTube y planilla): calendario con los días que tienen partidos marcados y, al
// elegir un día, sólo sus partidos como tarjetas (escudos, hora, edición/jornada, estado). Se mantiene el filtro por
// equipo; los partidos sin fecha en la liga van al grupo «Sin fecha». La parte de datos (fechaDe, agruparPorFecha,
// diaPorDefecto) es pura y se prueba en Node; crearSelectorFecha() arma el DOM en el navegador.
export const SIN_FECHA='sin-fecha';
const ZONA='America/Santiago';
const DIAS=['lu','ma','mi','ju','vi','sá','do'],MESES=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
export const normalizarEquipo=s=>String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const ISO=/^(\d{4})-(\d{2})-(\d{2})/;
// Día (AAAA-MM-DD, hora de Chile) del partido: fecha_hora, fecha, dia o, si ya se jugó, finalizado_en. null = sin fecha.
export function fechaDe(p){
 for(const v of [p?.fecha_hora,p?.fecha,p?.dia,p?.finalizado_en]){if(v==null||v==='')continue;const s=String(v).trim();if(!ISO.test(s))continue;
  // con zona (Z o ±hh:mm) se pasa a la hora de Chile; sin zona ya es hora local de la liga
  if(/T\d{2}:\d{2}.*(Z|[+-]\d{2}:?\d{2})$/i.test(s)){const d=new Date(s);if(Number.isFinite(d.getTime()))return d.toLocaleDateString('sv-SE',{timeZone:ZONA});}
  return s.slice(0,10);}
 return null;}
export function horaDe(p){const s=String(p?.fecha_hora||'').trim();if(!/T\d{2}:\d{2}/.test(s))return null;
 if(/(Z|[+-]\d{2}:?\d{2})$/i.test(s)){const d=new Date(s);if(Number.isFinite(d.getTime()))return d.toLocaleTimeString('es-CL',{timeZone:ZONA,hour:'2-digit',minute:'2-digit',hour12:false});}
 return s.slice(11,16);}
export const hoyChile=(ahora=new Date())=>ahora.toLocaleDateString('sv-SE',{timeZone:ZONA});
// Filtro por equipo, edición o jornada (sin tildes ni mayúsculas).
export function filtrarPartidos(lista,q){const n=normalizarEquipo(q);if(!n)return [...lista];return lista.filter(p=>normalizarEquipo([p.equipo_local,p.equipo_visitante,'ed'+(p.edicion??''),'edicion'+(p.edicion??''),p.etapa,p.fase,p.id].join(' ')).includes(n));}
// [{fecha:'AAAA-MM-DD'|null, partidos:[...]}] por día ascendente; «Sin fecha» al final. Dentro del día por hora y N°.
export function agruparPorFecha(lista){const m=new Map();for(const p of lista||[]){const f=fechaDe(p);if(!m.has(f))m.set(f,[]);m.get(f).push(p);}
 const orden=(a,b)=>String(horaDe(a)||'99').localeCompare(String(horaDe(b)||'99'))||(Number(a.numero_partido)||0)-(Number(b.numero_partido)||0)||(Number(a.id)||0)-(Number(b.id)||0);
 const grupos=[...m].filter(([f])=>f).sort(([a],[b])=>a.localeCompare(b)).map(([fecha,partidos])=>({fecha,partidos:partidos.sort(orden)}));
 if(m.has(null))grupos.push({fecha:null,partidos:m.get(null).sort(orden)});return grupos;}
// [{edicion, jornadas:[{nombre, partidos:[...]}]}]: edición más nueva primero; jornadas por número y después las demás
// (semifinal, final…) por fecha. Partidos sin edición van al final.
export function agruparPorJornada(lista){const eds=new Map();for(const p of lista||[]){const e=p.edicion==null?'':String(p.edicion),n=String(p.etapa||p.fase||'Sin jornada');if(!eds.has(e))eds.set(e,new Map());const m=eds.get(e);if(!m.has(n))m.set(n,[]);m.get(n).push(p);}
 const num=s=>{const m=/(?:jornada|fecha)\D*(\d+)/i.exec(s);return m?+m[1]:Infinity;},dia=ps=>ps.map(p=>fechaDe(p)||'9999').sort()[0];
 const val=e=>e===''?-Infinity:Number(String(e).match(/\d+/)?.[0]??-1);
 return [...eds].sort(([a],[b])=>{const x=val(a),y=val(b);return x===y?a.localeCompare(b):y-x;}).map(([edicion,m])=>({edicion,jornadas:[...m].map(([nombre,ps])=>({nombre,partidos:agruparPorFecha(ps).flatMap(g=>g.partidos)}))
  .sort((a,b)=>{const x=num(a.nombre),y=num(b.nombre);return x!==y?x-y:dia(a.partidos).localeCompare(dia(b.partidos))||a.nombre.localeCompare(b.nombre,'es',{numeric:true});})}));}
// Día que se muestra al abrir: hoy si tiene partidos; si no, el último día con partidos antes de hoy; si no hay, el
// primero que viene; sólo partidos sin fecha => SIN_FECHA. null si no hay nada.
export function diaPorDefecto(grupos,hoy=hoyChile()){const dias=grupos.filter(g=>g.fecha).map(g=>g.fecha);
 if(dias.includes(hoy))return hoy;const antes=dias.filter(d=>d<hoy);if(antes.length)return antes.at(-1);if(dias.length)return dias[0];return grupos.length?SIN_FECHA:null;}
export function textoDia(fecha){if(!fecha||fecha===SIN_FECHA)return 'Sin fecha';const [a,m,d]=fecha.split('-').map(Number),dt=new Date(Date.UTC(a,m-1,d,12));
 return dt.toLocaleDateString('es-CL',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});}
const ESTADOS={no_jugado:'Por jugar',sin_iniciar:'Por jugar',pendiente:'Por jugar',en_vivo:'En vivo',corriendo:'En vivo',finalizado:'Finalizado',suspendido:'Suspendido'};
export const textoEstado=p=>p.transmision_en_vivo?'En vivo':ESTADOS[p.estado_partido]||ESTADOS[p.estado]||(p.estado_partido?String(p.estado_partido):'');
// Celdas de un mes (lunes primero): [{fecha|null, dia|null}] de 4-6 semanas.
export function celdasMes(anio,mes){const primero=new Date(Date.UTC(anio,mes,1)),dias=new Date(Date.UTC(anio,mes+1,0)).getUTCDate(),vacio=(primero.getUTCDay()+6)%7,c=[];
 for(let i=0;i<vacio;i++)c.push({fecha:null,dia:null});for(let d=1;d<=dias;d++)c.push({fecha:`${anio}-${String(mes+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`,dia:d});while(c.length%7)c.push({fecha:null,dia:null});return c;}

// ---------- DOM (navegador) ----------
// cont: elemento donde va el selector. cargar({pruebas}) => lista de la liga. alElegir(partido) al pulsar una tarjeta.
// escudos(): mapa equipo normalizado -> URL (opcional). Devuelve {recargar, elegido, poner(lista), dia}.
export function crearSelectorFecha({cont,cargar,alElegir,escudos=async()=>({}),error=()=>{},pruebas=false,titulo='Partido',hoy=hoyChile,jornadas=false}){
 const raiz=document.createElement('div');raiz.className='selector-fecha';
 raiz.innerHTML=`<div class="sf-barra">${jornadas?'<span class="sf-modos"><button type="button" data-sf="porjornada">Edición y jornada</button><button type="button" data-sf="pordia">Calendario</button></span>':''}<button type="button" data-sf="actualizar">Actualizar fixture</button><label class="sf-check"><input type="checkbox" data-sf="pruebas"${pruebas?' checked':''}> PRUEBA APP</label><input data-sf="filtro" placeholder="Filtrar por equipo, edición o jornada" aria-label="Filtrar ${titulo.toLowerCase()} por equipo"></div>
 <div class="sf-jornadas" hidden><div class="sf-chips" data-ediciones aria-label="Edición"></div><div class="sf-chips" data-jornadas aria-label="Jornada"></div></div>
 <div class="sf-cuerpo"><div class="sf-calendario" aria-label="Días con partidos"><div class="sf-mes"><button type="button" data-sf="mes-" aria-label="Mes anterior">‹</button><strong></strong><button type="button" data-sf="mes+" aria-label="Mes siguiente">›</button></div><div class="sf-semana">${DIAS.map(d=>`<span>${d}</span>`).join('')}</div><div class="sf-dias" role="grid"></div><div class="sf-atajos"><button type="button" data-sf="hoy">Hoy</button><button type="button" data-sf="ultimo">Último con partidos</button><button type="button" data-sf="sinfecha" hidden>Sin fecha</button></div></div>
 <div class="sf-lista"><h4 class="sf-titulo" role="status"></h4><div class="sf-tarjetas"></div></div></div>`;
 cont.append(raiz);const $=s=>raiz.querySelector(s);
 let lista=[],grupos=[],dia=null,mes=null,elegido=null,logos={},modo=jornadas?'jornada':'dia',edicion=null,jornada=null,fallo=null;
 const visibles=()=>agruparPorFecha(filtrarPartidos(lista,$('[data-sf="filtro"]').value));
 const conDia=f=>grupos.find(g=>(g.fecha||SIN_FECHA)===f);
 function irA(f){dia=f;if(f&&f!==SIN_FECHA){const [a,m]=f.split('-').map(Number);mes={anio:a,mes:m-1};}pintar();}
 function escudo(nombre,url){const u=url||logos[normalizarEquipo(nombre)];if(!u)return Object.assign(document.createElement('span'),{className:'sf-escudo sf-sin',textContent:String(nombre||'?').trim().slice(0,1).toUpperCase()});const i=document.createElement('img');i.className='sf-escudo';i.alt='';i.loading='lazy';i.src=u;i.onerror=()=>i.replaceWith(Object.assign(document.createElement('span'),{className:'sf-escudo sf-sin',textContent:String(nombre||'?').trim().slice(0,1).toUpperCase()}));return i;}
 function tarjeta(p){const b=document.createElement('button');b.type='button';b.className='sf-tarjeta'+(String(elegido)===String(p.id)?' sel':'')+(p.es_prueba?' prueba':'');b.dataset.id=p.id;
  const est=textoEstado(p),hora=horaDe(p),marcador=Number.isFinite(+p.goles_local)&&Number.isFinite(+p.goles_visitante)&&/final|vivo/i.test(est)?`${p.goles_local} – ${p.goles_visitante}`:'vs';
  const eq=(n,u)=>{const d=document.createElement('span');d.className='sf-equipo';d.append(escudo(n,u),Object.assign(document.createElement('strong'),{textContent:n||'?'}));return d;};
  const centro=Object.assign(document.createElement('span'),{className:'sf-vs',textContent:marcador});
  const pie=Object.assign(document.createElement('small'),{className:'sf-pie',textContent:[hora,p.edicion!=null&&p.edicion!==''?'Ed. '+p.edicion:null,p.etapa||p.fase,p.numero_partido?'Partido '+p.numero_partido:null,'#'+p.id].filter(Boolean).join(' · ')});
  const e=Object.assign(document.createElement('span'),{className:'sf-estado sf-'+normalizarEquipo(est||'x'),textContent:(p.es_prueba?'PRUEBA · ':'')+(est||'')});
  b.append(eq(p.equipo_local,p.logo_local),centro,eq(p.equipo_visitante,p.logo_visita),pie,e);
  b.onclick=()=>{elegido=p.id;pintar();Promise.resolve(alElegir?.(p)).catch(error);};return b;}
 const chip=(texto,sel,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=texto;b.className='sf-chip'+(sel?' sel':'');b.onclick=fn;return b;};
 const sinLista=()=>fallo?'No se pudieron traer los partidos: '+fallo:'Pulsa «Actualizar fixture» para traer los partidos de la liga.';
 // Edición (la más nueva ya viene elegida) -> jornada -> tarjeta del partido. Parte en la jornada del día por defecto.
 function pintarJornadas(){const eds=agruparPorJornada(filtrarPartidos(lista,$('[data-sf="filtro"]').value)),cerca=new Set(conDia(diaPorDefecto(grupos,hoy()))?.partidos||[]);
  let e=eds.find(x=>x.edicion===edicion)||eds.find(x=>x.jornadas.some(j=>j.partidos.some(p=>cerca.has(p))))||eds[0];
  const js=e?.jornadas||[],j=js.find(x=>x.nombre===jornada)||js.find(x=>x.partidos.some(p=>cerca.has(p)))||js.at(-1);
  $('[data-ediciones]').replaceChildren(...eds.map(x=>chip(x.edicion===''?'Sin edición':/^\d+$/.test(x.edicion)?'Edición '+x.edicion:x.edicion,x===e,()=>{edicion=x.edicion;jornada=null;pintar();})));
  $('[data-jornadas]').replaceChildren(...js.map(x=>chip(x.nombre,x===j,()=>{edicion=e.edicion;jornada=x.nombre;pintar();})));
  $('.sf-titulo').textContent=!lista.length?sinLista():!j?'Ningún partido con ese filtro.':`${j.nombre} · ${j.partidos.length} partido(s)`;
  $('.sf-tarjetas').replaceChildren(...(j?j.partidos.map(tarjeta):[]));}
 function pintar(){grupos=visibles();if(jornadas){const pj=modo==='jornada';$('.sf-jornadas').hidden=!pj;raiz.classList.toggle('por-jornada',pj);$('[data-sf="porjornada"]').classList.toggle('sel',pj);$('[data-sf="pordia"]').classList.toggle('sel',!pj);if(pj)return pintarJornadas();}if(dia&&!conDia(dia))dia=diaPorDefecto(grupos,hoy());if(!dia)dia=diaPorDefecto(grupos,hoy());
  if(!mes){const f=dia&&dia!==SIN_FECHA?dia:hoy();const [a,m]=f.split('-').map(Number);mes={anio:a,mes:m-1};}
  $('.sf-mes strong').textContent=MESES[mes.mes]+' '+mes.anio;const hoyF=hoy();
  $('.sf-dias').replaceChildren(...celdasMes(mes.anio,mes.mes).map(c=>{if(!c.fecha)return Object.assign(document.createElement('span'),{className:'sf-dia vacio'});const g=conDia(c.fecha),b=document.createElement('button');b.type='button';
   b.className='sf-dia'+(g?' con':'')+(c.fecha===dia?' sel':'')+(c.fecha===hoyF?' hoy':'');b.textContent=c.dia;b.disabled=!g;b.title=g?`${g.partidos.length} partido(s) · ${textoDia(c.fecha)}`:textoDia(c.fecha);
   if(g){const n=document.createElement('i');n.textContent=g.partidos.length;b.append(n);b.onclick=()=>irA(c.fecha);}return b;}));
  const sf=conDia(SIN_FECHA);$('[data-sf="sinfecha"]').hidden=!sf;if(sf)$('[data-sf="sinfecha"]').textContent=`Sin fecha (${sf.partidos.length})`;$('[data-sf="sinfecha"]').classList.toggle('sel',dia===SIN_FECHA);
  const g=dia?conDia(dia):null;$('.sf-titulo').textContent=!lista.length?sinLista():!g?'Ningún partido con ese filtro.':`${textoDia(dia)} · ${g.partidos.length} partido(s)`;
  $('.sf-tarjetas').replaceChildren(...(g?g.partidos.map(tarjeta):[]));}
 async function recargar(){try{lista=await cargar({pruebas:$('[data-sf="pruebas"]').checked});if(!Array.isArray(lista))lista=[];fallo=null;}catch(e){lista=[];fallo=e.message;pintar();throw e;}
  escudos().then(m=>{logos=m||{};pintar();}).catch(()=>{});dia=null;mes=null;pintar();return lista;}
 raiz.addEventListener('click',e=>{const b=e.target.closest('[data-sf]');if(!b)return;const k=b.dataset.sf;
  if(k==='actualizar')recargar().catch(error);
  else if(k==='porjornada'||k==='pordia'){modo=k==='porjornada'?'jornada':'dia';pintar();}
  else if(k==='mes-'||k==='mes+'){const d=new Date(Date.UTC(mes.anio,mes.mes+(k==='mes+'?1:-1),1));mes={anio:d.getUTCFullYear(),mes:d.getUTCMonth()};pintar();}
  else if(k==='hoy'){const h=hoy();if(conDia(h))irA(h);else{const [a,m]=h.split('-').map(Number);mes={anio:a,mes:m-1};pintar();$('.sf-titulo').textContent=textoDia(h)+' · sin partidos hoy';}}
  else if(k==='ultimo'){const d=grupos.filter(g=>g.fecha&&g.fecha<=hoy()).at(-1)?.fecha||grupos.filter(g=>g.fecha).at(-1)?.fecha;if(d)irA(d);}
  else if(k==='sinfecha')irA(SIN_FECHA);});
 raiz.addEventListener('change',e=>{if(e.target.matches('[data-sf="pruebas"]')){e.stopPropagation();recargar().catch(error);}});
 $('[data-sf="filtro"]').addEventListener('input',()=>pintar());
 pintar();
 return {recargar,get vacio(){return !lista.length;},poner(l){lista=Array.isArray(l)?l:[];dia=null;mes=null;pintar();},get elegido(){return elegido;},set elegido(v){elegido=v;pintar();},get dia(){return dia;},irA,get pruebas(){return $('[data-sf="pruebas"]').checked;},raiz};
}

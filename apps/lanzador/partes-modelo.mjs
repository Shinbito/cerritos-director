// Compartido entre el navegador y Node: nombres y orden del fixture.
// Nombre de toda grabación de un partido en vivo (iPhones, tramos, cápsulas, OBS, clips):
//   "<fecha> <local> vs <visita> - <1T|2T> parte <n> - <camara>.mp4"  ej. "2026-11-10 Pulmone Sucio vs Cuervos - 1T parte 1 - gimbal.mp4"
// Se aceptan también los nombres antiguos "… - 1T.mp4" y "… - 1T (2).mp4".
// Corte de señal en el vivo: "… - 1T parte 1 - gimbal iPhone 1 pieza 2.mp4" es la 2.ª pieza de la parte 1 (en-vivo-media.mjs).
const RE_PARTE=/ - ([12])T(?: \((\d+)\)| parte (\d+))?(?: - .+?)?(?: \(\d+\))?\.[^.]+$/i,RE_PIEZA=/ pieza (\d+)(?=(?: \(\d+\))?\.[^.]+$)/i;
export function sugerirPartes(nombres){
 const pieza=n=>Number(RE_PIEZA.exec(n)?.[1]||1),sinPieza=n=>RE_PIEZA.test(n)?n.replace(/ pieza \d+(?: \(\d+\))?(?=\.[^.]+$)/i,''):n;
 // la pieza 1 (sin " pieza n") va antes que la 2, aunque " " ordene antes que "."
 const l=[...nombres].sort((a,b)=>sinPieza(a).localeCompare(sinPieza(b),'es',{numeric:true})||pieza(a)-pieza(b)||a.localeCompare(b,'es',{numeric:true})).map(nombre=>{
  const m=RE_PARTE.exec(nombre);
  return {nombre,periodo:m?Number(m[1]):null,segmento:m?Number(m[2]||m[3]||1):null,pieza:m?pieza(nombre):1};
 });
 // Cada pieza extra ocupa su propio orden: parte 1, parte 1 pieza 2, parte 2 -> 1, 2, 3. Sin piezas, el orden es la parte.
 const corrido=l.map(x=>x.periodo?l.filter(y=>y.periodo===x.periodo&&y.pieza>1&&(y.segmento<x.segmento||(y.segmento===x.segmento&&y.pieza<=x.pieza))).length:0);
 return l.map(({pieza,...x},i)=>({...x,segmento:x.segmento==null?null:x.segmento+corrido[i]}));
}
// Texto seguro para un nombre de archivo en Windows, macOS, OBS (%) y URLs (#): conserva tildes y Ñ (NFC).
export function limpiarNombre(s,max=50){
 return String(s??'').normalize('NFC').replace(/[<>:"/\\|?*%#\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,max).replace(/[. ]+$/,'').trim();
}
const z=n=>String(n).padStart(2,'0');
export const fechaLocal=(d=new Date())=>`${d.getFullYear()}-${z(d.getMonth()+1)}-${z(d.getDate())}`;
// p: partido en vivo (liga.actual/fixture). Sin partido elegido o sin equipos: null (se deja el nombre de siempre).
export function nombreGrabacion(p,{periodo=1,parte=1,camara='',fecha=null,ext='.mp4'}={}){
 if(p?.fixture_id==null||p?.fixture_id===''||!p.equipo_local||!p.equipo_visitante)return null;
 const local=limpiarNombre(p.equipo_local),visita=limpiarNombre(p.equipo_visitante);if(!local||!visita)return null;
 const f=/^\d{4}-\d{2}-\d{2}/.test(String(p.fecha||''))?String(p.fecha).slice(0,10):fechaLocal(fecha instanceof Date?fecha:new Date(fecha??Date.now()));
 const cam=limpiarNombre(camara,40),n=Number.isInteger(parte)&&parte>0?parte:1;
 return `${f} ${local} vs ${visita} - ${periodo===2?'2T':'1T'} parte ${n}${cam?' - '+cam:''}${ext}`;
}
// Nunca pisar: "x.mp4" -> "x (2).mp4", "x (3).mp4"... existe(nombre) dice si ya está ocupado.
export function nombreLibre(nombre,existe){
 if(!existe(nombre))return nombre;const i=nombre.lastIndexOf('.'),base=i>0?nombre.slice(0,i):nombre,ext=i>0?nombre.slice(i):'';
 for(let n=2;;n++){const otro=`${base} (${n})${ext}`;if(!existe(otro))return otro;}
}
export function nombreParte(p,a){
 if(!p?.fixture_id||!p.equipo_local||!p.equipo_visitante)throw Error('Faltan los nombres oficiales del fixture.');
 const fecha=String(p.fecha||'').slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(fecha))throw Error('El fixture no tiene fecha. Carga el partido de la liga.');
 if(![1,2].includes(a.periodo)||!Number.isInteger(a.segmento)||a.segmento<1)throw Error('Asigna tiempo y orden a cada parte.');
 return nombreGrabacion(p,{periodo:a.periodo,parte:a.segmento,camara:a.camara||''});
}
export function validarPartes(partes,{completos=true}={}){
 for(const a of partes)if(![1,2].includes(a.periodo)||!Number.isInteger(a.segmento)||a.segmento<1)throw Error('Asigna tiempo y orden a cada parte.');
 for(const periodo of [1,2]){const lista=partes.filter(a=>a.periodo===periodo).sort((a,b)=>a.segmento-b.segmento);if(!lista.length){if(completos)throw Error('Falta '+periodo+'T.');continue;}if(lista.some((a,i)=>a.segmento!==i+1))throw Error('El orden de '+periodo+'T debe ser 1, 2, 3… sin repetidos.');}
 return [...partes].sort((a,b)=>a.periodo-b.periodo||a.segmento-b.segmento);
}

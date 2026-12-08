// Botón «Gol» del Director: equipo → jugador → asistencia. Usa la misma planilla y la misma orden que el ⚽ de la planilla.
// hace: milisegundos desde que se pulsó «Gol»; el clip termina según ese momento y no según cuánto se tardó en elegir.
export function pasosGol(planilla,{lado=null,jugador=null}={}){
 const equipos=planilla?.equipos||{};if(!lado)return Object.entries(equipos).map(([id,e])=>({id,texto:e.nombre}));
 const registro=id=>(planilla.goles||[]).some(g=>g.jugador_id===id)||(planilla.tarjetas||[]).some(t=>t.jugador_id===id);
 const todos=equipos[lado]?.jugadores||[],juegan=todos.filter(j=>j.jugo||registro(j.id)),l=juegan.length?juegan:todos;
 return l.filter(j=>j.id!==jugador).map(j=>({id:j.id,texto:(j.numero==null||j.numero===''?'':'#'+j.numero+' ')+j.nombre}));}
export function iniciarGol({api,error,boton,alGuardar=()=>{},ahora=()=>performance.now()}){
 const d=document.createElement('dialog');d.className='gol-rapido';d.setAttribute('aria-label','Anotar gol');document.body.append(d);
 let pulsado=0,p=null,pl=null;
 function mostrar(titulo,opciones,volver){const h=document.createElement('h2');h.textContent=titulo;const caja=document.createElement('div');caja.className='gol-opciones';
  for(const [texto,fn,clase] of opciones){const b=boton(texto,fn);if(clase)b.className=clase;caja.append(b);}
  const pie=document.createElement('div');pie.className='barra';if(volver)pie.append(boton('← Volver',volver));pie.append(boton('Cancelar',()=>d.close()));d.replaceChildren(h,caja,pie);caja.querySelector('button')?.focus();}
 let guardando=false;
 async function guardar(datos){if(guardando)return;guardando=true;d.querySelectorAll('button').forEach(b=>b.disabled=true);
  try{await api('/liga/gol',{fixture_id:p.fixture_id,periodo:p.periodo,hace:Math.round(ahora()-pulsado),...datos});d.close();alGuardar();}
  catch(e){error(e);d.querySelectorAll('button').forEach(b=>b.disabled=false);}finally{guardando=false;}}
 const equipo=()=>mostrar('¿Qué equipo hizo el gol?',pasosGol(pl).map(o=>[o.texto,()=>jugador(o.id),'gol-equipo']));
 const jugador=lado=>mostrar('Gol de '+pl.equipos[lado].nombre+': ¿quién lo hizo?',[...pasosGol(pl,{lado}).map(o=>[o.texto,()=>asistencia(lado,o)]),['Autor desconocido',()=>guardar({lado}),'discreto']],equipo);
 const asistencia=(lado,j)=>mostrar('Gol de '+j.texto+': ¿asistencia?',[['Sin asistencia',()=>guardar({jugador_id:j.id}),'principal'],...pasosGol(pl,{lado,jugador:j.id}).map(o=>[o.texto,()=>guardar({jugador_id:j.id,asistencia_id:o.id})])],()=>jugador(lado));
 return async()=>{if(d.open)return;pulsado=ahora();const r=await api('/liga/planilla');if(!r.sesion?.conectado)throw Error('Inicia sesión en la planilla para anotar goles.');if(!r.partido||!r.planilla)throw Error('Elige un partido en la planilla.');p=r.partido;pl=r.planilla;equipo();d.showModal();};
}

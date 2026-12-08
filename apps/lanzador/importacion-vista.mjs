// Paso 1 de la pestaña YouTube: elegir el partido en dos clics (jornada -> partido, o día del calendario -> partido).
import {crearSelectorFecha,fechaDe,hoyChile} from './selector-fecha.mjs';
export function iniciarImportacion({root,api,error,recargar}){
 const panel=document.createElement('details');panel.className='importar-partido';panel.open=true;
 panel.innerHTML='<summary><strong>Partido</strong> <span class="fixture-elegido" role="status">Elige la jornada y pulsa el partido</span></summary><div class="sf-montaje"></div>';
 root.prepend(panel);const $=s=>root.querySelector(s);$('[data-fecha]').value=hoyChile();let cerrado=false;
 const cargarPartido=async(id,fecha)=>{if(!id)throw Error('Escribe el ID del partido.');await api('/partido-completo/elegir',{fixture_id:id,fecha:fecha||$('[data-fecha]').value});await recargar();panel.open=false;};
 const selector=crearSelectorFecha({cont:panel.querySelector('.sf-montaje'),titulo:'Partido para YouTube',jornadas:true,error,cargar:({pruebas})=>api('/liga/partidos'+(pruebas?'?pruebas=1':'')),escudos:()=>api('/liga/escudos'),alElegir:p=>cargarPartido(p.id,fechaDe(p))});
 panel.addEventListener('change',e=>e.stopPropagation());
 $('[data-elegir]').onclick=()=>cargarPartido($('[data-fixture-id]').value.trim()).catch(error);
 // La lista se trae sola; si falla (sin conexión o sin sesión todavía) se vuelve a intentar con la pestaña a la vista.
 let trayendo=false;const traer=async()=>{if(trayendo)return;trayendo=true;try{await selector.recargar();}catch{}finally{trayendo=false;}};
 traer();setInterval(()=>{if(!document.hidden&&panel.offsetParent&&panel.open&&selector.vacio)traer();},15000);
 return {selector,actualizar(j){if(String(selector.elegido)!==String(j.fixture_id))selector.elegido=j.fixture_id;
  if(!cerrado){cerrado=true;panel.open=false;}
  const p=j.partido;panel.querySelector('.fixture-elegido').textContent=[`${p.equipo_local} vs ${p.equipo_visitante}`,p.edicion?'Edición '+p.edicion:null,p.etapa||p.fase,p.fecha].filter(Boolean).join(' · ')+' (pulsa para cambiar)';}};
}

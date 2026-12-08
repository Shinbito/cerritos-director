// Lado de la cabina: abre la pestaña YouTube en otra ventana y, mientras esté abierta, la bloquea aquí. El editor guarda
// solo y cada ventana tiene su copia de la línea de tiempo: con las dos activas una pisaría lo editado en la otra.
export const CANDADO='cerritos-youtube-ventana',RUTA='/youtube-ventana',NOMBRE='cerritosYoutube';
export function iniciarVentanaYoutube({panel,completo,error,abrir=(u,n)=>window.open(u,n),locks=navigator.locks,ahora=Date.now,cada=f=>setInterval(f,1000),esperar=ms=>new Promise(r=>setTimeout(r,ms))}){
 const $=s=>panel.querySelector(s),boton=$('[data-yt-ventana]'),aviso=$('[data-yt-aviso]'),editor=$('#partidoCompleto');
 let w=null,fuera=false,gracia=0,ocupado=false;
 function pintar(v){fuera=v;editor.hidden=v;aviso.hidden=!v;boton.textContent=v?'Ir a la ventana de YouTube':'↗ Abrir en otra ventana';if(v)editor.querySelectorAll('video').forEach(x=>x.pause());}
 async function revisar(){if(ocupado)return;ocupado=true;try{
  const abierta=(await locks.query()).held.some(l=>l.name===CANDADO);
  if(abierta){gracia=0;if(!fuera)pintar(true);}
  // Se cerró: se espera el último guardado y se vuelve a leer todo antes de mostrar el editor aquí.
  else if(fuera&&ahora()>=gracia){await esperar(700);await completo.recargar();pintar(false);}
 }catch(e){error(e);}finally{ocupado=false;}}
 boton.onclick=async()=>{try{
  if(fuera){if(!w||w.closed)w=abrir('',NOMBRE);w?.focus();return;}
  // Primero se bloquea aquí y se guarda lo pendiente; después la otra ventana lo lee.
  gracia=ahora()+10000;pintar(true);await completo.guardarYa();w=abrir(RUTA,NOMBRE);
  if(!w){gracia=0;pintar(false);throw Error('No se pudo abrir la ventana de YouTube.');}
 }catch(e){error(e);}};
 cada(revisar);revisar();return {revisar,get fuera(){return fuera;}};
}

// Reproductor compartido para VAR y recortes, con controles nativos y atajos.
// flechasCuadro (VAR): ← → avanzan UN cuadro (mantener apretado = cámara lenta) y Mayús+← → saltan 5 s.
// Zoom: Option + / Option − / Option 0 (o doble clic para volver); con zoom se arrastra la imagen con el mouse.
let ultimoZoom=null;
export function crearReproductor({src='',fps=null,flechasCuadro=false}={}){
 const elemento=document.createElement('div');elemento.className='reproductor';
 const video=document.createElement('video');video.controls=true;video.playsInline=true;video.preload='metadata';if(src)video.src=src;
 const controles=document.createElement('div');controles.className='barra controles-video';
 const velocidad=document.createElement('select');velocidad.setAttribute('aria-label','Velocidad de reproducción');
 for(const n of [.25,.5,1])velocidad.add(new Option(n+'×',n));velocidad.value='1';velocidad.onchange=()=>video.playbackRate=+velocidad.value;
 const tasa=document.createElement('span');tasa.className='suave';tasa.textContent=fps?Number(fps).toFixed(2)+' fps reales':'FPS sin medir';
 const ayuda=document.createElement('span');ayuda.className='suave';ayuda.textContent=flechasCuadro?'Espacio · ◀ ▶ un cuadro · Mayús ◀ ▶ 5 s · Option + / − zoom':'Espacio · ◀ ▶ 5 s · , . un cuadro · Option + / − zoom';
 const marco=document.createElement('div');marco.className='marco-video';marco.append(video);
 // Pantalla completa PROPIA (del marco, no del video): en la del navegador el zoom no se aplica. Botón ⛶ o tecla F.
 video.setAttribute('controlsList','nofullscreen');
 const completa=()=>{if(document.fullscreenElement===marco)document.exitFullscreen?.();else marco.requestFullscreen?.().catch(()=>{});};
 const bc=document.createElement('button');bc.type='button';bc.textContent='⛶ Pantalla completa';bc.title='Pantalla completa con zoom (tecla F; Esc para salir)';bc.onclick=completa;
 controles.append(velocidad,bc,tasa,ayuda);elemento.append(marco,controles);
 let z=1,tx=0,ty=0,arrastre=null;
 function aplicar(){if(!video.style)return;const m=(z-1)/2*100;tx=Math.max(-m,Math.min(m,tx));ty=Math.max(-m,Math.min(m,ty));video.style.transform=z>1?`translate(${tx}%,${ty}%) scale(${z})`:'';video.controls=z===1;marco.style.cursor=z>1?'grab':'';}
 function zoom(n){z=Math.max(1,Math.min(8,n));if(z===1)tx=ty=0;aplicar();}
 marco.addEventListener('pointerdown',e=>{if(z>1){arrastre={x:e.clientX,y:e.clientY,tx,ty};marco.setPointerCapture?.(e.pointerId);e.preventDefault();}});
 marco.addEventListener('pointermove',e=>{if(!arrastre)return;const r=marco.getBoundingClientRect();tx=arrastre.tx+(e.clientX-arrastre.x)/r.width*100;ty=arrastre.ty+(e.clientY-arrastre.y)/r.height*100;aplicar();});
 marco.addEventListener('pointerup',()=>arrastre=null);
 // Otras formas de zoom, por si el teclado no manda Option + (distribuciones distintas): botones, Option + rueda y pellizco.
 marco.addEventListener('wheel',e=>{if(!(e.altKey||e.ctrlKey))return;e.preventDefault();zoom(z*(e.deltaY<0?1.15:1/1.15));},{passive:false});
 for(const [t,f,n] of [['−',()=>zoom(z/1.5),'Alejar'],['＋',()=>zoom(z*1.5),'Acercar'],['1×',()=>zoom(1),'Quitar el zoom']]){const b=document.createElement('button');b.type='button';b.textContent=t;b.title=n+' (zoom)';b.setAttribute('aria-label',n);b.onclick=f;controles.append(b);}marco.addEventListener('dblclick',()=>{if(z>1)zoom(1);});
 const error=document.createElement('p');error.className='aviso';error.hidden=true;error.setAttribute('role','alert');elemento.append(error);
 video.onerror=()=>{error.hidden=false;error.textContent='No se pudo abrir el video. El clip guardado se conserva; revisa el archivo y vuelve a abrirlo.';};
 video.addEventListener('loadedmetadata',()=>error.hidden=true);
 function teclado(e){
  if(e.altKey&&!e.ctrlKey&&!e.metaKey){
   // Option cambia el carácter de la tecla (± en vez de +): se mira la tecla física. BracketRight/Slash = + y − del teclado español.
   const mas=['Equal','BracketRight','NumpadAdd','ArrowUp'].includes(e.code)||['+','±','≠','*'].includes(e.key),menos=['Minus','Slash','NumpadSubtract','ArrowDown'].includes(e.code)||['-','–','—'].includes(e.key),cero=['Digit0','Numpad0'].includes(e.code);
   if(mas||menos||cero){e.preventDefault();e.stopPropagation();zoom(cero?1:mas?z*1.5:z/1.5);}
   return;
  }
  if(e.target.closest('input,select,textarea,button')||e.ctrlKey||e.metaKey)return;
  if(e.key==='f'||e.key==='F'){e.preventDefault();e.stopPropagation();completa();return;}
  if(![' ','ArrowLeft','ArrowRight',',','.'].includes(e.key))return;
  e.preventDefault();e.stopPropagation();
  if(e.key===' '){if(video.paused)video.play().catch(()=>{});else video.pause();return;}
  const flecha=e.key.startsWith('Arrow'),atras=e.key==='ArrowLeft'||e.key===',',salto=flecha&&(flechasCuadro?e.shiftKey:true);
  const delta=(atras?-1:1)*(salto?5:1/(fps||60));
  if(!salto)video.pause();video.currentTime=Math.max(0,Math.min(video.duration||Infinity,video.currentTime+delta));
 }
 // La ventana de escritorio (main.cjs) pasa aquí Cmd + / − / 0: actúa el último reproductor creado, si está a la vista.
 ultimoZoom=k=>{if(!elemento.isConnected||!video.offsetParent)return false;zoom(k==='0'?1:k==='+'?z*1.5:z/1.5);return true;};
 if(typeof window!=='undefined')window.__zoomVideo=k=>!!ultimoZoom?.(k);
 // Zoom en % del video (sin las franjas negras del marco): así se ve igual en una pantalla de otra forma.
 const vista=()=>{const W=video.clientWidth||1,H=video.clientHeight||1,k=Math.min(W/(video.videoWidth||W),H/(video.videoHeight||H));return {z,x:tx*W/((video.videoWidth||W)*k),y:ty*H/((video.videoHeight||H)*k)};};
 return {elemento,video,teclado,velocidad,tasa,vista};
}

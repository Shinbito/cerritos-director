// Reproductor compartido para VAR y recortes, con controles nativos y atajos.
export function crearReproductor({src='',fps=null}={}){
 const elemento=document.createElement('div');elemento.className='reproductor';
 const video=document.createElement('video');video.controls=true;video.playsInline=true;video.preload='metadata';if(src)video.src=src;
 const controles=document.createElement('div');controles.className='barra controles-video';
 const velocidad=document.createElement('select');velocidad.setAttribute('aria-label','Velocidad de reproducción');
 for(const n of [.25,.5,1])velocidad.add(new Option(n+'×',n));velocidad.value='1';velocidad.onchange=()=>video.playbackRate=+velocidad.value;
 const tasa=document.createElement('span');tasa.className='suave';tasa.textContent=fps?Number(fps).toFixed(2)+' fps reales':'FPS sin medir';
 const ayuda=document.createElement('span');ayuda.className='suave';ayuda.textContent='Espacio · ◀ ▶ 5 s · , . un cuadro';
 controles.append(velocidad,tasa,ayuda);elemento.append(video,controles);
 const error=document.createElement('p');error.className='aviso';error.hidden=true;error.setAttribute('role','alert');elemento.append(error);
 video.onerror=()=>{error.hidden=false;error.textContent='No se pudo abrir el video. El clip guardado se conserva; revisa el archivo y vuelve a abrirlo.';};
 video.addEventListener('loadedmetadata',()=>error.hidden=true);
 function teclado(e){
  if(e.target.closest('input,select,textarea,button')||e.altKey||e.ctrlKey||e.metaKey)return;
  if(![' ','ArrowLeft','ArrowRight',',','.'].includes(e.key))return;
  e.preventDefault();e.stopPropagation();
  if(e.key===' '){if(video.paused)video.play().catch(()=>{});else video.pause();return;}
  const delta=e.key==='ArrowLeft'?-5:e.key==='ArrowRight'?5:(e.key===','?-1:1)/(fps||60);
  if(e.key===','||e.key==='.')video.pause();video.currentTime=Math.max(0,Math.min(video.duration||Infinity,video.currentTime+delta));
 }
 return {elemento,video,teclado,velocidad,tasa};
}

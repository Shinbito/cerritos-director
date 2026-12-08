// Transición entre CÁMARAS. El corte ocurre dentro de «Partido» (no cambia la escena de OBS), así que la transición de OBS no
// corre ahí y se veía un corte seco. Una capa propia muestra el último cuadro de la cámara que sale y lo desvanece sobre la nueva.
// Va debajo del marcador. Si algo falla o la capa no responde, el corte se hace igual y sin esperar.
export const FUENTE_FUNDIDO='Cerritos Transición';
export const HTML_FUNDIDO=`<!doctype html><meta charset="utf-8"><title>Transición</title><style>html,body{margin:0;background:transparent;overflow:hidden}img{position:fixed;inset:0;width:100%;height:100%;opacity:0}</style><img alt=""><script>
const i=document.querySelector('img');new EventSource('/fundido/eventos').onmessage=async e=>{const d=JSON.parse(e.data);
 if(d.foto){i.style.transition='none';i.src='/fundido/foto?'+d.foto;try{await i.decode();}catch{return;}i.style.opacity=1;requestAnimationFrame(()=>requestAnimationFrame(()=>fetch('/fundido/listo?'+d.foto)));}
 else{i.style.transition='opacity '+(d.ms||0)+'ms linear';i.style.opacity=0;}};</script>`;
export class Fundido{
 constructor({pedir,escena='Partido',url,log=()=>{},limite=450}){Object.assign(this,{pedir,escena,url,log,limite});this.oyentes=new Set();this.n=0;this.foto=null;this.listo=null;}
 avisar(d){for(const f of this.oyentes)f(d);}
 // Deja la capa lista en «Partido», justo debajo del marcador.
 async preparar(marcador){const p=this.pedir,sceneName=this.escena,inputName=FUENTE_FUNDIDO,inputSettings={url:this.url,width:1920,height:1080,fps_custom:true,fps:60,shutdown:false,restart_when_active:false,reroute_audio:false,css:''},items=async()=>(await p('GetSceneItemList',{sceneName})).sceneItems;
  if((await p('GetInputList')).inputs.some(i=>i.inputName===inputName)){await p('SetInputSettings',{inputName,inputSettings,overlay:true});if(!(await items()).some(i=>i.sourceName===inputName))await p('CreateSceneItem',{sceneName,sourceName:inputName});}
  else await p('CreateInput',{sceneName,inputName,inputKind:'browser_source',inputSettings,sceneItemEnabled:true});
  const l=await items(),yo=l.find(i=>i.sourceName===inputName),m=l.find(i=>i.sourceName===marcador),v=await p('GetVideoSettings');
  await p('SetSceneItemTransform',{sceneName,sceneItemId:yo.sceneItemId,sceneItemTransform:{alignment:5,boundsType:'OBS_BOUNDS_STRETCH',boundsWidth:v.baseWidth,boundsHeight:v.baseHeight,positionX:0,positionY:0}});
  await p('SetSceneItemIndex',{sceneName,sceneItemId:yo.sceneItemId,sceneItemIndex:l.length-1});if(m)await p('SetSceneItemIndex',{sceneName,sceneItemId:m.sceneItemId,sceneItemIndex:l.length-1});}
 // saliente: escena de la cámara que está al aire; cortar(): el corte real.
 async pasar(saliente,cortar){let ms=0;
  try{if(saliente&&this.oyentes.size&&(await this.pedir('GetCurrentProgramScene')).currentProgramSceneName===this.escena){const t=await this.pedir('GetCurrentSceneTransition');if(!t.transitionFixed&&!/cut/i.test(t.transitionKind||''))ms=Math.min(3000,t.transitionDuration||300);
    if(ms){const r=await this.pedir('GetSourceScreenshot',{sourceName:saliente,imageFormat:'jpg',imageWidth:1920,imageCompressionQuality:85});this.foto=Buffer.from(r.imageData.split(',').pop(),'base64');const n=++this.n;
     await new Promise(ok=>{const t=setTimeout(ok,this.limite);this.listo=x=>{if(+x===n){clearTimeout(t);ok();}};this.avisar({foto:n});});}}}
  catch(e){this.log('Transición: '+e.message);}
  try{return await cortar();}finally{if(this.foto){this.avisar({ms});this.foto=null;}}}
}
export function atenderFundido(q,r,{fundido:f}){const u=new URL(q.url,'http://127.0.0.1');if(q.method!=='GET'||u.pathname!=='/fundido'&&!u.pathname.startsWith('/fundido/'))return false;const ruta=u.pathname.slice(9);
 if(!ruta){r.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});r.end(HTML_FUNDIDO);}
 else if(ruta==='eventos'){r.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'});r.write(': listo\n\n');const o=d=>r.write('data: '+JSON.stringify(d)+'\n\n');f.oyentes.add(o);r.on('close',()=>f.oyentes.delete(o));}
 else if(ruta==='foto'&&f.foto){r.writeHead(200,{'Content-Type':'image/jpeg','Cache-Control':'no-store'});r.end(f.foto);}
 else if(ruta==='listo'){f.listo?.(u.search.slice(1));r.writeHead(204);r.end();}
 else{r.writeHead(404);r.end();}return true;}

// Un solo modelo, sin cola de imagenes: cada camara conserva solo la mas reciente.
const dormir=ms=>new Promise(r=>setTimeout(r,ms));
const ahora=()=>performance.now()/1000;
export function elegirCamara(camaras,gimbal,t,{maxAge=.65,maxFrameAge=.65,anterior=null}={}){
 const disponibles=camaras.filter(c=>c.latest&&!c.latest.frozen&&c.latest.n!==c.lastUsed&&t-c.latest.time<=maxFrameAge);
 const fijas=disponibles.filter(c=>c!==gimbal).sort((a,b)=>(a.ultimaDeteccion??-Infinity)-(b.ultimaDeteccion??-Infinity));
 const g=disponibles.includes(gimbal)?gimbal:null;
 // Una fija vencida por turno; entre dos fijas se atiende al gimbal si tiene imagen nueva.
 if(g&&anterior&&anterior!==gimbal)return g;
 const vencida=fijas.find(c=>t-(c.ultimaDeteccion??-Infinity)>=.6*maxAge);
 return vencida||g||(!gimbal?fijas[0]:null)||null;
}

// Preparar N+1 mientras infiere N. Solo hay dos tensores vivos y nunca dos inferencias.
export async function ejecutarInferencias({det,camaras,gimbal,cfg,procesar,seguir,alError=()=>{},reloj=ahora}){
 let anterior=null,estInf=30,estPrep=10,inferencias=0;
 const traer=async()=>{
  while(seguir()){
   const c=elegirCamara(camaras,gimbal,reloj(),{...cfg,anterior});
   if(!c){await dormir(3);continue;}
   const f=c.latest;c.lastUsed=f.n;c.ultimaDeteccion=f.time;anterior=c;
   try{const t=performance.now();const prep=await det.preparar(f.image);estPrep=.8*estPrep+.2*(performance.now()-t);
    return {c,f,prep,msPrep:performance.now()-t,preparadoEn:reloj()};
   }catch(e){alError(c,e);}
  }
  return null;
 };
 let pendiente=traer();
 try{while(seguir()){
  const v=await pendiente;if(!v)break;
  if(reloj()-v.f.time>cfg.maxFrameAge){pendiente=traer();continue;}
  // Una inferencia inesperadamente lenta puede dejar viejo el tensor ya preparado.
  // Preparar el ultimo cuadro cuesta menos que perseguir durante otra inferencia esa imagen atrasada.
  if(reloj()-v.preparadoEn>(cfg.maxPreparedWait??.05)){pendiente=traer();continue;}
  const msCola=Math.max(0,(reloj()-v.preparadoEn)*1000),t=performance.now(),inf=det.inferir(v.prep);
  // Dar tiempo a que llegue un cuadro mas nuevo antes de preparar el siguiente.
  pendiente=dormir(Math.max(0,estInf-estPrep-3)).then(traer);
  try{const d=await inf;const medida=performance.now()-t;estInf=inferencias++===0?medida:.8*estInf+.2*medida;await procesar(v.c,v.f,{...d,msPrep:v.msPrep,msCola});}
  catch(e){alError(v.c,e);}
 }}finally{await pendiente;}
}

// La primera orden que usa cada deteccion, no cada tick del gimbal.
export class LatenciaOrden{
 constructor(){this.pendiente=null;this.muestras=[];}
 observar(f){this.pendiente=f;}
 registrar(t,maxAge=.65){if(!this.pendiente)return;if(t-this.pendiente.time<=maxAge)this.muestras.push((t-this.pendiente.time)*1000);this.pendiente=null;}
 resumen(){const s=this.muestras.splice(0).sort((a,b)=>a-b);return {n:s.length,mediana_ms:s.length?Math.round(s[s.length>>1]):null,p90_ms:s.length?Math.round(s[Math.min(s.length-1,Math.floor(s.length*.9))]):null};}
}

// Estado del marcador chico de gol-obs.html (el de OBS/Kick) en un segundo del video. Sin dependencias: lo usan el
// quemado del video (marcador-html.mjs, Node) y la vista previa del editor (linea-vista.mjs, navegador), así lo que se
// ve al editar es exactamente lo que sale en el video.
// cfg (configMarcador de fuente-partido.mjs): {periodo, saque, base, pausas:[{desde,hasta,tipo}], fin, textoFin,
//   goles:[{lado:'local'|'visita', t}] (s del video), previos:{local,visita}}
const mmss=s=>{s=Math.max(0,Math.floor(s));return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');};
export const pausasOrden=cfg=>(cfg.pausas||[]).filter(p=>p.hasta>p.desde).map(p=>({...p,desde:Math.max(p.desde,cfg.saque),hasta:Math.max(p.hasta,cfg.saque)})).filter(p=>p.hasta>p.desde).sort((a,b)=>a.desde-b.desde);
export function relojEn(t,cfg){if(t<cfg.saque)return cfg.base||0;let c=t-cfg.saque;for(const p of pausasOrden(cfg))c-=Math.min(Math.max(t-p.desde,0),p.hasta-p.desde);return (cfg.base||0)+Math.max(0,c);}
export function videoDeReloj(c,cfg){let t=cfg.saque+Math.max(0,c-(cfg.base||0));for(const p of pausasOrden(cfg)){if(p.desde<t)t+=p.hasta-p.desde;else break;}return t;}
export function textoRelojEn(t,cfg){const p=pausasOrden(cfg).find(p=>t>=p.desde&&t<p.hasta);if(cfg.fin!=null&&t>=cfg.fin)return cfg.textoFin||'FINAL';if(p?.tipo==='var')return 'VAR';const txt=`${cfg.periodo===2?'2T':'1T'} ${mmss(relojEn(t,cfg))}`;return p?txt+' · PAUSA':txt;}
// Destello «GOL» del marcador chico: la misma curva de window.cuadro() en gol-obs.html (3 s).
export const destelloGol=p=>p<0||p>=3?0:p<.25?p/.25:p>2.6?(3-p)/.4:1;
// Estado en el segundo t del video: goles, texto del reloj, clases (quieto = punto gris sin latido; var = caja roja)
// y opacidad del destello GOL. Igual que textoReloj() de gol-obs.html: VAR y FINAL quedan con el punto quieto.
export function estadoMarcador(t,cfg){
 const goles=(cfg.goles||[]).filter(g=>Number.isFinite(g.t)&&g.t>=0),prev=cfg.previos||{};
 const gl=(prev.local||0)+goles.filter(g=>g.lado==='local'&&g.t<=t).length,gv=(prev.visita||0)+goles.filter(g=>g.lado==='visita'&&g.t<=t).length;
 const fin=cfg.fin!=null&&t>=cfg.fin,p=pausasOrden(cfg).find(p=>t>=p.desde&&t<p.hasta);
 const corriendo=!fin&&!p&&t>=(cfg.saque||0);
 const ultimo=Math.max(-Infinity,...goles.filter(g=>g.t<=t).map(g=>g.t));
 return {gl,gv,texto:textoRelojEn(t,cfg),quieto:!corriendo,var:!fin&&p?.tipo==='var',gol:Math.round(destelloGol(t-ultimo)*1000)/1000};
}
export const claveEstado=e=>[e.gl,e.gv,e.texto,e.quieto?1:0,e.var?1:0,e.gol].join('|');
// Código que se ejecuta DENTRO de gol-obs.html (render=1, ya con cargarDatos): pinta un estado en el marcador chico
// con los mismos elementos y clases de la página (no se dibuja nada propio).
export const SCRIPT_PAGINA=`window.__estadoMarcador=function(e){const $=id=>document.getElementById(id);
 $('mini').hidden=false;$('m-gl').textContent=e.gl;$('m-gv').textContent=e.gv;$('m-txt').textContent=e.texto;
 const r=$('m-reloj');r.classList.toggle('quieto',!!e.quieto);r.classList.toggle('var',!!e.var);$('m-gol').style.opacity=e.gol||0;};`;
// Datos del sitio (goles_obs: escudos, nombres cortos) + los del proyecto: goles y tarjetas salen SIEMPRE del proyecto (con
// los tiempos corregidos en el editor, aunque la liga no los acepte). Lo usan la vista previa, el quemado y los resúmenes.
export function unirDatos(sitio,propio){if(!sitio||!Array.isArray(propio?.goles))return sitio||propio;
 const mezclar=(mios,suyos)=>{const m=new Map((suyos||[]).map(x=>[String(x.id),x]));return mios.map(x=>({...m.get(String(x.id)),...Object.fromEntries(Object.entries(x).filter(([k,v])=>v!=null||k==='minuto'))}));};
 return {...sitio,goles:mezclar(propio.goles,sitio.goles),goles_local:Math.max(propio.goles_local||0,sitio.goles_local||0),goles_visitante:Math.max(propio.goles_visitante||0,sitio.goles_visitante||0),
  ...(propio.tarjetas_eventos?.length?{tarjetas_eventos:mezclar(propio.tarjetas_eventos,sitio.tarjetas_eventos)}:{})};}

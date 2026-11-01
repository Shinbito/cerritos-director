// Decide si los iPhones graban segun el cronometro del partido en la pagina de la liga (GET /api/en-vivo/timer del VPS).
// Reglas (del usuario, 01-11-2026):
//   corriendo (1T o 2T) -> grabar; pausado y var siguen grabando;
//   entretiempo -> detener a los 5 s (si vuelve a corriendo antes, no se detiene: alguien se equivoco al apretar)
//     => 2 archivos por partido, 1T y 2T;
//   finalizado, otro partido al aire o 3 respuestas seguidas sin partido -> detener y no volver a grabar ese partido;
//   var -> sacar clip del VAR (una vez por cada marca de VAR).
// Sin respuesta de la pagina (sin internet) no se cambia nada.
export const ESPERA_ENTRETIEMPO=5000,NULOS_PARA_DETENER=3;

export class Partido{
 constructor(){this.fixture=null;this.quiereGrabar=false;this.entretiempoDesde=0;this.sinPartido=0;this.ultimoVar='';this.terminados=new Set();}
 // t: respuesta del timer (null = no hay partido al aire). Devuelve {grabar: true|false|null (null = no tocar), var, eventos[]}
 paso(t,ahora,{autoGrabar=true,autoVar=true}={}){const ev=[];let hacerVar=false;
  if(this.fixture){
   if(!t){if(++this.sinPartido>=NULOS_PARA_DETENER)this.#terminar('ya no hay partido al aire',ev);}
   else{this.sinPartido=0;if(t.fixture_id!==this.fixture)this.#terminar('cambió el partido al aire',ev);
    else if(t.estado==='finalizado')this.#terminar('partido finalizado',ev);}}
  if(!this.fixture&&autoGrabar&&t&&t.estado==='corriendo'&&!this.terminados.has(t.fixture_id)){this.fixture=t.fixture_id;this.sinPartido=0;
   ev.push('partido: seguimiento de '+texto(t));}
  if(this.fixture&&t&&t.fixture_id===this.fixture){
   if(t.estado==='entretiempo'){if(!this.entretiempoDesde)this.entretiempoDesde=ahora;}else this.entretiempoDesde=0;
   const q=t.estado==='entretiempo'?ahora-this.entretiempoDesde<ESPERA_ENTRETIEMPO
    :['corriendo','pausado','var'].includes(t.estado)?true:this.quiereGrabar;
   if(q!==this.quiereGrabar){this.quiereGrabar=q;ev.push(q?`partido: grabar (${t.periodo===2?'2º':'1er'} tiempo)`:'partido: entretiempo, detener grabación');}}
  if(autoVar&&t&&t.estado==='var'){const k=t.fixture_id+'|'+(t.ultimo_cambio||'')+'|'+(t.var_equipo_activo||'');
   if(k!==this.ultimoVar){this.ultimoVar=k;hacerVar=true;ev.push('partido: VAR marcado en la página'+(t.var_equipo_activo?' ('+t.var_equipo_activo+')':''));}}
  return {grabar:this.fixture?this.quiereGrabar:(ev.some(e=>e.startsWith('partido: detener'))?false:null),var:hacerVar,eventos:ev};}
 // grabacion automatica apagada a mano: se deja de seguir este partido (el iPhone queda como esta)
 soltar(){if(this.fixture)this.terminados.add(this.fixture);this.fixture=null;this.quiereGrabar=false;this.entretiempoDesde=0;}
 get grabando(){return !!this.fixture&&this.quiereGrabar;}
 #terminar(motivo,ev){ev.push('partido: detener grabación ('+motivo+')');this.terminados.add(this.fixture);this.fixture=null;this.quiereGrabar=false;this.entretiempoDesde=0;}
}
export const texto=t=>t?`${t.equipo_local||'?'} vs ${t.equipo_visitante||'?'} · ${t.estado}${t.periodo?' (P'+t.periodo+')':''}`:'sin partido al aire';

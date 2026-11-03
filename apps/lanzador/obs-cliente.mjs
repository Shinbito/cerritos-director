// Cliente obs-websocket v5 PERSISTENTE (una conexion, pedidos + eventos, reconexion sola).
// Lo usa la grabacion limpia: necesita oir CurrentProgramSceneChanged / RecordStateChanged sin abrir
// una conexion por pedido (var.mjs obsPedir sigue igual para lo demas).
import {createHash} from 'node:crypto';
// Mascaras de eventos de obs-websocket 5 (EventSubscription)
export const EVENTOS={General:1,Config:2,Scenes:4,Inputs:8,Transitions:16,Filters:32,Outputs:64,SceneItems:128,MediaInputs:256,Vendors:512,Ui:1024};
export const autenticar=(password,{salt,challenge})=>{const h=s=>createHash('sha256').update(s).digest('base64');return h(h(password+salt)+challenge);};

export class ObsCliente {
 constructor({url='ws://127.0.0.1:4455',password=()=>process.env.OBS_PASSWORD||'',WebSocketImpl=globalThis.WebSocket,eventos=EVENTOS.Scenes|EVENTOS.Outputs|EVENTOS.SceneItems|EVENTOS.Vendors,espera=4000,reintentar=3000}={}){
  Object.assign(this,{url,password,WebSocketImpl,eventos,espera,reintentar});this.ws=null;this.listo=null;this.pendientes=new Map();this.n=0;this.oyentes=new Map();this.cerrado=false;this.timer=null;
 }
 get conectado(){return !!this.ws&&this.ws.readyState===1&&this.identificado;}
 on(evento,fn){if(!this.oyentes.has(evento))this.oyentes.set(evento,new Set());this.oyentes.get(evento).add(fn);return ()=>this.oyentes.get(evento).delete(fn);}
 #emitir(evento,datos){for(const k of [evento,'*'])for(const fn of this.oyentes.get(k)||[])try{fn(datos,evento);}catch{}}
 conectar(){
  if(this.listo)return this.listo;if(!this.WebSocketImpl)return Promise.reject(Error('Este Node no trae WebSocket: usa Node 22 o más nuevo.'));
  this.cerrado=false;this.identificado=false;
  this.listo=new Promise((ok,fallo)=>{let ws;try{ws=new this.WebSocketImpl(this.url);}catch(e){this.listo=null;return fallo(e);}this.ws=ws;
   const t=setTimeout(()=>{fallo(Error('OBS no respondió'));try{ws.close();}catch{}},this.espera);
   const fin=e=>{clearTimeout(t);this.identificado=false;if(this.ws===ws){this.ws=null;this.listo=null;}for(const p of this.pendientes.values()){clearTimeout(p.t);p.fallo(e);}this.pendientes.clear();fallo(e);this.#emitir('Desconectado',{error:e.message});if(!this.cerrado&&this.reintentar>0){clearTimeout(this.timer);this.timer=setTimeout(()=>this.conectar().catch(()=>{}),this.reintentar);this.timer.unref?.();}};
   ws.addEventListener('error',()=>{});
   ws.addEventListener('close',ev=>fin(Error(ev?.code===4009?'OBS rechazó la contraseña WebSocket.':'OBS cerró la conexión')));
   ws.addEventListener('message',ev=>{let m;try{m=JSON.parse(typeof ev.data==='string'?ev.data:ev.data.toString());}catch{return;}
    if(m.op===0){const d={rpcVersion:1,eventSubscriptions:this.eventos};if(m.d?.authentication)d.authentication=autenticar(this.password(),m.d.authentication);ws.send(JSON.stringify({op:1,d}));}
    else if(m.op===2){clearTimeout(t);this.identificado=true;ok(this);this.#emitir('Conectado',m.d||{});}
    else if(m.op===5)this.#emitir(m.d.eventType,m.d.eventData||{});
    else if(m.op===7){const p=this.pendientes.get(m.d.requestId);if(!p)return;this.pendientes.delete(m.d.requestId);clearTimeout(p.t);const s=m.d.requestStatus||{};
     if(s.result)p.ok(m.d.responseData||{});else{const e=Error(s.comment||('OBS rechazó '+m.d.requestType+' ('+s.code+')'));e.code=s.code;p.fallo(e);}}});
  });
  return this.listo;
 }
 async pedir(requestType,requestData={}){await this.conectar();return new Promise((ok,fallo)=>{const requestId=String(++this.n);
  const t=setTimeout(()=>{this.pendientes.delete(requestId);fallo(Error('OBS: tiempo agotado '+requestType));},this.espera);
  this.pendientes.set(requestId,{ok,fallo,t});this.ws.send(JSON.stringify({op:6,d:{requestType,requestId,requestData}}));});}
 cerrar(){this.cerrado=true;clearTimeout(this.timer);try{this.ws?.close();}catch{}this.ws=null;this.listo=null;}
}

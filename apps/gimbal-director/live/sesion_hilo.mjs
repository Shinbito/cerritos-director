import {Worker} from 'node:worker_threads';
// Interfaz de sesion minima para detector.mjs. No se crea ninguna sesion en el hilo principal.
export async function sesionEnHilo(ruta,opciones){
 const worker=new Worker(new URL('./inferencia_worker.mjs',import.meta.url),{workerData:{ruta,opciones}});
 const pendientes=new Map();let serial=0,fallo=null,terminado=false;
 const listo=await new Promise((ok,mal)=>{
  const fallar=e=>{fallo=e;mal(e);for(const p of pendientes.values())p.reject(e);pendientes.clear();};
  worker.on('error',fallar);worker.on('exit',code=>{if(!terminado)fallar(Error('Hilo ONNX cerrado ('+code+')'));});
  worker.on('message',m=>{if(m.listo)return ok(m);if(m.id==null&&m.error)return fallar(Error(m.error));
   const p=pendientes.get(m.id);if(!p)return;pendientes.delete(m.id);m.error?p.reject(Error(m.error)):p.resolve(m.salida);});
 });
 const pedir=mensaje=>{if(fallo)return Promise.reject(fallo);return new Promise((resolve,reject)=>{const id=++serial;pendientes.set(id,{resolve,reject});worker.postMessage({id,...mensaje});});};
 return {proveedor:listo.proveedor,session:{inputNames:listo.inputNames,outputNames:listo.outputNames,inputMetadata:listo.inputMetadata,
  run:feeds=>pedir({feeds:Object.fromEntries(Object.entries(feeds).map(([n,t])=>[n,{type:t.type,data:t.data,dims:t.dims}]))}),
  release:async()=>{if(terminado)return;try{await pedir({cerrar:true});}finally{terminado=true;await worker.terminate();}}
 }};
}

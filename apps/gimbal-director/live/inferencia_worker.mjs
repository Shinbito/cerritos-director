// La sesion vive solo aqui: el binding nativo de ORT bloquea el hilo que llama run().
import {parentPort,workerData} from 'node:worker_threads';
import * as ort from 'onnxruntime-node';
import {crearSesion} from './detector.mjs';
try{
 const {session,proveedor}=await crearSesion(workerData.ruta,workerData.opciones);
 parentPort.postMessage({listo:true,proveedor,inputNames:session.inputNames,outputNames:session.outputNames,inputMetadata:session.inputMetadata});
 parentPort.on('message',async({id,feeds,cerrar})=>{try{
  if(cerrar){await session.release();parentPort.postMessage({id});parentPort.close();return;}
  const entradas=Object.fromEntries(Object.entries(feeds).map(([n,t])=>[n,new ort.Tensor(t.type,t.data,t.dims)]));
  const salida=await session.run(entradas);
  parentPort.postMessage({id,salida:Object.fromEntries(Object.entries(salida).map(([n,t])=>[n,{data:t.data,dims:t.dims,type:t.type}]))});
 }catch(e){parentPort.postMessage({id,error:e.message});}});
}catch(e){parentPort.postMessage({error:e.message});parentPort.close();}

// Elegir para el siguiente inicio evita cargar dos sesiones en el Mac de 8 GB.
import fs from 'node:fs/promises';
import {relative} from 'node:path';
import {rutaModelo} from './detector.mjs';
export const versiones=['v4_nano','v4_small','v3','v2','v4'];
export function modelosDisponibles(here){
 const lista=[];
 for(const modelo of versiones)for(const resolucion of [384,448,512])for(const fp16 of [false,true]){
  try{const ruta=rutaModelo(here,{modelo,resolucion,fp16});
   lista.push({id:`${modelo}:${resolucion}:${fp16}`,modelo,resolucion,fp16,ruta});
  }catch{/* No ofrecer archivos que no estan instalados. */}
 }
 return lista;
}
export async function guardarModelo(archivo,here,id){
 const opcion=modelosDisponibles(here).find(m=>m.id===id);
 if(!opcion)throw Error('Modelo no disponible');
 const cfg=JSON.parse(await fs.readFile(archivo,'utf8'));
 Object.assign(cfg,{modelo:opcion.modelo,resolucion:opcion.resolucion,fp16:opcion.fp16,model:relative(here,opcion.ruta).replaceAll('\\','/')});
 const tmp=archivo+'.modelo.tmp';
 try{await fs.writeFile(tmp,JSON.stringify(cfg,null,2)+'\n');await fs.rename(tmp,archivo);}
 finally{await fs.rm(tmp,{force:true});}
 return opcion;
}

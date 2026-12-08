// Mac: al cargar un modelo, onnxruntime deja una copia convertida a CoreML (~330 MB) en la carpeta temporal y solo la borra
// si el proceso termina bien. Con cierres forzados se juntaron 36 GB y se lleno el disco (08-12-2026). onnxruntime-node
// 1.31 no deja elegir una carpeta fija, asi que se borran: la propia apenas carga (CoreML ya no la necesita) o al
// cerrarse, y al arrancar las de procesos que ya no existen. Las de otro proceso vivo (gimbal y director) no se tocan.
import fs from 'node:fs';import os from 'node:os';import {join} from 'node:path';
const NOMBRE=/^onnxruntime-[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12}-(\d+)-[0-9A-F]{16}/i;
export const pidDe=n=>{const m=NOMBRE.exec(n);return m?+m[1]:null;};
const vive=pid=>{try{process.kill(pid,0);return true;}catch(e){return e.code!=='ESRCH';}};
function borrar(cuales,dir){let n=0,lista=[];try{lista=fs.readdirSync(dir);}catch{}
 for(const f of lista){const pid=pidDe(f);if(pid===null||!cuales(pid))continue;try{fs.rmSync(join(dir,f),{recursive:true,force:true});n++;}catch{}}return n;}
export const borrarAbandonadas=(dir=os.tmpdir())=>borrar(pid=>pid!==process.pid&&!vive(pid),dir);
export const borrarPropias=(dir=os.tmpdir())=>borrar(pid=>pid===process.pid,dir);

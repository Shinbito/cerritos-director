// Fuente MJPEG sintetica para comprobar timestamps, cuadros y recortes en CPU.
import http from 'node:http';
import fs from 'node:fs';
import {resolve} from 'node:path';
import {argsBuffer} from './var.mjs';
const [carpeta='apps/lanzador/.prueba-director4',puerto='18291',fps='60']=process.argv.slice(2);
const dir=resolve(carpeta),frame=fs.readFileSync(resolve(dir,'frame.jpg'));
fs.writeFileSync(resolve(dir,'buffer-args.json'),JSON.stringify(argsBuffer(Number(puerto),resolve(dir,'buffer'))));
http.createServer((q,r)=>{
 r.writeHead(200,{'Content-Type':'multipart/x-mixed-replace; boundary=cuadro'});
 const inicio=performance.now();let n=0,cerrado=false;
 function enviar(){
  if(cerrado)return;
  r.write('--cuadro\r\nContent-Type: image/jpeg\r\nContent-Length: '+frame.length+'\r\n\r\n');r.write(frame);r.write('\r\n');
  n++;setTimeout(enviar,Math.max(0,inicio+n*1000/Number(fps)-performance.now()));
 }
 r.on('close',()=>cerrado=true);enviar();
}).listen(Number(puerto),'127.0.0.1',()=>console.log('MJPEG sintetico listo: '+fps+' fps'));

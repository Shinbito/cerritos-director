import {cabecerasControl} from '../seguridad-local.mjs';
// Vista fluida: MJPEG sin recomprimir y metadatos pequenos por SSE. No hace deteccion.
import http from 'node:http';
export function crearVivo({puertos,tomar,miniatura=async b=>b,intervalo=100}){
 const clientes=new Set();let timer=null,leyendo=false,cerrado=false;
 async function emitir(){if(leyendo||!clientes.size||cerrado)return;leyendo=true;try{
  const datos=await tomar();const payload='data: '+JSON.stringify({...datos,enviado_ms:Date.now()})+'\n\n';
  for(const r of clientes)if(!r.write(payload)){r.end();clientes.delete(r);}
 }catch{}finally{leyendo=false;if(clientes.size&&!cerrado)timer=setTimeout(emitir,intervalo);}}
 function cerrar(){cerrado=true;clearTimeout(timer);for(const r of clientes)r.end();clientes.clear();}
 async function atender(q,r){const u=new URL(q.url,'http://127.0.0.1');if(!u.pathname.startsWith('/vivo/'))return false;
  if(q.method!=='GET'){r.writeHead(405);r.end();return true;}
  if(u.pathname==='/vivo/eventos'){
   r.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store','Connection':'keep-alive','X-Accel-Buffering':'no'});r.write('retry: 1000\n\n');
   clientes.add(r);r.on('close',()=>{clientes.delete(r);if(!clientes.size)clearTimeout(timer);});if(clientes.size===1)emitir();return true;
  }
  const m=/^\/vivo\/camara\/(\d+)$/.exec(u.pathname);
  if(m){const puerto=Number(m[1]);if(!puertos().includes(puerto)){r.writeHead(404);r.end();return true;}
   const upstream=http.get({host:'127.0.0.1',port:puerto,path:'/stream.mjpg',agent:false},res=>{
    if(res.statusCode!==200){r.writeHead(503);r.end();res.destroy();return;}
    r.writeHead(200,{'Content-Type':res.headers['content-type']||'multipart/x-mixed-replace; boundary=cuadro','Cache-Control':'no-store','X-Accel-Buffering':'no'});res.pipe(r);res.on('error',()=>r.destroy());
   });upstream.setTimeout(10000,()=>upstream.destroy());upstream.on('error',()=>{if(!r.headersSent)r.writeHead(503);r.end();});r.on('close',()=>upstream.destroy());return true;
  }
  const f=/^\/vivo\/respaldo\/([^/]+)\.jpg$/.exec(u.pathname);
  if(f){try{const res=await fetch('http://127.0.0.1:8096/foto/'+encodeURIComponent(decodeURIComponent(f[1]))+'.jpg',{headers:cabecerasControl(),signal:AbortSignal.timeout(1500)});if(!res.ok)throw Error('Sin imagen');const b=await miniatura(Buffer.from(await res.arrayBuffer()));r.writeHead(200,{'Content-Type':'image/jpeg','Cache-Control':'no-store'});r.end(b);}catch{r.writeHead(503);r.end();}return true;}
  r.writeHead(404);r.end();return true;
 }
 return {atender,cerrar};
}

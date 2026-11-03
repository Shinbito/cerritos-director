// Entrada de la DETECCION directo del receptor del iPhone (recibir_iphone.py): http://127.0.0.1:8090/stream.mjpg.
// Lee el MJPEG continuo y se queda SOLO con el ultimo cuadro completo (los viejos se descartan sin decodificar), con la
// hora de llegada. Reemplaza a GetSourceScreenshot de OBS (OBS volvia a comprimir a JPEG, lo mandaba en base64 por el
// WebSocket y habia que decodificarlo: mucho retraso y cuadros trabados) y a pedir /foto.jpg en cada deteccion.
// Formato del receptor: multipart/x-mixed-replace; boundary=cuadro, cada parte con Content-Length.
import http from 'node:http';
const ahora=()=>performance.now()/1000;

export class FuenteMJPEG{
 // url: base del receptor (http://127.0.0.1:8090) o el stream completo (.../stream.mjpg)
 constructor(url,{viejo=1.0}={}){this.url=/\.mjpg/.test(url)?url:url.replace(/\/$/,'')+'/stream.mjpg';this.viejo=viejo;
  this.ultimo=null;this.n=0;this.esperando=[];this.parar=false;this.req=null;this.error=null;this.fps=0;this._c=0;this._s=ahora();this.conectar();}
 conectar(){if(this.parar)return;this.reconexion=null;let buf=Buffer.alloc(0),largo=-1,zoom,zoomNormal;
  this.req=http.get(this.url,{headers:{'Cache-Control':'no-store'}},res=>{
   if(res.statusCode!==200){this.error='receptor respondio '+res.statusCode;res.resume();return this.reintentar();}
   this.error=null;res.on('data',d=>{buf=buf.length?Buffer.concat([buf,d]):d;
    // partes: "--cuadro\r\nContent-Type: image/jpeg\r\nContent-Length: N\r\n\r\n" + jpeg + "\r\n"
    for(;;){if(largo<0){const fin=buf.indexOf('\r\n\r\n');if(fin<0){if(buf.length>65536)buf=Buffer.alloc(0);break;}
      const cab=buf.subarray(0,fin).toString('latin1');const m=/content-length:\s*(\d+)/i.exec(cab);
      zoom=+( /x-zoom:\s*([\d.]+)/i.exec(cab)?.[1]??NaN);zoomNormal=+( /x-zoom-normal:\s*([\d.]+)/i.exec(cab)?.[1]??NaN);
      if(!m){// sin largo: buscar el fin del JPEG (FFD9)
       const ini=buf.indexOf(Buffer.from([0xff,0xd8]),fin),eoi=ini<0?-1:buf.indexOf(Buffer.from([0xff,0xd9]),ini+2);if(eoi<0)break;
       this.nuevo(Buffer.from(buf.subarray(ini,eoi+2)));buf=buf.subarray(eoi+2);continue;}
      largo=+m[1];buf=buf.subarray(fin+4);}
     if(buf.length<largo)break;
     // copia: el buffer de red se reutiliza; los cuadros intermedios ni se copian si llega otro en el mismo bloque
     const jpeg=buf.subarray(0,largo);buf=buf.subarray(largo);largo=-1;
     if(buf.indexOf('Content-Length')<0||buf.length<200)this.nuevo(Buffer.from(jpeg),zoom,zoomNormal);else this.contar();}
    if(buf.length&&buf.byteOffset>1<<20)buf=Buffer.from(buf);});
   res.on('end',()=>this.reintentar());res.on('error',()=>this.reintentar());});
  this.req.setTimeout(3000,()=>{this.error='receptor sin cuadros';this.reintentar();});
  this.req.on('error',e=>{this.error=e.message;this.reintentar();});}
 reintentar(){if(this.parar||this.reconexion)return;this.req?.destroy();this.req=null;this.reconexion=setTimeout(()=>this.conectar(),500);}
 contar(){this._c++;const t=ahora();if(t-this._s>=1){this.fps=Math.round(this._c/(t-this._s));this._c=0;this._s=t;}}
 nuevo(jpeg,zoom,zoomNormal){this.contar();this.n++;this.ultimo={jpeg,t:ahora(),epoch:Date.now(),n:this.n,zoom:Number.isFinite(zoom)?zoom:undefined,zoomNormal:Number.isFinite(zoomNormal)?zoomNormal:undefined};const e=this.esperando;this.esperando=[];for(const r of e)r(this.ultimo);}
 // ultimo cuadro si no esta vencido
 vigente(){return this.ultimo&&ahora()-this.ultimo.t<=this.viejo?this.ultimo:null;}
 // espera un cuadro mas nuevo que "despuesDe" (n); si ya hay uno, lo devuelve al tiro
 siguiente(despuesDe=0,timeout=2000){if(this.parar)return Promise.reject(Error('fuente cerrada'));const u=this.vigente();if(u&&u.n>despuesDe)return Promise.resolve(u);
  return new Promise((ok,mal)=>{const tm=setTimeout(()=>{this.esperando=this.esperando.filter(f=>f!==fn);mal(Error(this.error||'el receptor no manda cuadros'));},timeout);
   const fn=u=>{clearTimeout(tm);u instanceof Error?mal(u):ok(u);};this.esperando.push(fn);});}
 cerrar(){this.parar=true;clearTimeout(this.reconexion);this.req?.destroy();const e=this.esperando;this.esperando=[];for(const fn of e)fn(Error('fuente cerrada'));}
}

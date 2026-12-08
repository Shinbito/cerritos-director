// Videos de la cámara nativa (sólo Mac): lista de lo grabado en el Mac y copia al iPhone por cable.
// La copia usa el ayudante iphonecam-push (de apps/iphonecam, libimobiledevice): deja los videos en la carpeta
// Documentos de VLC -> "Cerritos" (se ven en la app Archivos del iPhone). Deja siempre 300 MB libres en el iPhone.
// Una operación con el iPhone a la vez. Si el archivo ya está en el iPhone con el mismo tamaño, se salta.
import fs from 'node:fs';
import {resolve,basename} from 'node:path';
import {execFile} from 'node:child_process';

export const APP_IPHONE='org.videolan.vlc-ios',CARPETA_IPHONE='Cerritos';
const EXT=/\.(mp4|mov|m4v)$/i;

export function rutaAyudante(apps,existe=fs.existsSync){
 for(const r of [resolve(apps,'camara-nativa/build/iphonecam-push'),resolve(apps,'camara-nativa/iphonecam-push')])if(existe(r))return r;
 return null;}

// Videos de la carpeta, del más nuevo al más viejo. Mientras se graba, el más nuevo está a medio escribir: se marca.
export function listarVideos(carpeta,{grabando=false,ahora=Date.now(),fs:f=fs}={}){
 let nombres=[];try{nombres=f.readdirSync(carpeta);}catch{return [];}
 const v=nombres.filter(n=>EXT.test(n)&&!n.startsWith('.')).map(n=>{try{const s=f.statSync(resolve(carpeta,n));return s.isFile()?{nombre:n,bytes:s.size,fecha:s.mtimeMs}:null;}catch{return null;}}).filter(Boolean).sort((a,b)=>b.fecha-a.fecha);
 // Se considera "en curso" el más nuevo mientras se graba, y cualquiera tocado hace menos de 5 s.
 return v.map((x,i)=>({...x,en_curso:(grabando&&i===0)||ahora-x.fecha<5000}));}

// Salida del ayudante -> resultado. Códigos: 0 bien, 1 error, 2 sin iPhone, 3 sin VLC, 4 sin espacio.
export function leerSalida(codigo,texto){
 const l=String(texto||'').split('\n').map(s=>s.trim()).filter(Boolean),num=p=>{const x=l.find(s=>s.startsWith(p));return x?Number(x.slice(p.length)):null;};
 const archivos={};for(const s of l.filter(s=>s.startsWith('FILE '))){const m=s.match(/^FILE (-?\d+) (.+)$/);if(m)archivos[m[2]]=Number(m[1]);}
 const ok=l.filter(s=>s.startsWith('OK ')).map(s=>s.slice(3)),saltados=l.filter(s=>s.startsWith('SKIP ')).map(s=>s.slice(5));
 const faltan=l.filter(s=>s.startsWith('NOSPACE ')).map(s=>Number(s.split(' ')[1])||0).reduce((a,b)=>a+b,0);
 const libre=num('FREE '),reserva=num('RESERVE ')??300*1024**2,error=l.find(s=>s.startsWith('ERR '))?.slice(4)||null;
 const estado=codigo===0?'ok':codigo===2?'sin_iphone':codigo===3?'sin_app':codigo===4?'sin_espacio':'error';
 return {estado,libre:libre>=0?libre:null,archivos,ok,saltados,necesita:faltan?faltan+reserva:0,error};}

const mb=n=>n>=1024**3?(n/1024**3).toFixed(1)+' GB':Math.round(n/1024**2)+' MB';
export function mensaje(r){
 if(!r)return '';
 switch(r.estado){
  case 'ok':return '';
  case 'sin_iphone':return 'iPhone no conectado por cable, bloqueado o sin «Confiar».';
  case 'sin_app':return 'Instala VLC (gratis) en el iPhone: la copia queda en VLC › Cerritos (app Archivos).';
  case 'sin_espacio':return `iPhone sin espacio: faltan ${mb(Math.max(0,r.necesita-(r.libre||0)))} (hay ${mb(r.libre||0)} libres). Los videos siguen en el Mac.`;
  default:return r.error||'Error al copiar al iPhone.';}}

export class VideosNativa {
 constructor({ayudante,archivoAuto,log=()=>{},correr=null}){
  this.ayudante=ayudante;this.archivoAuto=archivoAuto;this.log=log;this.ocupado=false;
  this.enIphone=null;this.ultimo=null;this.cuando=0;this.copiando=null;this.siguiente=0;
  this.correr=correr||((args)=>new Promise(ok=>execFile(this.ayudante,args,{timeout:6*3600e3,maxBuffer:8<<20},(e,so,se)=>ok({codigo:e?(typeof e.code==='number'?e.code:1):0,texto:String(so||'')+String(se||'')}))));
  try{this.auto=JSON.parse(fs.readFileSync(archivoAuto,'utf8')).auto!==false;}catch{this.auto=true;}
 }
 ponerAuto(v){this.auto=!!v;try{fs.writeFileSync(this.archivoAuto,JSON.stringify({auto:this.auto}));}catch{}return this.auto;}
 async exclusiva(fn){if(this.ocupado)throw Error('Ya hay una operación con el iPhone en curso.');this.ocupado=true;try{return await fn();}finally{this.ocupado=false;}}
 apuntar(r){this.ultimo=r;this.cuando=Date.now();if(r.estado==='ok'||r.estado==='sin_espacio'){this.enIphone??={};Object.assign(this.enIphone,r.archivos);}}
 // Lista lo que ya está en el iPhone (tarda ~1 s).
 async consultar(){if(!this.ayudante)throw Error('Falta el ayudante de copia (brew install libimobiledevice y bash apps/camara-nativa/compilar.sh).');
  return this.exclusiva(async()=>{const {codigo,texto}=await this.correr(['--list',APP_IPHONE,CARPETA_IPHONE]);const r=leerSalida(codigo,texto);if(r.estado==='ok')this.enIphone={...r.archivos};this.apuntar(r);return r;});}
 // Copia las rutas dadas. Avisa en el registro.
 async copiar(rutas){if(!this.ayudante)throw Error('Falta el ayudante de copia (brew install libimobiledevice y bash apps/camara-nativa/compilar.sh).');
  if(!rutas.length)return null;
  return this.exclusiva(async()=>{
   this.copiando={total:rutas.length,desde:Date.now(),bytes:rutas.reduce((a,r)=>{try{return a+fs.statSync(r).size;}catch{return a;}},0)};
   try{const {codigo,texto}=await this.correr([APP_IPHONE,CARPETA_IPHONE,...rutas]);const r=leerSalida(codigo,texto);
    for(const n of [...r.ok,...r.saltados]){const ruta=rutas.find(x=>basename(x)===n);try{r.archivos[n]=fs.statSync(ruta).size;}catch{}}
    this.apuntar(r);this.log(r.estado==='ok'?`Copia al iPhone: ${r.ok.length} nuevo(s), ${r.saltados.length} ya estaban.`:'Copia al iPhone: '+mensaje(r));return r;}
   finally{this.copiando=null;}});}
 // ¿Está ya en el iPhone? null = no se sabe todavía.
 estaEnIphone(v){if(!this.enIphone)return null;return this.enIphone[v.nombre]===v.bytes;}
 resumen(videos){return {
  videos:videos.map(v=>({...v,en_iphone:this.estaEnIphone(v)})),auto:this.auto,ayudante:!!this.ayudante,copiando:this.copiando,
  iphone:this.ultimo?{estado:this.ultimo.estado,libre:this.ultimo.libre,mensaje:mensaje(this.ultimo),cuando:this.cuando}:null};}
 // Copia automática: llamada cada tanto con las cámaras nativas [{carpeta,grabando}]. Sólo copia lo que falta.
 async vigilar(camaras,ahora=Date.now()){
  if(!this.auto||!this.ayudante||this.ocupado||ahora<this.siguiente)return;
  const faltan=camaras.flatMap(c=>listarVideos(c.carpeta,{grabando:c.grabando,ahora}).filter(v=>!v.en_curso&&this.estaEnIphone(v)!==true).map(v=>resolve(c.carpeta,v.nombre)));
  if(!faltan.length)return;
  try{const r=await this.copiar(faltan);
   // Sin iPhone o sin VLC: se reintenta en 1 minuto; sin espacio, en 5.
   this.siguiente=Date.now()+(r.estado==='ok'?0:r.estado==='sin_espacio'?300e3:60e3);}
  catch(e){this.siguiente=Date.now()+60e3;}}
}

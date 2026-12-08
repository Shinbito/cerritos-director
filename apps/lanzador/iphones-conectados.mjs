// «iPhones conectados» (sólo Mac): cada iPhone elige cómo entra al Director:
//   'app'    = app Cerritos Cámara por USB        'nativa' = cámara nativa del Mac (Continuidad, sin app)
//   'auto'   = la app si está abierta en el iPhone; si no, la cámara nativa        'no' = no usarlo
// Un iPhone por cable aparece dos veces para macOS (su UDID por USB y «Cámara de <nombre>» por Continuidad):
// aquí se juntan por el nombre y se usa UNA sola de las dos, la que diga su modo.
import fs from 'node:fs';import net from 'node:net';import {execFile} from 'node:child_process';
export const MODOS_IPHONE=['auto','app','nativa','no'];
const limpio=n=>String(n||'').replace(/^(c[aá]mara|pantalla) de\s+/i,'').replace(/\s+camera$/i,'').trim().toLowerCase();
export class ModosIphone{
 constructor(archivo){this.archivo=archivo;this.m={};try{const o=JSON.parse(fs.readFileSync(archivo,'utf8'));if(o&&typeof o==='object')this.m=o;}catch{}}
 de(clave,defecto){return MODOS_IPHONE.includes(this.m[clave])?this.m[clave]:defecto;}
 poner(clave,modo){if(typeof clave!=='string'||!/^[0-9A-Za-z-]{8,64}$/.test(clave))throw Error('iPhone desconocido.');if(!MODOS_IPHONE.includes(modo))throw Error('Modo desconocido (auto | app | nativa | no).');
  this.m[clave]=modo;fs.writeFileSync(this.archivo,JSON.stringify(this.m));return modo;}
}
// usb: [udid]; nombres: {udid:nombre}; nativas: [{udid,nombre,nativa:true}]; appAbierta: {udid:bool}.
// Devuelve las filas de la lista y qué conectar de verdad ({app:[udid], nativas:[{…}]}).
// previas: {udid: cámara nativa} que se venía usando en «automático» o «cámara nativa»; la actualiza esta función. macOS deja de listar la
// pantalla por ratos: sin esta memoria se iba y volvía entre «app» y «pantalla», y cada vuelta reiniciaba el gimbal y el
// director (82 veces en 48 min, 08-12). Ahora sólo se pasa a la app si está abierta; el puente espera y reabre solo.
export function resolverIphones({usb=[],nombres={},nativas=[],modos,appAbierta={},previas={}}){
 for(const k of Object.keys(previas))if(!usb.includes(k))delete previas[k];
 const esP=n=>/^pantalla de/i.test(n.nombre),libres=[...nativas.filter(n=>!esP(n)),...nativas.filter(esP)],filas=[],usar={app:[],nativas:[]};
 for(const udid of usb){
  const modo=modos.de(udid,'auto'),abierta=!!appAbierta[udid];if(!(modo==='nativa'||modo==='auto'&&!abierta))delete previas[udid];
  const previa=previas[udid],j=previa?libres.findIndex(n=>n.udid===previa.udid):-1;
  const nombre=nombres[udid]||'',i=j>=0?j:previa?-1:nombre?libres.findIndex(n=>limpio(n.nombre)===limpio(nombre)):-1,vista=i>=0?libres.splice(i,1)[0]:null,nat=vista||previa||null;
  const usando=modo==='no'?null:modo==='app'?'app':modo==='nativa'?(nat?'nativa':null):(abierta||!nat?'app':'nativa');
  if(usando==='app')usar.app.push(udid);if(usando==='nativa'){usar.nativas.push(nat);previas[udid]=nat;}
  filas.push({clave:udid,nombre:nombre||'iPhone por cable',cable:true,nativaDisponible:!!vista,pantalla:!!nat&&/^pantalla de/i.test(nat.nombre),appAbierta:abierta,modo,usando});
 }
 // Sin cable (o sin poder leer su nombre): sólo sirven como cámara nativa y hay que pedirlo (por defecto no se usan).
 const emparejados=new Set(filas.map(f=>limpio(f.nombre)));
 for(const n of libres){if(esP(n)&&emparejados.has(limpio(n.nombre)))continue;const modo=modos.de(n.udid,'no'),usando=modo==='nativa'||modo==='auto'?'nativa':null;if(usando)usar.nativas.push(n);
  filas.push({clave:n.udid,nombre:n.nombre,cable:false,nativaDisponible:true,appAbierta:false,modo:usando?'nativa':'no',usando});}
 return {filas,usar};
}
// Nombre del iPhone por cable (idevicename, de libimobiledevice). Sin él no se puede juntar con su cámara nativa.
const cacheNombres=new Map();
export function nombreUsb(udid){
 if(cacheNombres.has(udid))return Promise.resolve(cacheNombres.get(udid));
 const bin=['/opt/homebrew/bin/idevicename','/usr/local/bin/idevicename'].find(b=>fs.existsSync(b));if(!bin)return Promise.resolve('');
 return new Promise(r=>execFile(bin,['-u',udid],{timeout:5000},(e,out)=>{const n=e?'':String(out).trim();if(n)cacheNombres.set(udid,n);r(n);}));
}
// ¿Está abierta Cerritos Cámara en ese iPhone? Se pregunta al servicio de Apple (usbmux) si el puerto 2345 del iPhone acepta.
function usbmux(mensaje){return new Promise((ok,mal)=>{
 const xml='<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>'+Object.entries(mensaje).map(([k,v])=>`<key>${k}</key>`+(typeof v==='number'?`<integer>${v}</integer>`:`<string>${v}</string>`)).join('')+'</dict></plist>';
 const cuerpo=Buffer.from(xml),cab=Buffer.alloc(16);cab.writeUInt32LE(16+cuerpo.length,0);cab.writeUInt32LE(1,4);cab.writeUInt32LE(8,8);cab.writeUInt32LE(1,12);
 const s=net.createConnection('/var/run/usbmuxd');let buf=Buffer.alloc(0);const fin=(f,v)=>{s.destroy();f(v);};
 s.setTimeout(3000,()=>fin(mal,Error('usbmux no responde')));s.on('error',e=>fin(mal,e));s.on('connect',()=>s.write(Buffer.concat([cab,cuerpo])));
 s.on('data',d=>{buf=Buffer.concat([buf,d]);if(buf.length>=4&&buf.length>=buf.readUInt32LE(0))fin(ok,buf.subarray(16,buf.readUInt32LE(0)).toString());});
});}
export async function appsAbiertas(udids,puerto=2345){
 const r={};if(!udids.length)return r;
 try{const lista=await usbmux({MessageType:'ListDevices'});
  for(const d of lista.split('<key>Properties</key>').slice(1)){
   const id=+(d.match(/<key>DeviceID<\/key>\s*<integer>(\d+)<\/integer>/)||[])[1],serie=(d.match(/<key>SerialNumber<\/key>\s*<string>([^<]+)<\/string>/)||[])[1],usb=/<key>ConnectionType<\/key>\s*<string>USB<\/string>/.test(d);
   if(!id||!usb||!udids.includes(serie)||serie in r)continue;
   try{const x=await usbmux({MessageType:'Connect',DeviceID:id,PortNumber:((puerto&255)<<8)|(puerto>>8)});r[serie]=/<key>Number<\/key>\s*<integer>0<\/integer>/.test(x);}catch{r[serie]=false;}
  }}catch{}
 return r;
}

// Credencial local compartida por lanzador, auxiliares y TOKQI. Nunca va en una URL.
import fs from 'node:fs';
import {homedir} from 'node:os';
import {dirname,join} from 'node:path';
import {randomBytes,timingSafeEqual} from 'node:crypto';
export function tokenControl(){
 const directo=process.env.CERRITOS_CONTROL_TOKEN;
 if(directo){if(!/^[A-Za-z0-9_-]{32,256}$/.test(directo))throw Error('CERRITOS_CONTROL_TOKEN inválido (32 a 256 caracteres).');return directo;}
 const archivo=process.env.CERRITOS_CONTROL_TOKEN_FILE||join(homedir(),'.cerritos','control-token');
 fs.mkdirSync(dirname(archivo),{recursive:true,mode:0o700});
 if(!fs.existsSync(archivo)){
  const temporal=archivo+'.'+randomBytes(8).toString('hex');
  try{fs.writeFileSync(temporal,randomBytes(32).toString('hex'),{flag:'wx',mode:0o600});
   // Publicar el archivo completo sin reemplazar la credencial de otro auxiliar.
   try{fs.linkSync(temporal,archivo);}catch(e){if(e.code!=='EEXIST')throw e;}
  }finally{fs.rmSync(temporal,{force:true});}
 }
 const t=fs.readFileSync(archivo,'utf8').trim();if(!/^[A-Za-z0-9_-]{32,256}$/.test(t))throw Error('Archivo de token de control inválido.');return t;
}
export const cabecerasControl=()=>({Authorization:'Bearer '+tokenControl()});
export const saludoControl=()=>JSON.stringify({auth:tokenControl()})+'\n';
const igual=(a,b)=>typeof a==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
export function autenticarSaludoControl(linea,token=tokenControl()){
 try{return Buffer.byteLength(linea)<=4096&&igual(JSON.parse(linea)?.auth,token);}catch{return false;}
}
export function sesionControl(q,token=tokenControl()){
 const auth=q.headers.authorization;
 if(auth!==undefined)return igual(auth,'Bearer '+token);
 return (q.headers.cookie||'').split(';').some(c=>igual(c.trim(),'cerritos_control='+token));
}
export function crearSeguridadLocal({token=tokenControl()}={}){
 return function permitir(q,r,{pagina=false}={}){
  const puerto=q.socket.localPort,host=q.headers.host;
  const hosts=[`127.0.0.1:${puerto}`,`localhost:${puerto}`];
  const negar=c=>{r.writeHead(c,{'Cache-Control':'no-store'});r.end();return false;};
  const repetidas=new Map();for(let i=0;i<(q.rawHeaders||[]).length;i+=2){const k=q.rawHeaders[i].toLowerCase();repetidas.set(k,(repetidas.get(k)||0)+1);}
  if(['host','origin','authorization'].some(k=>(repetidas.get(k)||0)>1))return negar(403);
  if(!hosts.includes(host))return negar(403);
  const origenes=new Set([puerto,8099,8095,8096].flatMap(p=>[`http://127.0.0.1:${p}`,`http://localhost:${p}`]));
  if(q.headers.origin!==undefined&&!origenes.has(q.headers.origin))return negar(403);
  if(q.headers['sec-fetch-site']==='cross-site')return negar(403);
  if(!['GET','POST'].includes(q.method))return negar(405);
  r.setHeader('Cache-Control','no-store');r.setHeader('X-Content-Type-Options','nosniff');r.setHeader('Referrer-Policy','no-referrer');
  if(pagina&&q.method==='GET'&&q.url==='/'){
   r.setHeader('Set-Cookie',`cerritos_control=${token}; HttpOnly; SameSite=Strict; Path=/`);return true;
  }
  return sesionControl(q,token)||negar(403);
 };
}

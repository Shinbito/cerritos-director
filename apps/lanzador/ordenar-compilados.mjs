// Ordena lo YA compilado en la carpeta común de la fecha (compilados.mjs). Se corre una vez, con el Director cerrado,
// para los partidos compilados antes del 23-11-2026; lo que se compile después ya queda ahí solo.
// No mueve ni borra nada: solo agrega enlaces duros (el mismo archivo con otro nombre, sin ocupar espacio extra).
//  - Partido completo: el que anota .cerritos/completo.json (unido.archivo). Si ya no está ahí (se movió a mano a la
//    carpeta de otro partido), se busca por su nombre en la raíz; si aparece uno solo y dura lo mismo, se deja también
//    donde lo espera el Director (para que pueda subirlo a YouTube) y en la carpeta de la fecha.
//  - Highlights de la carpeta del partido: Highlight.mp4, Highlight 1T.mp4 y sus versiones verticales.
// Uso: node apps/lanzador/ordenar-compilados.mjs [--raiz <carpeta de partidos>] [--aplicar]   (sin --aplicar: solo el plan)
import fs from 'node:fs';import {resolve,basename,dirname,relative,sep} from 'node:path';
import {RAIZ_CLIPS} from './biblioteca.mjs';
import {datosCompilado,nombreCompilado,carpetaCompilados,exportarCompilado,partidoDe,mismoArchivo} from './compilados.mjs';
import {sondear} from './media.mjs';
const arg=(n,d)=>{const i=process.argv.indexOf(n);return i>0?process.argv[i+1]:d;};
const RAIZ=resolve(arg('--raiz',RAIZ_CLIPS)),APLICAR=process.argv.includes('--aplicar');
const leer=f=>{try{return JSON.parse(fs.readFileSync(f,'utf8'));}catch{return null;}};
const corto=f=>relative(RAIZ,f).split(sep).join(' / ');
const HIGHLIGHTS=[['Highlight.mp4','highlight',false],['Highlight 1T.mp4','highlight1T',false],['Highlight vertical 9x16.mp4','highlight',true],['Highlight 1T vertical 9x16.mp4','highlight1T',true]];
if(!fs.existsSync(RAIZ)){console.error('No existe la carpeta de partidos: '+RAIZ);process.exit(1);}
const carpetas=fs.readdirSync(RAIZ,{withFileTypes:true}).filter(d=>d.isDirectory()&&!d.name.startsWith('.')&&!/^Edición /.test(d.name)).map(d=>resolve(RAIZ,d.name));
// Videos sueltos de cada carpeta de partido, por nombre (para encontrar los que se movieron a mano).
const porNombre=new Map();for(const c of [RAIZ,...carpetas])for(const f of fs.readdirSync(c,{withFileTypes:true}))if(f.isFile()&&/\.mp4$/i.test(f.name)){const l=porNombre.get(f.name)||[];l.push(resolve(c,f.name));porNombre.set(f.name,l);}
const plan=[];const saltados=[];
for(const c of carpetas){
 const indice=leer(resolve(c,'.cerritos','indice.json')),completo=leer(resolve(c,'.cerritos','completo.json'));if(!indice&&!completo)continue;
 const p=partidoDe({b:{lista:()=>indice||{}},d:completo||{}});
 if(!datosCompilado(p)){saltados.push(basename(c)+': sin edición o sin equipos de la liga');continue;}
 const esperado=completo?.unido?.archivo;
 if(esperado){
  let origen=fs.existsSync(esperado)?esperado:null,devolver=false,nota='';
  if(!origen){const l=(porNombre.get(basename(esperado))||[]).filter(f=>resolve(dirname(f))!==resolve(dirname(esperado)));
   if(l.length===1){let ok=true;const dur=Number(completo.unido.duracion);
    if(dur>0){try{const d=(await sondear(l[0])).duracion;ok=Math.abs(d-dur)<=2;nota=`dura ${d.toFixed(0)} s (el Director anotó ${dur.toFixed(0)} s)`;}catch(e){ok=false;nota='no se pudo medir: '+e.message;}}
    if(ok){origen=l[0];devolver=true;}else saltados.push(`${basename(c)}: «${basename(esperado)}» está en ${corto(l[0])} pero no coincide (${nota})`);}
   else saltados.push(`${basename(c)}: falta «${basename(esperado)}»${l.length>1?` (hay ${l.length} con ese nombre: no sé cuál es)`:' y no aparece en la raíz'}`);}
  if(origen)plan.push({carpeta:c,p,origen,tipo:'partido',vertical:false,devolver:devolver?esperado:null,nota});
 }
 for(const [nombre,tipo,vertical] of HIGHLIGHTS){const f=resolve(c,nombre);if(fs.existsSync(f))plan.push({carpeta:c,p,origen:f,tipo,vertical,devolver:null,nota:''});}
}
console.log(`Carpeta de partidos: ${RAIZ}\n${APLICAR?'Aplicando':'Plan (sin cambios; para hacerlo: --aplicar)'} · ${plan.length} video(s)\n`);
let hechos=0,devueltos=0,errores=0;
for(const x of plan){
 const destino=resolve(carpetaCompilados(RAIZ,x.p),nombreCompilado(x.p,{tipo:x.tipo,vertical:x.vertical}));
 const ya=mismoArchivo(x.origen,destino);
 console.log(`${ya?'= ':'+ '}${corto(destino)}\n     desde ${corto(x.origen)}${x.devolver?`\n     y de vuelta donde lo espera el Director: ${corto(x.devolver)}${x.nota?' · '+x.nota:''}`:''}`);
 if(!APLICAR)continue;
 try{
  if(x.devolver&&!fs.existsSync(x.devolver)){fs.linkSync(x.origen,x.devolver);devueltos++;}
  const r=await exportarCompilado(x.origen,x.p,{raiz:RAIZ,tipo:x.tipo,vertical:x.vertical});if(r&&r.metodo!=='ya estaba')hechos++;
  if(r&&r.ruta!==destino)console.log('     (quedó como '+corto(r.ruta)+')');
 }catch(e){errores++;console.log('     ERROR: '+e.message);}
}
if(saltados.length)console.log('\nNo se tocan:\n'+saltados.map(s=>'  - '+s).join('\n'));
console.log(`\n${APLICAR?`Listo: ${hechos} enlace(s) nuevo(s) en la carpeta de la fecha, ${devueltos} devuelto(s) a su partido, ${errores} error(es).`:'Nada cambió.'}`);
process.exit(errores?1:0);

// Bug #9 (REVISION_BUGS_DIRECTOR_0911): la cola de compilación ya no vive sólo en memoria. Se guarda en la carpeta de
// datos local (cola-compilacion.json) y al abrir la app lo que esperaba en cola parte solo; lo que compilaba queda
// «interrumpida» (no se relanza solo).
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import {resolve} from 'node:path';
import {EditorLinea} from './linea-editor.mjs';
const pausa=ms=>new Promise(r=>setTimeout(r,ms));
function entorno(dir){const video=resolve(dir,'v.mp4');if(!fs.existsSync(video))fs.writeFileSync(video,'x');
 const nuevo=fx=>{const d={partido:{fixture_id:fx,equipo_local:'L'+fx,equipo_visitante:'V'+fx},config:{},youtube:{},highlightYoutube:{},pedidos:{},linea:{medios:[{id:'m',ruta:video,nombre:'v.mp4',duracion:10}],items:[{id:'a',tipo:'clip',medio:'m',nombre:'v',inicio:0,fin:10,max:10}],opciones:{marcador:false,resumen:false}}};
  return {b:{dir,archivo:n=>resolve(dir,n),highlight(){},lista:()=>({clips:[],highlight:null})},d,t:{lista:()=>[],ruta:()=>null}};};
 const j1=nuevo(840),j2=nuevo(841),j3=nuevo(842);
 const completos={dir:resolve(dir,'local'),trabajos:new Map([['840',j1],['841',j2],['842',j3]]),abrir:()=>j2,guardar(){},editable(){},ocupado:false,actual:null,planillaDe:async()=>({goles:[]}),oauth:{estado:()=>({})}};
 fs.mkdirSync(completos.dir,{recursive:true});return {j1,j2,j3,completos,archivo:resolve(completos.dir,'cola-compilacion.json')};}
const falsos=(extra={})=>({renderizar:async()=>({ok:false}),generarResumenFn:async(c,f)=>{fs.mkdirSync(resolve(f,'..'),{recursive:true});fs.writeFileSync(f,'x');return f;},obsFn:async()=>null,...extra});
const leer=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const conTmp=async fn=>{const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-colap-'));const editores=[];try{await fn(dir,editores);}finally{for(const e of editores)e.cerrar();fs.rmSync(dir,{recursive:true,force:true});}};

test('cola persistente: encolar deja el archivo; al reabrir la app la compilación en cola parte sola',()=>conTmp(async(dir,editores)=>{
 const {j1,completos,archivo}=entorno(dir);
 // 840 está compilando (otro trabajo): 841 y 842 quedan en la cola entre partidos.
 completos.ocupado=true;completos.actual=j1;j1.compilacion={tipo:'partido',estado:'trabajando',porcentaje:30};
 const a=new EditorLinea({completos,...falsos({compilarFn:async()=>{throw Error('no debía compilar aquí');}})});editores.push(a);
 assert.equal((await a.compilar(841,'partido')).encolado,true);assert.equal((await a.compilar(842,'partido')).encolado,true);
 let g=leer(archivo);assert.deepEqual(g.cola,[{fixture:'841',tipo:'partido'},{fixture:'842',tipo:'partido'}]);assert.deepEqual(g.enCurso,[{fixture:'840',tipo:'partido'}]);
 // Se «cierra la app»: el editor deja de escribir y una instancia nueva (otro arranque) lee el archivo.
 a.cerrar();
 const e2=entorno(dir),compilados=[];e2.completos.ocupado=false;
 const b=new EditorLinea({completos:e2.completos,...falsos({compilarFn:async({salida,modo})=>{compilados.push(modo);fs.writeFileSync(salida,'x');return {duracion:10,duraciones:[10],marcas:[]};}})});editores.push(b);
 assert.equal(e2.j1.compilacion.estado,'interrumpida','lo que compilaba al cerrar queda interrumpido');assert.match(e2.j1.compilacion.mensaje,/se cerró la app/);
 assert.equal(e2.j1.d.ultimaCompilacion.estado,'interrumpida');
 assert.equal(e2.j2.compilacion.estado,'en_cola');assert.equal(e2.j3.compilacion.estado,'en_cola');
 assert.match((await b.estado(841)).compilacion.detalle,/antes de cerrar la app/);
 g=leer(archivo);assert.deepEqual(g.enCurso,[],'el interrumpido no se vuelve a relanzar en el próximo arranque');assert.equal(g.cola.length,2);
 for(let i=0;i<60&&compilados.length<2;i++){await pausa(250);await b.ultimo;}await b.ultimo;
 assert.deepEqual(compilados,['partido','partido'],'las dos compilaciones en cola partieron solas, en orden');
 assert.equal(e2.j2.d.ultimaCompilacion.estado,'listo');assert.equal(e2.j3.d.ultimaCompilacion.estado,'listo');assert.notEqual(e2.j1.compilacion.estado,'trabajando','840 no se relanzó');
 g=leer(archivo);assert.deepEqual([g.cola,g.siguientes,g.enCurso],[[],[],[]],'cola vacía en disco al terminar');
}));

test('cola persistente: cancelar en cola lo saca del archivo; la «una más» del mismo partido también se guarda',()=>conTmp(async(dir,editores)=>{
 const {j1,completos,archivo}=entorno(dir);completos.ocupado=true;completos.actual=j1;j1.compilacion={tipo:'partido',estado:'trabajando'};
 const a=new EditorLinea({completos,...falsos()});editores.push(a);
 await a.compilar(841,'partido');assert.equal(leer(archivo).cola.length,1);a.cancelar(841);assert.deepEqual(leer(archivo).cola,[],'cancelado = fuera de la cola');
 // 840 compila y se pide otra compilación del mismo partido: queda como «siguiente» y al reabrir pasa a la cola.
 await a.compilar(840,'highlight');assert.deepEqual(leer(archivo).siguientes,[{fixture:'840',tipo:'highlight'}]);a.cerrar();
 const e2=entorno(dir);e2.completos.ocupado=true;const b=new EditorLinea({completos:e2.completos,...falsos()});editores.push(b);
 assert.equal(e2.j1.compilacion.estado,'en_cola','la compilación pedida para después vuelve a la cola');assert.equal(e2.j1.compilacion.tipo,'highlight');
 assert.deepEqual(b.colaGlobal,[{fixture:'840',tipo:'highlight'}]);
}));

test('cola persistente: el cierre de la app (cancela la compilación en curso) NO vacía la cola guardada',()=>conTmp(async(dir,editores)=>{
 const {completos,archivo}=entorno(dir);
 let empezo;const enMarcha=new Promise(r=>empezo=r);
 const a=new EditorLinea({completos,...falsos({compilarFn:({signal})=>new Promise((ok,no)=>{empezo();signal.addEventListener('abort',()=>no(Error('abortado')));})})});editores.push(a);
 await a.compilar(840,'partido');await enMarcha;completos.ocupado=true;completos.actual=completos.trabajos.get('840');
 await a.compilar(841,'partido');assert.equal(leer(archivo).cola.length,1);assert.equal(leer(archivo).enCurso.length,1);
 // Igual que pararTodo(): primero el editor, después se corta la compilación en curso.
 a.cerrar();completos.trabajos.get('840').control.abort(Error('Salir'));await a.ultimo;
 const g=leer(archivo);assert.deepEqual(g.cola,[{fixture:'841',tipo:'partido'}],'lo que esperaba sigue en disco');assert.deepEqual(g.enCurso,[{fixture:'840',tipo:'partido'}],'y lo que compilaba queda para marcarlo interrumpido');
}));

test('cola persistente: archivo dañado o con partidos desconocidos no rompe el arranque',()=>conTmp(async(dir,editores)=>{
 const {completos,archivo}=entorno(dir);const logs=[];
 fs.writeFileSync(archivo,'{no es json');const a=new EditorLinea({completos,log:m=>logs.push(m),...falsos()});editores.push(a);
 assert.ok(!a.colaGlobal?.length);assert.ok(fs.existsSync(archivo+'.danado'),'se guarda aparte para revisarlo');assert.ok(logs.some(m=>/dañada/.test(m)));a.cerrar();
 fs.writeFileSync(archivo,JSON.stringify({cola:[{fixture:'999',tipo:'partido'},{fixture:'841',tipo:'raro'},{fixture:'842',tipo:'partido'},{fixture:'842',tipo:'highlight'}],enCurso:[{fixture:'998',tipo:'partido'}]}));
 completos.ocupado=true;const b=new EditorLinea({completos,log:m=>logs.push(m),...falsos()});editores.push(b);
 assert.deepEqual(b.colaGlobal,[{fixture:'842',tipo:'partido'}],'sólo partidos conocidos, tipos válidos y uno por partido');assert.ok(logs.some(m=>/partido desconocido/.test(m)));
 // Sin carpeta de datos (como en las otras pruebas) no se escribe nada.
 const sin=new EditorLinea({completos:{...completos,dir:undefined},...falsos()});editores.push(sin);assert.equal(sin.archivoCola,null);
}));

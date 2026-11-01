// Pruebas de las reglas de grabacion automatica (partido.mjs). Uso: node partido.test.mjs
import assert from 'node:assert/strict';import {Partido} from './partido.mjs';
let ok=0;const prueba=(nombre,f)=>{f();ok++;console.log('ok -',nombre);};
const T=(estado,extra={})=>({fixture_id:'f1',equipo_local:'Whisky',equipo_visitante:'Union',estado,periodo:1,ultimo_cambio:'t0',...extra});
// corre una secuencia [respuesta, ms] y devuelve las ordenes (true/false) mandadas al iPhone
function correr(seq,opc){const p=new Partido();let ahora=0;const ordenes=[],vars=[];
 for(const [t,ms] of seq){ahora+=ms??2000;const d=p.paso(t,ahora,opc);if(d.grabar!==null)ordenes.push(d.grabar);if(d.var)vars.push(ahora);}
 return {p,ordenes,vars,cambios:ordenes.filter((o,i)=>i===0||o!==ordenes[i-1])};}

prueba('partido completo: 1T graba, entretiempo detiene a los 5 s, 2T graba, finalizado detiene',()=>{
 const {cambios,p}=correr([[null],[T('sin_iniciar')],[T('corriendo')],[T('corriendo')],[T('pausado')],[T('corriendo')],
  [T('entretiempo')],[T('entretiempo')],[T('entretiempo')],[T('entretiempo')],[T('corriendo',{periodo:2})],[T('finalizado',{periodo:2})],[T('finalizado')]]);
 assert.deepEqual(cambios,[true,false,true,false]);assert.equal(p.grabando,false);});

prueba('entretiempo apretado por error (vuelve a corriendo antes de 5 s): no se detiene',()=>{
 const {cambios}=correr([[T('corriendo')],[T('entretiempo')],[T('entretiempo')],[T('corriendo')],[T('corriendo')]]);
 assert.deepEqual(cambios,[true]);});

prueba('entretiempo: a los 4 s sigue grabando, a los 6 s detiene',()=>{
 const p=new Partido();p.paso(T('corriendo'),0);assert.equal(p.paso(T('entretiempo'),1000).grabar,true);
 assert.equal(p.paso(T('entretiempo'),5000).grabar,true);assert.equal(p.paso(T('entretiempo'),7000).grabar,false);});

prueba('pausado y var siguen grabando; var saca clip una vez por marca',()=>{
 const {cambios,vars}=correr([[T('corriendo')],[T('var',{ultimo_cambio:'a',var_equipo_activo:'local'})],[T('var',{ultimo_cambio:'a',var_equipo_activo:'local'})],
  [T('corriendo')],[T('var',{ultimo_cambio:'b',var_equipo_activo:'visita'})],[T('pausado')],[T('corriendo')]]);
 assert.deepEqual(cambios,[true]);assert.equal(vars.length,2);});

prueba('cambia el partido al aire (pg_cron pasa al siguiente): detiene y no sigue al nuevo hasta que corra',()=>{
 const {cambios,p}=correr([[T('corriendo')],[T('sin_iniciar',{fixture_id:'f2'})],[T('sin_iniciar',{fixture_id:'f2'})],[T('corriendo',{fixture_id:'f2'})]]);
 assert.deepEqual(cambios,[true,false,true]);assert.equal(p.fixture,'f2');});

prueba('un null suelto (Iniciar marca transmision en el mismo clic) no detiene; 3 seguidos si',()=>{
 assert.deepEqual(correr([[T('corriendo')],[null],[T('corriendo')],[null],[null],[T('corriendo')]]).cambios,[true]);
 assert.deepEqual(correr([[T('corriendo')],[null],[null],[null]]).cambios,[true,false]);});

prueba('partido finalizado no vuelve a grabar aunque reaparezca corriendo',()=>{
 const {cambios}=correr([[T('corriendo')],[T('finalizado')],[T('corriendo')]]);assert.deepEqual(cambios,[true,false]);});

prueba('sin partido o sin iniciar: no se manda nada al iPhone',()=>{
 assert.deepEqual(correr([[null],[T('sin_iniciar')],[T('pausado')],[T('entretiempo')]]).ordenes,[]);});

prueba('auto-grabar apagado: no graba; auto-VAR apagado: no saca clip',()=>{
 const r=correr([[T('corriendo')],[T('var',{ultimo_cambio:'x'})]],{autoGrabar:false,autoVar:false});
 assert.deepEqual(r.ordenes,[]);assert.equal(r.vars.length,0);});

prueba('soltar (apagar auto a mano) no vuelve a tomar el mismo partido',()=>{
 const p=new Partido();p.paso(T('corriendo'),0);p.soltar();assert.equal(p.paso(T('corriendo'),2000).grabar,null);});

console.log(ok+' pruebas correctas');

import test from 'node:test';import assert from 'node:assert/strict';import {iniciarVentanaYoutube,CANDADO,RUTA} from './ventana-youtube.mjs';
function armar({abre=true}={}){const pasos=[],mk=()=>({hidden:false,textContent:'',querySelectorAll:()=>[]}),b=mk(),a=mk(),e=mk();let held=[],t=0;
 const v=iniciarVentanaYoutube({panel:{querySelector:s=>s==='[data-yt-ventana]'?b:s==='[data-yt-aviso]'?a:e},completo:{guardarYa:async()=>pasos.push('guardar'),recargar:async()=>pasos.push('recargar')},
  error:x=>pasos.push('error '+x.message),abrir:u=>{pasos.push('abrir '+u);return abre?{closed:false,focus:()=>pasos.push('foco')}:null;},locks:{query:async()=>({held})},ahora:()=>t,cada:()=>{},esperar:async()=>{}});
 return {v,b,a,e,pasos,poner:x=>held=x?[{name:CANDADO}]:[],hora:x=>t=x};}
test('abre: guarda antes, bloquea aquí, y al cerrar la ventana vuelve a leer antes de mostrar',async()=>{const x=armar();await 0;await 0;await 0;await 0;
 await x.b.onclick();assert.deepEqual(x.pasos,['guardar','abrir '+RUTA]);assert.equal(x.e.hidden,true);assert.equal(x.a.hidden,false);
 await x.v.revisar();assert.equal(x.v.fuera,true,'mientras carga la ventana no se desbloquea');
 x.poner(true);await x.v.revisar();await x.b.onclick();assert.equal(x.pasos.at(-1),'foco');
 x.poner(false);await x.v.revisar();assert.equal(x.pasos.at(-1),'recargar');assert.equal(x.e.hidden,false);});
test('si la cabina se recarga con la ventana abierta, sigue bloqueada; si no se pudo abrir, no se bloquea',async()=>{const x=armar({abre:false});await 0;await 0;await 0;await 0;
 x.poner(true);await x.v.revisar();assert.equal(x.e.hidden,true);x.poner(false);await x.v.revisar();assert.equal(x.e.hidden,false);
 await x.b.onclick();assert.equal(x.e.hidden,false);assert.match(x.pasos.at(-1),/^error/);});

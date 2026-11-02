import test from 'node:test';import assert from 'node:assert/strict';import {crearReproductor} from './reproductor.mjs';
test('reproductor nativo: velocidades, cuadro real a 25 fps, saltos acotados y respeta los campos',()=>{
 const antesDoc=globalThis.document,antesOption=globalThis.Option;
 const elemento=()=>({children:[],attributes:{},eventos:{},addEventListener(t,fn){this.eventos[t]=fn;},paused:true,currentTime:0,duration:10,playbackRate:1,append(...x){this.children.push(...x);},setAttribute(k,v){this.attributes[k]=v;},add(x){this.children.push(x);},play(){this.paused=false;return Promise.resolve();},pause(){this.paused=true;}});
 try{
  globalThis.document={createElement:elemento};globalThis.Option=class{constructor(text,value){this.text=text;this.value=value;}};
  const p=crearReproductor({fps:25});assert.equal(p.video.controls,true);assert.deepEqual(p.velocidad.children.map(x=>x.value),[.25,.5,1]);p.velocidad.value='.25';p.velocidad.onchange();assert.equal(p.video.playbackRate,.25);
  const aviso=p.elemento.children.at(-1);p.video.onerror();assert.equal(aviso.hidden,false);p.video.eventos.loadedmetadata();assert.equal(aviso.hidden,true);
  const tecla=(key,campo=false)=>{let prevenido=false;p.teclado({key,target:{closest:()=>campo},preventDefault:()=>prevenido=true,stopPropagation:()=>{}});return prevenido;};
  tecla('.');assert.equal(p.video.currentTime,.04);tecla(',');assert.equal(p.video.currentTime,0);tecla('ArrowRight');assert.equal(p.video.currentTime,5);tecla('ArrowLeft');assert.equal(p.video.currentTime,0);tecla('ArrowLeft');assert.equal(p.video.currentTime,0);tecla(' ');assert.equal(p.video.paused,false);assert.equal(tecla(' ',true),false);assert.equal(p.video.paused,false);
 }finally{globalThis.document=antesDoc;globalThis.Option=antesOption;}
});

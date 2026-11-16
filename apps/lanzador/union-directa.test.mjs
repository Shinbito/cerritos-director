// Animaciones con el codificador del partido (misma cabecera) -> la unión no pasa por .ts (16-11).
import test from 'node:test';import assert from 'node:assert/strict';
import {argsSalida,codificadorDe,normalizarPieza} from './partido-edicion.mjs';
const v={codec_type:'video',codec_name:'hevc',width:1920,height:1080,pix_fmt:'yuv420p',r_frame_rate:'30000/1001',time_base:'1/30000',level:156,bit_rate:'20400000',color_space:'bt709',color_primaries:'bt709',color_transfer:'bt709',extradata:'CAB-AMF',tags:{encoder:'Lavc62.28.101 hevc_amf'}};
const a={codec_type:'audio',codec_name:'aac',sample_rate:'48000',channels:2,bit_rate:'192000'};
test('codificadorDe: sólo codificadores de tarjeta y sólo si se conoce la cabecera',()=>{
 assert.equal(codificadorDe(v),'hevc_amf');assert.equal(codificadorDe({...v,tags:{encoder:'Lavc62 h264_nvenc'}}),'h264_nvenc');
 assert.equal(codificadorDe({...v,tags:{encoder:'Lavc62.28.101 libx265'}}),null);assert.equal(codificadorDe({...v,tags:{}}),null);assert.equal(codificadorDe({...v,extradata:undefined}),null);assert.equal(codificadorDe(null),null);});
test('argsSalida: con codificador de tarjeta usa sus argumentos y no fuerza el nivel',()=>{
 const n=argsSalida(v,a),t=argsSalida(v,a,{codificador:'hevc_amf'});
 assert.ok(n.includes('-level:v'));assert.ok(!n.includes('hevc_amf'));
 assert.equal(t[t.indexOf('-c:v')+1],'hevc_amf');assert.ok(!t.includes('-level:v'));assert.equal(t[t.indexOf('-r')+1],'30000/1001');assert.equal(t[t.indexOf('-video_track_timescale')+1],'30000');assert.equal(t[t.indexOf('-c:a')+1],'aac');});
const falso=(cabeceraSalida,{falla=false}={})=>{const llamadas=[];return {llamadas,correr:async args=>{llamadas.push(args);if(falla&&args.includes('hevc_amf'))throw Error('la tarjeta no abre');},sonda:async f=>f==='anim.mp4'?{format:{duration:'3.4'},streams:[{codec_type:'video'},{codec_type:'audio'}]}:{format:{duration:'3.4'},streams:[{codec_type:'video',extradata:cabeceraSalida}]}};};
test('normalizarPieza: misma cabecera con la tarjeta -> una sola pasada',async()=>{const f=falso('CAB-AMF');
 await normalizarPieza('anim.mp4','no-existe-salida.mp4',{v,a,correr:f.correr,sonda:f.sonda});assert.equal(f.llamadas.length,1);assert.ok(f.llamadas[0].includes('hevc_amf'));});
test('normalizarPieza: si la cabecera no coincide o la tarjeta falla, se hace como siempre',async()=>{
 let f=falso('OTRA');await normalizarPieza('anim.mp4','no-existe-salida.mp4',{v,a,correr:f.correr,sonda:f.sonda});assert.equal(f.llamadas.length,2);assert.ok(!f.llamadas[1].includes('hevc_amf'));assert.ok(f.llamadas[1].includes('-level:v'));
 f=falso('CAB-AMF',{falla:true});await normalizarPieza('anim.mp4','no-existe-salida.mp4',{v,a,correr:f.correr,sonda:f.sonda});assert.equal(f.llamadas.length,2);assert.ok(!f.llamadas[1].includes('hevc_amf'));});
test('normalizarPieza: video del partido sin codificador de tarjeta -> igual que antes (una pasada)',async()=>{const f=falso('X');
 await normalizarPieza('anim.mp4','no-existe-salida.mp4',{v:{...v,tags:{encoder:'Lavc libx265'}},a,correr:f.correr,sonda:f.sonda});assert.equal(f.llamadas.length,1);assert.ok(!f.llamadas[0].includes('hevc_amf'));});

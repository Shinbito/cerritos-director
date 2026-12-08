// 08-12-2026: título de YouTube con la estructura de la liga, «Subir los partidos de la fecha» y sesión de la liga
// guardada. Todo con transporte falso: ningún test sale a internet ni escribe en la liga.
import '../seguridad-pruebas.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import {resolve} from 'node:path';
import {Liga} from './liga.mjs';import {metadatosYoutube} from './youtube.mjs';import {tituloKick} from './kick.mjs';import {Biblioteca} from './biblioteca.mjs';import {PartidosCompletos} from './partido-completo.mjs';

const temporal=t=>{const d=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-fecha-'));t.after(()=>fs.rmSync(d,{recursive:true,force:true}));return d;};
const P={fixture_id:'f1',fecha:'2026-11-22',equipo_local:'Tres Leches FC',equipo_visitante:'Paltas FC',etapa:'Jornada 6',edicion:9,estado:'finalizado',periodo:2};

test('título del partido subido: «Liga Cerritos 9°edición | Fecha 6° | Local vs Visita»; highlight, Kick y pruebas no cambian',()=>{
 assert.equal(metadatosYoutube(P,null,{estructura:true}).snippet.title,'Liga Cerritos 9°edición | Fecha 6° | Tres Leches FC vs Paltas FC');
 assert.equal(metadatosYoutube({...P,etapa:'Semifinal'},null,{estructura:true}).snippet.title,'Liga Cerritos 9°edición | Semifinal | Tres Leches FC vs Paltas FC');
 assert.equal(metadatosYoutube(P,null,{estructura:true,highlight:true}).snippet.title,'Tres Leches FC vs Paltas FC | Jornada 6 | Liga Cerritos 9 | Highlight');
 assert.equal(metadatosYoutube(P,null).snippet.title,'Tres Leches FC vs Paltas FC | Jornada 6 | Liga Cerritos 9');assert.equal(tituloKick(P),'Tres Leches FC vs Paltas FC | Jornada 6 | Liga Cerritos 9');
 // Partido de prueba sin edición: el título de siempre.
 assert.equal(metadatosYoutube({...P,edicion:''},null,{estructura:true}).snippet.title,'Tres Leches FC vs Paltas FC | Jornada 6 | Liga Cerritos ');
 assert.ok(Array.from(metadatosYoutube({...P,equipo_local:'Ñ'.repeat(150)},null,{estructura:true}).snippet.title).length<=100);
});

test('«Subir los partidos de la fecha»: sube en cola sólo los compilados de esa fecha, con el título de la liga',async t=>{
 const dir=temporal(t),bibliotecas=new Map(),subidas=[];
 const biblioteca=p=>{const id=String(p.fixture_id);if(!bibliotecas.has(id)){const b=new Biblioteca({raiz:resolve(dir,'clips')});b.abrir(p);bibliotecas.set(id,b);}return bibliotecas.get(id);};
 const liga=new Liga({mock:true});await liga.login('a@b.cl','x');
 const c=new PartidosCompletos({produccion:{biblioteca},liga,oauth:{estado:()=>({conectado:true,configurado:true})},partido:()=>null,seleccionado:()=>P,puertos:()=>[],dir:resolve(dir,'local'),
  subidor:{subir:async(archivo,meta,s,{guardar})=>{subidas.push(meta.snippet.title);s.video={id:'v'+subidas.length,url:'https://youtu.be/v'+subidas.length,privacidad:'unlisted'};guardar();return s.video;}}});
 const partidos=[P,{...P,fixture_id:'f2',equipo_local:'Cuervos CSD',equipo_visitante:'Pulpos'},{...P,fixture_id:'f3',equipo_local:'Whisky',equipo_visitante:'Unión la Villa'},{...P,fixture_id:'f4',etapa:'Jornada 5',equipo_local:'Otro',equipo_visitante:'Rival'}];
 for(const p of partidos){const j=c.abrir(p);j.d.planilla={equipos:{},goles:[]};if(p.fixture_id!=='f3'){const archivo=resolve(j.b.dir,'partido.mp4');fs.writeFileSync(archivo,'video');j.d.unido={archivo,fuente:{tipo:'linea'}};}c.guardar(j);}
 const r=c.pedirFecha();
 assert.equal(r.fecha,'Edición 9 / Fecha 6');assert.deepEqual(r.encolados,['Tres Leches FC vs Paltas FC','Cuervos CSD vs Pulpos']);assert.deepEqual(r.omitidos,[{partido:'Whisky vs Unión la Villa',motivo:'falta compilarlo'}]);
 for(let i=0;i<200&&(subidas.length<2||c.ocupado);i++)await new Promise(ok=>setTimeout(ok,10));
 assert.deepEqual(subidas,['Liga Cerritos 9°edición | Fecha 6° | Tres Leches FC vs Paltas FC','Liga Cerritos 9°edición | Fecha 6° | Cuervos CSD vs Pulpos']);
 assert.equal(c.trabajos.get('f1').d.estado,'Listo');assert.equal(c.trabajos.get('f2').d.youtube.video.id,'v2');assert.equal(c.trabajos.get('f4').d.youtube.video,undefined);// la otra fecha no se toca
 assert.throws(()=>c.pedirFecha(),/No hay partidos por subir en Edición 9 \/ Fecha 6.*ya está en YouTube/);
 // Sin canal conectado no pone nada en cola.
 c.oauth={estado:()=>({conectado:false,configurado:true})};assert.throws(()=>c.pedirFecha(),/conecta el canal/);
});

test('sesión de la liga guardada: se retoma al abrir, sin claves en disco; cerrar sesión la borra',async t=>{
 const archivoSesion=resolve(temporal(t),'liga-sesion.json');let n=0,admin=true,caida=false,rechazar=false;const pedidas=[];
 const fetchFn=async(url,op)=>{const ruta=new URL(url).pathname.slice('/api/app/'.length),body=op.body?JSON.parse(op.body):null;pedidas.push(ruta);
  if(caida)throw TypeError('fetch failed');const json=(d,status=200)=>({ok:status<300,status,json:async()=>d});
  const sesion=()=>({access_token:'acceso-'+(++n),refresh_token:'renueva-'+n,expires_in:3600,usuario:{email:'admin@ejemplo.cl',admin:true,puede_planillar:true}});
  if(ruta==='login')return json(sesion());
  if(ruta==='refrescar'){if(rechazar||body.refresh_token!=='renueva-'+n)return json({error:'refresh inválido'},401);return json(sesion());}
  if(ruta==='yo')return json({usuario:{email:'admin@ejemplo.cl',admin,puede_planillar:admin}});return json({ok:true});};
 const nueva=()=>new Liga({mock:true,fetchFn,archivoSesion});
 let l=nueva();l.usarModo(false);await l.login('admin@ejemplo.cl','clave-secreta-123');
 const guardado=fs.readFileSync(archivoSesion,'utf8');assert.deepEqual(JSON.parse(guardado),{refresh_token:'renueva-1',email:'admin@ejemplo.cl'});assert.ok(!guardado.includes('clave-secreta-123')&&!guardado.includes('acceso-'));
 // Se cierra y se abre el Director: arranca simulado y la sesión guardada lo deja conectado a la liga real.
 l=nueva();assert.equal(l.estadoSesion().conectado,false);const s=await l.restaurarSesion();
 assert.deepEqual({conectado:s.conectado,simulado:s.simulado,usuario:s.usuario},{conectado:true,simulado:false,usuario:'admin@ejemplo.cl'});
 assert.equal(JSON.parse(fs.readFileSync(archivoSesion,'utf8')).refresh_token,'renueva-2');// la liga rota la renovación: se guarda la nueva
 // Sin internet al abrir: no conecta, pero la sesión queda para el siguiente intento.
 caida=true;l=nueva();await assert.rejects(l.restaurarSesion());assert.equal(l.estadoSesion().conectado,false);assert.equal(l.mock,true);assert.ok(fs.existsSync(archivoSesion));caida=false;
 // Cambiar a simulado no la borra; «Cerrar sesión» sí.
 l=nueva();await l.restaurarSesion();l.usarModo(true);assert.ok(fs.existsSync(archivoSesion));
 l=nueva();await l.restaurarSesion();l.logout();assert.ok(!fs.existsSync(archivoSesion));assert.equal((await nueva().restaurarSesion()).conectado,false);
 // Renovación rechazada por la liga (vencida o revocada) o cuenta que dejó de ser admin: se borra y hay que entrar de nuevo.
 l=nueva();l.usarModo(false);await l.login('admin@ejemplo.cl','x');rechazar=true;await assert.rejects(nueva().restaurarSesion(),/refresh inválido/);assert.ok(!fs.existsSync(archivoSesion));rechazar=false;
 l=nueva();l.usarModo(false);await l.login('admin@ejemplo.cl','x');admin=false;await assert.rejects(nueva().restaurarSesion(),/administradora/);assert.ok(!fs.existsSync(archivoSesion));
 // Sin archivoSesion (pruebas, modo sin dispositivos) nada cambia.
 assert.equal((await new Liga({mock:true,fetchFn}).restaurarSesion()).conectado,false);
});

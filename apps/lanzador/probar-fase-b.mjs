// Simulación larga de la FASE B (partido de 2 x 20 min con el reloj simulado; medios sintéticos 160x90, ffmpeg CPU).
// Uso: node apps/lanzador/probar-fase-b.mjs [minutos por tiempo] [informe.json]
// Sin iPhones, sin OBS real (OBS falso), sin YouTube (subida simulada) y sin VPS real (servidor de subida falso local).
import fs from 'node:fs';import os from 'node:os';import {resolve} from 'node:path';
import {simularPartido} from './en-vivo-simulacion.mjs';
const minutos=Number(process.argv[2])||20,informe=process.argv[3]||null;
const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-fase-b-')),t0=Date.now();
try{
 const s=await simularPartido({dir,minutos1T:minutos,minutos2T:minutos,varEn:Math.min(minutos-1,12)});
 const r={fecha:new Date().toISOString(),minutos_por_tiempo:minutos,segundos_reales:Math.round((Date.now()-t0)/1000),
  avisos_corte:{a_los_7_min:s.aviso1,repetido_tras_ahora_no:s.aviso2},cortes:s.cortes,
  tramos:s.envivo.d.tramos.map(t=>({n:t.n,camara:t.camara,rol:t.rol,periodo:t.periodo,capsula:t.capsula,segundos:Math.round((t.fin_ms-t.inicio_ms)/1000),motivo:t.motivo,caidas:t.desconexiones.length})),
  highlight1T:{estado:s.h1.estado,duracion:s.h1.duracion,clips:s.lineaH1.items.filter(i=>i.tipo==='clip').map(i=>i.medio)},obs:{al_aire:s.programa,despues:s.vuelta},
  linea:s.lineaFinal.items.map(i=>i.tipo==='clip'?`${i.periodo}T ${i.nombre} ${Math.round(i.fin-i.inicio)}s`:i.animacion),faltan:s.lineaFinal.faltan,huecos:s.lineaFinal.huecos,marcador:s.lineaFinal.opciones.marcador,
  compilacion:{estado:s.compilacion?.estado,duracion:s.unido?.duracion,transcurrido:s.compilacion?.transcurrido},youtube:s.pedidos,
  capsulas_vps:[...s.subidas.entries()].map(([n,a])=>({nombre:n,bytes:a.bytes,cerrado:!!a.cerrado})),bot:s.bot,recuperado:{fixture:s.recuperado.fixture_id,estado:s.recuperado.estado}};
 console.log(JSON.stringify(r,null,1));if(informe)fs.writeFileSync(informe,JSON.stringify(r,null,2));
}finally{fs.rmSync(dir,{recursive:true,force:true});}

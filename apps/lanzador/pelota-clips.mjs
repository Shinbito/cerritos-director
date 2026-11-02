// Reutiliza detecciones del director; no ejecuta otro modelo.
import fs from 'node:fs';import {resolve} from 'node:path';import {guardarJSON} from './transferencias.mjs';
export class PelotaClips {
 constructor(){this.historial=new Map();}
 observar(camaras,asignaciones,ahora=Date.now()){for(const c of camaras||[]){const a=asignaciones.find(a=>a.id===c.id),p=c.balon;if(!a||!p||!Number.isFinite(c.edad)||c.edad>1500||!Number.isFinite(p.x)||p.x<0||p.x>1)continue;const nombre='iPhone '+(a.puerto-8089),lista=this.historial.get(nombre)||[];lista.push({ms:ahora-c.edad,x:p.x,y:p.y});this.historial.set(nombre,lista.filter(p=>ahora-p.ms<130000).slice(-650));}}
 guardar(b,clip,hasta=Date.now()){const ruta=resolve(b.dir,'.cerritos/pelota.json'),datos=fs.existsSync(ruta)?JSON.parse(fs.readFileSync(ruta,'utf8')):{};const porCamara={};for(const f of clip.archivos||[]){const dur=f.duracion||clip.duracion,desde=hasta-dur*1000;porCamara[f.camara]=(this.historial.get(f.camara)||[]).filter(p=>p.ms>=desde&&p.ms<=hasta).map(p=>({seg:(p.ms-desde)/1000,x:p.x,y:p.y}));}datos[clip.id]=porCamara;guardarJSON(ruta,datos);}
}

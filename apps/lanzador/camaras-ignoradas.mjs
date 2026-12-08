// Cámaras ignoradas: iPhones que macOS (o la app) ofrece pero que Cerritos no debe usar.
// Ejemplo: la Cámara de Continuidad lista cualquier iPhone cercano con la misma cuenta de Apple, aunque no esté
// conectado; Cerritos le abría un puente que reintentaba sin imagen. Se guardan en local/camaras-ignoradas.json.
import fs from 'node:fs';

export class CamarasIgnoradas {
 constructor(archivo){this.archivo=archivo;this.ids=new Set();
  try{const l=JSON.parse(fs.readFileSync(archivo,'utf8'));if(Array.isArray(l))for(const x of l)if(typeof x==='string')this.ids.add(x);}catch{}}
 tiene(udid){return this.ids.has(udid);}
 lista(){return [...this.ids];}
 // ignorar=true la saca de Cerritos; false la vuelve a usar. Devuelve la lista nueva.
 poner(udid,ignorar){
  if(typeof udid!=='string'||!/^[0-9A-Za-z-]{8,64}$/.test(udid))throw Error('Cámara desconocida.');
  if(ignorar)this.ids.add(udid);else this.ids.delete(udid);
  fs.writeFileSync(this.archivo,JSON.stringify(this.lista()));return this.lista();}
 // Quita de la lista de dispositivos los ignorados (acepta "udid" o {udid}).
 filtrar(dispositivos){return dispositivos.filter(d=>!this.ids.has(typeof d==='string'?d:d.udid));}
}

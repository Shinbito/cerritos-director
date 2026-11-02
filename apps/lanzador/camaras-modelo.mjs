export function unirCamaras(phones,obs=[],asignaciones=[]){
 const base=asignaciones.length?asignaciones:phones.map(c=>({...c,id:c.id||'iphone'+(c.puerto-8089)}));
 return base.map(a=>{const p=phones.find(p=>p.puerto===a.puerto),k=obs.find(k=>k.id===a.id);return {...a,...p,nombre:a.nombre,conectado:!!p?.conectado,obsCam:k};});
}

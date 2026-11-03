// Compartido entre el navegador y Node: nombres y orden del fixture.
export function sugerirPartes(nombres){
 return [...nombres].sort((a,b)=>a.localeCompare(b,'es',{numeric:true})).map(nombre=>{
  const m=/ - ([12])T(?: \((\d+)\))?\.[^.]+$/i.exec(nombre);
  return {nombre,periodo:m?Number(m[1]):null,segmento:m?Number(m[2]||1):null};
 });
}
export function nombreParte(p,a){
 if(!p?.fixture_id||!p.equipo_local||!p.equipo_visitante)throw Error('Faltan los nombres oficiales del fixture.');
 const limpiar=s=>String(s).normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001f]/g,'').replace(/[. ]+$/,'');
 const fecha=String(p.fecha||'').slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(fecha))throw Error('El fixture no tiene fecha. Carga el partido de la liga.');
 if(![1,2].includes(a.periodo)||!Number.isInteger(a.segmento)||a.segmento<1)throw Error('Asigna tiempo y orden a cada parte.');
 return `${fecha} ${limpiar(p.equipo_local)} vs ${limpiar(p.equipo_visitante)} - ${a.periodo}T${a.segmento>1?' ('+a.segmento+')':''}.mp4`;
}
export function validarPartes(partes,{completos=true}={}){
 for(const a of partes)if(![1,2].includes(a.periodo)||!Number.isInteger(a.segmento)||a.segmento<1)throw Error('Asigna tiempo y orden a cada parte.');
 for(const periodo of [1,2]){const lista=partes.filter(a=>a.periodo===periodo).sort((a,b)=>a.segmento-b.segmento);if(!lista.length){if(completos)throw Error('Falta '+periodo+'T.');continue;}if(lista.some((a,i)=>a.segmento!==i+1))throw Error('El orden de '+periodo+'T debe ser 1, 2, 3… sin repetidos.');}
 return [...partes].sort((a,b)=>a.periodo-b.periodo||a.segmento-b.segmento);
}

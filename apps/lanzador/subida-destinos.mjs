// La lista viene del operador, nunca del link firmado ni de la respuesta remota.
export function validarDestinoSubida(link){
 let u;try{u=new URL(link);}catch{throw Error('Link de subida inválido.');}
 if(typeof link!=='string'||link.length>4096||/\s/.test(link)||u.protocol!=='https:'||u.username||u.password||u.hash)throw Error('La subida exige HTTPS sin usuario, clave ni fragmento.');
 const origenes=(process.env.CERRITOS_SUBIDA_ORIGENES||'').split(',').map(s=>s.trim()).filter(Boolean);
 if(!origenes.includes(u.origin))throw Error('Destino de subida no configurado en CERRITOS_SUBIDA_ORIGENES.');
 return u;
}

// Contrato local de la revision: un pedido crea un solo clip, elegir equipo es una accion aparte.
export async function atenderVar(q,r,{flujo,config}){
 const u=new URL(q.url,'http://127.0.0.1');if(!['/var/clip','/var/equipo','/var/reanudar','/var/reproducir','/var/config'].includes(u.pathname))return false;
 const json=(d,c=200)=>{r.writeHead(c,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});r.end(JSON.stringify(d));};
 if(q.method==='GET'&&u.pathname==='/var/config'){json({minutos:config.minutos});return true;}
 if(q.method!=='POST'||q.headers['x-cerritos']!=='1'){json({error:'Orden local no autorizada.'},403);return true;}
 try{
  let raw='';for await(const b of q){raw+=b;if(raw.length>4000)throw Error('Solicitud demasiado grande.');}const d=raw?JSON.parse(raw):{};let res;
  if(u.pathname==='/var/config'){
   const min=Number(u.searchParams.get('min'));if(!Number.isFinite(min)||min<.05||min>config.max)throw Error('Elige una duración entre 3 y '+config.max*60+' segundos.');
   config.minutos=min;res={minutos:min};
  }else if(u.pathname==='/var/clip'){
   const min=u.searchParams.has('min')?Number(u.searchParams.get('min')):config.minutos;if(!Number.isFinite(min)||min<.05||min>config.max)throw Error('Duración de VAR inválida.');
   // aviso (p. ej. un iPhone no confirmó la pausa) va aparte de error: el clip sí se guardó y la ventana no debe tratarlo como fallo.
   config.minutos=min;const f=await flujo.pedir('app',min);res={...f.clip,existente:!!f.existente,...(f.aviso?{aviso:f.aviso}:{}),...(f.error?{error:f.error}:{})};
  }else if(u.pathname==='/var/equipo')res=await flujo.elegirEquipo(d.lado);
  else if(u.pathname==='/var/reanudar')res=await flujo.reanudar('app',d);
  else res=await flujo.reproducir({alAire:u.searchParams.get('aire')==='1'});
  json(res,res?.error?400:200);
 }catch(e){json({error:e.message},400);}return true;
}

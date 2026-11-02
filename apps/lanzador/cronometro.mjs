// La misma lectura alimenta Partido tanto en simulación como con un fixture de prueba.
export async function leerCronometro({liga,sinDispositivos=false,url,fetchFn=fetch}){
 if(liga.mock&&liga.estadoSesion().conectado)return liga.partidoActual();
 if(sinDispositivos)return null;
 const u=new URL(url);if(liga.fixtureElegido!==null)u.searchParams.set('fixture_id',String(liga.fixtureElegido));
 const r=await fetchFn(u,{signal:AbortSignal.timeout(4000),headers:{'Cache-Control':'no-store'}});if(!r.ok)throw Error('HTTP '+r.status);return r.json();
}

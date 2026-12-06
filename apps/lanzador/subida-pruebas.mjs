// Solo para transportes de prueba locales. No se importa desde el Director.
export function destinoSubidaPrueba(linkBase){
 const base=new URL(linkBase);
 if(base.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(base.hostname)||base.username||base.password)throw Error('La excepción de prueba exige loopback.');
 return link=>{const u=new URL(link);if(u.origin!==base.origin||u.username||u.password||u.hash)throw Error('Destino ajeno a la prueba.');return u;};
}

// «Revisar VAR» en su propia ventana (para otra pantalla). Mientras está abierta, la cabina queda libre para dirigir.
export const CANDADO='cerritos-var-ventana',RUTA='/var-ventana',NOMBRE='cerritosVar',CANAL='cerritos-var';
export function crearVentanaVar({abrir=(u,n)=>window.open(u,n),locks=navigator.locks,canal=()=>new BroadcastChannel(CANAL)}={}){
 let w=null,c=null;
 return {
  // Abre la ventana o trae al frente la que ya está. id: clip VAR guardado que se quiere ver. false = el sistema no la dejó abrir.
  async abrir(id=null){if(!w||w.closed){const ya=(await locks.query()).held.some(l=>l.name===CANDADO);w=ya?abrir('',NOMBRE):abrir(RUTA+(id?'?clip='+encodeURIComponent(id):''),NOMBRE);if(!w)return false;if(!ya){w.focus?.();return true;}}
   w.focus?.();if(id)(c||=canal()).postMessage({clip:id});return true;},
 };
}

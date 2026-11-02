// Opciones que comparte el lanzador; los livianos solo se exportan con resolucion explicita.
export const perfilesModelo={v3:'Día',v2:'Noche',v4_nano:'Nano (gimbal)',v4_small:'Small'};
export function argumentosModelo(modelo){
 if(!Object.hasOwn(perfilesModelo,modelo))throw Error('Modelo desconocido');
 return ['--modelo',modelo,...(modelo.startsWith('v4_')?['--resolucion','448']:[])];
}

export function enteroPlanilla(valor,maximo,campo){
 if(valor==null)return null;
 if(!Number.isInteger(valor)||valor<0||valor>maximo)throw Error(campo+' inválido.');
 return valor;
}
export function tiempoPlanilla(g){
 return {minuto:enteroPlanilla(g.minuto,180,'Minuto'),segundo:enteroPlanilla(g.segundo,59,'Segundo')};
}
// La vista también se protege ante datos de una caché o una simulación antigua.
export function ponerTiempoGol(fila,g){
 for(const [campo,max] of [['minuto',180],['segundo',59]]){
  const n=g[campo];fila.querySelector('[data-'+campo+']').value=String(Number.isInteger(n)&&n>=0&&n<=max?n:0);
 }
}

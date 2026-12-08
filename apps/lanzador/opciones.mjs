// Un puerto de prueba tiene su propio buffer y no se conecta al hardware.
export function opciones(args=process.argv.slice(2),env=process.env){
 const i=args.indexOf('--puerto');
 const puerto=Number(i>=0?args[i+1]:env.CERRITOS_PUERTO||8099);
 if(!Number.isInteger(puerto)||puerto<1024||puerto>65535)throw Error('Puerto inválido (1024 a 65535).');
 const sinDispositivos=args.includes('--sin-dispositivos');
 return {puerto,sinDispositivos,buffer:sinDispositivos||puerto!==8099?'cerritos-var-prueba-'+puerto:'cerritos-var'};
}
export const OPCIONES=opciones();
// Gimbal guardado por ahora (pedido del dueño, 08-12-2026): sin botones a la vista tampoco se mueve solo. CERRITOS_GIMBAL=1 lo vuelve a usar.
export const GIMBAL=process.env.CERRITOS_GIMBAL==='1';

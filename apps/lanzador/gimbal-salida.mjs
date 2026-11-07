// Salida del gimbal (protocol/CCAM-GIMBAL.md): 'ble' = Bluetooth del PC (gimbal_ble.py en Windows; app TOKQI en el Mac)
// | 'iphone' = ordenes por el cable USB al iPhone del gimbal, que las reenvia por SU Bluetooth (recibir_iphone.py --gimbal).
// En los dos casos el Director escribe en 127.0.0.1:8766 y el estado esta en 127.0.0.1:8767/estado.
import fs from 'node:fs';
export const SALIDAS=['ble','iphone'];
export function leerSalida(archivo,env={}){
 if(SALIDAS.includes(env.CERRITOS_GIMBAL_SALIDA))return env.CERRITOS_GIMBAL_SALIDA;
 try{const s=JSON.parse(fs.readFileSync(archivo,'utf8')).salida;if(SALIDAS.includes(s))return s;}catch{}
 return 'ble';}
export function guardarSalida(archivo,s){if(!SALIDAS.includes(s))throw Error('Salida del gimbal desconocida (ble | iphone)');fs.writeFileSync(archivo,JSON.stringify({salida:s}));return s;}
// el control Bluetooth del PC solo en Windows y solo con salida 'ble' (en 'iphone' los puertos 8766/8767 son del receptor)
export const usarBle=(salida,win)=>win&&salida==='ble';
export function argsReceptor(receptor,c,salida){
 const a=['-u',receptor,'--udid',c.udid,'--puerto',String(c.puerto)];
 return salida==='iphone'&&c.gimbal?[...a,'--gimbal']:a;}
// texto del indicador del seguimiento a partir de 8767/estado (null = nadie responde)
export function indicadorGimbal(salida,e){
 if(salida==='iphone'){
  if(!e)return {salida,conectado:false,latencia_ms:null,texto:'Gimbal vía iPhone: sin receptor (¿iPhone del gimbal conectado?)'};
  const lat=Number.isFinite(e.latencia_ms)?' · latencia '+Math.round(e.latencia_ms)+' ms':'';
  const txt=e.detenido?'DETENIDO':e.conectado?'conectado'+lat:(e.bluetooth||'sin conexión');
  return {salida,conectado:!!e.conectado,detenido:!!e.detenido,latencia_ms:e.latencia_ms??null,bateria:e.bateria??null,texto:'Gimbal vía iPhone: '+txt};}
 if(!e)return {salida,conectado:false,latencia_ms:null,texto:'Gimbal por Bluetooth del PC'+(process.platform==='darwin'?' (app TOKQI)':': control apagado')};
 return {salida,conectado:!!e.listo,detenido:false,latencia_ms:null,texto:'Gimbal por Bluetooth del PC: '+(e.bluetooth||'?')+(e.gimbal?' ('+e.gimbal+')':'')};}

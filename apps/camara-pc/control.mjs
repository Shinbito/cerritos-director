// Cerritos Cámara (PC): reglas del control del gimbal, sin red ni procesos (las prueba tests.mjs).
// El seguimiento lo calcula el motor de siempre (gimbal-director/live/prediccion.mjs, modos Preciso y Suave); aquí
// solo se decide QUÉ orden sale cada 50 ms según el modo de la app, los ajustes y la seguridad.
// Coordenadas: pan > 0 gira a la derecha, tilt > 0 hacia abajo, en -1..1 (como el JSON de 127.0.0.1:8766).

export const MODOS_APP=['suave','preciso','manual','reposo'];
export const SALIDAS=['iphone','ble'];
// sin imagen nueva en este tiempo los modos automáticos frenan (CCAM-GIMBAL.md: seguro de 300 ms)
export const SEGURO_S=0.3;
// la orden manual dura esto: la pantalla la repite cada 100 ms mientras se mantiene apretada
export const MANUAL_S=0.3;

export const AJUSTES_DEFECTO={
 salida:'iphone',      // 'iphone' = órdenes por el cable USB al iPhone (su Bluetooth mueve el gimbal) | 'ble' = Bluetooth del PC
 modo:'suave',         // suave | preciso | manual | reposo
 velMax:1,             // velocidad máxima del gimbal (0.1..1 de la máxima probada)
 velManual:0.5,        // velocidad de las flechas / joystick
 invertirPan:false,invertirTilt:false,
 zona:0.5,             // ancho de la zona central del Suave (fracción de la imagen; el alto es 0.9 de esto)
 gimbalNombre:'M0X',   // prefijo Bluetooth del gimbal
 udid:'',              // iPhone elegido ('' = el primero que aparezca por USB)
};

const num=(v,a,b,d)=>{const x=Number(v);return Number.isFinite(x)?Math.max(a,Math.min(b,x)):d;};
// Mezcla ajustes nuevos con los actuales y deja todo dentro de rango (nunca confía en lo que llega de la pantalla)
export function validarAjustes(nuevo={},actual=AJUSTES_DEFECTO){
 const a={...AJUSTES_DEFECTO,...actual},n=nuevo||{};
 if('salida' in n&&SALIDAS.includes(n.salida))a.salida=n.salida;
 if('modo' in n&&MODOS_APP.includes(n.modo))a.modo=n.modo;
 if('velMax' in n)a.velMax=num(n.velMax,0.1,1,a.velMax);
 if('velManual' in n)a.velManual=num(n.velManual,0.05,1,a.velManual);
 if('zona' in n)a.zona=num(n.zona,0.15,0.85,a.zona);
 for(const k of ['invertirPan','invertirTilt'])if(k in n)a[k]=n[k]===true||n[k]==='true';
 if('gimbalNombre' in n&&/^[A-Za-z0-9 _-]{1,20}$/.test(String(n.gimbalNombre)))a.gimbalNombre=String(n.gimbalNombre);
 if('udid' in n&&/^[A-Za-z0-9-]{0,64}$/.test(String(n.udid??'')))a.udid=String(n.udid??'');
 return a;}

// Parámetros del Suave que cambian con el ajuste "zona" (sobre prediccionDefaults de prediccion.mjs)
export const zonaSuave=z=>({zonaAncho:z,zonaAlto:Math.round(z*0.9*1000)/1000});

const lim=(v,m)=>Math.max(-m,Math.min(m,Number.isFinite(v)?v:0));
// Orden LÓGICA (la que entiende el seguidor). La física sale de aplicarInversion.
//  parado: botón PARAR enganchado. edadCuadro: s desde la última imagen (null = nunca hubo).
//  auto: {pan,tilt} del seguidor. manual: {pan,tilt,t} última orden de las flechas.
export function decidir({ajustes,parado=false,ahora,edadCuadro,auto,manual}){
 const a=ajustes||AJUSTES_DEFECTO,m=a.velMax;
 if(parado)return {pan:0,tilt:0,control:'parado'};
 if(a.modo==='reposo')return {pan:0,tilt:0,control:'reposo'};
 if(a.modo==='manual'){
  if(manual&&ahora-manual.t<=MANUAL_S)return {pan:lim(manual.pan,m),tilt:lim(manual.tilt,m),control:'manual'};
  return {pan:0,tilt:0,control:'manual (quieto)'};}
 // Suave / Preciso: sin imagen fresca no se mueve
 if(edadCuadro===null||edadCuadro===undefined||!(edadCuadro<=SEGURO_S))return {pan:0,tilt:0,control:'sin imagen (frenado)'};
 return {pan:lim(auto?.pan,m),tilt:lim(auto?.tilt,m),control:a.modo};}

// Gimbal montado al revés o con los ejes cruzados: solo cambia lo que sale al gimbal, no lo que cree el seguidor.
export function aplicarInversion(o,a){return {pan:(a.invertirPan?-1:1)*o.pan||0,tilt:(a.invertirTilt?-1:1)*o.tilt||0};}

// Estado del puente (127.0.0.1:8767/estado) normalizado: gimbal_ble.py ('ble') y recibir_iphone.py --gimbal ('iphone')
export function resumenGimbal(e,salida){
 if(!e)return {responde:false,conectado:false,detenido:false,latencia_ms:null,texto:salida==='iphone'?'sin receptor del iPhone':'control Bluetooth apagado'};
 const conectado=e.salida==='iphone'?!!e.conectado:!!e.listo;
 const lat=Number.isFinite(e.latencia_ms)?e.latencia_ms:null;
 return {responde:true,salida:e.salida||salida,conectado,detenido:!!e.detenido,frenado:!!e.frenado,latencia_ms:lat,
  latencia_p95_ms:Number.isFinite(e.latencia_p95_ms)?e.latencia_p95_ms:null,nombre:e.gimbal||null,
  texto:String(e.bluetooth||(conectado?'conectado':'sin conexión'))};}

// Las órdenes de los botones vienen con un encabezado propio (otra página web no puede mandarlas)
export const permitido=h=>h?.['x-cerritos']==='1';

// Cerritos Cámara (PC): reglas del control del gimbal, sin red ni procesos (las prueba tests.mjs).
// Igual que TOKQI Controller del Mac (ControlManual.swift + MandoGimbal de Cerritos Cámara del iPhone):
//  - el manual SIEMPRE gana: mouse, flechas o mando mueven en cualquier modo; el autónomo vuelve 2 s después de soltar;
//  - velocidad máxima de giro y arriba/abajo = límite (no escala) de todo lo que sale;
//  - escala del stick 24 PAN / 18 TILT (máximo probado), ajustable 1..100: la aplica el puente (byte = 128 ± escala);
//  - PARAR (DETENER enganchado) manda sobre todo; sin imagen nueva en 300 ms el autónomo frena (seguro).
// El seguimiento lo calcula el motor de siempre (gimbal-director/live/prediccion.mjs, modos Preciso y Suave).
// Coordenadas: pan > 0 gira a la derecha, tilt > 0 hacia abajo, en -1..1 (como el JSON de 127.0.0.1:8766).

export const MODOS_APP=['suave','preciso','manual','reposo'];
export const SALIDAS=['iphone','ble'];
export const DETECTORES=['nano2','medium'];
export const NOMBRE_DETECTOR={nano2:'Nano 2.0',medium:'Medium'};
// sin imagen nueva en este tiempo los modos automáticos frenan (CCAM-GIMBAL.md: seguro de 300 ms)
export const SEGURO_S=0.3;
// la orden manual dura esto: la pantalla la repite cada 50-100 ms mientras se mantiene apretada
export const MANUAL_S=0.3;
// el autónomo vuelve este tiempo después de la última orden manual que movía (ControlManual.manualGana)
export const MANUAL_GANA_S=2;
// escala probada del stick (MandoGimbal.escalaPan / escalaTilt) y máximo del byte (128 ± 100)
export const ESCALA_PROBADA={pan:24,tilt:18};
export const ESCALA_MAXIMA=100;
// zona muerta del mando físico (ControlManual.zonaMuerta)
export const ZONA_MUERTA=0.05;

export const AJUSTES_DEFECTO={
 salida:'iphone',      // 'iphone' = órdenes por el cable USB al iPhone (su Bluetooth mueve el gimbal) | 'ble' = Bluetooth del PC
 modo:'suave',         // suave | preciso (autónomo) | manual | reposo
 maxPan:1,maxTilt:1,   // "Velocidad máxima de giro" y "arriba/abajo" (0,1..1): límite de todas las órdenes
 escalaPan:ESCALA_PROBADA.pan,escalaTilt:ESCALA_PROBADA.tilt, // escala del stick (1..100)
 invertirPan:false,invertirTilt:false, // "Invertir PAN/TILT del autónomo" (gimbal montado al revés)
 palancasSeparadas:false,              // mando físico: izquierda PAN, vertical de la derecha TILT
 intercambiarMando:false,invertirPanMando:true,invertirTiltMando:true, // "Ajustes del mando" (como TOKQI)
 movimientoSuave:false,                // acelera y frena gradualmente el manual
 zona:0.5,             // ancho de la zona central del Suave (fracción de la imagen; el alto es 0.9 de esto)
 detector:'nano2',     // nano2 (Nano 2.0, 2 clases) | medium (Medium v3, 8 clases)
 gimbalNombre:'M0X',   // prefijo Bluetooth del gimbal
 udid:'',              // iPhone elegido ('' = el primero que aparezca por USB)
};

const num=(v,a,b,d)=>{const x=Number(v);return Number.isFinite(x)?Math.max(a,Math.min(b,x)):d;};
const BOOLEANOS=['invertirPan','invertirTilt','palancasSeparadas','intercambiarMando','invertirPanMando','invertirTiltMando','movimientoSuave'];
// Mezcla ajustes nuevos con los actuales y deja todo dentro de rango (nunca confía en lo que llega de la pantalla)
export function validarAjustes(nuevo={},actual=AJUSTES_DEFECTO){
 const previo={...actual};
 // ajustes guardados antes de la 2.0: una sola "velocidad máxima" (velMax) para los dos ejes
 if(previo.velMax!==undefined&&previo.maxPan===undefined){previo.maxPan=previo.velMax;previo.maxTilt=previo.velMax;}
 delete previo.velMax;delete previo.velManual;
 const a={...AJUSTES_DEFECTO,...previo},n={...(nuevo||{})};
 if('velMax' in n&&!('maxPan' in n)){n.maxPan=n.velMax;n.maxTilt=n.velMax;}
 for(const k of Object.keys(a))if(!(k in AJUSTES_DEFECTO))delete a[k];
 if('salida' in n&&SALIDAS.includes(n.salida))a.salida=n.salida;
 if('modo' in n&&MODOS_APP.includes(n.modo))a.modo=n.modo;
 if('detector' in n&&DETECTORES.includes(n.detector))a.detector=n.detector;
 for(const k of ['maxPan','maxTilt'])if(k in n)a[k]=num(n[k],0.1,1,a[k]);
 if('escalaPan' in n)a.escalaPan=num(n.escalaPan,1,ESCALA_MAXIMA,a.escalaPan);
 if('escalaTilt' in n)a.escalaTilt=num(n.escalaTilt,1,ESCALA_MAXIMA,a.escalaTilt);
 if('zona' in n)a.zona=num(n.zona,0.15,0.85,a.zona);
 for(const k of BOOLEANOS)if(k in n)a[k]=n[k]===true||n[k]==='true';
 if('gimbalNombre' in n&&/^[A-Za-z0-9 _-]{1,20}$/.test(String(n.gimbalNombre)))a.gimbalNombre=String(n.gimbalNombre);
 if('udid' in n&&/^[A-Za-z0-9-]{0,64}$/.test(String(n.udid??'')))a.udid=String(n.udid??'');
 for(const k of ['maxPan','maxTilt'])a[k]=num(a[k],0.1,1,1);
 a.escalaPan=num(a.escalaPan,1,ESCALA_MAXIMA,ESCALA_PROBADA.pan);a.escalaTilt=num(a.escalaTilt,1,ESCALA_MAXIMA,ESCALA_PROBADA.tilt);
 if(!DETECTORES.includes(a.detector))a.detector=AJUSTES_DEFECTO.detector;
 return a;}

// Parámetros del Suave que cambian con el ajuste "zona" (sobre prediccionDefaults de prediccion.mjs)
export const zonaSuave=z=>({zonaAncho:z,zonaAlto:Math.round(z*0.9*1000)/1000});

const lim=(v,m)=>Math.max(-m,Math.min(m,Number.isFinite(v)?v:0));
const autonomo=m=>m==='suave'||m==='preciso';
// Orden LÓGICA (la que entiende el seguidor). La física sale de aplicarInversion.
//  parado: botón PARAR enganchado. edadCuadro: s desde la última imagen (null = nunca hubo).
//  auto: {pan,tilt} del seguidor. manual: {pan,tilt,t,tMueve} última orden manual (t) y última que movía (tMueve).
export function decidir({ajustes,parado=false,ahora,edadCuadro,auto,manual}){
 const a=ajustes||AJUSTES_DEFECTO;
 if(parado)return {pan:0,tilt:0,control:'parado'};
 // el manual gana: una orden manual vigente manda en cualquier modo
 if(manual&&ahora-manual.t<=MANUAL_S&&(manual.pan||manual.tilt))
  return {pan:lim(manual.pan,a.maxPan),tilt:lim(manual.tilt,a.maxTilt),control:'manual'};
 if(a.modo==='reposo')return {pan:0,tilt:0,control:'reposo'};
 if(a.modo==='manual')return {pan:0,tilt:0,control:'manual (quieto)'};
 // autónomo suspendido mientras se usa el manual, hasta 2 s después de soltar
 if(manual&&Number.isFinite(manual.tMueve)&&ahora-manual.tMueve<MANUAL_GANA_S)
  return {pan:0,tilt:0,control:`manual (el autónomo vuelve en ${Math.ceil(MANUAL_GANA_S-(ahora-manual.tMueve))} s)`};
 // Suave / Preciso: sin imagen fresca no se mueve
 if(edadCuadro===null||edadCuadro===undefined||!(edadCuadro<=SEGURO_S))return {pan:0,tilt:0,control:'sin imagen (frenado)'};
 return {pan:lim(auto?.pan,a.maxPan),tilt:lim(auto?.tilt,a.maxTilt),control:a.modo};}

// "Invertir PAN/TILT del autónomo": solo cambia lo que sale al gimbal en el autónomo, no lo que cree el seguidor
// (como TOKQI Controller). El mando físico tiene sus propias correcciones (corregirMando).
export function aplicarInversion(o,a){
 if(!autonomo(o.control))return {pan:o.pan||0,tilt:o.tilt||0};
 return {pan:(a.invertirPan?-1:1)*o.pan||0,tilt:(a.invertirTilt?-1:1)*o.tilt||0};}

// Curva del mando físico de TOKQI Controller: quita la zona muerta y sube en cuadrado.
export function curvaMando(v){const x=Number(v);if(!Number.isFinite(x))return 0;const m=Math.min(1,Math.abs(x));
 if(m<=ZONA_MUERTA)return 0;const l=(m-ZONA_MUERTA)/(1-ZONA_MUERTA);return Math.sign(x)*l*l;}
// "Ajustes del mando": intercambiar e invertir ejes del mando físico (por defecto invierte los dos, como TOKQI)
export function corregirMando(pan,tilt,a){let p=pan,t=tilt;if(a.intercambiarMando)[p,t]=[t,p];
 return {pan:(a.invertirPanMando?-1:1)*p||0,tilt:(a.invertirTiltMando?-1:1)*t||0};}
// Palancas del mando (Gamepad API, mapeo estándar): ejes 0/1 izquierda, 3 vertical derecha; cruceta 12-15.
// Devuelve x, y crudos (-1..1, y hacia arriba +) como GameController del Mac.
export function ejesMando(ejes=[],botones=[],separadas=false){
 const b=i=>{const v=botones[i];return !!(v&&(v===true||v.pressed||Number(v.value??v)>0.5));};
 const dx=(b(15)?1:0)-(b(14)?1:0),dy=(b(12)?1:0)-(b(13)?1:0);
 const lx=Number(ejes[0])||0,ly=-(Number(ejes[1])||0),ry=-(Number(ejes[3])||0);
 return {x:dx||lx,y:dy||(separadas?ry:ly)};}

// Movimiento suave del manual, por ciclo de 50 ms (TOKQI: 63/1000 cada 30 ms al frenar; pasos finos al mover)
export function acercar(actual,objetivo){const e=Math.abs(objetivo-actual);
 const paso=objetivo===0?0.105:Math.min(0.052,Math.max(0.013,e*0.35));
 return actual<objetivo?Math.min(objetivo,actual+paso):actual>objetivo?Math.max(objetivo,actual-paso):actual;}

// Botones "Probar PAN/TILT": 10 bytes sobre el centro (138) con la escala vigente
export const ordenPrueba=(escala,bytes=10)=>Math.min(1,Math.ceil(bytes/Math.max(1e-6,escala)*1000)/1000);
// Bytes que salen al gimbal (MandoGimbal.stick): milésimas redondeadas, truncado hacia 0
export function stick(pan,tilt,ep=ESCALA_PROBADA.pan,et=ESCALA_PROBADA.tilt){
 const uno=(v,e)=>128+Math.trunc(Math.round(lim(v,1)*1000)/1000*e);return {x:uno(pan,ep),y:uno(tilt,et)};}

// Estado del puente (127.0.0.1:8767/estado) normalizado: gimbal_ble.py ('ble') y recibir_iphone.py --gimbal ('iphone')
export function resumenGimbal(e,salida){
 if(!e)return {responde:false,conectado:false,detenido:false,latencia_ms:null,texto:salida==='iphone'?'sin receptor del iPhone':'control Bluetooth apagado',
  encontrados:[],gatt:[],servicios:[],lectura_pan:null,paquetes:0,escala:null};
 const conectado=e.salida==='iphone'?!!e.conectado:!!e.listo;
 const lat=Number.isFinite(e.latencia_ms)?e.latencia_ms:null;
 const escala=Array.isArray(e.escala)?e.escala:Array.isArray(e.escala_pedida)?e.escala_pedida:null;
 return {responde:true,salida:e.salida||salida,conectado,detenido:!!e.detenido,frenado:!!e.frenado,latencia_ms:lat,
  latencia_p95_ms:Number.isFinite(e.latencia_p95_ms)?e.latencia_p95_ms:null,nombre:e.gimbal||null,
  texto:String(e.bluetooth||(conectado?'conectado':'sin conexión')),
  encontrados:Array.isArray(e.encontrados)?e.encontrados.slice(0,20):[],gatt:Array.isArray(e.gatt)?e.gatt.slice(0,40):[],
  servicios:Array.isArray(e.servicios)?e.servicios:[],lectura_pan:Number.isFinite(e.lectura_pan)?e.lectura_pan:null,
  paquetes:Number.isFinite(e.paquetes)?e.paquetes:0,escala,pausa:!!e.pausa,direccion:e.direccion||null,
  escala_iphone:Number.isFinite(e.escala_pan)?[e.escala_pan,e.escala_tilt]:null};}

// ¿El puente tiene otra escala que la de los ajustes? (se vuelve a mandar)
export const escalaDistinta=(g,a)=>!g?.escala||Math.abs(g.escala[0]-a.escalaPan)>1e-6||Math.abs(g.escala[1]-a.escalaTilt)>1e-6;

// Las órdenes de los botones vienen con un encabezado propio (otra página web no puede mandarlas)
export const permitido=h=>h?.['x-cerritos']==='1';

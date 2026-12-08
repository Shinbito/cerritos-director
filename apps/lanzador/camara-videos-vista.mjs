// Textos de la lista de videos de la cámara nativa (pestaña iPhone, iphone-vista.mjs): tamaño, fecha, marca y estado del iPhone.

export function tamano(n){return n>=1024**3?(n/1024**3).toFixed(1)+' GB':Math.max(0,Math.round(n/1024**2))+' MB';}
export function fechaCorta(ms,hoy=new Date()){const d=new Date(ms),h=d.toLocaleTimeString('es-CL',{hour:'2-digit',minute:'2-digit'});
 return d.toDateString()===hoy.toDateString()?'hoy '+h:d.toLocaleDateString('es-CL',{day:'2-digit',month:'2-digit'})+' '+h;}
// Columna «En el iPhone».
export function marcaIphone(v,copiando){if(v.en_curso)return {texto:'grabando…',clase:'suave'};if(v.en_iphone===true)return {texto:'✓ en el iPhone',clase:'ok'};
 if(copiando)return {texto:'en cola',clase:'suave'};return v.en_iphone===false?{texto:'falta',clase:'falta'}:{texto:'?',clase:'suave'};}
export function textoEstado(d){
 if(!d.ayudante)return 'Falta el ayudante de copia: brew install libimobiledevice y volver a compilar la app.';
 if(d.copiando)return `Copiando ${d.copiando.total} video(s) al iPhone (${tamano(d.copiando.bytes)})… no desconectes el cable.`;
 if(d.iphone?.mensaje)return '⚠️ '+d.iphone.mensaje;
 if(d.iphone)return 'iPhone por cable: ✓'+(d.iphone.libre!=null?' · '+tamano(d.iphone.libre)+' libres':'')+' · la copia queda en VLC › Cerritos (app Archivos).';
 return 'Pulsa «Revisar iPhone» para ver qué videos ya están en el teléfono.';}

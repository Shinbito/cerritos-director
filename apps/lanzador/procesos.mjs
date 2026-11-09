// Procesos pesados (ffmpeg, Chrome sin ventana) lanzados por el Director. En Windows un hijo NO muere con su padre:
// al Salir (o cerrar la app) quedaban ffmpeg compilando y Chrome vivos, con CPU y archivos abiertos. Se anotan aquí y
// matarTodos() los termina antes de salir.
const vivos=new Set();
export function registrar(p){if(!p||p.exitCode!=null)return p;vivos.add(p);const fuera=()=>vivos.delete(p);p.once('exit',fuera);p.once('error',fuera);return p;}
export function matarTodos(){let n=0;for(const p of vivos){try{if(p.exitCode==null&&p.kill())n++;}catch{}}vivos.clear();return n;}
export const cantidadVivos=()=>vivos.size;

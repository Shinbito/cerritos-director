// La selección se conserva en el índice y sirve tanto al aire como al highlight.
export function fuentesClip(c, eleccion = c.angulo || 'principal') {
  const archivos = c.archivos?.length ? c.archivos : [{archivo:c.archivo, camara:c.camara}];
  let indices;
  if (eleccion === 'principal') indices = [0];
  else if (eleccion === 'ambas') {
    if (archivos.length < 2) throw Error('Este clip tiene una sola cámara.');
    const camaras = archivos.map((a,i)=>({a,i})).filter(({a})=>a.camara!=='Al aire').map(({i})=>i);
    indices = camaras.length >= 2 ? camaras : archivos.map((_, i) => i);
  } else {
    const i = archivos.findIndex(a => a.camara === eleccion);
    if (i < 0) throw Error('La cámara elegida no está guardada en este clip.');
    indices = [i];
  }
  return indices.map(i => {
    const a = archivos[i];
    // Los ángulos comparten el final de la captura. El recorte del principal
    // se traslada al mismo instante del otro ángulo, sin tocar sus originales.
    const original = c.duracionOriginal || c.recorte?.fin || c.duracion;
    const desplazamiento = (a.duracion || original) - original;
    const inicio = i ? Math.max(0, desplazamiento + (c.recorte?.inicio || 0)) : 0;
    const fin = i ? Math.min(a.duracion || original, desplazamiento + (c.recorte?.fin || original)) : c.duracion;
    if (fin <= inicio) throw Error('La cámara no tiene video en el tramo elegido.');
    return {archivo:i ? a.archivo : c.archivo, camara:a.camara, inicio, duracion:fin-inicio, fps:a.fps || c.fps};
  });
}

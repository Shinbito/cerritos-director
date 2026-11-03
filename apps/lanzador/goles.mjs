// Convención de la liga (goles_partido y /api/app, confirmada por el VPS): `equipo`/`lado` es el equipo del JUGADOR
// que hizo el gol. Un autogol (en_contra/autogol) SUMA AL RIVAL. (En goles_obs de gol-obs.html es al revés: ahí
// `equipo` ya es el beneficiado; eso solo lo arman datosLocales/datosBarras para la página oficial.)
export const rival=l=>l==='local'?'visita':'local';
export const autorGol=g=>(g?.equipo??g?.lado)==='visita'?'visita':'local';
export const sumaGol=g=>g?.en_contra||g?.autogol?rival(autorGol(g)):autorGol(g);
export function marcadorGoles(goles=[]){const m={local:0,visita:0};for(const g of goles)m[sumaGol(g)]++;return m;}

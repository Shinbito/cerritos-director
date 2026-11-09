// Callback sin tokens en HTML, URL de salida ni registros. PKCE se canjea solo en Node.
// DNS rebinding: una página de internet puede hacer que su dominio apunte a 127.0.0.1 y entonces SÍ manda X-Cerritos
// (es «el mismo origen» para el navegador). La cabecera Host delata el dominio: solo se atiende 127.0.0.1 / localhost.
export function hostLocal(host,puerto){if(host==null||host==='')return true;const h=String(host).toLowerCase();return h===`127.0.0.1:${puerto}`||h===`localhost:${puerto}`||(Number(puerto)===80&&(h==='127.0.0.1'||h==='localhost'));}
export async function atenderAuth(q,r,{google,liga,abrir,flujo}){
 const u=new URL(q.url,'http://127.0.0.1:8099');if(!u.pathname.startsWith('/auth/'))return false;
 const json=(d,c=200)=>{r.writeHead(c,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});r.end(JSON.stringify(d));};
 if(u.pathname==='/auth/google'&&q.method==='POST'){
  if(q.headers['x-cerritos']!=='1'){json({error:'Orden no autorizada.'},403);return true;}
  if(flujo?.activo){json({error:'Reanuda el partido antes de iniciar otra sesión.'},409);return true;}
  try{const url=google.iniciar();liga.usarModo(false);let abierto=true;try{await abrir(url);}catch{abierto=false;}json({url,abierto});}
  catch(e){json({error:e.message},400);}return true;
 }
 if(u.pathname==='/auth/callback'&&q.method==='GET'){
  let texto='Sesión recibida. Vuelve a la ventana Cerritos. Puedes cerrar esta pestaña.',status=200;
  try{await google.callback(Object.fromEntries(u.searchParams));}catch(e){texto=e.message;status=400;}
  const seguro=texto.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  r.writeHead(status,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'"});
  r.end('<!doctype html><html lang="es"><meta charset="utf-8"><title>Cerritos · Google</title><style>body{background:#111315;color:#f7f5ef;font:18px Arial;padding:40px;line-height:1.6}h1{color:#d2b273}</style><h1>Cerritos Pro</h1><p>'+seguro+'</p>');return true;
 }
 json({error:'Ruta de autenticación desconocida.'},404);return true;
}

# API de planilla para la app Cerritos (respuesta de Claude del VPS, 01-11-2026)

Base PRUEBA: https://liga-web.srv1727399.hstgr.cloud/api/app/*  (produccion ligacerritos.cl no se toco)
**OJO: la base Supabase es la MISMA para prueba y produccion. Todo lo que se anota queda en el partido REAL.**
Para probar escrituras: partido viejo y borrar despues, o con el usuario en un partido real. Por defecto usar el MOCK.
Codigo en el VPS: /docker/futbol-api/app/app-planilla.js. Permiso = RLS + es_administrador_actual() (solo correos de la
tabla administradores; NO existe rol planillero).

## 1. Login
POST /api/app/login {"email","password"} -> 200 {"access_token","refresh_token","expires_in":3600,"expires_at",
  "usuario":{"id","email","admin":true,"puede_planillar":true}}
POST /api/app/refrescar {"refresh_token"} -> mismo formato (refresh_token de UN solo uso: guardar el nuevo).
Token dura 1 h: refrescar ~5 min antes de expires_at o al recibir 401. Resto de rutas: Authorization: Bearer <access_token>.
Usuario sin admin: admin:false y las rutas responden 403. Cuenta solo-Google no tiene contrasena (crearla con "olvide mi contrasena").
Errores siempre {error, mensaje}; login malo -> 401 {"error":"Invalid login credentials","mensaje":"..."}.

## 2. Endpoints (Bearer de admin). "jugador"/"asistencia" aceptan jugador_normalizado ("erick soto"), id numerico de planillas_equipos (944) o el nombre.
GET /api/app/partidos-hoy -> [{id,edicion,fase,etapa,numero_partido,equipo_local,equipo_visitante,estado_partido,transmision_en_vivo,goles_local,goles_visitante,finalizado_en}]
  ("hoy" = jornada actual: la del partido en transmision, o del primer pendiente de la ultima edicion, o del ultimo finalizado)
GET /api/app/partido[?fixture_id=N] -> sin parametro: el partido en transmision, si no el primero pendiente de la jornada (null si no hay).
{"fixture":{"id":824,"edicion":9,"fase":"Liga","etapa":"Jornada 3","numero_partido":15,"fecha_hora":null,"estado_partido":"finalizado","transmision_en_vivo":false,"goles_local":4,"goles_visitante":3},
 "local":{"equipo":"Don Héctor FC","fuente":"planilla","plantel":[{"id":944,"jugador":"erick soto","nombre":"Erick Soto","numero":80,"es_arquero":false,"foto_url":null,"jugo":true,"amarillas":0,"roja":false}]},
 "visita":{"equipo":"Unión la Villa", ...},
 "timer":{"fixture_id":824,"estado":"finalizado","periodo":2,"segundos_base":1373,"ultimo_cambio":null,"var_local_disponible":true,"var_visitante_disponible":true,"var_equipo_activo":null,"updated_at":"...","segundos":1373,"reloj_servidor":"2026-11-02T02:24:30Z"},
 "goles":[{"id":3051,"equipo":"Don Héctor FC","lado":"local","jugador":"erick soto","nombre":"Erick Soto","asistencia":"sebastian briones","asistencia_nombre":"Sebastian Briones","en_contra":false,"minuto":11,"segundo":52,"periodo":1}],
 "tarjetas":[{"id":10,"equipo":"Don Héctor FC","jugador_normalizado":"alvaro brito","jugador_nombre":"Alvaro Brito","tipo":"amarilla","numero_amarilla":1,"periodo":2,"minuto":42,"segundo":8}],
 "mvp":[{"puesto":1,"equipo":"Don Héctor FC","jugador_normalizado":"erick soto","jugador_nombre":"Erick Soto"}]}
  "fuente":"plantilla" = equipo sin planilla de la edicion: id y numero vienen null.
POST /api/app/gol {"fixture_id","jugador","asistencia"?,"minuto"?,"segundo"?,"periodo"?,"en_contra"?}
  minuto/segundo/periodo opcionales (si faltan: del cronometro -5 s). Sin jugador pero con "lado":"local"|"visita" = autor desconocido.
  en_contra:true -> "jugador" es quien se la hizo en contra. -> 201 {"gol":{...},"marcador":{"local":5,"visita":3}}
DELETE /api/app/gol/{id} -> {"ok":true,"marcador":{...}}
POST /api/app/tarjeta {"fixture_id","jugador","tipo":"amarilla"|"roja"} -> {"jugador","amarillas":1,"roja":false}  (2da amarilla pone roja sola; minuto lo pone el trigger)
DELETE /api/app/tarjeta (mismo cuerpo) -> quita la ultima de ese tipo; 409 si no tiene.
POST /api/app/mvp {"fixture_id","jugador","puesto"?=1} -> {"mvp":{...}};  DELETE /api/app/mvp {"fixture_id","puesto"}
POST /api/app/cronometro {"fixture_id","accion",...} -> {"timer":{...}}
  acciones: iniciar_1t (pone en_vivo y en transmision) | pausar | reanudar | entretiempo | iniciar_2t | finalizar | reabrir |
  ajustar {"segundos":205} o {"delta":-15} | var {"lado":"local"|"visita"} (pausa, gasta el VAR del equipo, anota "X pide VAR") |
  resolver_var {"tenia_razon":true|false} (reanuda; con razon el equipo conserva su VAR). Estado que no permite la accion -> 409.
  "finalizar" solo cierra el cronometro (estado_partido finalizado se pone desde el admin).
GET /api/en-vivo/timer (publico, cache 1 s) -> null o {"fixture_id","equipo_local","equipo_visitante","estado","periodo","var_equipo_activo","ultimo_cambio","segundos_base","updated_at"}
  VAR pedido -> estado "var" y var_equipo_activo; al resolver vuelve a "corriendo".

## 3. Limites
login 10 / 5 min por IP; refrescar 30 / 5 min; resto 240/min por usuario; 429 = esperar. Sin CORS (llamar desde Node).

## Estado
Lecturas probadas con datos reales (824, jornada 4 ids 825-829). Escrituras: falta la primera prueba real con token de admin.

## Login con Google (PKCE directo a Supabase) — confirmado por el VPS
Supabase ya acepta redirect_to http://127.0.0.1:8099/auth/callback y http://localhost:8099/auth/callback (cualquier puerto local).
Si una URL no esta permitida, Supabase redirige a http://localhost:3000 (no da error): revisar redirect_to.
a) code_verifier = base64url(32 bytes aleatorios); code_challenge = base64url(sha256(verifier)) sin "=".
b) Abrir navegador: https://vbaatmyggrsytncseslz.supabase.co/auth/v1/authorize?provider=google&redirect_to=http%3A%2F%2F127.0.0.1%3A8099%2Fauth%2Fcallback&code_challenge=<challenge>&code_challenge_method=s256
c) Callback: GET /auth/callback?code=<uuid>  (error: ?error=access_denied&error_code=...&error_description=...)
d) Canje desde Node: POST https://vbaatmyggrsytncseslz.supabase.co/auth/v1/token?grant_type=pkce
   headers apikey: <anon key publica; esta en /root/liga-web-site/cerritos-datos.js del VPS; pedirla o leerla del sitio publico>, Content-Type: application/json
   body {"auth_code":"<code>","code_verifier":"<verifier>"} -> {access_token, token_type, expires_in:3600, expires_at, refresh_token, user}
   El code dura ~5 min, un solo uso.
e) GET /api/app/yo con el access_token -> si es admin. Refrescar con POST /api/app/refrescar {"refresh_token"} (sirve para Google y contrasena).

## Partidos de prueba (PENDIENTES de aprobacion del usuario en el VPS)
SQL listo en el VPS: /root/scripts/pendientes/partidos_prueba_app_cerritos.sql. Crea 3 partidos ed. 1, fase/etapa "PRUEBA APP",
n 901-903 (Esbirros FC vs Waren FC, Cervezeiros FC vs Diuquina, Waren FC vs Cervezeiros FC). En la ed. 1 las planillas
tienen id pero **numero = null**: la app debe aguantarlo. Un trigger evita que un PRUEBA APP entre a transmision.
Al terminar cada sesion de prueba hay que RESETEAR (si quedan con marcador aparecen en resultados/historial publicos de la ed. 1).
Ya en la API (sin tocar la base):
- GET /api/en-vivo/timer?fixture_id=N (cualquier partido; sin parametro un PRUEBA APP no aparece porque no entra a transmision)
- GET /api/app/partidos-hoy?pruebas=1 -> lista los PRUEBA APP
- GET /api/app/partido trae fixture.es_prueba true|false: modo real sin aviso solo si es_prueba; en partidos reales aviso fuerte
- POST /api/app/prueba/reset {"fixture_id":N,"borrar":false} -> {"ok":true,...} (falla hasta que se aplique el SQL)

## Partidos de PRUEBA creados (02-11-2026, aprobado por el usuario)
ids 855 (n 901 Esbirros FC vs Waren FC), 856 (n 902 Cervezeiros FC vs Diuquina), 857 (n 903 Waren FC vs Cervezeiros FC);
edicion 1, fase/etapa "PRUEBA APP", estado no_jugado, numero = null en planillas. iniciar_1t NO los pone al aire.
VAR/clip: GET /api/en-vivo/timer?fixture_id=855. Lista: /api/app/partidos-hoy?pruebas=1. es_prueba:true.
RESET al terminar cada sesion: POST /api/app/prueba/reset {"fixture_id":855} (con "borrar":true elimina el partido).

## Gol de autor desconocido diferido (VPS, 02-11; PRUEBA lista, migracion de base PENDIENTE de aprobacion del usuario)
SQL: /root/scripts/pendientes/20261102-gol-autor-pendiente.sql (+ ROLLBACK). config_obs.espera_autor_seg (180 por defecto).
goles_partido.autor_pendiente_hasta / autor_completado_en (trigger trg_gol_autor_pendiente). goles_obs() agrega por gol:
pendiente_autor, espera_restante_seg, aviso_en. Si vencen los 3 min sin autor: barra "GOL · Equipo" UNA vez; si despues
completan el autor se corrige el dato pero la barra NO vuelve a salir (decision del usuario). render=1 no cambia.
API: PATCH /api/app/gol/{id} {jugador, asistencia?} -> {gol, marcador, barra_obs:'ahora'|'no (la espera ya habia vencido)'};
409 si ya tiene autor. GET /api/app/partido: cada gol trae pendiente_autor, espera_restante_seg, autor_pendiente_hasta.
- 02-11: MIGRACION APLICADA (gol de autor desconocido diferido). Probar: POST /api/app/gol {fixture_id:855, lado:'local'}
  y luego PATCH /api/app/gol/{id} {jugador, asistencia?} (barra_obs:'ahora' si se completa dentro de la espera).
  Barra de prueba: https://liga-web.srv1727399.hstgr.cloud/gol-obs.html?fixture=855 . Resetear 855 al terminar.

## PRODUCCION (02-11, aprobado por el usuario)
Base: https://ligacerritos.cl/api/app/* (y www.) + https://ligacerritos.cl/api/en-vivo/timer[?fixture_id=N]. Mismo contenedor,
misma base, mismas rutas/CORS/limites; solo admin. El resto de la API del bot (/api/partidos, salud...) NO esta en produccion.
Google PKCE igual. La app Cerritos usa produccion por defecto (liga.mjs BASE; CERRITOS_LIGA_URL para el sitio de prueba);
la cola de analisis sigue en el sitio de prueba (BASE_COLA).

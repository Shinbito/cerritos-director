# Planilla completa en la cámara + alineación y N° camiseta en la liga (11-12-2026)

Pedido del dueño: que la cámara pueda planillar todo lo que hace el Director y que la alineación y el N° de camiseta
lleguen a la página.

## Cómo llega al sitio (sin tocar el VPS)
La página del partido (`partido-detalle.html`) ya guarda esto directo en la base con la sesión del admin (RLS):
- «Jugó» = fila en `estadisticas_partido_jugador` (upsert `on_conflict=fixture_id,jugador_normalizado`, ignorar
  duplicados). Desmarcar = borrar esa fila y sus `portero_turnos`.
- N° camiseta = `planillas_equipos.numero_camiseta` (por edición, no por partido).
El Director y la cámara hacen ahora exactamente eso (REST de Supabase, clave pública + token del admin), igual que
`tiempoTarjeta` ya hacía con `tarjetas_eventos`. Tarjetas y MVP usan las rutas existentes de `/api/app`.

## Ramas (subidas, sin fusionar)
- Director `director-alineacion-sitio` (sobre `interfaz-sitio-1012`): `liga.mjs` `alineacionLiga` / `#rest`;
  en modo real `datosLocales` numero/alineacion va a la liga (simulación sigue local). Nota de la planilla y USO.md.
  Pruebas: `alineacion-liga.test.mjs` (4) y suite completa 466/466.
- Cámara `camara-planilla-completa` (sobre `camara-pro-marcador` 61dc017): «Planilla y goles» → «Alineación, tarjetas
  y MVP» (marcar quién jugó, N°, amarilla/roja con confirmación, quitar la última, MVP 1-3, lista de tarjetas).
  Todo en línea (sin cola): el minuto de la tarjeta lo pone el servidor al recibirla.
  Clave pública: Info.plist `LigaSupabaseAnon = $(CERRITOS_SUPABASE_ANON)`; `Scripts/crear_ipa.sh` la toma de la
  variable o de `supabase_anon.txt` (ignorado por git). Sin ella el IPA sale igual pero no guarda alineación/N°.
- `mac/compilar_apps_mac.sh`: ramas por defecto = las dos de arriba; lee `~/cerritos-build/supabase_anon.txt`.

## Verificado en Windows (WSL + Swift 6.0.3 Linux)
- `pruebas_liga.swift`: 44 comprobaciones (9 nuevas: tarjetas/MVP/jugó, caché viejo sigue cargando).
- `pruebas_api_liga.swift` contra `liga_falsa.mjs` (ahora con tarjeta, MVP y REST falso): OK.
- `LigaServicio.swift` verificado en tipos (con Combine/CryptoKit simulados); `LigaVistas.swift` solo sintaxis.

## Falta (en el Mac / con el partido real)
1. Compilar el IPA (las vistas SwiftUI no se pudieron verificar en tipos fuera de Xcode).
2. Probar en un partido PRUEBA APP (855-857) y resetear: marcar jugó, poner N°, amarilla, quitarla, MVP; mirar que
   aparezca en la página del partido. OJO: el N° es por edición (cambia en todos los partidos de esa edición).
3. Confirmar que el `equipo` que se guarda en `estadisticas_partido_jugador` (nombre que da la API) calza con el
   que usa el sitio (`normalizeEquipo`). Si el sitio muestra la alineación vacía, es eso.
4. Lo guardado antes sólo en `.local/planilla-extras.json` (alineación/N°) ya no se muestra en modo real.

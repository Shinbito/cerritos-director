# Roadmap del futbol-bot (que tiene hoy y que viene) — para DTs, jugadores y la liga

Leyenda: ✅ ya lo saca el bot · 🟡 lo saca pero hay que mejorar precision · 🔜 se puede hacer con lo que ya existe ·
🔭 necesita trabajo nuevo grande.

## Para el DT (pestana "Para el DT" del reporte y Cerritos Pro)
| Dato | Estado | Nota |
|---|---|---|
| Posesion total y por bloques de 5 min | ✅ | arqueros por arco (corregido) |
| Pases acertados/errados por equipo y jugador | ✅/🟡 | por jugador depende de leer el dorsal |
| Red de pases: que jugadores se asocian mas | 🟡 | |
| Jugadores mas buscados y "conectores" | 🟡 | |
| Perdidas: quien y en que zona (tercio x carril) | ✅/🟡 | robos y pases cortados con posicion en metros |
| Por donde le hacen dano (carril de los remates rivales) | 🟡 | remates en calibracion |
| Como se arman las jugadas que terminan en remate (cadena de pases) | 🟡 | |
| Velocidad de ataque (seg desde recuperar hasta rematar) | 🟡 | |
| Altura de la presion (donde recupera la pelota) | ✅ | |
| Dominio territorial (pases por tercio) | ✅ | la camara no siempre ve todo |
| Contragolpes recibidos (perdida -> remate rival en < 12 s) | 🟡 | |
| Salida desde el arquero (pases, errados) | ✅ | |
| Evolucion por bloques de 5 min (perdidas: cansancio/desorden) | ✅ | |
| Remates dentro/fuera del area (regla de la liga) | 🟡 | calibrando con anotacion del usuario (Whisky) |
| Conducciones (metros, hacia el arco rival) | ✅ | |
| Regates (pasar a un rival) | 🔜 | falta anotacion del usuario para medir |
| Tarjetas por jugador | ✅ (manual) | las carga el admin en partido-detalle (Supabase) |
| Minutos jugados por jugador / cambios | 🔜 | sale del tracking + dorsal |
| Distancia recorrida, sprints, velocidad maxima | 🔭 | necesita tracking estable por jugador |
| Mapa de calor por jugador | ✅/🟡 | |
| Pelota parada: laterales, corners, tiros libres y que pasa despues | 🔜 | ya se detecta la reanudacion |
| Presion PPDA (pases que deja dar el rival antes de recuperar) | 🔜 | |
| xG simple (probabilidad de gol segun distancia/angulo) | 🔜 | cuando los remates esten calibrados |
| Comparar partidos: tendencias del equipo en la temporada | 🔜 | con los resultados guardados en el VPS |
| Informe del rival antes del partido (scouting con sus partidos anteriores) | 🔜 | |
| Recomendaciones en texto ("pierde mucho por la izquierda en su propio tercio") | ✅ basico | conclusiones automaticas; mejorar con mas partidos |

## Pendientes pedidos por el usuario (31-10-2026, para el DT)
| Dato | Estado | Que hace falta |
|---|---|---|
| Jugadores que pierden la marca: en una jugada de peligro del rival (remate o pase al area), el defensor que no tiene a ningun rival cerca / el atacante libre | 🔭 | posiciones de los 10 jugadores en metros a la vez (tracking estable + cancha); definir "marca" (ej. defensor a < 2 m del atacante mas cercano) |
| Donde se hacen las faltas (mapa por equipo y jugador) | 🔭 | detectar faltas: juego detenido + arbitro + tiro libre despues; o cargarlas a mano desde la planilla |
| Como marcan los corners los equipos (en zona / al hombre, cuantos en el area, donde se paran) | 🔭 | detectar el corner (ya se detecta la reanudacion cerca de la esquina) + posiciones de todos en ese momento |
| Donde se pierden mas balones y quien los pierde (desglose por zona y jugador) | ✅/🟡 | ya esta en "Para el DT" (perdidas por tercio x carril y quien); falta tabla zona x jugador |
| De donde salen los pases de las asistencias (zona del pase gol / pase previo al remate) | 🔜 | ya existe la cadena antes de cada remate; falta marcar el ultimo pase como "asistencia" y su zona (y gol confirmado) |
| De donde salen las asistencias de los goles en contra (por donde nos hacen el pase gol) | 🔜 | lo mismo, mirado desde el equipo que defiende; necesita goles confirmados (fixture/marcador) |

## Highlights (pedido del usuario 31-10-2026)
| Dato | Estado | Nota |
|---|---|---|
| Video resumen automatico con los remates del partido | 🔜 | el bot ya sabe el segundo de cada remate: cortar ~8 s antes y ~4 s despues y unir con ffmpeg |
| Highlights de goles | 🔜 | la jugada real esta 5-27 s ANTES del cambio del marcador (lo vio el usuario): usar goles del fixture/marcador + buscar el remate previo |
| Jugadas marcadas en "Resultados" como destacadas (por la liga) | 🔜 | leer de Supabase el minuto de la jugada destacada y cortar ese tramo; subir el clip al VPS (o a YouTube de la liga) |
| Clip por jugador (sus remates, recuperaciones) | 🔜 | depende del dorsal |
| Texto/titulo automatico del clip ("Gol de #10 David Revetria, min 13") | 🔜 | |

## Plataforma
| Item | Estado |
|---|---|
| Subir partido por link de YouTube, cola, estado | en curso (VPS + app GPT) |
| Worker en el PC que analiza la cola | en curso (Claude local) |
| Resumen tipo futbol profesional en fixture/resultados | en curso (VPS) |
| Detector entrenado de dia + noche | en curso |
| Analisis mas rapido (12 cuadros/s, menos OCR de dorsales) | probado: 12 c/s da casi lo mismo |
| Camara fija alta + iPhone siguiendo la pelota (fusion de 2 camaras) | 🔭 |

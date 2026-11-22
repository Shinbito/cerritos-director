# Revisión del VAR — Cerritos Director y Cámara (21/22-11-2026)

Rama `revision-var-2111` (desde `director-final` 198ccc0), worktree `D:\fb-revision-var`. No se usó la liga real, OBS real,
iPhone, gimbal, Bluetooth ni GPU.

**22-11: juntada a `director-final` a pedido del usuario** (avance directo, sin conflictos): la copia que abre el acceso
directo «Cerritos Director» (`D:\futbol-bot-director-final`) ya trae estos arreglos. `director-final` **no se subió** al
remoto, que sigue en 198ccc0 hasta probar un VAR con iPhone y OBS reales (ver «Estado y vuelta atrás»).

## Qué es hoy «el producto» y dónde vive el VAR

| Pieza | Versión en uso | Papel en el VAR |
|---|---|---|
| Director (PC) | `director-final` 198ccc0, lo que abre el acceso directo | **Todo el VAR**: búfer de cada cámara, clip, revisión, aviso a la liga, OBS |
| Cámara iOS | `nombres-grabacion` 987a60e, la .ipa del 16-11 | Manda video, obedece grabar/detener y entrega los tramos |
| Cámara Pro (botón de VAR en el iPhone, clips del iPhone al Director) | **Sin comitear** en `D:\cerritos-camara-pro` (29 archivos) y `D:\futbol-bot-director-camara-pro` (10 archivos); nunca compilada | **No es parte del producto.** No se revisó ni se juntó |

En los registros reales de la app (`%APPDATA%\Cerritos\logs`, 16-11) el Director solo se usó como editor: **esta versión
nunca ha hecho un VAR con iPhones de verdad**. Por eso la revisión se apoyó en una prueba nueva de punta a punta.

## Cómo se probó

`node apps/lanzador/probar-var.mjs` (nuevo). Levanta el **Director real** (`cerritos.mjs`, el mismo proceso que lanza la
app) con dos iPhones falsos que hablan el protocolo CCAM por TCP y pasan por el **receptor real** (`recibir_iphone.py
--directo`) y el **ffmpeg real** del búfer. Pide el VAR por la misma API local que usa la ventana y, como cada cuadro del
video falso lleva su número, mide qué instante real cubre cada clip. Para OBS usa `obs-falso.mjs` servido en el puerto de
OBS, con un Replay Buffer que entrega lo que «salió al aire» hasta el instante de guardar. La ventana se prueba en un
Edge/Chrome sin ventana con el mismo CDP que usa la app. Todo queda en `.cache/prueba-var` (nada en C:).

Escenarios: `basico`, `ancla` (corte hecho 40 s después del pedido), `reinicio` (se mata el ffmpeg del búfer), `caida` (VAR
5 s después de matarlo), `sinpartido`, `pagina` (VAR marcado en el sitio, en el 2T), `nopausa` (un iPhone no confirma la
pausa), `conobs` (OBS abierto, director de cámaras caído y después cayéndose a mitad del VAR), `ventana` (la página real:
pulsar VAR, elegir equipo, resolver, y los estados con error) y `vuelta` (búfer circular; no va por defecto, dura 2,5 min).

| | Línea base (`director-final` 198ccc0) | Con los arreglos |
|---|---|---|
| `probar-var.mjs` | fallan 10 verificaciones, que son 8 bugs | **117 / 117** en los 10 escenarios, en una sola corrida sobre el código final (`d5d4801`) |
| Pruebas del lanzador (`node --test`) | 312 / 312 (ninguna veía estos bugs) | 328 / 328 (16 nuevas en `var-revision.test.mjs`) |

Varias corridas se hicieron con el PC ocupado por un análisis del bot (71–99 % de CPU y hasta 1 GB de RAM libre): el
pedido tardó 5–17 s en vez de 2–7 s y los clips igual terminaron entre −0,7 y +1,3 s del instante pedido. Con esa carga
la propia prueba falla por razones ajenas al VAR (los iPhones falsos dejan de emitir, Edge no alcanza a arrancar, el
Director tarda 30 s en ver el cronómetro), por ejemplo 108 / 111: conviene correrla con el PC libre.

## Lo que funciona bien (medido, no supuesto)

- El pedido responde en 1–5 s sin OBS y en 5–7 s con OBS (cámaras + «Al aire») o con un iPhone que no confirma la pausa.
- El clip trae exactamente lo pedido: 15 s pedidos → cubre de −15,5 s a −0,6 s del instante del pedido, cuadros en orden.
- Sobrevive a un reinicio del ffmpeg del búfer (el clip une lo de antes y lo de después del hueco) y a la vuelta del búfer circular.
- VAR marcado en el sitio: el Director lo saca solo ~5 s después y el clip trae los 30 s previos a la marca.
- Los iPhones pausan en el VAR y vuelven a grabar al resolver o cancelar. La pausa del VAR **no** cierra el periodo en el
  iPhone; el entretiempo sí (contrato de `TRANSFERENCIA.md`, visto del lado del Director y leído en `Transferencia.swift`).
- Con OBS: la grabación limpia queda en pausa durante el VAR, «Poner al aire» cambia a la escena VAR y al resolver vuelve.

## Hallazgos (por gravedad)

| # | Gravedad | Dónde | Qué falla / cómo se reproduce | Estado |
|---|---|---|---|---|
| 1 | **Alta** | `cerritos.mjs` `prepararVar` | Con OBS abierto, si el director automático de cámaras (8096) no responde —equipo sin IA, reiniciándose, caído— **el VAR falla entero**: «fetch failed», sin clip. `conobs`. | Arreglado: suspenderlo es «si se puede» |
| 2 | **Alta** | `cerritos.mjs` `volver` + `flujo.mjs` `reanudar` | Si ese director se cae **durante** la revisión, MANTIENE/PIERDE da «fetch failed», el VAR queda en error y **los iPhones siguen en pausa** con el partido ya reanudado. `conobs`. | Arreglado: OBS/director no bloquean volver a grabar; queda anotado en el registro |
| 3 | **Alta** | `flujo.mjs` `pedir` | Si un iPhone no confirma la pausa en 4 s, **no hay clip**, ni reintentando (cada intento vuelve a esperar la pausa). El clip sale del búfer del PC, no del iPhone. `nopausa`. | Arreglado, **cambia un comportamiento decidido el 02-11** (ver abajo) |
| 4 | Alta | `flujo.mjs` `timer` | Un VAR pedido sin partido en el cronómetro (amistoso, prueba, cronómetro sin iniciar) **se cierra solo a los ~5 s** y cierra la ventana mientras el árbitro mira. `sinpartido`. | Arreglado |
| 5 | Media | `cerritos.mjs` → `var-vista.mjs` | VAR marcado en el sitio: `var_equipo_activo` llega con el **nombre del equipo** (así lo guarda `partido-detalle.html`), no `local`/`visita`. La ventana mostraba **«VAR pedido por <visitante>» aunque lo pidiera el local**, y ningún equipo marcado. `pagina`. | Arreglado: `ladoVar()` |
| 6 | Media | `produccion.mjs` | El minuto y el periodo de los clips de **VAR y de jugada** salían de la copia del partido que guarda la biblioteca al crearse (el pitazo inicial): en el 2T quedaban como **1T y con el minuto corrido desde el inicio**. `pagina`: periodo 1 minuto 10 en vez de periodo 2 minuto 1. Los goles no (usan el partido vivo). | Arreglado |
| 7 | Media | `cerritos.mjs` `sacarVar` | Una cámara cuyo ffmpeg del búfer se cayó hace instantes queda **fuera del clip** aunque su video esté en disco (espera 5–60 s para relanzarse). `caida`. | Arreglado (solo VAR; se descarta si se detuvo antes de que empezara la ventana pedida) |
| 8 | Media | `var.mjs` `sacarClip` | El clip era «los últimos N s desde que se corta», no desde que se pide: todo atraso (pausa lenta, otra extracción, PC ocupado) corría la ventana. Con el PC al 93 % de CPU un pedido tardó 17 s: un clip de 15 s habría quedado entero **después** de la jugada. `ancla`, `nopausa`. | Arreglado: termina en el instante del pedido, con una precisión medida de −0,7 a +1,3 s |
| 9 | Media | `var.mjs` `obsGuardarRepeticion` | (a) Se aceptaba cualquier repetición de OBS de menos de 15 s: tras un gol y enseguida un VAR, «Al aire» podía ser **el clip del gol** (visto leyendo el código; prueba unitaria). (b) «Al aire» terminaba 1,8 s después que las cámaras, y la ventana alinea los ángulos por el final (medido en esta rama antes de aplicarle el ancla, no sobre `director-final`). | Arreglado; (b) medido con OBS simulado, **falta OBS real** |
| 10 | Media | `var-vista.mjs` | Error de captura con el equipo ya marcado (VAR del sitio): **no quedaba ningún botón** (decidir deshabilitado, cancelar oculto). Y sin clip no había forma de reintentar. | Arreglado: reglas en `reglasVar()`, botón «Reintentar guardar el clip». MANTIENE/PIERDE siguen apagados mientras el clip se guarda |
| 11 | Media | `flujo.mjs` `reanudar` | Sin internet al resolver, el VAR queda pendiente (correcto, se mantiene) pero **no había salida**: cámaras en pausa hasta que vuelva la red. | Agregado «Volver a grabar sin avisar a la liga» (acción aparte; la regla no cambió) |
| 12 | Media | `cerritos.mjs` `sacarVar` | Si una cámara quedaba fuera del clip, o su video terminaba varios segundos antes del pedido (cámara sin imagen), el VAR se entregaba **sin decir nada**: el árbitro podía creer que veía la jugada. `ventana`, `caida`. | Arreglado: aviso ⚠ «Revisa las cámaras: …» |
| 13 | Baja (simulación) | `liga.mjs` | El VAR perdido de la visita se guardaba en `var_visita_disponible`; la planilla lee `var_visitante_disponible`: seguía «DISPONIBLE». Dos pruebas afirmaban el nombre equivocado. `basico`. | Arreglado |
| 14 | Baja (simulación) | `produccion.mjs` `reloj` | En simulación `ultimo_cambio` es un contador y `Date.parse("3")` da el año 2001: clips «VAR 13616779'». | Arreglado |
| 15 | Baja | `cerritos.mjs` | Si se elegía el equipo mientras el clip se guardaba, el archivo quedaba «Equipo por elegir». `basico`. | Arreglado |

### El cambio de comportamiento (hallazgo 3): revísalo tú

El 02-11 se dejó escrito, con prueba, que «si el iPhone no confirma el corte no se extrae ni reproduce». Lo cambié porque
el clip no depende del iPhone y la prueba real mostró que el árbitro se queda sin VAR. Ahora el clip se guarda, la ventana
muestra «⚠ Los iPhones no confirmaron la pausa» y ese iPhone puede seguir grabando durante la revisión (su archivo no se
corta en ese punto). Va en un commit propio: para volver atrás, `git revert c6d0a5f` (no toca el resto de los arreglos).

## No verificado (hace falta hardware)

- **OBS real**: el Replay Buffer (cuánto tarda en escribir, dónde termina el archivo), la escena VAR y la fuente multimedia.
- **iPhone real**: cuánto tarda en confirmar la pausa, el video real por USB y la entrega de los tramos tras un VAR.
- **Carga de 1080p60**: el video falso es 640×360 a 30 c/s (~16 Mb/s). Con dos cámaras reales el corte tarda más; por eso
  importa el hallazgo 8.
- **Swift**: solo lectura de `Transferencia.swift` y `CameraService.swift` de `nombres-grabacion`; no se compiló nada.
- **La ventana de Electron**: la interfaz se probó en Edge sin ventana (mismo motor), no dentro de la app de escritorio.
- **VAR en pausa y termina el tiempo** (el árbitro pita el final durante la revisión): el iPhone lo tiene previsto
  (`Transferencia.swift`, «pausado (VAR) y el tiempo terminó»), pero no se ejercitó.
- Las 328 pruebas unitarias corrieron antes de los dos últimos ajustes de `var.mjs` y de la regla de la ventana; después
  se repitieron las 62 relacionadas con el VAR y la prueba de punta a punta completa, que es la que cubre ese código.
- **Qué guarda la API** (`/api/app/cronometro`, acción `var`) en `var_equipo_activo`: el código del VPS no está aquí.
  `ladoVar()` acepta `local`, `visita`, `visitante` o el nombre; si no calza con ningún equipo, la ventana pregunta.
- Con video muy liviano (imagen lisa) ffmpeg escribe a disco por bloques y el clip puede quedar varios segundos atrás.
  Con video real no pasa (0,6 s). Se vio solo con el primer video sintético.

## Pendientes y recomendaciones

1. **Probar un VAR con un iPhone y OBS reales** antes de usarlo en un partido: pedirlo con V, cambiar de pestaña entre una
   cámara y «Al aire», y resolver. Es lo único que esta revisión no pudo cubrir.
2. **Cámara Pro** sigue sin comitear en dos carpetas desde el 11-11. Si se va a usar, hay que comitearla, compilarla en el
   Mac y revisar cómo convive su VAR (clip del iPhone) con el del Director; hoy son dos mecanismos distintos.
3. **El Director puede quedar sin responder con el PC saturado.** Una vez, con un análisis del bot al 94 % de CPU y
   2,4 GB de RAM libre, el Director no respondió `/estado` por más de 20 s justo después de resolver un VAR (la cabina
   habría mostrado «Sin respuesta del control») y se recuperó solo. No es del VAR ni de estos cambios. Causa probable, sin
   medir: mientras se graba, `CopiaBuffer.barrer` (`en-vivo-media.mjs`, Fase B) copia cada trozo de 10 s del búfer a la
   carpeta del partido con `fs.copyFileSync`, en el hilo principal. Conviene pasarla a copia asíncrona y **no correr
   análisis del bot en este PC durante un partido**: con esa carga el pedido de VAR tarda 5–17 s en vez de 1–3 s.
4. Durante un VAR con un iPhone que no confirma la pausa, el ciclo del cronómetro se alarga a ~6 s porque cada vuelta
   reintenta la pausa (4 s). Visto leyendo el código; no rompe nada, se puede acotar.
5. El director de cámaras y el gimbal (8095/8096) siguen sin el chequeo de `Host` (hallazgo 8 del 09-11).

## Estado y vuelta atrás

Los arreglos ya están en `D:\futbol-bot-director-final` (rama `director-final`, juntada el 22-11). Basta cerrar y abrir
«Cerritos Director»: los módulos se cargan al arrancar. La .ipa de la cámara no cambia.

El remoto `director/director-final` sigue en 198ccc0 a propósito: de ahí compila el Mac, y es el punto de vuelta atrás.

```
cd D:\futbol-bot-director-final
git push director director-final      # cuando el VAR ya esté probado con iPhone y OBS reales
git reset --hard 198ccc0              # volver atrás si algo sale mal (los arreglos siguen en revision-var-2111)
git revert c6d0a5f                    # solo deshacer el cambio de la pausa (hallazgo 3)
```

**Para borrar el worktree `D:\fb-revision-var`**: usar `git worktree remove D:\fb-revision-var` desde
`D:\futbol-bot-director-final`. Ya no tiene la unión a `node_modules` (la quité al terminar; apuntaba a la copia en uso y
un borrado recursivo se la habría llevado). Para correr `probar-var.mjs` desde ese worktree hay que volver a crearla
(`cmd /c mklink /J D:\fb-revision-var\apps\gimbal-director\live\node_modules
D:\futbol-bot-director-final\apps\gimbal-director\live\node_modules`) y quitarla después con `cmd /c rmdir` sobre la
unión, nunca con `Remove-Item -Recurse`. Lo normal es correrla desde `director-final` una vez juntada la rama.

## Commits

1. `82792ce` Prueba de punta a punta del VAR sin hardware (`probar-var.mjs`, iPhone falso, gancho de Python). Sobre
   `director-final` sin tocar: es la línea base.
2. `c42d8bb` Prueba: OBS falso, búfer caído, corte anclado y la ventana real en un navegador.
3. `8c5cbbd` Arreglos de los hallazgos 1, 2 y 4 a 15. Pruebas: `var-revision.test.mjs`.
4. `c6d0a5f` Hallazgo 3: el clip se guarda aunque un iPhone no confirme la pausa (reescribe la prueba del 02-11 en
   `flujo.test.mjs`).
5. `d8fd4a1` La cola que sobra se mide después de leer el búfer; la prueba limpia su carpeta de trabajo.
6. `a7e5ee6` Este informe, `apps/lanzador/USO.md` (sección VAR) y `ESTADO.md`.
7. `d5d4801` MANTIENE/PIERDE apagados mientras el clip se guarda; una cámara se descarta solo si se detuvo antes de la
   ventana pedida; la prueba aguanta el PC cargado; informe al día.

Archivos del producto tocados: `flujo.mjs`, `cerritos.mjs`, `var.mjs`, `media.mjs`, `produccion.mjs`, `liga.mjs`,
`var-api.mjs`, `var-vista.mjs`, `director.mjs`. Nada de Swift ni del receptor de Python.

# Frente E: pelota

Salida: `cache/<nombre>/pelota.parquet`, una fila por cuadro: `frame, x, y, visible, interpolada, conf`
(x, y = centro de la pelota en pixeles del video; NaN si no se sabe; `conf` = confianza del detector, 0 si interpolada).
Hecho para `img_1679` (2460 cuadros) y `whisky_vs_union_la_villa_600s-720s` (2880 cuadros, 14400-17279).

## Como correrlo

```
venv\Scripts\python.exe pipeline\pelota\pelota.py img_1679 whisky_vs_union_la_villa_600s-720s            # solo CPU
venv\Scripts\python.exe pipeline\pelota\pelota.py img_1679 whisky_vs_union_la_villa_600s-720s --refinar  # + GPU (recomendado)
venv\Scripts\python.exe pipeline\pelota\dibujar.py NOMBRE revision --n 36 --semilla 7   # mosaicos para contar aciertos
venv\Scripts\python.exe pipeline\pelota\dibujar.py NOMBRE video --desde 300 --cuadros 720
venv\Scripts\python.exe pipeline\pelota\dibujar.py NOMBRE secuencia --desde 15100 --cuadros 640 --paso 40
```
- Varios videos en UNA corrida (con ROCm cada proceso que usa la GPU queda zombi; se cierra con `salir()`).
- La GPU solo se usa con `--refinar`, y solo en los cuadros donde falta la pelota. Lo ya revisado queda en
  `trabajo/NOMBRE/refinados.parquet` y no se repite: correr de nuevo sin `--refinar` usa esos resultados en CPU.
- Necesita `cache/NOMBRE/meta.json` + `detecciones.parquet` (umbral 0.1). Video leido con `leer_cuadros()` (ffmpeg).
- Intermedios en `pipeline/pelota/trabajo/NOMBRE/` (`--sin-cache` los rehace; si cambian las detecciones, borrar la carpeta).
- Imagenes de verificacion en `pipeline/pelota/revision/`. Scripts sueltos de diagnostico en `pruebas/`
  (no son parte del pipeline; algunos usan cap.set, sirven solo con IMG_1679.MOV).
- No se instalaron paquetes nuevos.
- Tiempos: pasada CPU ~50 s (img_1679) / ~120 s (Whisky). Refinamiento GPU: Whisky ~4400 recortes ~15 min.

## Metodo

1. **rasgos.py** (pasada por el video, CPU)
   - Movimiento de camara: flujo optico (LK) en el cuadro achicado a 480 px con puntos del fondo (sin personas ni
     graficas en pantalla), afin parcial con RANSAC entre cuadros seguidos. Corte de camara = falla el flujo o
     el histograma de color cambia de golpe.
   - Color de cada candidato "balon": fraccion de pixeles amarillos (HSV H 19-37, S>=70, V>=110; medido en
     pelotas con conf > 0.85) en el centro de la caja y en un anillo alrededor (anillo amarillo = follaje/letrero).
2. **seguimiento.py** (CPU)
   - Puntaje por candidato: `-1.5 + 4*conf + 4*clip((amarillo-0.2)/0.5)`, castigos por: nada de amarillo
     (autos, focos), anillo amarillo, forma alargada, tamano > 4.5% del ancho o < 6 px.
   - "Puntos fijos": muchas detecciones flojas (mediana < 0.3, < 5% sobre 0.45) en el mismo lugar (+-30 px en
     coordenadas estabilizadas) durante > 2 s = objeto del fondo. Se castigan (conf < 0.5). Asi se fueron el juego
     amarillo de la plaza (img_1679) y una pila de pecheras/pelotas amarillas en la banca detras del arco (Whisky).
   - Programacion dinamica sobre todos los candidatos (posiciones sin el paneo): la cadena de mayor puntaje,
     una pelota por cuadro, enlaces hasta 1 s, velocidad max 180 diametros/s (~40 m/s, prohibido mas),
     castigos por velocidad, hueco y por cortar cadena; no cruza cortes de camara.
   - Limpieza: fuera los candidatos flojos (conf < 0.3) aislados (nadie elegido a < 0.2 s), las cadenas sin ningun
     candidato con conf >= 0.3 y las cadenas quietas y flojas (> 1.5 s sin moverse, mediana conf < 0.4).
   - Interpolacion lineal (sin paneo, luego de vuelta a la imagen) en huecos <= 0.5 s, o <= 1 s si la pelota se
     movio menos de 4 diametros. Huecos mas largos quedan sin pelota.
3. **refinar.py** (GPU, `--refinar`): el modelo trabaja a 576 px y en 1920 px la pelota (~30 px) queda en ~9 px.
   Se corre el detector en recortes de 640 px (estilo SAHI pero solo donde falta): cuadros interpolados (centrado
   en la posicion interpolada), hasta 1 s antes/despues de cada cadena (ultima posicion, recorte que crece) y en
   cuadros perdidos un mosaico de 720 px cada 0.1 s. Se descartan cajas cortadas por el borde del recorte y el
   class_id 9. Luego se repite el seguimiento (2 rondas).
   Prueba de tamano (25 cuadros vistos / 25 interpolados de img_1679, `trabajo/prueba_recortes.csv`): en vistos,
   640 px detecta 100% con conf media 0.82 (cuadro completo 0.71, 480 px 0.73, 960 px 0.77); en interpolados el
   cuadro completo encuentra 4% y el recorte de 640 px 28% (el resto esta tapada de verdad).

## Resultados medidos

| | img_1679 (60 fps, camara en mano) | Whisky 600-720 s (24 fps, editado) |
|---|---|---|
| Linea base `equipos.py` (conf >= 0.6, ancho < 4%, una por cuadro) | 45.3% | 34.8% |
| Cualquier "balon" conf >= 0.1 / 0.3 / 0.5 (con muchos falsos) | 99.2 / 90.2 / 72.9% | 88.3 / 62.4 / 45.6% |
| Nuevo, solo CPU: vista + interpolada | 61.1 + 17.9%* | 46.7 + 12.0%* |
| **Nuevo con --refinar: vista** | **65.5%** | **56.7%** |
| **interpolada** | **9.3%** | **10.6%** |
| sin pelota | 25.2% | 32.7% |

(*) antes de endurecer interpolacion y filtros; con mas falsos.

Revision manual (mosaicos de recortes en cuadros al azar, `revision/*_revision_*_7.jpg`, 36 por tipo y video):
- **vista**: img_1679 36/36 correctas; Whisky 35/36 (1 dudosa: mano de un jugador, la pelota podria estar
  movida). En revisiones anteriores (antes de los filtros de puntos fijos) aparecian falsos: juego de plaza,
  camiseta, pila de pecheras en la banca: 4/36 en Whisky. **Precision estimada de "vista": ~97%.**
- **interpolada**: casi siempre la pelota esta tapada por un jugador, asi que no se puede verificar. Donde se
  ve, suele estar a ~1 diametro. En Whisky hay errores claros (la interpolacion pasa por la pila de pecheras,
  y a 24 fps con paneos rapidos un hueco de 0.5-1 s es mucho movimiento). Estimo ~60-70% "aceptable" en
  img_1679 y ~50% en Whisky: **no usar posiciones interpoladas para medir velocidad ni decidir goles**.
- Cuadros "sin pelota": revisados a ojo en img_1679 son casos reales (pelota fuera de cuadro tras falta,
  1629-1821 y 2136-2459; tapada junto a la reja 1918-1971). En Whisky: saque de banda/arquero con la pelota en
  la mano fuera de cuadro, partes editadas (el reloj salta), tiros fuera.
- Base: entre conf 0.6-0.8 el ~64% de los "balon" de img_1679 son autos detras de la reja (sin amarillo); bajo
  0.5 muchas son la pelota real tapada o movida (de 24 con amarillo, 23 eran la pelota).

## Problemas abiertos

- Pelota en el aire: interpolacion lineal (no parabola); el detector la pierde contra cielo/arboles.
- Pelota en la mano (saques, arquero): a veces se detecta, a veces no; el seguimiento la trata igual que en juego.
  Eventos deberia usar las "cadenas" y los cortes para saber cuando la pelota esta fuera de juego.
- Pelota de repuesto o pelotas amarillas quietas: se filtran si estan quietas; si se mueven (alguien juega con una
  pelota afuera) no se distinguen. Cuando `cancha.parquet` sea confiable conviene castigar posiciones fuera de la
  cancha + margen (no hecho aun).
- Videos editados: cortes detectados por flujo/histograma; repeticiones y camara lenta no estan tratadas.
- Color medido con una sola pelota (amarilla con hexagonos blancos). Otra pelota requiere cambiar `H_MIN/H_MAX`.
- Interpolada en Whisky poco confiable (ver arriba); se podria bajar `INTERP_S` para 24 fps.

## Imagenes que conviene agregar al dataset (clase balon)

Todas se pueden sacar de `trabajo/<nombre>/elegidos.parquet` (cuadros y cajas ya encontrados):
1. Pelota tapada a medias por piernas/pies y pegada al pie al conducir (hoy conf 0.1-0.3).
2. Pelota movida (barrida) en pases y remates, y pelota en la mano (saques, arquero).
3. Pelota en el aire contra cielo, arboles, reja y letreros.
4. Pelota lejos (fondo de la cancha, < 20 px) y recortes a resolucion completa (el modelo entrena a 512-576 px).
5. Negativos duros: autos estacionados detras de la reja, focos/postes, juego amarillo de la plaza, techos
   naranjos, letras amarillas de camisetas, pila de pecheras/conos amarillos en la banca.
6. Pelota fuera de la cancha (junto a la reja, en el pasto).
Sugerencia: muestrear cuadros con `fuente == "recorte"` (los que el detector a cuadro completo no vio) y cuadros
interpolados donde la pelota se ve: son justo donde el modelo falla.

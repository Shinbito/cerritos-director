# Reglas unicas de etiquetado (estandar para TODO el dataset, dia y noche)

Acordadas el 01-11-2026 despues de medir: el detector v3 (con el lote de dia revisado por Claude) mejoro mucho de dia
(mAP 0.43 -> 0.75) y empeoro de noche (0.59 -> 0.52): los lotes tenian criterios distintos. Toda revision usa ESTAS reglas.

## Clases
Desde el detector v4 (01-11-2026) el modelo entrena con **jugador** y **arquero** sin equipo: `armar_dataset.py --juntar_equipos`
junta jugador_a/jugador_b y arquero_a/arquero_b (el equipo lo decide el pipeline por el color de la camiseta). Al revisar,
NO hace falta corregir la letra a/b: basta con que sea jugador o arquero.

| clase | quien es |
|---|---|
| jugador_a / jugador_b | jugador de campo DENTRO de la cancha (a = equipo nombrado primero en el nombre del partido) |
| arquero_a / arquero_b | el que defiende el arco de su equipo con ropa distinta a sus companeros (guantes, color propio). Si viste igual que su equipo y no se distingue, es jugador_x |
| arbitro | el juez (celeste/TCL, morado o fluor segun el partido), dentro o en la linea |
| banca | suplentes, DT, cuerpo tecnico: gente del partido FUERA de la cancha (parados junto a la linea o sentados en la banca), aunque lleven la camiseta |
| espectador | publico con ropa de calle, detras de la reja o fuera de la cancha |
| balon | la pelota en juego (tambien en el aire o en el pie). Pelotas quietas fuera de la cancha o en la banca NO |

## Reglas de decision
1. **Dentro o fuera de la cancha manda** (por donde estan los PIES): dentro = jugador/arquero/arbitro; fuera = banca/espectador.
   Un jugador que pisa la linea al sacar un lateral o corner sigue siendo jugador.
2. **Arquero**: solo con ropa distinta Y cerca de su arco (o sacando desde el arco). Si sale a jugar sigue siendo arquero.
3. **Cajas**: ajustadas al cuerpo visible (cabeza a pies); persona tapada en mas de la mitad: caja solo si se ve el torso.
   Persona cortada por el borde de la imagen: caja con lo visible.
4. **Primer plano**: cabezas o cuerpos de publico/camarografo pegados a la camara = espectador si se ve el torso; si es solo
   una cabeza o un hombro borroso, sin caja.
5. **Balon**: caja ajustada; si esta borroso por velocidad, la caja cubre la mancha. Un foco, una luz o un cono NO es balon.
6. **Gente detras de la reja** que no es del partido: espectador (aunque sea un jugador de otro equipo esperando).
7. **Duplicados**: una caja por persona; si hay dos cajas sobre la misma persona, se borra la peor.
8. Personas muy chicas al fondo (menos de ~25 px de alto) fuera de la cancha: no hace falta caja.

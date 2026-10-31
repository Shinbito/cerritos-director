# Guia para anotar puntos de la cancha en Roboflow

Objetivo: ensenarle a un modelo a encontrar **puntos fijos de la cancha** en cada imagen.
Con 4 o mas de esos puntos el programa sabe donde esta cada jugador y la pelota en metros.

Mira primero el dibujo `modelo_cancha.png` (esta en esta misma carpeta). Ahi estan los 36 puntos con su numero.

## 1. Crear el proyecto

1. En Roboflow: **Create New Project** -> tipo **Keypoint Detection**.
2. Nombre: `cancha-cerritos`.
3. Te va a pedir un "skeleton" (esqueleto). Crea **una sola clase** llamada `cancha` con **36 puntos**,
   en el orden de la tabla de abajo (el numero importa: el punto 1 siempre debe ser el mismo lugar de la cancha).
   No hace falta unir los puntos con lineas (si Roboflow lo pide, une solo vecinos, no importa).
4. En cada imagen dibuja **una caja** que cubra toda la parte de cancha que se ve (puede ser casi toda la imagen)
   y despues pon los puntos que se vean.

## 2. Como se mira la cancha

- La camara siempre esta en el **lateral cercano** (el lado de la reja verde baja, donde se para el que graba).
- **Izquierda / derecha** = como se ve desde ese lado. El arco de la izquierda es el "izq".
- **Lejano** = el lado del frente (donde estan los lienzos y los arboles). **Cercano** = el lado de la camara.
- Lineas que sirven: blancas (bordes, mitad, circulo, rectangulo gris, arcos de triple, linea a 4 m del fondo).
  Las amarillas (voleibol) **no** se marcan.

## 3. Los 36 puntos

| N | Nombre | Donde esta |
|---|---|---|
| 1 | mitad_lejos | la linea de mitad toca el borde lejano |
| 2 | circulo_lejos | el circulo central corta la linea de mitad (lado lejano) |
| 3 | circulo_cerca | el circulo central corta la linea de mitad (lado cercano) |
| 4 | mitad_cerca | la linea de mitad toca el borde cercano |
| 5 | esquina_izq_lejos | esquina izquierda del fondo, lado lejano |
| 6 | triple_izq_fondo_lejos | el tramo recto del arco grande (triple) toca la linea de fondo, lado lejano |
| 7 | llave_izq_fondo_lejos | el rectangulo gris toca la linea de fondo, lado lejano |
| 8 | poste_izq_lejos | base (en el suelo) del poste lejano del arco izquierdo |
| 9 | poste_izq_cerca | base del poste cercano del arco izquierdo |
| 10 | llave_izq_fondo_cerca | el rectangulo gris toca el fondo, lado cercano |
| 11 | triple_izq_fondo_cerca | el tramo recto del triple toca el fondo, lado cercano |
| 12 | esquina_izq_cerca | esquina izquierda, lado cercano |
| 13 | linea4_izq_lejos | la linea blanca a 4 m del fondo toca el borde lejano |
| 14 | linea4_triple_izq_lejos | esa linea de 4 m cruza el arco grande, lado lejano |
| 15 | linea4_triple_izq_cerca | la linea de 4 m cruza el arco grande, lado cercano |
| 16 | linea4_izq_cerca | la linea de 4 m toca el borde cercano |
| 17 | tiro_libre_izq_lejos | esquina del rectangulo gris en el lado de la cancha (lejana) |
| 18 | tiro_libre_izq_cerca | esquina del rectangulo gris en el lado de la cancha (cercana) |
| 19 | semicirculo_izq_punta | punta del semicirculo chico pegado al rectangulo gris |
| 20 | triple_izq_punta | punta del arco grande (la parte mas cerca del centro) |
| 21-36 | lo mismo para el lado **derecho** | 21 = esquina_der_lejos ... 36 = triple_der_punta (mismo orden que 5-20) |

Detalle del lado derecho (mismo orden que el izquierdo):
21 esquina_der_lejos, 22 triple_der_fondo_lejos, 23 llave_der_fondo_lejos, 24 poste_der_lejos,
25 poste_der_cerca, 26 llave_der_fondo_cerca, 27 triple_der_fondo_cerca, 28 esquina_der_cerca,
29 linea4_der_lejos, 30 linea4_triple_der_lejos, 31 linea4_triple_der_cerca, 32 linea4_der_cerca,
33 tiro_libre_der_lejos, 34 tiro_libre_der_cerca, 35 semicirculo_der_punta, 36 triple_der_punta.

Las "puntas" (19, 20, 35, 36) son menos precisas: marcalas donde el arco esta mas cerca de la mitad de la cancha.

## 4. Puntos que no se ven

- **Fuera de la imagen** -> no lo pongas (en Roboflow queda "no visible"/sin marcar).
- **Tapado por un jugador pero sabes muy bien donde esta** (por ejemplo, la linea sigue a los dos lados del jugador)
  -> marcalo y ponlo como **ocluido** (en Roboflow: visibility = "occluded"). Si dudas, no lo pongas.
- **Linea borrada** (cemento gastado) -> igual que tapado: solo si estas seguro.
- Nunca inventes un punto: un punto mal puesto hace mas dano que uno que falta.
- Precision: haz zoom y clickea **el centro de la linea** (no el borde). Los cruces son el centro del cruce.

## 5. Cuantas imagenes y cuales

**~100 imagenes** para partir (despues se puede subir a 200-300 usando el modelo para pre-anotar).

Repartelas asi (sacalas de videos distintos, no cuadros seguidos del mismo momento):

| Tipo de vista | Cuantas |
|---|---|
| Mirando el arco **izquierdo** (se ve el rectangulo gris y el arco grande) | 25 |
| Mirando el arco **derecho** | 25 |
| Mitad de la cancha (circulo central) | 20 |
| Vistas abiertas, se ve casi toda la cancha | 10 |
| De **noche** (luces) -- de cualquiera de los tipos de arriba | 15 (incluidas en las anteriores) |
| Dificiles: zoom fuerte, muchos jugadores tapando, camara moviendose (algo borrosa) | 10 |
| Clips crudos del iPhone (IMG_*.MOV, mas bajos y de costado) | 15 (incluidas en las anteriores) |

Reglas:
- Que cada imagen tenga **al menos 4 puntos** visibles. Si una imagen no tiene 4 puntos claros (ej. camara al cielo
  o primer plano de un jugador), **no la uses**.
- Usa videos de varias fechas (edicion 8 final, edicion 9 fecha 1 y fecha 2) y de dia y de noche.
- El marcador de arriba a la izquierda no molesta, dejalo.
- Para sacar los cuadros, el frente de etiquetado (`etiquetado/`) tiene scripts que sacan cuadros de los videos;
  si no, cualquier captura de pantalla de 1920x1080 sirve.

## 6. Exportar

Exporta en formato **COCO Keypoints** (o YOLOv8 Pose) y deja el zip en `dataset/cancha/`.
Avisame (o al que siga con el frente C) y se entrena el modelo de puntos.

## 7. Preguntas para la liga (importante)

1. ¿Que linea usan como **area** en baby futbol? Opciones que vimos en la cancha:
   el arco grande (triple, 6.75 m), el rectangulo gris (4.9 x 5.8 m) o la linea recta a 4 m del fondo.
2. ¿Los arcos miden 3 m de ancho por 2 m de alto?
3. Si alguien tiene una huincha: medir largo y ancho de la cancha (suponemos 28 x 15 m, medida de basquetbol).

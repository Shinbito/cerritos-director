import glob, os
from collections import defaultdict
import cv2
import numpy as np
import supervision as sv
from sklearn.cluster import KMeans
from rfdetr import RFDETRMedium
from trackers import ByteTrackTracker

# --- Ajustes ---
UMBRAL = 0.5          # confianza minima general (para crear jugadores nuevos)
UMBRAL_BAJO = 0.2     # deteccion debil: solo sirve para seguir a alguien que ya se esta siguiendo
MARGEN_ARBITRO = 0.7  # el color debe estar este factor mas cerca del arbitro que de cualquier equipo
UMBRAL_BALON = 0.6    # confianza minima del balon (subelo si sigue viendo autos)
MAX_BALON = 0.04      # ancho maximo del balon, como fraccion del ancho del video
SEGUNDOS_ESPERA = 3   # cuanto "espera" el seguimiento a un jugador que desaparece
VIDEO = "IMG_1679.*"  # nombre del video de entrada

entrada = glob.glob(VIDEO)[0]
modelo = RFDETRMedium(pretrain_weights="resultados/checkpoint_best_total.pth", num_classes=9)
nombres = modelo.class_names
JUGADOR = ["jugador_a", "jugador_b"]
ARQUEROS = ["arquero_a", "arquero_b"]
PERSONAS = JUGADOR + ["arbitro"] + ARQUEROS

DIST_CANCHA = 30     # pixeles a esta distancia (Lab) del color de la cancha no cuentan como camiseta
DIST_ARBITRO = 30    # el arbitro debe estar al menos a esta distancia de los dos equipos
color_cancha = None  # se calcula en el paso 1

def color_camiseta(frame, caja):
    alto_img, ancho_img = frame.shape[:2]
    x1, y1, x2, y2 = caja.astype(int)
    h, w = y2 - y1, x2 - x1
    if y2 >= alto_img - 5:
        # Persona cortada por abajo (muy cerca de la camara): la camiseta ocupa la parte baja de la caja
        ya, yb = max(0, y1 + int(h * 0.4)), alto_img
    else:
        ya, yb = max(0, y1 + int(h * 0.15)), min(alto_img, y1 + int(h * 0.5))
    xa, xb = max(0, x1 + int(w * 0.25)), min(ancho_img, x2 - int(w * 0.25))
    rec = frame[ya:yb, xa:xb]
    if rec.size == 0:
        return None
    lab = cv2.cvtColor(rec, cv2.COLOR_BGR2LAB).reshape(-1, 3).astype(float)
    if color_cancha is not None:
        # Sacar los pixeles de cancha que se cuelan en la caja (brazos estirados, piernas abiertas)
        lab = lab[np.linalg.norm(lab - color_cancha, axis=1) > DIST_CANCHA]
        if len(lab) < 30:
            return None
    return np.median(lab, axis=0)

def detectar(frame, umbral=UMBRAL):
    det = modelo.predict(frame[:, :, ::-1].copy(), threshold=umbral)
    det = det[det.class_id < len(nombres)]  # a veces sale class_id 9, que no es ninguna clase
    n = np.array([nombres[c] for c in det.class_id], dtype=object)
    return det, n

# 1) Aprender los colores: cancha, 2 equipos y arbitro
print("Aprendiendo el color de la cancha...")
franjas = []
for k, frame in enumerate(sv.get_video_frames_generator(entrada, stride=60)):
    franja = frame[int(frame.shape[0] * 0.85):]  # la parte de abajo del video es casi siempre cancha
    franjas.append(np.median(cv2.cvtColor(franja, cv2.COLOR_BGR2LAB).reshape(-1, 3), axis=0))
    if k >= 30:
        break
color_cancha = np.median(np.array(franjas), axis=0)
print("Color de la cancha (Lab):", np.round(color_cancha).tolist())

print("Aprendiendo colores de los equipos y del arbitro...")
muestras, muestras_arb = [], []
for k, frame in enumerate(sv.get_video_frames_generator(entrada, stride=15)):
    det, n = detectar(frame)
    for caja in det.xyxy[np.isin(n, JUGADOR)]:
        c = color_camiseta(frame, caja)
        if c is not None:
            muestras.append(c)
    # El modelo llama "arbitro" a casi cualquiera que este cerca de la camara,
    # asi que estas muestras se filtran despues por color
    for caja in det.xyxy[n == "arbitro"]:
        c = color_camiseta(frame, caja)
        if c is not None:
            muestras_arb.append(c)
    if k % 10 == 0:
        print(f"  revisando cuadro {k * 15}: {len(muestras)} jugadores, {len(muestras_arb)} arbitro", flush=True)
    if (len(muestras) >= 400 and len(muestras_arb) >= 60) or k >= 100:
        break

kmeans = KMeans(n_clusters=2, n_init=10).fit(np.array(muestras))
centros = list(kmeans.cluster_centers_)
arb = np.array(muestras_arb).reshape(-1, 3)
# Solo cuentan como arbitro las muestras que no se parecen a ninguno de los dos equipos
arb = arb[np.min([np.linalg.norm(arb - c, axis=1) for c in centros], axis=0) > DIST_ARBITRO]
if len(arb) >= 5:
    centros.append(np.median(arb, axis=0))
    print(f"Color del arbitro calculado con {len(arb)} de {len(muestras_arb)} muestras")
else:
    print("No se encontro un color de arbitro distinto a los equipos: no se marcara arbitro")
centros = np.array(centros)
print(f"Muestras: {len(muestras)} de jugadores, {len(muestras_arb)} del arbitro")
print("Colores (Lab) equipo 1 / equipo 2 / arbitro:", np.round(centros).tolist())

def grupo_por_color(c):
    # 0 = equipo 1, 1 = equipo 2, 2 = arbitro (solo si se parece claramente a el)
    d = np.linalg.norm(centros - c, axis=1)
    equipo = int(np.argmin(d[:2]))
    if len(d) == 3 and d[2] < MARGEN_ARBITRO * d[equipo]:
        return 2
    return equipo

# 2) Procesar el video
info = sv.VideoInfo.from_video_path(entrada)
fps = int(round(info.fps))
# Las detecciones entre UMBRAL_BAJO y UMBRAL solo continuan jugadores ya seguidos
# (segunda etapa de ByteTrack), nunca crean jugadores nuevos
tracker = ByteTrackTracker(frame_rate=fps, lost_track_buffer=fps * SEGUNDOS_ESPERA,
                           track_activation_threshold=UMBRAL, high_conf_det_threshold=UMBRAL)
OLVIDO = 0.99  # los votos viejos pierden peso, asi un cambio de ID se corrige en ~2 segundos
votos_grupo = defaultdict(lambda: np.zeros(3))
votos_clase = defaultdict(lambda: defaultdict(int))

def anotadores(color):
    texto = sv.Color.BLACK if color in (sv.Color.WHITE, sv.Color.YELLOW, sv.Color.GREEN) else sv.Color.WHITE
    return sv.BoxAnnotator(color=color), sv.LabelAnnotator(color=color, text_color=texto, text_scale=0.5)

anot = {
    "equipo1": anotadores(sv.Color.RED),
    "equipo2": anotadores(sv.Color.BLUE),
    "arbitro": anotadores(sv.Color.YELLOW),
    "otro": anotadores(sv.Color.WHITE),
    "balon": anotadores(sv.Color.GREEN),
}
resto_cajas = sv.BoxAnnotator()
resto_textos = sv.LabelAnnotator(text_scale=0.5)

def dibujar(out, dets, etiquetas, clave):
    if len(dets):
        out = anot[clave][0].annotate(out, dets)
        out = anot[clave][1].annotate(out, dets, etiquetas)
    return out

with sv.VideoSink("partido_equipos.mp4", info) as salida:
    for i, frame in enumerate(sv.get_video_frames_generator(entrada)):
        todas, n_todas = detectar(frame, UMBRAL_BAJO)
        fuerte = todas.confidence >= UMBRAL
        det, n = todas[fuerte], n_todas[fuerte]
        out = frame.copy()

        # Banca, espectadores, etc.
        resto = det[~np.isin(n, PERSONAS + ["balon"])]
        if len(resto):
            out = resto_cajas.annotate(out, resto)
            out = resto_textos.annotate(out, resto, [nombres[c] for c in resto.class_id])

        # Balon: confianza alta, tamano chico y solo uno por cuadro
        balones = det[n == "balon"]
        if len(balones):
            anchos = balones.xyxy[:, 2] - balones.xyxy[:, 0]
            balones = balones[(balones.confidence >= UMBRAL_BALON) & (anchos < info.width * MAX_BALON)]
            if len(balones):
                balones = balones[[int(np.argmax(balones.confidence))]]
        out = dibujar(out, balones, [f"balon {p:.2f}" for p in balones.confidence], "balon")

        # Personas: seguimiento + votacion por color (equipo 1 / equipo 2 / arbitro)
        # Quitar cajas duplicadas sobre la misma persona antes del seguimiento
        personas = todas[np.isin(n_todas, PERSONAS)].with_nms(threshold=0.6, class_agnostic=True)
        personas = tracker.update(personas)
        if personas.tracker_id is not None:
            personas = personas[personas.tracker_id != -1]
        info_p = []
        for caja, tid, cid, conf in zip(personas.xyxy, personas.tracker_id, personas.class_id, personas.confidence):
            fiable = conf >= UMBRAL
            if fiable:
                votos_clase[tid][nombres[cid]] += 1
            v = votos_clase[tid]
            clase = max(v, key=v.get) if v else nombres[cid]
            if clase in ARQUEROS:
                info_p.append(("otro", tid, clase))
                continue
            c = color_camiseta(frame, caja)
            if c is not None:
                g = grupo_por_color(c)
                votos_grupo[tid] *= OLVIDO
                votos_grupo[tid][g] += 1
                # El modelo solo refuerza "arbitro" si el color tambien lo dice
                if fiable and g == 2 and nombres[cid] == "arbitro":
                    votos_grupo[tid][2] += 1
            info_p.append(("color", tid, None))

        # Solo puede haber UN arbitro: el que tenga mas votos de arbitro
        candidatos = [t for g, t, _ in info_p if g == "color" and int(np.argmax(votos_grupo[t])) == 2]
        arbitro_tid = None
        if candidatos:
            arbitro_tid = max(candidatos, key=lambda t: votos_grupo[t][2] / max(1, sum(votos_grupo[t])))

        grupos, etiquetas = [], []
        for g, tid, clase in info_p:
            if g == "otro":
                grupos.append("otro")
                etiquetas.append(f"#{tid} {clase}")
            elif tid == arbitro_tid:
                grupos.append("arbitro")
                etiquetas.append(f"#{tid} arbitro")
            else:
                e = int(np.argmax(votos_grupo[tid][:2]))
                grupos.append(f"equipo{e+1}")
                etiquetas.append(f"#{tid} equipo {e+1}")

        grupos, etiquetas = np.array(grupos), np.array(etiquetas)
        for g in ("equipo1", "equipo2", "arbitro", "otro"):
            m = grupos == g
            out = dibujar(out, personas[m], list(etiquetas[m]), g)

        salida.write_frame(out)
        if i % 30 == 0:
            print(f"Cuadro {i} de {info.total_frames}")

print("Listo: partido_equipos.mp4")
os._exit(0)

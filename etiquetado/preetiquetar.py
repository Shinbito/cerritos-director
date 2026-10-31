"""Pre-etiqueta cuadros de video para revisarlos y corregirlos en Roboflow.

Dos pasos (se pueden cortar y retomar, todo queda guardado en etiquetado/_trabajo/<lote>/):

  1) candidatos (usa GPU): saca cuadros espaciados de cada video de la lista y corre el detector.
     python etiquetado/preetiquetar.py candidatos --lote lote_02 --fuentes etiquetado/fuentes_lote_02.json

  2) armar (solo CPU): elige los cuadros mas dificiles/variados, corrige las clases con reglas
     de color y escribe etiquetado/<lote>/ con imagenes, _annotations.coco.json, vistas previas y dudosas.
     python etiquetado/preetiquetar.py armar --lote lote_02 --n 150

El archivo de fuentes es un JSON con una lista de videos (ver fuentes_lote_01.json).
Para no repetir cuadros de lotes anteriores, usa --evitar lote_01 (se salta cuadros a menos de 4 s).
"""
import argparse, glob, json, os, sys, time
import cv2
import numpy as np
import pandas as pd

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(AQUI)
sys.path.insert(0, os.path.join(RAIZ, "pipeline"))

DATASET_JSON = os.path.join(RAIZ, "dataset", "train", "_annotations.coco.json")

# --- Ajustes ---
UMBRAL = 0.3            # confianza minima normal
UMBRAL_BAJO = 0.12      # personas grandes o cortadas por el borde se aceptan desde aqui (quedan como dudosas)
ALTO_GRANDE = 0.22      # persona "grande" (primer plano): alto de la caja / alto de la imagen
UMBRAL_BALON = 0.3
MAX_BALON_W = 0.035     # ancho maximo del balon (fraccion del ancho)
MAX_BALON_H = 0.06
DIST_ARBITRO = 35       # distancia Lab maxima al color del arbitro para llamarlo arbitro
MARGEN_ARBITRO = 0.75   # ademas debe estar este factor mas cerca del arbitro que del equipo mas parecido
DIST_CANCHA = 25        # pixeles a esta distancia del color de la cancha no cuentan como camiseta
LOTE_GPU = 2            # imagenes por llamada al modelo (la GPU es compartida: lotes chicos)

# Colores de referencia del arbitro (Lab de OpenCV, 0-255). Se ajustan con las muestras de cada video.
COLOR_ARBITRO = {"celeste": [170, 110, 100], "fluor": [215, 90, 190]}

PERSONAS = ["arbitro", "arquero_a", "arquero_b", "banca", "espectador", "jugador_a", "jugador_b"]
JUGADORES = ["jugador_a", "jugador_b"]


def carpeta_videos():
    # La carpeta del usuario tiene un nombre raro (caracteres invisibles), por eso se busca
    for p in glob.glob("D:/User/Shinbo/*"):
        c = os.path.join(p, "escritorio nuevo", "cerritosleague")
        if os.path.isdir(c):
            return c
    raise SystemExit("No encontre la carpeta cerritosleague")


def nombre_video(ruta):
    from comun import nombre_corto
    return nombre_corto(ruta)


def trabajo(lote):
    t = os.path.join(AQUI, "_trabajo", lote)
    os.makedirs(os.path.join(t, "cuadros"), exist_ok=True)
    os.makedirs(os.path.join(t, "detecciones"), exist_ok=True)
    return t


# ---------------------------------------------------------------- paso 1
def predecir(modelo, imagenes, umbral):
    """Corre el modelo; si la GPU no tiene memoria espera y reintenta de a una imagen."""
    import torch
    for intento in range(20):
        try:
            if intento == 0 and len(imagenes) > 1:
                r = modelo.predict(imagenes, threshold=umbral)
                return r if isinstance(r, list) else [r]
            return [modelo.predict(im, threshold=umbral) for im in imagenes]
        except Exception as e:  # sin memoria en la GPU (la usan otros procesos)
            print("  error GPU, espero y reintento:", str(e)[:80], flush=True)
            torch.cuda.empty_cache()
            time.sleep(15)
    raise SystemExit("La GPU no responde")


def candidatos(a):
    t = trabajo(a.lote)
    fuentes = json.load(open(a.fuentes, encoding="utf-8-sig"))["fuentes"]
    base = carpeta_videos()
    from comun import cargar_modelo
    modelo = None
    for f in fuentes:
        ruta = os.path.join(base, f["video"])
        nombre = nombre_video(ruta)
        salida = os.path.join(t, "detecciones", nombre + ".parquet")
        if os.path.exists(salida):
            print("ya hecho:", nombre)
            continue
        if modelo is None:
            modelo = cargar_modelo()
        cap = cv2.VideoCapture(ruta)
        fps = cap.get(cv2.CAP_PROP_FPS)
        dur = cap.get(cv2.CAP_PROP_FRAME_COUNT) / fps
        # Tiempos parejos en todo el video (dejando fuera los tramos excluidos y los bordes)
        n = f.get("candidatos", 30)
        tiempos = np.linspace(dur * 0.02, dur * 0.98, n * 2)
        for e0, e1 in f.get("excluir", []):
            tiempos = tiempos[(tiempos < e0) | (tiempos > e1)]
        tiempos = tiempos[np.linspace(0, len(tiempos) - 1, min(n, len(tiempos))).astype(int)]
        print(f"{nombre}: {len(tiempos)} cuadros candidatos de {dur:.0f} s", flush=True)
        filas, pend = [], []

        def vaciar():
            dets = predecir(modelo, [im[:, :, ::-1].copy() for _, im in pend], 0.1)
            for (archivo, _), d in zip(pend, dets):
                for (x1, y1, x2, y2), conf, cid in zip(d.xyxy, d.confidence, d.class_id):
                    filas.append((archivo, float(x1), float(y1), float(x2), float(y2), float(conf), int(cid)))
                filas.append((archivo, 0, 0, 0, 0, -1.0, -1))  # marca: la imagen fue procesada
            pend.clear()

        for seg in tiempos:
            cap.set(cv2.CAP_PROP_POS_FRAMES, int(seg * fps))
            ok, im = cap.read()
            if not ok:
                continue
            if im.shape[0] > im.shape[1]:
                continue  # video vertical: no sirve
            if im.shape[1] != 1920:
                im = cv2.resize(im, (1920, int(im.shape[0] * 1920 / im.shape[1])))
            archivo = f"{nombre}_{int(seg):05d}s.jpg"
            cv2.imwrite(os.path.join(t, "cuadros", archivo), im, [cv2.IMWRITE_JPEG_QUALITY, 93])
            pend.append((archivo, im))
            if len(pend) >= LOTE_GPU:
                vaciar()
        if pend:
            vaciar()
        df = pd.DataFrame(filas, columns=["archivo", "x1", "y1", "x2", "y2", "conf", "label"])
        df["video"] = f["video"]
        df.to_parquet(salida + ".tmp", index=False)
        os.replace(salida + ".tmp", salida)
        print("  guardado", salida, flush=True)


# ---------------------------------------------------------------- paso 2: colores
def lab_de(im):
    return cv2.cvtColor(im, cv2.COLOR_BGR2LAB)


def color_camiseta(lab, caja, color_cancha, pixeles=False):
    alto, ancho = lab.shape[:2]
    x1, y1, x2, y2 = [int(v) for v in caja]
    h, w = y2 - y1, x2 - x1
    if y2 >= alto - 12 and h < 1.8 * w:
        # Persona cortada por abajo (muy cerca de la camara): la camiseta esta mas abajo en la caja
        # (la cabeza ocupa casi la mitad de arriba de la caja)
        ya, yb = y1 + int(h * 0.42), y1 + int(h * 0.95)
    elif y2 >= alto - 12:
        # tocando el borde de abajo pero alargada: puede ser cuerpo entero o cortada a la cintura
        ya, yb = y1 + int(h * 0.28), y1 + int(h * 0.65)
    else:
        ya, yb = y1 + int(h * 0.15), y1 + int(h * 0.45)
    xa, xb = max(0, x1 + int(w * 0.25)), min(ancho, x2 - int(w * 0.25))
    rec = lab[max(0, ya):min(alto, yb), xa:xb].reshape(-1, 3).astype(float)
    rec = rec[dist(rec, color_cancha) > DIST_CANCHA]
    if len(rec) < 30:
        return (None, None) if pixeles else None
    return (np.median(rec, axis=0), rec) if pixeles else np.median(rec, axis=0)


PESO_CROMA = np.array([0.15, 1.0, 1.0])  # casi sin luminosidad: solo el tono (para contraluz)


def fraccion_color(lab, caja, color, color_cancha, peso=None, umbral=22):
    """Fraccion de los pixeles de la persona (sin cancha) que se parecen a 'color'."""
    alto, ancho = lab.shape[:2]
    x1, y1, x2, y2 = [int(v) for v in caja]
    h, w = y2 - y1, x2 - x1
    rec = lab[max(0, y1 + int(0.12 * h)):min(alto, y1 + int(0.9 * h)),
              max(0, x1 + int(0.1 * w)):min(ancho, x2 - int(0.1 * w))].reshape(-1, 3).astype(float)
    rec = rec[dist(rec, color_cancha) > DIST_CANCHA]
    if len(rec) < 50:
        return 0.0
    if peso is not None:
        return float((np.linalg.norm((rec - color) * peso, axis=1) < umbral).mean())
    return float((dist(rec, color) < umbral).mean())


def votar_color(pix, equipos, ref):
    """Cada pixel de la camiseta vota por el color mas parecido (equipo 1, equipo 2, arbitro).
    Sirve mejor que la mediana con camisetas de dos colores (franjas, mangas de otro color)."""
    centros = np.vstack([equipos, ref[None]])
    d = np.stack([dist(pix, c) for c in centros], axis=1)
    cerca = d.min(axis=1) < 35
    if cerca.sum() < 20:
        return None
    return np.bincount(d[cerca].argmin(axis=1), minlength=3) / cerca.sum()


PESO_LAB = np.array([0.6, 1.0, 1.0])  # la luz (L) cambia mucho con sombra/noche: pesa menos que el color


def dist(c, ref):
    """Distancia de color Lab dando menos peso a la luminosidad."""
    return np.linalg.norm((np.asarray(c, float) - ref) * PESO_LAB, axis=-1)


def en_cancha(lab, caja, color_cancha):
    """True si los pies de la persona estan sobre la cancha (no detras de la reja ni en el pasto)."""
    alto, ancho = lab.shape[:2]
    x1, y1, x2, y2 = [int(v) for v in caja]
    if y2 > 0.5 * alto:
        return True  # en la mitad de abajo de la imagen siempre es cancha (o primer plano)
    h, w = y2 - y1, x2 - x1
    rec = lab[max(0, y2 - int(0.05 * h)):min(alto, y2 + int(0.08 * h) + 2),
              max(0, x1 - w // 4):min(ancho, x2 + w // 4)].reshape(-1, 3).astype(float)
    if len(rec) == 0:
        return True
    return (dist(rec, color_cancha) < 30).mean() > 0.12


def iou(a, b):
    ix = max(0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    aa = (a[2] - a[0]) * (a[3] - a[1])
    ab = (b[2] - b[0]) * (b[3] - b[1])
    return inter / max(1, aa + ab - inter), inter / max(1, min(aa, ab)), min(aa, ab) / max(1, max(aa, ab))


# ---------------------------------------------------------------- paso 2: armar el lote
def armar(a):
    t = trabajo(a.lote)
    salida = os.path.join(AQUI, a.lote)
    os.makedirs(os.path.join(salida, "vistas_previas"), exist_ok=True)
    config = json.load(open(a.fuentes, encoding="utf-8-sig"))
    fuentes = {f["video"]: f for f in config["fuentes"]}
    descartar = set(config.get("descartar", []))  # cuadros malos vistos a mano (camara girada, borrosos...)
    dataset = json.load(open(DATASET_JSON, encoding="utf-8"))
    categorias = dataset["categories"]
    # El modelo usa indices 0..8 = categorias del dataset sin la 0 (la 0 es el nombre del proyecto)
    nombres_modelo = [c["name"] for c in categorias if c["id"] != 0]
    id_de = {c["name"]: c["id"] for c in categorias if c["id"] not in (0, 7)}

    partes = [pd.read_parquet(p) for p in glob.glob(os.path.join(t, "detecciones", "*.parquet"))]
    if not partes:
        raise SystemExit("No hay candidatos: corre primero el paso 'candidatos'")
    todo = pd.concat(partes, ignore_index=True)
    todo = todo[todo["video"].isin(fuentes)]
    imagenes_ok = todo[todo.conf < 0].archivo.unique()
    todo = todo[todo.conf >= 0].copy()
    # (el modelo a veces da un indice 9 sin nombre, con confianza muy baja: se ignora)
    todo["clase"] = [nombres_modelo[i] if 0 <= i < len(nombres_modelo) else "?" for i in todo.label]

    evitar = set()
    for lote_viejo in a.evitar or []:
        j = os.path.join(AQUI, lote_viejo, "_annotations.coco.json")
        if os.path.exists(j):
            evitar |= {im["file_name"] for im in json.load(open(j, encoding="utf-8"))["images"]}

    # ---- 1) puntaje de dificultad de cada cuadro candidato
    info = []
    for archivo in imagenes_ok:
        if archivo in descartar:
            continue
        d = todo[todo.archivo == archivo]
        video = archivo.rsplit("_", 1)[0]
        seg = int(archivo.rsplit("_", 1)[1][:-5])
        if any(v.rsplit("_", 1)[0] == video and abs(int(v.rsplit("_", 1)[1][:-5]) - seg) < 4 for v in evitar):
            continue
        im = cv2.imread(os.path.join(t, "cuadros", archivo))
        H, W = im.shape[:2]
        p = d[d.clase.isin(PERSONAS) & (d.conf >= 0.12)]
        alto = (p.y2 - p.y1) / H
        borde = (p.x1 < 8) | (p.x2 > W - 8) | (p.y2 > H - 8)
        grandes = ((alto > ALTO_GRANDE) | borde)
        puntos = 3.0 * min(3, grandes.sum())                                  # problema 1 y 2
        puntos += 2.0 * min(2, (grandes & (p.conf < 0.4)).sum())               # primer plano con poca confianza
        puntos += 1.5 * min(2, ((p.clase == "arbitro") & (p.conf >= 0.3)).sum())
        puntos += 1.5 * min(2, (p.clase.str.startswith("arquero") & (p.conf >= 0.3)).sum())
        b = d[d.clase == "balon"]
        puntos += 1.0 * min(2, ((b.conf >= 0.15)).sum())
        puntos += 1.0 * ((p.conf >= 0.3).sum() >= 9)
        brillo = float(lab_de(im[: H // 2])[..., 0].mean())
        noche = brillo < 95
        puntos += 2.0 * noche
        mini = cv2.resize(cv2.cvtColor(im, cv2.COLOR_BGR2GRAY), (64, 36)).astype(np.float32)
        info.append(dict(archivo=archivo, video=d.video.iloc[0] if len(d) else None, seg=seg,
                         puntos=puntos, noche=noche, mini=mini))
    info = [i for i in info if i["video"] is not None]

    # ---- 2) elegir: cupo parejo por video (los de noche un poco mas), los de mas puntaje primero
    por_video = {}
    for i in info:
        por_video.setdefault(i["video"], []).append(i)
    pesos = {v: (1.5 if np.mean([i["noche"] for i in l]) > 0.5 else 1.0) for v, l in por_video.items()}
    total_peso = sum(pesos.values())
    elegidas = []
    for v, lista in por_video.items():
        cupo = int(round(a.n * pesos[v] / total_peso))
        lista.sort(key=lambda i: -i["puntos"])
        tomadas = []
        for i in lista:
            if len(tomadas) >= cupo:
                break
            # evitar cuadros casi iguales o muy cercanos en el tiempo
            if any(abs(i["seg"] - j["seg"]) < 4 or np.abs(i["mini"] - j["mini"]).mean() < 6 for j in tomadas):
                continue
            tomadas.append(i)
        elegidas += tomadas
    print(f"Elegidas {len(elegidas)} imagenes de {len(por_video)} videos")

    # ---- 3) colores por video: cancha, arbitro y los dos equipos
    colores = {}
    for v in por_video:
        archivos = [i["archivo"] for i in por_video[v]]
        d = todo[todo.archivo.isin(archivos)]
        franjas, labs = [], {}
        for ar in archivos:
            lab = lab_de(cv2.imread(os.path.join(t, "cuadros", ar)))
            labs[ar] = lab
            franjas.append(np.median(lab[int(lab.shape[0] * 0.8):].reshape(-1, 3), axis=0))
        cancha = np.median(franjas, axis=0)
        pista = fuentes[v].get("arbitro", "auto")
        ref = np.array(COLOR_ARBITRO[pista], float) if pista in COLOR_ARBITRO else None
        muestras, votos_a, muestras_arb = [], [], []
        for _, r in d[(d.conf >= 0.5) & d.clase.isin(JUGADORES + ["arbitro"])].iterrows():
            caja = (r.x1, r.y1, r.x2, r.y2)
            c = color_camiseta(labs[r.archivo], caja, cancha)
            if c is None:
                continue
            if r.clase == "arbitro":
                muestras_arb.append(c)
            elif (ref is None or dist(c, ref) > DIST_ARBITRO) and en_cancha(labs[r.archivo], caja, cancha):
                muestras.append(c)
                votos_a.append(r.clase == "jugador_a")
        from sklearn.cluster import KMeans
        X = np.array(muestras) * PESO_LAB
        km = KMeans(n_clusters=2, n_init=10, random_state=0).fit(X)
        votos_a = np.array(votos_a)
        frac_a = [votos_a[km.labels_ == k].mean() for k in (0, 1)]
        # el grupo con mas votos "jugador_a" del modelo queda como jugador_a
        equipos = km.cluster_centers_[[int(np.argmax(frac_a)), int(np.argmin(frac_a))]] / PESO_LAB
        # Color del arbitro: el grupo mas comun entre los "arbitro" del modelo que no se parecen
        # a ningun equipo (el modelo llama arbitro a mucha gente, por eso se busca la moda)
        arb = np.array(muestras_arb).reshape(-1, 3)
        if len(arb):
            arb = arb[np.min([dist(arb, e) for e in equipos], axis=0) > 25]
        if ref is not None and len(arb):
            arb = arb[dist(arb, ref) < 50]  # solo los parecidos al color esperado (con sombra/noche cambia bastante)
        if len(arb) >= 3:
            vecinos = np.array([(dist(arb, x) < 18).sum() for x in arb])
            moda = arb[int(np.argmax(vecinos))]
            ref = np.median(arb[dist(arb, moda) < 18], axis=0)
        elif ref is None:
            ref = np.array([999.0, 999, 999])  # no se encontro arbitro: no se marca ninguno por color
            print(f"  {v}: no encontre color de arbitro")
        ambiguo = min(dist(equipos, ref)) < 30
        pista_color = np.array(COLOR_ARBITRO[pista], float) if pista in COLOR_ARBITRO else ref
        # el tono del arbitro sirve solo si es bien distinto al de los dos equipos y al de la cancha
        croma = lambda c: np.asarray(c, float) * PESO_CROMA
        croma_ok = bool(min(np.linalg.norm(croma(equipos) - croma(ref), axis=1)) > 25 and
                        np.linalg.norm(croma(cancha) - croma(ref)) > 25 and ref[0] < 900)
        colores[v] = dict(cancha=cancha, ref=ref, pista=pista_color, equipos=equipos,
                          ambiguo=bool(ambiguo), croma_ok=croma_ok)
        print(f"  {v}: cancha {np.round(cancha).tolist()} arbitro {np.round(ref).tolist()} "
              f"equipos {np.round(equipos).tolist()}{'  (arbitro parecido a un equipo!)' if ambiguo else ''}")

    # ---- 4) etiquetar cada imagen elegida
    imagenes, anotaciones, dudosas = [], [], []
    for n_img, i in enumerate(sorted(elegidas, key=lambda i: i["archivo"])):
        ar, v = i["archivo"], i["video"]
        im = cv2.imread(os.path.join(t, "cuadros", ar))
        H, W = im.shape[:2]
        lab = lab_de(im)
        col = colores[v]
        cajas = etiquetar_imagen(todo[todo.archivo == ar], im, lab, col, fuentes[v], H, W)
        imagenes.append(dict(id=n_img, license=1, file_name=ar, height=H, width=W,
                             date_captured=time.strftime("%Y-%m-%dT%H:%M:%S+00:00")))
        for c in cajas:
            x1, y1, x2, y2 = c["caja"]
            anotaciones.append(dict(id=len(anotaciones) + 1, image_id=n_img, category_id=id_de[c["clase"]],
                                    bbox=[round(x1, 1), round(y1, 1), round(x2 - x1, 1), round(y2 - y1, 1)],
                                    area=round((x2 - x1) * (y2 - y1), 1), iscrowd=0, segmentation=[]))
            if c["dudas"]:
                dudosas.append(dict(imagen=ar, clase=c["clase"], conf=round(c["conf"], 2),
                                    caja=[int(x1), int(y1), int(x2), int(y2)], motivo="; ".join(c["dudas"])))
        destino = os.path.join(salida, ar)
        if not os.path.exists(destino):
            cv2.imwrite(destino, im, [cv2.IMWRITE_JPEG_QUALITY, 93])
        cv2.imwrite(os.path.join(salida, "vistas_previas", ar), dibujar(im, cajas), [cv2.IMWRITE_JPEG_QUALITY, 80])
        # guardar avances cada 25 imagenes
        if (n_img + 1) % 25 == 0 or n_img + 1 == len(elegidas):
            guardar_coco(salida, dataset, categorias, imagenes, anotaciones)
            pd.DataFrame(dudosas).to_csv(os.path.join(salida, "dudosas.csv"), index=False, encoding="utf-8-sig")
            print(f"  {n_img + 1}/{len(elegidas)} imagenes guardadas", flush=True)

    # resumen de dudas por imagen (las que mas dudas tienen primero)
    if dudosas:
        dd = pd.DataFrame(dudosas)
        res = dd.groupby("imagen").size().sort_values(ascending=False)
        with open(os.path.join(salida, "revisar_primero.txt"), "w", encoding="utf-8") as f:
            f.write("Imagenes con mas cajas dudosas (revisar primero). Detalle en dudosas.csv\n\n")
            for ar, k in res.items():
                motivos = sorted(set("; ".join(dd[dd.imagen == ar].motivo).split("; ")))
                f.write(f"{k:2d}  {ar}   ({', '.join(motivos)})\n")
    cuenta = pd.Series([a_["category_id"] for a_ in anotaciones]).map({c["id"]: c["name"] for c in categorias})
    print("Cajas por clase:", cuenta.value_counts().to_dict())
    print(f"Listo: {salida} ({len(imagenes)} imagenes, {len(anotaciones)} cajas, {len(dudosas)} dudosas)")


def etiquetar_imagen(d, im, lab, col, fuente, H, W):
    """Reglas para corregir lo que el modelo suele hacer mal. Devuelve lista de cajas con clase y dudas."""
    cajas = []
    for _, r in d.sort_values("conf", ascending=False).iterrows():
        caja = [max(0.0, r.x1), max(0.0, r.y1), min(W - 1.0, r.x2), min(H - 1.0, r.y2)]
        w, h = caja[2] - caja[0], caja[3] - caja[1]
        cx, cy = (caja[0] + caja[2]) / 2, (caja[1] + caja[3]) / 2
        if w < 3 or h < 3:
            continue
        # el marcador del video editado no se etiqueta
        if fuente.get("marcador") and cx < 0.36 * W and cy < 0.10 * H:
            continue
        dudas = []
        if r.clase == "balon":
            if r.conf < UMBRAL_BALON:
                continue
            if w > MAX_BALON_W * W or h > MAX_BALON_H * H or not (0.5 < w / h < 2.0):
                continue
            # focos: muy brillantes y sin color, en la parte de arriba
            rec = cv2.cvtColor(im[int(caja[1]):int(caja[3]) + 1, int(caja[0]):int(caja[2]) + 1], cv2.COLOR_BGR2HSV)
            if cy < 0.45 * H and rec[..., 2].mean() > 225 and rec[..., 1].mean() < 40:
                continue
            # autos / cosas fuera de la cancha: el balon debe tener cancha debajo o al lado
            if not hay_cancha_cerca(lab, caja, col["cancha"], H):
                continue
            if r.conf < 0.5:
                dudas.append("balon con poca confianza")
            cajas.append(dict(caja=caja, clase="balon", conf=r.conf, dudas=dudas))
            continue

        if r.clase not in PERSONAS or r.clase == "futbol-5x5-stats":
            continue
        borde = caja[0] < 8 or caja[2] > W - 8 or caja[3] > H - 8
        grande = h / H > ALTO_GRANDE
        if r.conf < UMBRAL:
            if r.conf < UMBRAL_BAJO or not (borde or grande):
                continue
            dudas.append(f"persona de primer plano con poca confianza ({r.conf:.2f})")
        # duplicados: misma persona con dos cajas (se queda la de mas confianza)
        dup = False
        for c in cajas:
            if c["clase"] == "balon":
                continue
            u, dentro, prop = iou(caja, c["caja"])
            if u > 0.55 or (dentro > 0.85 and prop > 0.45):
                dup = True
                # si el modelo dudaba entre arbitro y otra cosa en la misma persona, avisar
                if r.clase != c["clase"] and "arbitro" in (r.clase, c["clase"]) and r.conf >= 0.25:
                    c["dudas"].append(f"el modelo tambien dijo {r.clase} ({r.conf:.2f})")
                break
        if dup:
            continue

        clase = r.clase
        color, pix = color_camiseta(lab, caja, col["cancha"], pixeles=True)
        if clase in ("arbitro", "jugador_a", "jugador_b") and color is not None:
            d_ref = dist(color, col["ref"])
            d_eq = dist(col["equipos"], color)
            votos = votar_color(pix, col["equipos"], col["ref"])
            if votos is None:  # casi ningun pixel se parece a nada conocido: se usa la mediana
                votos = np.zeros(3)
                votos[int(np.argmin(list(d_eq) + [d_ref / MARGEN_ARBITRO]))] = 1
            es_arbitro = (d_ref < DIST_ARBITRO and d_ref < MARGEN_ARBITRO * d_eq.min()) or \
                         (votos[2] >= 0.5 and d_ref < 1.6 * DIST_ARBITRO)
            # Otra prueba: cuanta parte de la persona tiene el color del arbitro (sirve cuando la caja
            # incluye brazos abiertos, pantalon o cabeza y la mediana se va a otro color)
            # (se prueba con el color aprendido y con el color esperado: cerca de la camara se ve mas brillante)
            parte = max(fraccion_color(lab, caja, col["ref"], col["cancha"]),
                        fraccion_color(lab, caja, col["pista"], col["cancha"]))
            if col["croma_ok"]:
                # a contraluz la camiseta se ve oscura pero mantiene el tono
                parte = max(parte, fraccion_color(lab, caja, col["ref"], col["cancha"], PESO_CROMA, 15))
            if not col["ambiguo"] and parte >= 0.2:
                es_arbitro = True
            if es_arbitro:
                if clase != "arbitro":
                    dudas.append(f"el modelo dijo {clase}, el color es de arbitro")
                clase = "arbitro"
            else:
                nuevo = JUGADORES[int(np.argmax(votos[:2]))]
                if clase == "arbitro":
                    dudas.append("el modelo dijo arbitro pero la camiseta no es del arbitro")
                    if d_eq.min() > 40:
                        dudas.append("color no calza con ningun equipo (puede ser banca/espectador)")
                elif abs(votos[0] - votos[1]) < 0.25:
                    dudas.append("equipo dudoso (colores parecidos)")
                clase = nuevo
            if col["ambiguo"] and clase == "arbitro":
                dudas.append("arbitro y un equipo tienen color parecido")
        elif clase in ("arbitro", "jugador_a", "jugador_b"):
            dudas.append("no se pudo medir el color")
            if clase == "arbitro":
                clase = "jugador_a"
                dudas.append("el modelo dijo arbitro (sin color para confirmar)")
        elif clase.startswith("arquero") and r.conf < 0.5:
            dudas.append("arquero con poca confianza: revisar si es arquero y de que equipo")
        # Jugadores con los pies fuera de la cancha (detras de la reja, en el pasto): son banca
        if clase in JUGADORES and not en_cancha(lab, caja, col["cancha"]):
            dudas.append(f"fuera de la cancha: era {clase}, quedo banca (o espectador?)")
            clase = "banca"
        if borde and clase not in ("banca", "espectador"):
            if h / H > 0.45:
                dudas.append("persona grande cortada por el borde")
        cajas.append(dict(caja=caja, clase=clase, conf=r.conf, dudas=dudas))

    # Normalmente hay un solo arbitro: si hay mas, los demas se marcan
    arbs = [c for c in cajas if c["clase"] == "arbitro"]
    if len(arbs) > 1:
        for c in arbs[1:]:
            c["dudas"].append("hay mas de un arbitro en la imagen")
    # Un solo balon en juego: los demas balones se marcan
    bal = [c for c in cajas if c["clase"] == "balon"]
    for c in bal[1:]:
        c["dudas"].append("hay mas de un balon")
    return cajas


def hay_cancha_cerca(lab, caja, color_cancha, H):
    x1, y1, x2, y2 = [int(v) for v in caja]
    h = max(10, y2 - y1)
    ya, yb = y1, min(H, y2 + 3 * h)
    xa, xb = max(0, x1 - 2 * h), x2 + 2 * h
    rec = lab[ya:yb, xa:xb].reshape(-1, 3).astype(float)
    if len(rec) == 0:
        return False
    return (dist(rec, color_cancha) < 25).mean() > 0.15


COLORES_DIBUJO = {"arbitro": (255, 255, 0), "arquero_a": (0, 140, 255), "arquero_b": (255, 0, 255),
                  "balon": (0, 255, 255), "banca": (160, 160, 160), "espectador": (255, 255, 255),
                  "jugador_a": (0, 0, 255), "jugador_b": (0, 220, 0)}


def dibujar(im, cajas):
    out = im.copy()
    for c in cajas:
        x1, y1, x2, y2 = [int(v) for v in c["caja"]]
        color = COLORES_DIBUJO[c["clase"]]
        cv2.rectangle(out, (x1, y1), (x2, y2), color, 3)
        texto = f"{c['clase']} {c['conf']:.2f}" + (" ?" if c["dudas"] else "")
        cv2.putText(out, texto, (x1, max(20, y1 - 6)), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 0, 0), 4)
        cv2.putText(out, texto, (x1, max(20, y1 - 6)), cv2.FONT_HERSHEY_SIMPLEX, 0.8, color, 2)
        if c["dudas"]:
            # caja dudosa: marco extra en magenta
            cv2.rectangle(out, (x1 - 4, y1 - 4), (x2 + 4, y2 + 4), (255, 0, 200), 1)
    return cv2.resize(out, (out.shape[1] * 2 // 3, out.shape[0] * 2 // 3))


def guardar_coco(salida, dataset, categorias, imagenes, anotaciones):
    coco = dict(info=dict(year=time.strftime("%Y"), version="1", description="Pre-etiquetado automatico futbol-bot",
                          contributor="", url="", date_created=time.strftime("%Y-%m-%dT%H:%M:%S+00:00")),
                licenses=dataset.get("licenses", []), categories=categorias,
                images=imagenes, annotations=anotaciones)
    ruta = os.path.join(salida, "_annotations.coco.json")
    with open(ruta + ".tmp", "w", encoding="utf-8") as f:
        json.dump(coco, f, ensure_ascii=False)
    os.replace(ruta + ".tmp", ruta)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("paso", choices=["candidatos", "armar"])
    p.add_argument("--lote", default="lote_01")
    p.add_argument("--fuentes", default=None, help="JSON con la lista de videos (por defecto fuentes_<lote>.json)")
    p.add_argument("--n", type=int, default=150, help="cuantas imagenes tendra el lote")
    p.add_argument("--evitar", nargs="*", help="lotes anteriores cuyos cuadros no se repiten")
    a = p.parse_args()
    if a.fuentes is None:
        a.fuentes = os.path.join(AQUI, f"fuentes_{a.lote}.json")
    if a.paso == "candidatos":
        candidatos(a)
    else:
        armar(a)
    os._exit(0)

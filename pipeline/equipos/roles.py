"""Etapa 4: equipos y roles.

Clasifica a cada persona detectada como equipo1, equipo2, arquero1, arquero2,
arbitro, banca o espectador y escribe cache/<nombre>/roles.parquet.

Uso:
  python pipeline/equipos/roles.py NOMBRE            (usa cache/NOMBRE/)
  python pipeline/equipos/roles.py CARPETA           (cualquier carpeta con meta.json + detecciones.parquet)
  opciones: --metodo color|mixto|siglip (color por defecto)  --muestras-seg 3  --revisar 10 (imagenes de control)
            --color-arbitro L,a,b (solo si se quiere forzar un color de arbitro conocido)

Idea (ver NOTAS.md):
  1) Personas = todas las clases menos balon (la etiqueta del detector no se usa para el rol).
  2) Seguimiento: tracks.parquet si existe; si no, un ByteTrack propio solo para votar.
  3) En unos pocos cuadros por segundo se recorta cada persona y se calcula:
       - color (Lab) de camiseta, short y medias, sacando los pixeles color cancha
       - (opcional) embedding visual SigLIP del recorte
       - si pisa la cancha: poligono de la cancha (color rosado, calculado en cada cuadro)
  4) Equipos: KMeans de 2 grupos sobre las personas en cancha (color con poco peso de la luz).
  5) Otra ropa (no calza con ningun equipo): el ARBITRO se aprende en cada partido (grupo de color
     que aparece en mas tramos del video y nunca hay 2 a la vez); el resto en cancha son arqueros.
  6) Fuera de la cancha: banca si se viste como un equipo, si no espectador.
  7) Cada deteccion toma el rol de la muestra mas cercana en el tiempo de su track.
"""
import argparse, json, os, sys, time
from collections import defaultdict
import cv2
import numpy as np
import pandas as pd
from sklearn.cluster import KMeans
from sklearn.decomposition import PCA

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(AQUI))
from comun import CACHE, salir, leer_cuadros

# --- Ajustes ---
CONF_MIN = 0.35         # confianza minima para considerar una persona
NMS_IOU = 0.6           # cajas que se pisan mas que esto son la misma persona
DIST_CANCHA = 28        # pixeles a esta distancia (Lab) del color de la cancha no cuentan como ropa
MIN_ALTO = 40           # personas mas chicas que esto (pixeles) no se recortan (muy lejos)
FACTOR_OTRO = 1.9       # una muestra es "otro" si esta a mas de FACTOR_OTRO * (radio tipico) de ambos equipos
DIF_CROMA = 15          # camiseta con tono (a,b) a mas de esto de ambos equipos = otra ropa (arquero/arbitro)
DIF_LUZ = 90            # ... o con luz (L) a mas de esto (ej. arquero negro en equipo blanco)
# Colores de arbitro vistos en la liga (Lab): celeste (casi siempre) y verde fluor (final edicion 8)
ARBITRO_LAB = np.array([[170.0, 110.0, 100.0], [180.0, 92.0, 172.0]])
AVISO_DELTA_E = 18      # si las camisetas de los equipos difieren menos que esto (Lab), avisar
PESO_LUZ = 0.4          # peso de L frente a a,b al agrupar equipos por color
MARGEN_CANCHA = 0.012  # cuanto dentro del borde de la cancha (fraccion del alto) deben estar los pies
PERSONAS_NO =("balon", "futbol-5x5-stats")


# ---------------------------------------------------------------- utilidades
def iou_matriz(a, b):
    x1 = np.maximum(a[:, None, 0], b[None, :, 0]); y1 = np.maximum(a[:, None, 1], b[None, :, 1])
    x2 = np.minimum(a[:, None, 2], b[None, :, 2]); y2 = np.minimum(a[:, None, 3], b[None, :, 3])
    inter = np.clip(x2 - x1, 0, None) * np.clip(y2 - y1, 0, None)
    area = lambda c: (c[:, 2] - c[:, 0]) * (c[:, 3] - c[:, 1])
    return inter / (area(a)[:, None] + area(b)[None, :] - inter + 1e-9)


def nms(grupo):
    # NMS sin importar la clase: el detector a veces pone 2 clases sobre la misma persona
    g = grupo.sort_values("conf", ascending=False)
    cajas = g[["x1", "y1", "x2", "y2"]].values
    quedan = []
    for i in range(len(g)):
        if quedan:
            if iou_matriz(cajas[i:i + 1], cajas[quedan]).max() >= NMS_IOU:
                continue
            # caja metida dentro de otra mas segura (ej: solo el torso de la misma persona)
            k = cajas[quedan]
            ix = np.clip(np.minimum(k[:, 2], cajas[i, 2]) - np.maximum(k[:, 0], cajas[i, 0]), 0, None)
            iy = np.clip(np.minimum(k[:, 3], cajas[i, 3]) - np.maximum(k[:, 1], cajas[i, 1]), 0, None)
            area = (cajas[i, 2] - cajas[i, 0]) * (cajas[i, 3] - cajas[i, 1])
            if (ix * iy / (area + 1e-9)).max() > 0.85:
                continue
        quedan.append(i)
    return g.iloc[quedan]


def zonas(caja, alto_img, ancho_img, cortado):
    """Rectangulos (ya, yb, xa, xb) de camiseta, short y medias. None si no se ven."""
    x1, y1, x2, y2 = caja
    h, w = y2 - y1, x2 - x1
    def rect(fa, fb, ma):
        return (int(max(0, y1 + h * fa)), int(min(alto_img, y1 + h * fb)),
                int(max(0, x1 + w * ma)), int(min(ancho_img, x2 - w * ma)))
    if cortado:
        # Persona cortada por abajo (muy cerca de la camara): la camiseta es la parte baja de la caja
        return rect(0.40, 1.0, 0.25), None, None
    return rect(0.15, 0.45, 0.25), rect(0.50, 0.65, 0.25), rect(0.76, 0.92, 0.15)


def color_zona(frame, r, cancha):
    if r is None:
        return np.full(3, np.nan)
    ya, yb, xa, xb = r
    rec = frame[ya:yb, xa:xb]
    if rec.size == 0:
        return np.full(3, np.nan)
    lab = cv2.cvtColor(rec, cv2.COLOR_BGR2LAB).reshape(-1, 3).astype(np.float32)
    if cancha is not None:
        lab = lab[np.min(np.linalg.norm(lab[:, None] - cancha[None], axis=2), axis=1) > DIST_CANCHA]
    if len(lab) < 20:
        return np.full(3, np.nan)
    return np.median(lab, axis=0)


def mascara_cancha(frame):
    """Poligono de la cancha en este cuadro (en pixeles del video) y su color Lab.

    La cancha de la liga es rosada: se busca el tono (a,b) mas comun con a >= 122 en la mitad
    de abajo del cuadro (de noche la luz cambia el tono, por eso se calcula en CADA cuadro),
    se marcan los pixeles de ese tono y se toma la envolvente convexa de las manchas grandes.
    Las lineas blancas y los jugadores quedan dentro de la envolvente."""
    alto, ancho = frame.shape[:2]
    peq = cv2.resize(frame, (480, 270))
    lab = cv2.cvtColor(peq, cv2.COLOR_BGR2LAB).astype(np.int16)
    abajo = lab[135:].reshape(-1, 3)
    abajo = abajo[(abajo[:, 1] >= 122) & (abajo[:, 0] > 50)]
    if len(abajo) < 2000:
        return None, None
    h, _, _ = np.histogram2d(abajo[:, 1], abajo[:, 2], bins=[np.arange(100, 202, 2), np.arange(100, 202, 2)])
    i, j = np.unravel_index(np.argmax(h), h.shape)
    a0, b0 = 101 + 2 * i, 101 + 2 * j
    m = ((np.abs(lab[:, :, 1] - a0) < 9) & (np.abs(lab[:, :, 2] - b0) < 12) & (lab[:, :, 0] > 50)).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((15, 15), np.uint8))
    n, lbl, st, cen = cv2.connectedComponentsWithStats(m)
    # manchas grandes y no pegadas arriba (arboles, carteles)
    grandes = [k for k in range(1, n) if st[k, cv2.CC_STAT_AREA] > 0.015 * m.size and cen[k, 1] > 0.3 * 270]
    if not grandes:
        return None, None
    dentro = np.isin(lbl, grandes)
    pts = np.argwhere(dentro)[:, ::-1].astype(np.float32)
    poligono = cv2.convexHull(pts) * np.float32([ancho / 480, alto / 270])
    color = np.median(lab[dentro], axis=0).astype(np.float32)
    return poligono.astype(np.float32), color


def pisa_cancha(poligono, caja, alto_img):
    """1 si los pies estan dentro de la cancha, 0 si no, NaN si no se sabe (pies fuera de la imagen)."""
    # pies pegados al borde de abajo: el borde de la imagen no es borde de cancha, no se sabe
    if poligono is None or caja[3] >= alto_img * 0.93:
        return np.nan
    # Se prueba un punto un poco MAS ARRIBA que los pies: asi hay que estar algo dentro del borde
    # LEJANO de la cancha (la franja gris del fondo, donde se para la banca, a veces queda pegada al
    # poligono), sin castigar el borde de abajo (pies tapados por el muro o la reja cerca de la camara).
    pie = (float((caja[0] + caja[2]) / 2), float(caja[3] - MARGEN_CANCHA * alto_img))
    return float(cv2.pointPolygonTest(poligono, pie, True) > -0.005 * alto_img)


# ---------------------------------------------------------------- seguimiento
def seguir(per, fps_efectivo):
    """ByteTrack simple sobre las detecciones guardadas. Devuelve track_id por fila (-1 = sin track)."""
    import supervision as sv
    from trackers import ByteTrackTracker
    tracker = ByteTrackTracker(frame_rate=fps_efectivo, lost_track_buffer=int(fps_efectivo * 2),
                               track_activation_threshold=0.5, high_conf_det_threshold=0.5)
    tid = np.full(len(per), -1, dtype=int)
    for f, g in per.groupby("frame", sort=True):
        d = sv.Detections(xyxy=g[["x1", "y1", "x2", "y2"]].values.astype(np.float32),
                          confidence=g["conf"].values.astype(np.float32),
                          class_id=np.zeros(len(g), dtype=int),
                          data={"fila": g["fila"].values})
        r = tracker.update(d)
        if r.tracker_id is not None and len(r):
            tid[r.data["fila"]] = r.tracker_id
    return tid


# ---------------------------------------------------------------- embeddings
class Siglip:
    def __init__(self):
        import torch
        from transformers import AutoImageProcessor, SiglipVisionModel
        nombre = "google/siglip-base-patch16-224"
        self.torch = torch
        self.dev = "cuda" if torch.cuda.is_available() else "cpu"
        self.proc = AutoImageProcessor.from_pretrained(nombre)  # solo imagen (sin tokenizador)
        self.modelo = SiglipVisionModel.from_pretrained(nombre).to(self.dev).eval()

    def __call__(self, recortes, lote=32):
        salida = []
        with self.torch.no_grad():
            for i in range(0, len(recortes), lote):
                imgs = [cv2.cvtColor(r, cv2.COLOR_BGR2RGB) for r in recortes[i:i + lote]]
                x = self.proc(images=imgs, return_tensors="pt")["pixel_values"].to(self.dev)
                e = self.modelo(pixel_values=x).pooler_output.float().cpu().numpy()
                salida.append(e / np.linalg.norm(e, axis=1, keepdims=True))
        return np.concatenate(salida) if salida else np.zeros((0, 768), np.float32)


# ---------------------------------------------------------------- programa
def main():
    p = argparse.ArgumentParser()
    p.add_argument("video_o_carpeta")
    p.add_argument("--metodo", default="color", choices=["mixto", "siglip", "color"])
    p.add_argument("--muestras-seg", type=float, default=3.0, help="cuadros por segundo a recortar")
    p.add_argument("--max-muestras", type=int, default=6000, help="maximo de recortes (memoria)")
    p.add_argument("--revisar", type=int, default=0, help="guardar N imagenes de control")
    p.add_argument("--salida", default=None, help="carpeta para roles.parquet (por defecto la misma)")
    p.add_argument("--color-arbitro", default=None, help="Lab del arbitro si no viste celeste, ej: 200,100,190")
    a = p.parse_args()
    if a.color_arbitro:
        global ARBITRO_LAB
        ARBITRO_LAB = np.array([[float(v) for v in a.color_arbitro.split(",")]])

    carpeta = a.video_o_carpeta if os.path.isdir(a.video_o_carpeta) else os.path.join(CACHE, a.video_o_carpeta)
    meta = json.load(open(os.path.join(carpeta, "meta.json"), encoding="utf-8"))
    nombre = meta["nombre"]
    revision = os.path.join(AQUI, "revision", nombre)
    os.makedirs(revision, exist_ok=True)
    for viejo in os.listdir(revision):
        if viejo.startswith("cuadro_"):
            os.remove(os.path.join(revision, viejo))
    fps = meta["fps"]
    paso_det = meta.get("paso", 1)
    t0 = time.time()

    # 1) Personas
    det = pd.read_parquet(os.path.join(carpeta, "detecciones.parquet"))
    # class_id 9 no es ninguna clase (ver CONTRATO): se descarta
    det = det[(det["class_id"] < len(meta["clases"])) & det["clase"].notna()]
    det = det[~det["clase"].isin(PERSONAS_NO) & (det["conf"] >= CONF_MIN)]
    per = pd.concat([nms(g) for _, g in det.groupby("frame")]).sort_values(["frame", "conf"], ascending=[True, False])
    per = per.reset_index(drop=True)
    per["fila"] = np.arange(len(per))
    print(f"{nombre}: {len(per)} personas en {per['frame'].nunique()} cuadros "
          f"(detecciones {'completas' if meta.get('completo') else 'PARCIALES'})", flush=True)

    # 2) Tracks
    ruta_tracks = os.path.join(carpeta, "tracks.parquet")
    hay_tracks = os.path.exists(ruta_tracks)
    if hay_tracks:
        tr = pd.read_parquet(ruta_tracks)
        tr = tr[~tr["clase"].isin(PERSONAS_NO)].reset_index(drop=True)
        per = tr.copy()
        per["fila"] = np.arange(len(per))
        print(f"Usando tracks.parquet: {per['track_id'].nunique()} tracks")
    else:
        per["track_id"] = seguir(per, fps / paso_det)
        print(f"ByteTrack propio: {per['track_id'].nunique()} tracks", flush=True)

    # 3) Cuadros a muestrear y recortes
    cuadros = np.sort(per["frame"].unique())
    paso = max(1, int(round(fps / a.muestras_seg / paso_det))) * paso_det
    elegidos = cuadros[(cuadros - cuadros[0]) % paso == 0]
    # tope de muestras: si hay demasiadas personas, se espacian mas los cuadros
    por_cuadro = per.groupby("frame").size()
    while por_cuadro.reindex(elegidos).sum() > a.max_muestras and len(elegidos) > 10:
        elegidos = elegidos[::2]
    elegidos_set = set(elegidos.tolist())
    print(f"Recortando {len(elegidos)} cuadros (uno cada {paso} cuadros aprox.)", flush=True)

    alto_img, ancho_img = meta["alto"], meta["ancho"]
    recortes, filas_m, pies, escalas, canchas = [], [], [], [], []
    cuadros_revision, poligonos_revision = {}, {}
    quiero_revision = set(elegidos[np.linspace(0, len(elegidos) - 1, a.revisar).astype(int)].tolist()) if a.revisar else set()
    # leer_cuadros (ffmpeg) en vez de cv2.VideoCapture: exacto aunque el indice del mp4 este danado
    info_v = (meta["fps"], ancho_img, alto_img, None)
    for f, frame in leer_cuadros(meta["video"], int(elegidos[0]), int(elegidos[-1]) + 1, info=info_v):
        if f not in elegidos_set:
            continue
        poligono, color_cancha = mascara_cancha(frame)
        if f in quiero_revision:
            poligonos_revision[int(f)] = poligono
        g = per[per["frame"] == f]
        cajas = g[["x1", "y1", "x2", "y2"]].values
        solape = iou_matriz(cajas, cajas); np.fill_diagonal(solape, 0)
        for (_, r), caja, s in zip(g.iterrows(), cajas, solape.max(axis=1) if len(g) > 1 else [0] * len(g)):
            x1, y1, x2, y2 = caja.astype(int)
            if y2 - y1 < MIN_ALTO or s > 0.3:  # muy chico o tapado por otro
                continue
            rec = frame[max(0, y1):y2, max(0, x1):x2]
            if rec.size == 0:
                continue
            # se guarda achicado a 224 de alto como maximo (ahorra memoria; SigLIP usa 224x224)
            esc = min(1.0, 224 / rec.shape[0])
            recortes.append(cv2.resize(rec, (max(4, int(rec.shape[1] * esc)), max(4, int(rec.shape[0] * esc)))) if esc < 1 else rec.copy())
            escalas.append(esc)
            filas_m.append(int(r["fila"]))
            pies.append(pisa_cancha(poligono, caja, alto_img))
            canchas.append(color_cancha)
        if f in quiero_revision:
            cuadros_revision[int(f)] = cv2.resize(frame, (ancho_img // 2, alto_img // 2))
    print(f"{len(recortes)} recortes ({time.time() - t0:.0f} s)", flush=True)

    # 3b) Colores de ropa (sin los pixeles color cancha de ese cuadro) y embeddings
    validos = [c for c in canchas if c is not None]
    cancha_media = np.median(validos, axis=0) if validos else None
    print("Cancha (Lab, mediana):", None if cancha_media is None else np.round(cancha_media).tolist(), flush=True)
    colores = []
    for rec, fila, esc, cc in zip(recortes, filas_m, escalas, canchas):
        cc = cc if cc is not None else cancha_media
        cancha = None if cc is None else cc[None]
        r = per.iloc[fila]
        # recalcular zonas en coordenadas del recorte (achicado)
        x1, y1 = max(0, int(r.x1)), max(0, int(r.y1))
        caja = np.array([r.x1 - x1, r.y1 - y1, r.x2 - x1, r.y2 - y1]) * esc
        zs = zonas(caja, rec.shape[0], rec.shape[1], r.y2 >= alto_img - 5)
        colores.append(np.concatenate([color_zona(rec, z, cancha) for z in zs]))
    colores = np.array(colores, dtype=np.float32)
    piso = np.array(pies, dtype=float)
    emb = None
    if a.metodo in ("mixto", "siglip"):
        emb = Siglip()(recortes)
        print(f"Embeddings SigLIP listos ({time.time() - t0:.0f} s)", flush=True)

    m = pd.DataFrame({"fila": filas_m, "piso": piso})
    m["track_id"] = per["track_id"].values[m["fila"]]
    m["frame"] = per["frame"].values[m["fila"]]
    m["clase_det"] = per["clase"].values[m["fila"]]
    m["seg"] = m["frame"] / fps
    for i, z in enumerate(["cam", "sho", "med"]):
        for j, c in enumerate("Lab"):
            m[f"{z}_{c}"] = colores[:, i * 3 + j]

    # Pisa la cancha? por track (mayoria); sin dato (cortado abajo) = si
    piso_track = m.groupby("track_id")["piso"].mean()
    m["en_cancha"] = m["track_id"].map(lambda t: True if np.isnan(piso_track.get(t, np.nan)) else piso_track[t] > 0.5)
    m.loc[m["track_id"] < 0, "en_cancha"] = m.loc[m["track_id"] < 0, "piso"].fillna(1) > 0.5

    # 4) Equipos
    res = clasificar(m, colores, emb, a.metodo, revision)

    # 6) Rol de cada deteccion
    #    - si fue recortada: su propio rol (ya suavizado por su track en clasificar)
    #    - si no: el rol del recorte mas cercano en el tiempo de su mismo track
    #      (asi un cambio de ID del tracker solo afecta hasta la siguiente muestra)
    #    - sin track ni recorte: "desconocido"
    mm = m[["fila", "track_id", "frame"]].assign(rol=res["rol"].values, conf_rol=res["conf"].values)
    rol_track = mm.groupby("track_id")["rol"].agg(lambda s: s.value_counts().index[0]).to_dict()
    per["rol"] = None
    per["conf_rol"] = np.nan
    con_track = per[per["track_id"] >= 0].sort_values("frame")
    muestras_t = mm[mm["track_id"] >= 0].sort_values("frame")
    cerca = pd.merge_asof(con_track[["fila", "frame", "track_id"]], muestras_t[["frame", "track_id", "rol", "conf_rol"]],
                          on="frame", by="track_id", direction="nearest")
    per.loc[cerca["fila"].values, "rol"] = cerca["rol"].values
    per.loc[cerca["fila"].values, "conf_rol"] = cerca["conf_rol"].values
    per.loc[mm["fila"].values, "rol"] = mm["rol"].values
    per.loc[mm["fila"].values, "conf_rol"] = mm["conf_rol"].values

    # Solo un arbitro por cuadro: si hay dos, el de menor confianza pasa a su segundo rol mas votado del track
    dobles = per[per["rol"] == "arbitro"].groupby("frame").size()
    for f in dobles[dobles > 1].index:
        filas = per[(per["frame"] == f) & (per["rol"] == "arbitro")].sort_values("conf_rol", ascending=False)
        for k in filas.index[1:]:
            t = per.at[k, "track_id"]
            otros = mm[(mm["track_id"] == t) & (mm["rol"] != "arbitro")]["rol"]
            per.at[k, "rol"] = otros.value_counts().index[0] if len(otros) else "desconocido"
            per.at[k, "conf_rol"] = 0.2
    per["rol"] = per["rol"].fillna("desconocido")
    per["conf_rol"] = per["conf_rol"].fillna(0.0).astype(float)


    # Salida
    destino = a.salida or carpeta
    if hay_tracks:
        cols = ["track_id"] + (["jugador_id"] if "jugador_id" in per.columns else [])
        # una fila por track: el rol mas comun y la fraccion de cuadros con ese rol como confianza
        out = per.groupby(cols, dropna=False).agg(
            rol=("rol", lambda s: s.value_counts().index[0]),
            conf_rol=("rol", lambda s: s.value_counts().iloc[0] / len(s)),
            n=("frame", "size")).reset_index()
        # y ademas el detalle por deteccion (el rol puede cambiar dentro de un track si el tracker se confunde)
        per[["frame", "x1", "y1", "x2", "y2", "track_id", "rol", "conf_rol"]].to_parquet(
            os.path.join(revision, "roles_por_deteccion.parquet"), index=False)
    else:
        out = per[["frame", "x1", "y1", "x2", "y2", "conf", "track_id", "rol", "conf_rol"]]
    # es_local (opcional en CONTRATO): solo si el partido esta en locales.json (color de camiseta del local
    # revisado a mano). El color del escudo del marcador NO sirvio (ver local.py y NOTAS.md). Si no: NaN.
    out = out.assign(es_local=np.nan)
    local = equipo_local(nombre, revision)
    if local:
        eq_rol = out["rol"].astype(str)
        es_eq = eq_rol.isin(["equipo1", "equipo2"])
        out.loc[es_eq, "es_local"] = (eq_rol[es_eq].str[-1] == str(local)).astype(float)
        print(f"Local: equipo{local}")
    out.to_parquet(os.path.join(destino, "roles.parquet"), index=False)
    print("Roles (detecciones):", per["rol"].value_counts().to_dict())
    print("Roles (tracks):", pd.Series(rol_track).value_counts().to_dict())
    print(f"Listo: {os.path.join(destino, 'roles.parquet')} ({time.time() - t0:.0f} s)")

    # Imagenes de control
    if cuadros_revision:
        dibujar_revision(per, cuadros_revision, revision, poligonos_revision)
    m.assign(**{k: res[k].values for k in res.columns}).to_parquet(os.path.join(revision, "muestras.parquet"))
    mosaico(recortes, m, res, revision)
    # rasgos guardados para probar variantes sin releer el video (ver probar_variantes.py)
    mini = np.stack([cv2.resize(r, (48, 96)) for r in recortes])
    np.savez_compressed(os.path.join(revision, "rasgos.npz"), colores=colores,
                        emb=emb if emb is not None else np.zeros((len(recortes), 0)), mini=mini)


def equipo_local(nombre, revision):
    """1 o 2 (cual equipoN es el local) si el partido esta en locales.json; si no, None."""
    import re
    ruta = os.path.join(AQUI, "locales.json")
    if not os.path.exists(ruta):
        return None
    tabla = json.load(open(ruta, encoding="utf-8"))
    # sin "__variante" (analizar.py --variante) ni el tramo
    partido = re.sub(r"_\d+s-(\d+|fin)s$", "", nombre.split("__")[0])
    if partido not in tabla:
        return None
    info = json.load(open(os.path.join(revision, "info.json"), encoding="utf-8"))
    if "lab" in tabla[partido]:
        # color completo (lo pone el worker desde el nombre del color): con la luz (L) se separa blanco de negro,
        # que tienen el mismo a,b; la luz pesa la mitad porque cambia con sombra y focos
        lab = np.array(tabla[partido]["lab"], dtype=float)
        d = [np.linalg.norm((np.array(info[f"camiseta_lab_equipo{k}"]) - lab) * [0.5, 1, 1]) for k in (1, 2)]
    else:
        ab = np.array(tabla[partido]["ab"], dtype=float)
        d = [np.hypot(*(np.array(info[f"camiseta_lab_equipo{k}"][1:3]) - ab)) for k in (1, 2)]
    return 1 if d[0] < d[1] else 2


# ---------------------------------------------------------------- clasificacion
def dist_lab(a, b):
    # distancia Lab ignorando las zonas que no se ven (NaN)
    d = (a - b) ** 2
    return np.sqrt(np.nanmean(d.reshape(len(d), -1, 3).sum(axis=2), axis=1))


def clasificar(m, colores, emb, metodo, revision):
    from sklearn.cluster import KMeans
    from sklearn.decomposition import PCA
    n = len(m)
    en = m["en_cancha"].values.astype(bool)
    rol = np.array(["espectador"] * n, dtype=object)
    conf = np.full(n, 0.5)

    # Espacio de rasgos para agrupar
    cam = colores[:, 0:3].copy()
    col = colores.copy()
    # relleno de zonas que no se ven con la media del resto (solo para agrupar)
    med = np.nanmedian(col, axis=0)
    col_f = np.where(np.isnan(col), med, col)
    rasgos = []
    if metodo in ("color", "mixto"):
        # camiseta pesa doble que short y medias
        # y la luz (L) pesa poco: de noche y a la sombra cambia mucho; el tono (a,b) es mas estable
        w = np.array([2, 2, 2, 1, 1, 1, 0.7, 0.7, 0.7], np.float32) * np.tile(np.float32([PESO_LUZ, 1, 1]), 3)
        rasgos.append(col_f * w / 40.0)
    if metodo in ("siglip", "mixto"):
        ok = en
        pca = PCA(n_components=min(32, n - 1), random_state=0).fit(emb[ok])
        z = pca.transform(emb)
        try:
            import umap
            red = umap.UMAP(n_components=3, n_neighbors=15, min_dist=0.0, random_state=0).fit(z[ok])
            z = red.transform(z)
        except Exception as e:
            print("UMAP no disponible, uso PCA:", e)
            z = z[:, :3]
        z = (z - z[ok].mean(0)) / (z[ok].std(0).mean() + 1e-9)
        rasgos.append(z * (1.5 if metodo == "mixto" else 1.0))
    X = np.concatenate(rasgos, axis=1)

    # 4a) Dos equipos con las personas en cancha; se reajusta sin las muestras raras
    Xc = X[en]
    km = KMeans(n_clusters=2, n_init=10, random_state=0).fit(Xc)
    for _ in range(2):
        d = np.linalg.norm(Xc[:, None] - km.cluster_centers_[None], axis=2)
        lab = d.argmin(1); dm = d.min(1)
        radio = np.array([np.median(dm[lab == k]) for k in range(2)])
        bien = dm < FACTOR_OTRO * radio[lab]
        km = KMeans(n_clusters=2, n_init=10, random_state=0).fit(Xc[bien])
    d = np.linalg.norm(X[:, None] - km.cluster_centers_[None], axis=2)
    eq = d.argmin(1); dm = d.min(1)
    dc = np.linalg.norm(Xc[:, None] - km.cluster_centers_[None], axis=2)
    radio = np.array([np.median(dc.min(1)[dc.argmin(1) == k]) for k in range(2)])
    lejos = dm / radio[eq]

    # equipo1 = el de camiseta mas clara (solo para que el orden sea estable)
    cam_eq = np.array([np.nanmedian(cam[en & (eq == k) & (lejos < 1.2)], axis=0) for k in range(2)])
    if cam_eq[1, 0] > cam_eq[0, 0]:
        eq = 1 - eq; cam_eq = cam_eq[::-1]; radio = radio[::-1]
        km.cluster_centers_ = km.cluster_centers_[::-1]
    col_eq = np.array([np.nanmedian(col[en & (eq == k) & (lejos < 1.2)], axis=0) for k in range(2)])

    # 4b) Todo lo demas se decide POR TRACK (mas estable que por recorte).
    #     Una muestra sin track cuenta como un track propio.
    tr = m["track_id"].values.copy()
    sueltos = tr < 0
    tr[sueltos] = -1 - np.arange(sueltos.sum())

    def dcol(c, ref):
        # distancia de color que pesa menos la luz (L) que el tono (a,b): la sombra cambia sobre todo L
        d = c - ref
        return np.sqrt((0.5 * d[..., 0]) ** 2 + d[..., 1] ** 2 + d[..., 2] ** 2)

    def diferencia(c, ref):
        # que tan distinta es una camiseta de la de un equipo: > 1 = otra ropa.
        # Se mira sobre todo el tono (a,b), porque la sombra cambia mucho la luz (L): un blanco a la sombra
        # sigue siendo blanco. Solo una diferencia de luz enorme (negro vs blanco) cuenta por si sola.
        # ref = camisetas de los 2 equipos; cada equipo tiene su propia tolerancia de tono (escala_croma)
        d = c - ref
        return np.maximum(np.hypot(d[..., 1], d[..., 2]) / escala_croma, np.abs(d[..., 0]) / DIF_LUZ)

    # Tolerancia de tono de cada equipo: de noche o con luz rara el mismo color varia mas.
    # Se usa lo que varian los propios jugadores del equipo (percentil 75), minimo DIF_CROMA.
    escala_croma = np.array([DIF_CROMA, DIF_CROMA], dtype=float)
    for k in range(2):
        s = cam[en & (eq == k) & (lejos < 1.2)]
        s = s[np.isfinite(s).all(1)]
        if len(s) > 10:
            escala_croma[k] = max(DIF_CROMA, np.percentile(np.hypot(s[:, 1] - cam_eq[k, 1], s[:, 2] - cam_eq[k, 2]), 75))
    print("Tolerancia de tono por equipo:", np.round(escala_croma, 1).tolist())

    # Colores de arbitro que se pueden usar en este partido: los que NO se parecen a ningun equipo
    # (ej. con chalecos amarillos el verde fluor no sirve, pero el celeste si)
    usables = [r for r in ARBITRO_LAB if np.linalg.norm(cam_eq[:, 1:3] - r[1:3], axis=1).min() >= 18]
    hay_eq_celeste = len(usables) == 0
    if hay_eq_celeste:
        usables = list(ARBITRO_LAB)
        print("AVISO: los equipos visten parecido al arbitro; el arbitro solo se marca si ademas es raro")

    def celeste(c):
        # distancia en croma (a,b) al color de arbitro usable mas cercano (celeste o verde fluor)
        c = np.asarray(c, dtype=float)
        return np.min([np.linalg.norm(c[..., 1:3] - r[1:3], axis=-1) for r in usables], axis=0)

    otro = lejos > FACTOR_OTRO
    tracks = {}
    for t in np.unique(tr):
        sel = tr == t
        c_t = np.nanmedian(cam[sel], axis=0) if np.isfinite(cam[sel]).any() else np.full(3, np.nan)
        votos_eq = np.bincount(eq[sel], minlength=2)
        e = int(np.argmax(votos_eq))
        d_eq = diferencia(c_t, cam_eq).min() if np.isfinite(c_t).all() else 0.0
        tracks[t] = dict(n=int(sel.sum()), en=bool(en[sel].mean() > 0.5), c=c_t, e=e,
                         conf_e=votos_eq[e] / sel.sum(), frac_otro=float(otro[sel].mean()), d_eq=float(d_eq),
                         d_arb=float(celeste(c_t)) if np.isfinite(c_t).all() else 99.0,
                         # sin short visible = cortado por abajo (primer plano): se ve distinto, no sirve para "raro"
                         frac_cort=float(np.isnan(col[sel, 3]).mean()))

    rol_t, conf_t = {}, {}
    for t, k in tracks.items():
        # raro = otra ropa: color distinto a ambos equipos y (el embedding tambien lo ve lejos, o el color es muy distinto)
        otra_ropa = k["d_eq"] > 1 and (k["frac_otro"] >= 0.4 or k["d_eq"] > 1.3)
        k["raro"] = otra_ropa and k["frac_cort"] < 0.5
        # candidato a arbitro: otra ropa en cancha (aunque este cortado en primer plano: el arbitro
        # suele pasar cerca de la camara) o vestido como un arbitro conocido aunque este fuera de la linea
        k["cand_arb"] = (otra_ropa and k["en"] and k["n"] >= 2) or (k["d_arb"] < 16 and k["d_eq"] > 0.7)
        if not k["en"] and not (k["d_arb"] < 16 and k["d_eq"] > 0.7):
            # fuera de la cancha: banca si se viste como un equipo, si no espectador
            # (salvo que vista como arbitro: el arbitro camina mucho por fuera de la linea)
            if k["d_eq"] < 1:
                rol_t[t], conf_t[t] = "banca", 0.6
            else:
                rol_t[t], conf_t[t] = "espectador", 0.6
        elif k["raro"] and k["n"] >= 2:
            rol_t[t], conf_t[t] = "arquero?", float(np.clip(k["d_eq"] / 2, 0.3, 1))
        else:
            rol_t[t], conf_t[t] = f"equipo{k['e'] + 1}", float(k["conf_e"])

    # 4b2) Arbitro: se APRENDE su color en cada partido (no siempre es celeste: hay morado y verde fluor).
    #      Los tracks "raros" (no calzan con ningun equipo) se agrupan por color. El arbitro es el grupo que:
    #        - aparece en mas tramos de 5 s del video (la camara lo ve todo el partido; a cada arquero solo
    #          cuando el juego esta en su arco),
    #        - casi nunca tiene 2 personas a la vez en el mismo cuadro (hay un solo arbitro),
    #        - y suma un poco si su color es uno de los conocidos de la liga (celeste, verde fluor).
    from sklearn.cluster import AgglomerativeClustering
    arbitro_por, info_arb = "ninguno", {}
    cand = [t for t, k in tracks.items() if k["cand_arb"]]
    seg = m["seg"].values
    tramos_total = max(1, len(np.unique((seg // 5).astype(int))))
    if cand:
        c = np.array([tracks[t]["c"] for t in cand])
        c = np.where(np.isnan(c), np.nanmedian(c, axis=0), c)
        if len(cand) >= 2:
            grp = AgglomerativeClustering(n_clusters=None, distance_threshold=20, linkage="average").fit(
                c * np.float32([0.2, 1, 1])).labels_
        else:
            grp = np.zeros(1, int)
        mejor, mejor_p = None, 0.0
        for gi in set(grp):
            ts = [t for t, g in zip(cand, grp) if g == gi]
            sel = np.isin(tr, ts)
            presencia = len(np.unique((seg[sel] // 5).astype(int))) / tramos_total
            por_cuadro = pd.Series(m["frame"].values[sel]).value_counts()
            dobles = float((por_cuadro >= 2).mean()) if len(por_cuadro) else 1.0
            color_g = np.median(c[grp == gi], axis=0)
            conocido = bool(celeste(color_g) < 16)
            p = presencia * (1 - dobles) * (1.5 if conocido else 1.0)
            info_arb[int(gi)] = dict(color=np.round(color_g).tolist(), presencia=round(presencia, 2),
                                     dobles=round(dobles, 2), conocido=conocido, puntaje=round(p, 2), tracks=len(ts))
            if p > mejor_p:
                mejor, mejor_p = gi, p
        if mejor is not None and mejor_p >= 0.15:
            for t, g in zip(cand, grp):
                if g == mejor:
                    rol_t[t], conf_t[t] = "arbitro", float(np.clip(mejor_p, 0.3, 1))
            # con el color ya aprendido, tambien es arbitro quien viste igual aunque este cortado por abajo
            # (primer plano) o parado fuera de la linea
            col_g = np.array(info_arb[int(mejor)]["color"], dtype=float)
            for t, k in tracks.items():
                if rol_t[t] != "arbitro" and np.isfinite(k["c"]).all() and k["d_eq"] > 1 \
                        and np.hypot(*(k["c"][1:3] - col_g[1:3])) < 12:
                    rol_t[t], conf_t[t] = "arbitro", 0.4
            arbitro_por = f"aprendido: color {info_arb[int(mejor)]['color']} presencia {info_arb[int(mejor)]['presencia']}"
            # aviso si el arbitro se parece a un equipo (se pueden confundir)
            col_arb = np.array(info_arb[int(mejor)]["color"], dtype=float)
            if (diferencia(col_arb, cam_eq) < 1.6).any():
                print("AVISO: el color del arbitro se parece al de un equipo; revisar", os.path.join(revision, "equipos_muestras.jpg"))
                info_arb["aviso"] = "arbitro parecido a un equipo"
    if arbitro_por == "ninguno":
        print("AVISO: no se encontro arbitro (ningun grupo raro aparece en suficientes tramos)")
    print("Arbitro:", arbitro_por)


    # 4c) Arqueros: tracks raros en cancha. Se agrupan en 2 por color de camiseta y cada grupo
    #     se une con el equipo de short + medias mas parecido.
    tracks_arq = [t for t, r in rol_t.items() if r == "arquero?"]
    arq_col = np.array([np.nanmedian(col[tr == t], axis=0) for t in tracks_arq]) if tracks_arq else np.zeros((0, 9))
    grupo_arq = {}
    if tracks_arq:
        g = np.zeros(len(tracks_arq), int)
        if len(tracks_arq) >= 2:
            c = np.where(np.isnan(arq_col), np.nanmedian(arq_col, axis=0), arq_col)[:, :3]
            k2 = KMeans(n_clusters=2, n_init=10, random_state=0).fit(c)
            if dcol(k2.cluster_centers_[0], k2.cluster_centers_[1]) > 25:
                g = k2.labels_

        def parecido(gi, e):
            sel = arq_col[g == gi][:, 3:]
            if not len(sel):
                return 99.0
            v = dist_lab(sel, np.tile(col_eq[e, 3:], (len(sel), 1)))
            return float(np.nanmean(v)) if np.isfinite(v).any() else 99.0
        if len(set(g)) == 2:
            directo = parecido(0, 0) + parecido(1, 1)
            cruzado = parecido(0, 1) + parecido(1, 0)
            mapa = {0: 1, 1: 2} if directo <= cruzado else {0: 2, 1: 1}
        else:
            mapa = {0: 1 if parecido(0, 0) <= parecido(0, 1) else 2}
        grupo_arq = {t: f"arquero{mapa[gi]}" for t, gi in zip(tracks_arq, g)}
        rol_t.update(grupo_arq)

    # 4d) Cada recorte toma el rol de su track, salvo que el propio recorte diga claramente otra cosa
    #     (el tracker a veces cambia de persona: el arbitro pasa a un jugador, etc.)
    rol_de_track = np.array([rol_t[t] for t in tr], dtype=object)
    # distancia de cada recorte al color APRENDIDO del arbitro (si no hay arbitro, nunca se parece)
    arb_tr = [t for t, r in rol_t.items() if r == "arbitro"]
    if arb_tr:
        col_arb = np.nanmedian(cam[np.isin(tr, arb_tr)], axis=0)
        d_arb_i = np.linalg.norm(np.where(np.isnan(cam), 999, cam)[:, 1:3] - col_arb[1:3], axis=1)
        arb_parecido = bool((diferencia(col_arb, cam_eq) < 1.6).any())
    else:
        d_arb_i, arb_parecido = np.full(n, 999.0), True
    limpio = ~np.isnan(col[:, 3])  # se ve el short: no cortado ni tapado
    for i in range(n):
        r, c = rol_t[tr[i]], conf_t[tr[i]]
        if r == "arbitro" and en[i] and limpio[i] and d_arb_i[i] > 30:
            r, c = f"equipo{eq[i] + 1}", 0.3
        elif r.startswith("equipo") and not arb_parecido and d_arb_i[i] < 10 and lejos[i] > 1.3:
            r, c = "arbitro", 0.4
        elif r.startswith("equipo") and limpio[i] and lejos[i] < 1.0 and r != f"equipo{eq[i] + 1}":
            r, c = f"equipo{eq[i] + 1}", 0.4
        rol[i], conf[i] = r, c

    # Aviso de equipos parecidos
    delta = float(np.linalg.norm(cam_eq[0] - cam_eq[1]))
    delta_todo = float(np.nanmean(dist_lab(col_eq[0:1], col_eq[1:2])))
    info = {"camiseta_lab_equipo1": np.round(cam_eq[0]).tolist(), "camiseta_lab_equipo2": np.round(cam_eq[1]).tolist(),
            "ropa_lab_equipo1": np.round(col_eq[0]).tolist(), "ropa_lab_equipo2": np.round(col_eq[1]).tolist(),
            "delta_camiseta": round(delta, 1), "delta_ropa": round(delta_todo, 1),
            "arqueros": {str(k): v for k, v in grupo_arq.items()}, "metodo": metodo, "arbitro_por": arbitro_por,
            "grupos_raros": info_arb}
    if delta < AVISO_DELTA_E:
        info["aviso"] = (f"Camisetas de los equipos muy parecidas (diferencia Lab {delta:.0f} < {AVISO_DELTA_E}). "
                         f"Revisar {os.path.join(revision, 'equipos_muestras.jpg')}")
        print("AVISO:", info["aviso"])
    print("Colores:", json.dumps(info, ensure_ascii=False))
    with open(os.path.join(revision, "info.json"), "w", encoding="utf-8") as f:
        json.dump(info, f, indent=2, ensure_ascii=False)
    return pd.DataFrame({"rol": rol, "conf": conf, "rol_track": rol_de_track, "lejos": lejos, "eq": eq})


# ---------------------------------------------------------------- control visual
COLOR_ROL = {"equipo1": (0, 0, 255), "equipo2": (255, 120, 0), "arquero1": (0, 165, 255), "arquero2": (255, 0, 255),
             "arbitro": (0, 255, 255), "banca": (180, 180, 180), "espectador": (60, 60, 60), "desconocido": (255, 255, 255)}


def dibujar_revision(per, cuadros, carpeta, poligonos):
    for f, im in cuadros.items():
        im = im.copy()
        if poligonos.get(f) is not None:
            cv2.polylines(im, [(poligonos[f] / 2).astype(np.int32)], True, (0, 255, 0), 1)
        for r in per[per["frame"] == f].itertuples():
            c = COLOR_ROL.get(r.rol, (255, 255, 255))
            p1, p2 = (int(r.x1 / 2), int(r.y1 / 2)), (int(r.x2 / 2), int(r.y2 / 2))
            cv2.rectangle(im, p1, p2, c, 2)
            cv2.putText(im, f"{r.rol[:3]}{r.rol[-1] if r.rol[-1].isdigit() else ''} #{r.track_id}",
                        (p1[0], max(10, p1[1] - 3)), 0, 0.4, c, 1)
        y = 15
        for k, c in COLOR_ROL.items():
            cv2.putText(im, k, (im.shape[1] - 110, y), 0, 0.45, c, 2); y += 16
        cv2.imwrite(os.path.join(carpeta, f"cuadro_{f:06d}.jpg"), im)


def mosaico(recortes, m, res, carpeta, por_rol=12, alto=96, archivo="equipos_muestras.jpg"):
    """Una fila de recortes de ejemplo por rol: para ver de un vistazo si los grupos tienen sentido."""
    filas = []
    rng = np.random.RandomState(0)
    for rol in COLOR_ROL:
        idx = np.where(res["rol"].values == rol)[0]
        if not len(idx):
            continue
        idx = rng.choice(idx, min(por_rol, len(idx)), replace=False)
        ims = [cv2.resize(recortes[i], (max(8, int(recortes[i].shape[1] * alto / recortes[i].shape[0])), alto)) for i in idx]
        fila = np.concatenate([cv2.copyMakeBorder(i, 0, 0, 0, 0, cv2.BORDER_CONSTANT) for i in ims], axis=1)
        etiqueta = np.zeros((alto, 110, 3), np.uint8)
        cv2.putText(etiqueta, rol, (4, alto // 2), 0, 0.5, COLOR_ROL[rol], 2)
        filas.append(np.concatenate([etiqueta, fila], axis=1))
    if filas:
        ancho = max(f.shape[1] for f in filas)
        filas = [cv2.copyMakeBorder(f, 2, 2, 0, ancho - f.shape[1], cv2.BORDER_CONSTANT) for f in filas]
        cv2.imwrite(os.path.join(carpeta, archivo), np.concatenate(filas, axis=0))


if __name__ == "__main__":
    main()
    salir()

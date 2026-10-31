"""Cosas compartidas por los scripts de anotacion de la cancha DE NOCHE (frente C3).

Copia adaptada de anotar_auto/base.py (frente C2). Cambios para la noche: ver NOTAS.md de esta carpeta
(zona de cancha y lineas blancas con umbrales relativos al brillo local).

Convenciones (igual que pipeline/cancha):
  - H = homografia mundo (metros) -> imagen (pixeles). x 0..28 a lo largo, y 0..15 a lo ancho (15 = lado camara).
  - Las imagenes "chicas" son 960x540 (para seguir la camara), las "grandes" 1920x1080 (las que se entregan).
  - Todo en CPU (OpenCV + numpy). Nada de GPU.
"""
import glob, json, os, sys
import cv2
import numpy as np

AQUI = os.path.dirname(os.path.abspath(__file__))
CANCHA = os.path.dirname(AQUI)
PIPE = os.path.dirname(CANCHA)
RAIZ = os.path.dirname(PIPE)
sys.path.insert(0, CANCHA)
sys.path.insert(0, PIPE)
from comun import leer_cuadros, info_video, nombre_corto  # noqa: E402,F401
from modelo import cargar, muestras  # noqa: E402
import ajuste  # noqa: E402

SALIDA = os.path.join(RAIZ, "etiquetado", "cancha_02_noche")
TRABAJO = os.path.join(SALIDA, "_trabajo")
SEMILLAS = os.path.join(AQUI, "semillas.json")

MODELO = cargar()
KP = np.array([[p["x"], p["y"]] for p in MODELO["puntos_clave"]], float)       # 36 x 2 (metros)
NOMBRES_KP = [p["nombre"] for p in MODELO["puntos_clave"]]
# muestras densas de las lineas BLANCAS (las amarillas de voleibol no calzan bien con el modelo)
P_BLANCO, NOM_BLANCO = muestras(MODELO, paso=0.1, color="blanco")
NOM_BLANCO = np.array(NOM_BLANCO)
# marcador de los partidos editados (arriba a la izquierda), en fraccion de la imagen
MARCADOR = (0.0, 0.0, 0.36, 0.15)


def usar_modelo(m):
    """Cambia el modelo de cancha que usan todas las funciones de este modulo (mismas lineas y 36 puntos)."""
    global MODELO, KP, NOMBRES_KP, P_BLANCO, NOM_BLANCO, P_GRUESO, MISMO_GRUESO
    MODELO = m
    KP = np.array([[p["x"], p["y"]] for p in m["puntos_clave"]], float)
    NOMBRES_KP = [p["nombre"] for p in m["puntos_clave"]]
    P_BLANCO, nb = muestras(m, paso=0.1, color="blanco")
    NOM_BLANCO = np.array(nb)
    P_GRUESO, ng = muestras(m, paso=0.25, color="blanco")
    ng = np.array(ng)
    MISMO_GRUESO = ng[:-1] == ng[1:]
    globals()["LINEAS_PUNTO"] = None


MODELO_AJUSTADO = os.path.join(AQUI, "modelo_ajustado.json")


def cargar_modelo_ajustado():
    """Si existe modelo_ajustado.json (medidas corregidas con calibrar_modelo.py), se usa ese."""
    m = leer_json(MODELO_AJUSTADO)
    if m:
        usar_modelo(m)
    return MODELO


def carpeta_videos():
    # La carpeta del usuario tiene un nombre raro (caracteres invisibles), por eso se busca
    for p in glob.glob("D:/User/Shinbo/*"):
        c = os.path.join(p, "escritorio nuevo", "cerritosleague")
        if os.path.isdir(c):
            return c
    raise SystemExit("No encontre la carpeta cerritosleague")


def ruta_video(rel):
    return rel if os.path.isabs(rel) and os.path.exists(rel) else os.path.join(carpeta_videos(), rel)


def leer_json(ruta, defecto=None):
    if not os.path.exists(ruta):
        return defecto
    with open(ruta, encoding="utf-8-sig") as f:
        return json.load(f)


def guardar_json(ruta, datos):
    os.makedirs(os.path.dirname(ruta), exist_ok=True)
    tmp = ruta + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(datos, f, ensure_ascii=False, indent=1)
    os.replace(tmp, ruta)


def escalar(H, s):
    """H mundo->imagen de una imagen a otra s veces mas grande."""
    return np.diag([s, s, 1.0]) @ H


def proyectar(H, P):
    return ajuste.proyectar(H, P)


# ----------------------------------------------------------------- lineas

def zona_cancha(img):
    """Cemento de la cancha DE NOCHE. Bajo los focos el cemento se ve rosado palido / anaranjado (tono 8-20,
    saturacion 30-90) y la llave pintada gris casi sin color. Cambios respecto de C2:
      - se quedan TODOS los pedazos grandes (no solo el mayor): un jugador en primer plano parte la cancha en dos
        y antes se perdia la mitad (justo la del arco);
      - umbrales mas bajos de saturacion y brillo (zonas lejos de los focos);
      - los hoyos (llave gris, jugadores, lineas) se rellenan dentro de cada pedazo."""
    h, w = img.shape[:2]
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    hh, s, v = hsv[..., 0].astype(int), hsv[..., 1].astype(int), hsv[..., 2].astype(int)
    m = (((hh <= 22) | (hh >= 165)) & (s >= 20) & (v >= 45)).astype(np.uint8) * 255
    m[: int(h * 0.12)] = 0
    k = max(3, int(round(5 * w / 960)))
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((k, k), np.uint8))
    kc = max(5, int(round(15 * w / 960))) | 1
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (kc, kc)))
    n, lab, st, _ = cv2.connectedComponentsWithStats(m)
    if n <= 1:
        return np.zeros((h, w), np.uint8)
    mayor = 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA]))
    # pedazos grandes: al menos 2% de la imagen o 15% del mayor
    grandes = [i for i in range(1, n) if st[i, cv2.CC_STAT_AREA] >= max(0.02 * h * w, 0.15 * st[mayor, cv2.CC_STAT_AREA])
               or i == mayor]
    sel = np.isin(lab, grandes).astype(np.uint8)
    cont, _ = cv2.findContours(sel, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    out = np.zeros((h, w), np.uint8)
    cv2.drawContours(out, cont, -1, 255, -1)
    kd = max(5, int(round(13 * w / 960)))
    return cv2.dilate(out, np.ones((kd, kd), np.uint8))


K_LINEA = float(os.environ.get("K_LINEA", 3.5))  # umbral de rel: mediana + K * desviacion (MAD), entre 0.04 y 0.085
LLENO = float(os.environ.get("LLENO", 0.3))      # fraccion de pixeles de linea en una ventana sobre la cual es "maraña"


def _direcciones(w):
    """Nucleos de trazo corto (promedio a lo largo de una recta) en 12 direcciones."""
    lt = max(9, int(round(31 * w / 1920))) | 1
    out = []
    for ang in np.arange(0, 180, 15):
        kk = np.zeros((lt, lt), np.float32)
        c = lt // 2
        dx, dy = np.cos(np.radians(ang)) * c, np.sin(np.radians(ang)) * c
        cv2.line(kk, (int(round(c - dx)), int(round(c - dy))), (int(round(c + dx)), int(round(c + dy))), 1.0, 1)
        out.append(kk / kk.sum())
    return out


def mascara_blanca(img):
    """Lineas blancas DE NOCHE (la de C2 dejaba casi nada en las vistas del arco derecho y se comia
    los bordes de los jugadores). Pasos:
      1. canal min(azul, verde) (la linea blanca sube los dos, el cemento rosado/anaranjado casi no);
      2. fondo = MEDIANA local (no la apertura de C2: junto a un jugador oscuro la apertura baja el fondo
         y el cemento parece "linea"); rel = (canal - fondo) / fondo -> contraste RELATIVO al brillo local
         (bajo el foco el cemento es muy claro y la linea gastada sube poco; lejos del foco todo es oscuro);
      3. umbral de rel segun el ruido del cuadro: mediana + K * MAD dentro de la cancha (entre 0.04 y 0.085);
      4. que sea una linea: el promedio de rel a lo largo de un trazo corto en alguna direccion sobresale del
         de las otras direcciones (una mancha o un jugador responde parejo en todas);
      5. se sacan pedacitos sueltos y zonas "llenas" (marañas: reja, camisetas, sombras de hojas).
    Devuelve (blanco, zona_cancha)."""
    h, w = img.shape[:2]
    k = max(int(round(25 * w / 1920)) | 1, 5)
    gb = np.minimum(img[..., 0], img[..., 1])
    fondo = cv2.medianBlur(gb, k).astype(np.float32)
    rel = (gb.astype(np.float32) - fondo) / np.maximum(fondo, 35.0)
    cancha = zona_cancha(img)
    rs = np.stack([cv2.filter2D(rel, -1, kk) for kk in _direcciones(w)])
    rmax = rs.max(0)
    rmed = np.median(rs, 0)
    dentro = rel[cancha > 0]
    if dentro.size > 100:
        med = float(np.median(dentro))
        mad = float(np.median(np.abs(dentro - med))) * 1.4826
    else:
        med, mad = 0.01, 0.01
    umbral = float(np.clip(med + K_LINEA * mad, 0.04, 0.085))
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    m = (rel > umbral) & (rmax - np.maximum(rmed, 0) > 0.5 * umbral) & (hsv[..., 1] < 150) & (cancha > 0)
    blanco = m.astype(np.uint8) * 255
    # pedacitos sueltos fuera
    n, lab, st, _ = cv2.connectedComponentsWithStats(blanco, connectivity=8)
    keep = np.zeros(n, bool)
    keep[1:] = np.maximum(st[1:, 2], st[1:, 3]) >= max(5, int(round(16 * w / 1920)))
    blanco = (keep[lab] & m).astype(np.uint8) * 255
    # marañas fuera: una linea de 3-6 px en una ventana de ~40 px ocupa poco; un cruce, algo mas
    kw = max(11, int(round(41 * w / 1920))) | 1
    dens = cv2.blur((blanco > 0).astype(np.float32), (kw, kw))
    lleno = cv2.dilate((dens > LLENO).astype(np.uint8), np.ones((3, 3), np.uint8))
    blanco[lleno > 0] = 0
    return blanco, cancha


def mascara_blanca_c2(img):
    """(Version de C2, solo para comparar en mirar_lineas.py.) Lineas blancas sobre el cemento rosado. El cemento tiene poco verde y azul; la linea blanca sube los dos.
    Por eso se usa top-hat (cosa fina mas clara que su entorno) de min(azul, verde): las lineas amarillas
    (poco azul) y la textura rosada casi no aparecen. Umbral adaptado al contraste del cuadro (dia/noche).
    Devuelve (blanco, zona_cancha)."""
    h, w = img.shape[:2]
    k = max(int(round(25 * w / 1920)) | 1, 5)
    ker = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
    gb = np.minimum(img[..., 0], img[..., 1])
    th = cv2.morphologyEx(gb, cv2.MORPH_TOPHAT, ker)
    cancha = zona_cancha(img)  # (con la zona de noche)
    dentro = th[cancha > 0]
    p90 = float(np.percentile(dentro, 90)) if dentro.size else 10.0
    umbral = float(np.clip(0.75 * p90 + 2, 7, 15))
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    blanco = ((th > umbral) & (hsv[..., 1] < 150) & (cancha > 0)).astype(np.uint8) * 255
    # sacar zonas "llenas" de pixeles claros (reja, follaje, camisetas): una linea es delgada y aislada
    # (densidad medida sobre el esqueleto, asi una linea gruesa cercana no cuenta como "llena")
    from skimage.morphology import skeletonize
    kw = max(9, int(round(31 * w / 1920))) | 1
    esq = skeletonize(blanco > 0).astype(np.float32)
    dens = cv2.blur(esq, (kw, kw))
    lleno = cv2.dilate((dens > 0.17).astype(np.uint8), np.ones((5, 5), np.uint8))
    blanco[lleno > 0] = 0
    return ajuste._solo_alargados(blanco, w), cancha


def lineas(img, marcador=False):
    """Mascara de lineas blancas dentro de la cancha, su esqueleto (centro de la linea) y la zona de cancha.
    Devuelve dict con blanco, esq (esqueleto), cancha, dt (distancia al esqueleto), lab/tabla (pixel mas cercano)."""
    from skimage.morphology import skeletonize
    h, w = img.shape[:2]
    blanco, cancha = mascara_blanca(img)
    if marcador:
        x0, y0, x1, y1 = MARCADOR
        blanco[int(y0 * h):int(y1 * h), int(x0 * w):int(x1 * w)] = 0
    esq = skeletonize(blanco > 0).astype(np.uint8) * 255
    dt, lab = cv2.distanceTransformWithLabels((esq == 0).astype(np.uint8), cv2.DIST_L2, 5,
                                              labelType=cv2.DIST_LABEL_PIXEL)
    ys, xs = np.nonzero(esq)
    tabla = np.zeros((lab.max() + 1, 2), np.float32)
    tabla[lab[ys, xs]] = np.column_stack([xs, ys])
    return dict(blanco=blanco, esq=esq, cancha=cancha, dt=dt, lab=lab, tabla=tabla, n=len(xs), w=w, h=h)


def _visibles(H, L, P=None):
    """Indices de muestras del modelo que caen dentro de la imagen y sobre la zona de cancha."""
    P = P_BLANCO if P is None else P
    w, h = L["w"], L["h"]
    uv, ok = proyectar(H, P)
    ok &= (uv[:, 0] >= 1) & (uv[:, 0] < w - 2) & (uv[:, 1] >= 1) & (uv[:, 1] < h - 2)
    ui = np.clip(np.nan_to_num(uv[:, 0]), 0, w - 1).astype(int)
    vi = np.clip(np.nan_to_num(uv[:, 1]), 0, h - 1).astype(int)
    ok &= L["cancha"][vi, ui] > 0
    return uv, ok, ui, vi


def evaluar(H, L, marcador=False):
    """Que tan bien calza H (mundo->imagen de ESTA imagen) con las lineas detectadas.
    Pesa cada muestra por su largo en pixeles (para que lo lejano no domine).
    Devuelve dict: cob (fraccion del modelo visible a < 3 px de una linea, en px de 1080p),
    err (distancia media al centro de la linea de las muestras a < 8 px, en px de 1080p),
    largo (pixeles de modelo visible), lineas (n de lineas distintas con buen calce), dirs."""
    esc = 1920.0 / L["w"]
    uv, ok, ui, vi = _visibles(H, L)
    if marcador:
        x0, y0, x1, y1 = MARCADOR
        ok &= ~((uv[:, 0] < x1 * L["w"]) & (uv[:, 1] < y1 * L["h"]))
    # peso = largo en pixeles hasta la muestra siguiente de la misma linea
    d_uv = np.zeros(len(uv))
    mismo = NOM_BLANCO[:-1] == NOM_BLANCO[1:]
    d_uv[:-1] = np.where(mismo, np.hypot(*(uv[1:] - uv[:-1]).T), 0)
    peso = np.clip(np.nan_to_num(d_uv), 0, 6) * ok
    largo = peso.sum() * esc
    res = dict(cob=0.0, err=99.0, largo=float(largo), lineas=0, dirs="", ok=False)
    if largo < 200:
        return res
    d = L["dt"][vi, ui] * esc
    cerca = (d < 3.0) & ok
    res["cob"] = float((peso * cerca).sum() / peso.sum())
    mid = (d < 8.0) & ok
    if (peso * mid).sum() > 0:
        res["err"] = float((peso * d * mid).sum() / (peso * mid).sum())
    # lineas del modelo que calzan bien (al menos 60 px de 1080p con cobertura >= 50%)
    buenas = []
    for n in np.unique(NOM_BLANCO[ok]):
        s = NOM_BLANCO == n
        pl = peso[s].sum() * esc
        if pl >= 60 and (peso[s] * cerca[s]).sum() * esc >= 0.5 * pl:
            buenas.append(str(n))
    res["lineas"] = len(buenas)
    res["dirs"] = "".join(sorted({ajuste._direccion(MODELO, n) for n in buenas}))
    res["buenas"] = buenas
    return res


def refinar(H, L, tau0=20.0, tau1=2.5, iters=8):
    """ICP contra el ESQUELETO de las lineas blancas (centro de la linea). tau en px de 1080p.
    Devuelve H refinada (o la misma si no se pudo)."""
    w, h = L["w"], L["h"]
    esc = L["w"] / 1920.0
    if L["n"] < 50:
        return H
    P = P_BLANCO
    Hc = H.copy()
    for it in range(iters):
        tau = (tau0 + (tau1 - tau0) * it / max(iters - 1, 1)) * esc
        uv, ok, ui, vi = _visibles(Hc, L)
        if ok.sum() < 30:
            return Hc
        d = L["dt"][vi[ok], ui[ok]]
        sel = d < tau
        if sel.sum() < 30:
            return Hc
        org = P[ok][sel]
        dst = L["tabla"][L["lab"][vi[ok][sel], ui[ok][sel]]]
        Hn, _ = cv2.findHomography(org.astype(np.float32), dst, cv2.RANSAC, max(tau, 1.5 * esc))
        if Hn is None:
            return Hc
        Hc = ajuste.orientar(Hn, org)
    return Hc


_GRILLA = np.array([[x, y] for x in np.arange(0, 28.1, 2.0) for y in np.arange(0, 15.1, 1.5)])


def _anclas(H, w, h):
    """4 puntos del mundo bien repartidos cuya proyeccion cae en la imagen (para parametrizar H)."""
    uv, ok = proyectar(H, _GRILLA)
    ok &= (uv[:, 0] > -0.2 * w) & (uv[:, 0] < 1.2 * w) & (uv[:, 1] > -0.2 * h) & (uv[:, 1] < 1.2 * h)
    if ok.sum() < 4:
        return None
    U = uv[ok]; Wd = _GRILLA[ok]
    # muestreo del punto mas lejano: 4 puntos bien separados en la imagen
    idx = [int(np.argmin(U[:, 0] + U[:, 1]))]
    for _ in range(3):
        dmin = np.min([np.linalg.norm(U - U[i], axis=1) for i in idx], axis=0)
        idx.append(int(np.argmax(dmin)))
    if len(set(idx)) < 4:
        return None
    return Wd[idx].astype(np.float32), U[idx].astype(np.float32)


P_GRUESO, _NOM_G = muestras(MODELO, paso=0.25, color="blanco")
_NOM_G = np.array(_NOM_G)
MISMO_GRUESO = _NOM_G[:-1] == _NOM_G[1:]


def puntaje_suave(H, L, sigma):
    """Calce suave: promedio (pesado por largo en pixeles) de exp(-d^2/2sigma^2), d = distancia al esqueleto.
    sigma en px de 1080p. Muestras del modelo sobre cemento sin linea bajan el puntaje."""
    esc = 1920.0 / L["w"]
    uv, ok, ui, vi = _visibles(H, L, P_GRUESO)
    if ok.sum() < 20:
        return 0.0
    d_uv = np.zeros(len(uv))
    d_uv[:-1] = np.where(MISMO_GRUESO, np.hypot(*(uv[1:] - uv[:-1]).T), 0)
    peso = np.clip(np.nan_to_num(d_uv), 0, 12) * ok
    if peso.sum() * esc < 300:
        return 0.0
    d = L["dt"][vi, ui] * esc
    return float((peso * np.exp(-0.5 * (d / sigma) ** 2)).sum() / peso.sum())


def ajustar(H, L, sigmas=(24, 12, 6, 3), iters_icp=6):
    """Ajuste robusto: para cada sigma, optimiza (Powell) la posicion en la imagen de 4 puntos ancla
    maximizando puntaje_suave; al final ICP fino contra el esqueleto. Devuelve H."""
    from scipy.optimize import minimize
    w, h = L["w"], L["h"]
    an = _anclas(H, w, h)
    if an is None:
        return H
    Wd, U0 = an
    esc = w / 1920.0
    Hc = H
    for s in sigmas:
        def f(q):
            Hq = cv2.getPerspectiveTransform(Wd, (U0 + q.reshape(4, 2)).astype(np.float32))
            if not ajuste.sano(Hq, w, h):
                return 1.0
            return -puntaje_suave(Hq, L, s)
        r = minimize(f, np.zeros(8), method="Powell",
                     options=dict(xtol=0.3 * esc, ftol=1e-4, maxfev=1500, direc=np.eye(8) * s * esc))
        if r.fun < f(np.zeros(8)):
            U0 = (U0 + r.x.reshape(4, 2)).astype(np.float32)
            Hc = cv2.getPerspectiveTransform(Wd, U0)
    Hc = ajuste.orientar(Hc, Wd)
    if iters_icp:
        Hr = refinar(Hc, L, tau0=6, tau1=2.0, iters=iters_icp)
        if puntaje_suave(Hr, L, 2.5) >= puntaje_suave(Hc, L, 2.5) and ajuste.sano(Hr, w, h):
            Hc = Hr
    return Hc


def sano(H, w, h):
    return ajuste.sano(H, w, h)


def desplazamiento(Ha, Hb, w, h):
    """Diferencia mediana (px de la imagen) entre dos H sobre una grilla de la cancha visible."""
    g = np.array([[x, y] for x in np.arange(0, 28.1, 1.0) for y in np.arange(0, 15.1, 1.0)])
    ua, oka = proyectar(Ha, g)
    ub, okb = proyectar(Hb, g)
    ok = oka & okb & (ua[:, 0] > 0) & (ua[:, 0] < w) & (ua[:, 1] > 0) & (ua[:, 1] < h)
    if ok.sum() < 6:
        return 1e9
    return float(np.median(np.linalg.norm(ua[ok] - ub[ok], axis=1)))


# ----------------------------------------------------------------- puntos clave y dibujo

def puntos_clave(H, L=None, marcador=False, margen=0):
    """Proyecta los 36 puntos clave. Devuelve lista de (u, v, vis) con vis 0/1/2 (COCO):
    0 = fuera de la imagen, 1 = dentro pero tapado (sin linea cerca o bajo el marcador), 2 = visible."""
    w, h = (L["w"], L["h"]) if L else (1920, 1080)
    uv, ok = proyectar(H, KP)
    out = []
    for (u, v), o in zip(uv, ok):
        if not o or not (margen <= u < w - margen and margen <= v < h - margen):
            out.append((0.0, 0.0, 0))
            continue
        vis = 2
        if marcador:
            x0, y0, x1, y1 = MARCADOR
            if u < x1 * w and v < y1 * h:
                vis = 1
        if L is not None and vis == 2:
            r = max(3, int(round(8 * w / 1920)))
            ui, vi = int(u), int(v)
            caja = L["esq"][max(0, vi - r):vi + r + 1, max(0, ui - r):ui + r + 1]
            if caja.size == 0 or caja.max() == 0:
                vis = 1
        out.append((float(u), float(v), vis))
    return out


def _lineas_de_puntos():
    """Para cada punto clave, las lineas blancas del modelo que pasan por el (a menos de 5 cm)."""
    out = []
    for k in KP:
        ls = []
        for n, l in MODELO["lineas"].items():
            if l["color"] != "blanco":
                continue
            P = np.array(l["pts"])
            a, b = P[:-1], P[1:]
            t = np.clip(np.einsum("ij,ij->i", k - a, b - a) / np.maximum(np.einsum("ij,ij->i", b - a, b - a), 1e-9), 0, 1)
            if np.min(np.linalg.norm(a + t[:, None] * (b - a) - k, axis=1)) < 0.05:
                ls.append(n)
        out.append(ls)
    return out


def _recta_local(H, L, k, nombre, banda, curva):
    """Ajusta una recta a los pixeles de linea (esqueleto) de `nombre` cerca del punto k (metros).
    Devuelve (punto, direccion) en pixeles o None."""
    span = 0.4 if curva else 1.2
    s = NOM_BLANCO == nombre
    P = P_BLANCO[s]
    P = P[np.linalg.norm(P - k, axis=1) <= span]
    if len(P) < 3:
        return None
    uv, ok = proyectar(H, P)
    if not ok.all() or np.abs(uv).max() > 1e5:
        return None
    orden = np.arange(len(P))  # las muestras ya vienen en orden a lo largo de la linea
    lienzo = np.zeros((L["h"], L["w"]), np.uint8)
    cv2.polylines(lienzo, [uv[orden].round().astype(np.int32)], False, 255, 2 * banda + 1)
    ys, xs = np.nonzero((lienzo > 0) & (L["esq"] > 0))
    largo = np.linalg.norm(uv[orden][-1] - uv[orden][0])
    if len(xs) < max(8, 0.35 * largo) or largo < 12:
        return None
    pts = np.column_stack([xs, ys]).astype(np.float32)
    # arranca con la direccion del modelo proyectado y se queda con los pixeles alineados (tipo RANSAC)
    d = uv[orden][-1] - uv[orden][0]; d = d / np.linalg.norm(d)
    p0 = uv[orden].mean(0)
    tol = max(1.5, 2.5 * L["w"] / 1920.0)
    sel = np.ones(len(pts), bool)
    for tol_i in (banda, 2 * tol, tol):
        res = np.abs((pts - p0) @ np.array([-d[1], d[0]]))
        sel = res < tol_i
        if sel.sum() < 8:
            return None
        vx, vy, x0, y0 = cv2.fitLine(pts[sel], cv2.DIST_HUBER, 0, 0.01, 0.01).ravel()
        d = np.array([vx, vy]); p0 = np.array([x0, y0])
    t = (pts[sel] - p0) @ d
    # suficientes pixeles alineados, repartidos a lo largo del tramo esperado
    if sel.sum() < 0.4 * largo or np.ptp(t) < 0.45 * largo:
        return None
    return p0, d


LINEAS_PUNTO = None


def ajustar_puntos(H, L, max_mov=None):
    """Corrige cada punto clave proyectado con la evidencia local de la imagen:
    cruce de 2 lineas -> interseccion de las rectas ajustadas a los pixeles de cada una;
    punto sobre 1 linea (postes, puntas de arco) -> se proyecta perpendicular sobre esa recta.
    Devuelve lista de (u, v) corregidos o None (sin evidencia), en pixeles de L."""
    global LINEAS_PUNTO
    if LINEAS_PUNTO is None or len(LINEAS_PUNTO) != len(KP):
        LINEAS_PUNTO = _lineas_de_puntos()
    f = L["w"] / 1920.0
    banda = max(2, int(round(7 * f)))
    max_mov = 14 * f if max_mov is None else max_mov
    uv, ok = proyectar(H, KP)
    out = []
    for i, (k, ls) in enumerate(zip(KP, LINEAS_PUNTO)):
        p = uv[i]
        if not ok[i] or not (0 <= p[0] < L["w"] and 0 <= p[1] < L["h"]) or not ls:
            out.append(None)
            continue
        rs = [_recta_local(H, L, k, n, banda, len(MODELO["lineas"][n]["pts"]) > 5) for n in ls]
        rs = [r for r in rs if r is not None]
        q = None
        if len(ls) >= 2 and len(rs) >= 2:
            (a, da), (b, db) = rs[:2]
            if abs(da @ db) < np.cos(np.radians(15)):
                t = np.linalg.solve(np.column_stack([da, -db]), b - a)
                q = a + t[0] * da
        elif len(ls) == 1 and len(rs) == 1:
            a, da = rs[0]
            q = a + ((p - a) @ da) * da
        if q is not None and np.linalg.norm(q - p) <= max_mov:
            out.append(q)
        else:
            out.append(None)
    return out


def dibujar(img, H, kps=None, texto="", grosor=1):
    """Dibuja el modelo proyectado (blanco en magenta, voleibol en naranjo) y los puntos clave numerados."""
    vis = img.copy()
    h, w = vis.shape[:2]
    for l in MODELO["lineas"].values():
        Pp = np.array(l["pts"])
        Q = np.vstack([a + t * (b - a) for a, b in zip(Pp[:-1], Pp[1:]) for t in np.linspace(0, 1, 25)])
        uv, ok = proyectar(H, Q)
        c = (255, 0, 255) if l["color"] == "blanco" else (0, 160, 255)
        for i in range(len(Q) - 1):
            if ok[i] and ok[i + 1] and np.all(np.abs(uv[i:i + 2]) < 8000):
                cv2.line(vis, tuple(int(round(v)) for v in uv[i]), tuple(int(round(v)) for v in uv[i + 1]),
                         c, grosor, cv2.LINE_AA)
    if kps is not None:
        f = w / 1920.0
        for i, (u, v, vv) in enumerate(kps):
            if vv == 0:
                continue
            col = (0, 255, 0) if vv == 2 else (0, 255, 255)
            cv2.circle(vis, (int(round(u)), int(round(v))), max(2, int(5 * f)), col, -1, cv2.LINE_AA)
            cv2.putText(vis, str(i + 1), (int(u) + int(6 * f), int(v) - int(6 * f)), 0, 0.9 * f + 0.2, (0, 0, 0),
                        3, cv2.LINE_AA)
            cv2.putText(vis, str(i + 1), (int(u) + int(6 * f), int(v) - int(6 * f)), 0, 0.9 * f + 0.2, col, 1,
                        cv2.LINE_AA)
    if texto:
        cv2.putText(vis, texto, (10, h - 14), 0, 0.8 * w / 1920 + 0.2, (0, 0, 0), 4, cv2.LINE_AA)
        cv2.putText(vis, texto, (10, h - 14), 0, 0.8 * w / 1920 + 0.2, (0, 255, 255), 1, cv2.LINE_AA)
    return vis


# ----------------------------------------------------------------- modelo de camara (7 parametros)
# q = (cx, cy, cz, pan, tilt, roll, f): posicion en metros, angulos en grados, f en px de 1080p.
# Una camara real no puede "cizallar" la cancha como una homografia libre: el ajuste es mucho mas estable.

def camara(q, w, h):
    q = np.asarray(q, float)
    return ajuste.camara_a_H(q[0], q[1], q[2], q[3], q[4], q[5], q[6] * w / 1920.0, w=w, h=h)


def _q_inicial(I, w, h):
    """Camaras de partida: parado al costado de la cancha mirando hacia el centro de los puntos."""
    out = []
    for cx in (2, 7, 14, 21, 26):
        for cy in (16.5, 19):
            for pan in (-60, -30, 0, 30, 60):
                for f in (1100, 1700):
                    out.append([cx, cy, 2.2, pan, 15, 0, f])
    return out


def camara_de_puntos(W, I, w, h, q0=None):
    """Ajusta los 7 parametros a correspondencias mundo W (N,2) -> imagen I (N,2). Devuelve (q, error px medio)."""
    from scipy.optimize import least_squares
    W = np.asarray(W, float); I = np.asarray(I, float)

    def res(q):
        uv, ok = proyectar(camara(q, w, h), W)
        r = np.where(ok[:, None], uv - I, 1e3)
        return np.nan_to_num(r, nan=1e3, posinf=1e3, neginf=-1e3).ravel()
    lo = [-3, 15.3, 1.3, -180, -5, -15, 300]
    hi = [31, 24, 3.8, 180, 60, 15, 6000]
    mejor = (1e18, None)
    for q in ([q0] if q0 is not None else []) + _q_inicial(I, w, h):
        q = np.clip(q, np.array(lo) + 1e-3, np.array(hi) - 1e-3)
        try:
            r = least_squares(res, q, bounds=(lo, hi), x_scale=[1, 1, 0.3, 5, 3, 1, 200], max_nfev=400)
        except Exception:
            continue
        c = float(np.mean(r.fun ** 2))
        if c < mejor[0]:
            mejor = (c, r.x)
        if q0 is not None and c < 1.0:
            break
    q = mejor[1]
    if q is None:
        return None, 1e9
    uv, _ = proyectar(camara(q, w, h), W)
    return q, float(np.mean(np.linalg.norm(uv - I, axis=1)))


def camara_de_H(H, w, h, q0=None):
    """Camara que mejor reproduce una homografia (sobre los puntos de la cancha visibles)."""
    uv, ok = proyectar(H, _GRILLA)
    ok &= (uv[:, 0] > -0.3 * w) & (uv[:, 0] < 1.3 * w) & (uv[:, 1] > -0.3 * h) & (uv[:, 1] < 1.3 * h)
    if ok.sum() < 4:
        return None, 1e9
    return camara_de_puntos(_GRILLA[ok], uv[ok], w, h, q0)


ESCALA_Q = np.array([0.5, 0.5, 0.15, 1.5, 1.0, 0.5, 60.0])  # paso inicial de cada parametro (para sigma 10)


# donde suele estar el que graba (medido en Whisky y Paltas): al centro, ~3 m detras del lateral cercano
CAM_CENTRO = np.array([14.0, 18.0, 2.3])
CAM_RADIO = np.array([5.0, 3.0, 1.2])
# limites fisicos de la camara (mano de una persona parada fuera del lateral cercano)
FISICO_LO = np.array([-3.0, 15.3, 1.3])
FISICO_HI = np.array([31.0, 24.0, 3.8])


def ajustar_camara(q, L, sigmas=(24, 12, 6, 3), libres=None, maxfev=800, centro=None, radio=None):
    """Mueve los parametros de camara para maximizar el calce suave con las lineas. libres: indices a mover.
    La posicion de la camara no puede salir de centro +- radio (por defecto: la posicion inicial +- CAM_RADIO)."""
    from scipy.optimize import minimize
    w, h = L["w"], L["h"]
    q = np.asarray(q, float).copy()
    centro = q[:3].copy() if centro is None else np.asarray(centro)
    radio = CAM_RADIO if radio is None else np.asarray(radio)
    libres = list(range(7)) if libres is None else list(libres)
    for s in sigmas:
        def f(x):
            qq = q.copy(); qq[libres] = x
            if not (FISICO_LO[2] < qq[2] < FISICO_HI[2] and FISICO_LO[1] < qq[1] < FISICO_HI[1] and
                    FISICO_LO[0] < qq[0] < FISICO_HI[0] and 300 < qq[6] < 8000 and abs(qq[5]) < 10):
                return 1.0
            if np.any(np.abs(qq[:3] - centro) > radio):
                return 1.0
            return -puntaje_suave(camara(qq, w, h), L, s)
        x0 = q[libres]
        r = minimize(f, x0, method="Powell",
                     options=dict(xtol=1e-3, ftol=1e-4, maxfev=maxfev, direc=np.diag(ESCALA_Q[libres] * s / 10)))
        if r.fun < f(x0):
            q[libres] = r.x
    return q


def planta(img, H, s=30, o=30):
    """Vista desde arriba (img rectificada con H mundo->img) con el modelo encima. s = px por metro."""
    A = np.array([[s, 0, o], [0, s, o], [0, 0, 1.0]])
    top = cv2.warpPerspective(img, A @ np.linalg.inv(H), (int(28 * s + 2 * o), int(15 * s + 2 * o)))
    for l in MODELO["lineas"].values():
        P = np.array(l["pts"]) * s + o
        cv2.polylines(top, [P.round().astype(np.int32)], False,
                      (255, 0, 255) if l["color"] == "blanco" else (0, 160, 255), 1, cv2.LINE_AA)
    for x in range(0, 29, 2):
        cv2.putText(top, str(x), (int(x * s + o) - 4, 14), 0, 0.4, (255, 255, 0), 1)
    for y in range(0, 16):
        cv2.putText(top, str(y), (2, int(y * s + o) + 4), 0, 0.4, (255, 255, 0), 1)
    return top


# ----------------------------------------------------------------- cuadros guardados

def carpeta_trabajo(nombre):
    return os.path.join(TRABAJO, nombre)


def info_trabajo(nombre):
    return leer_json(os.path.join(carpeta_trabajo(nombre), "info.json"))


def leer_chico(nombre, fr):
    return cv2.imread(os.path.join(carpeta_trabajo(nombre), "chico", f"{fr:06d}.jpg"))


def leer_grande(nombre, fr):
    return cv2.imread(os.path.join(carpeta_trabajo(nombre), "grande", f"{fr:06d}.jpg"))


def cuadros_chicos(nombre):
    d = os.path.join(carpeta_trabajo(nombre), "chico")
    return sorted(int(f[:-4]) for f in os.listdir(d) if f.endswith(".jpg"))


cargar_modelo_ajustado()

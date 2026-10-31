"""Deteccion clasica de lineas + ajuste de la homografia cancha<->imagen.

Piezas:
  mascaras(img)            -> lineas blancas, lineas amarillas y zona de cancha (cemento rosado)
  camara_a_H(...)          -> homografia mundo->imagen desde una camara simple (posicion, giro, foco)
  busqueda_inicial(img)    -> prueba miles de camaras y se queda con la que mejor calza con las lineas
  refinar(H, mascara)      -> ajuste fino tipo ICP (puntos del modelo -> pixel de linea mas cercano)
  movimiento(prev, img)    -> homografia entre dos cuadros usando puntos del piso (grietas, manchas)

Convencion: H_mi = mundo->imagen (3x3). La que se guarda en cancha.parquet es la inversa (imagen->mundo).
"""
import math
import cv2
import numpy as np

from modelo import cargar, muestras

# ----------------------------------------------------------------- mascaras

def zona_cancha(img):
    """Mascara del cemento de la cancha (rosado de dia, rosado palido de noche). Convexa y algo dilatada."""
    h, w = img.shape[:2]
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    hh, s, v = hsv[..., 0].astype(int), hsv[..., 1].astype(int), hsv[..., 2].astype(int)
    rosado = ((hh <= 12) | (hh >= 160)) & (s >= 25) & (v >= 60)
    m = rosado.astype(np.uint8) * 255
    m[: int(h * 0.12)] = 0  # el cielo / marcador nunca es cancha
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    n, lab, st, _ = cv2.connectedComponentsWithStats(m)
    if n <= 1:
        return np.zeros((h, w), np.uint8)
    # componentes grandes (la cancha puede quedar cortada por jugadores)
    grandes = [i for i in range(1, n) if st[i, cv2.CC_STAT_AREA] > 0.01 * h * w]
    if not grandes:
        grandes = [1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA]))]
    sel = np.isin(lab, grandes).astype(np.uint8)
    cont, _ = cv2.findContours(sel, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    casco = cv2.convexHull(np.vstack(cont))
    out = np.zeros((h, w), np.uint8)
    cv2.fillConvexPoly(out, casco, 255)
    return cv2.dilate(out, np.ones((25, 25), np.uint8))


def mascaras(img, tapar=None):
    """Lineas blancas y amarillas dentro de la cancha. `tapar`: lista de cajas (x1,y1,x2,y2) a ignorar (personas)."""
    h, w = img.shape[:2]
    k = max(int(round(25 * w / 1920)) | 1, 5)
    lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    # top-hat: cosas finas mas claras que lo que las rodea (las lineas)
    ker = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
    th = cv2.morphologyEx(lab[..., 0], cv2.MORPH_TOPHAT, ker)
    # amarillo gastado sobre rosado: sube el canal b (amarillez) respecto del cemento de al lado
    thb = cv2.morphologyEx(lab[..., 2], cv2.MORPH_TOPHAT, ker)
    cancha = zona_cancha(img)
    hue = hsv[..., 0]
    amarillo = (thb > 5) & (th > 5) & ((hue <= 22) | (hue >= 165)) & (hsv[..., 1] > 40)
    blanco = (th > 18) & (hsv[..., 1] < 80) & ~amarillo
    blanco = (blanco & (cancha > 0)).astype(np.uint8) * 255
    amarillo = (amarillo & (cancha > 0)).astype(np.uint8) * 255
    if tapar is not None:
        for x1, y1, x2, y2 in tapar:
            blanco[int(y1):int(y2), int(x1):int(x2)] = 0
            amarillo[int(y1):int(y2), int(x1):int(x2)] = 0
    # sacar manchas grandes (camisetas blancas, arcos) quedandonos con cosas alargadas
    blanco = _solo_alargados(blanco, w)
    return blanco, amarillo, cancha


def _solo_alargados(m, w):
    n, lab, st, _ = cv2.connectedComponentsWithStats(m)
    keep = np.zeros(n, bool)
    minlar = 20 * w / 1920
    for i in range(1, n):
        bw, bh, area = st[i, 2], st[i, 3], st[i, 4]
        larg = max(bw, bh)
        llenado = area / max(bw * bh, 1)
        keep[i] = larg >= minlar and (llenado < 0.35 or larg > 6 * min(bw, bh))
    return (keep[lab]).astype(np.uint8) * 255


# ----------------------------------------------------------------- camara

def camara_a_H(cx, cy, cz, pan, tilt, roll, f, w=1920, h=1080):
    """Homografia piso(z=0) -> imagen. pan=0 mira hacia el lateral lejano (-y); pan>0 gira a la derecha (+x).
    tilt = grados hacia abajo. f en pixeles."""
    t, p, r = math.radians(pan), math.radians(tilt), math.radians(roll)
    fwd = np.array([math.sin(t) * math.cos(p), -math.cos(t) * math.cos(p), -math.sin(p)])
    der = np.array([math.cos(t), math.sin(t), 0.0])
    abajo = np.cross(der, fwd)
    # roll alrededor del eje de vista
    der, abajo = der * math.cos(r) + abajo * math.sin(r), -der * math.sin(r) + abajo * math.cos(r)
    R = np.vstack([der, abajo, fwd])
    C = np.array([cx, cy, cz])
    tt = -R @ C
    K = np.array([[f, 0, w / 2], [0, f, h / 2], [0, 0, 1.0]])
    H = K @ np.column_stack([R[:, 0], R[:, 1], tt])
    return H / np.linalg.norm(H)  # sin dividir por H[2,2] (ver orientar)


def orientar(H, P):
    """Escala H para que los puntos P (mundo, visibles) queden DELANTE de la camara (z>0) y |H| ~ 1.
    No dividir por H[2,2]: si la esquina (0,0) queda detras de la camara eso da vuelta el signo."""
    H = H / np.linalg.norm(H)
    z = np.column_stack([P, np.ones(len(P))]) @ H[2]
    return -H if np.median(z) < 0 else H


def sano(H, w=1920, h=1080, L=28.0, W=15.0):
    """Revisa que la homografia mundo->imagen sea fisicamente posible para nuestra camara:
    el punto de abajo-centro de la imagen cae en el piso cerca de la cancha, la orientacion no esta
    espejada (camara siempre en el lateral cercano) y la escala (pixeles por metro) es razonable."""
    try:
        Hi = np.linalg.inv(H)
    except np.linalg.LinAlgError:
        return False
    q = Hi @ np.array([w / 2, 0.85 * h, 1.0])
    if q[2] == 0:
        return False
    x, y = q[:2] / q[2]
    if not (-12 < x < L + 12 and -6 < y < W + 15):
        return False
    uv, ok = proyectar(H, np.array([[x, y], [x + 0.5, y], [x, y + 0.5]]))
    if not ok.all():
        return False
    J = np.column_stack([uv[1] - uv[0], uv[2] - uv[0]]) / 0.5
    det = np.linalg.det(J)
    ppm = np.sqrt(abs(det)) * 1920.0 / w  # pixeles por metro (en video de 1920)
    if not (det > 0 and 8 < ppm < 600):
        return False
    # la franja de abajo de la imagen (siempre piso) tiene que caer en una zona de tamano razonable y delante de la camara
    esq = np.array([[0, 0.85 * h, 1], [w, 0.85 * h, 1], [w, h, 1], [0, h, 1.0]]) @ Hi.T
    if (esq[:, 2] * q[2] <= 0).any():
        return False
    xy = esq[:, :2] / esq[:, 2:3]
    x_, y_ = xy[:, 0], xy[:, 1]
    area = 0.5 * abs(np.dot(x_, np.roll(y_, 1)) - np.dot(y_, np.roll(x_, 1)))
    return bool(0.5 < area < 400 and np.abs(xy).max() < 120)


def proyectar(H, P):
    """P (N,2) mundo -> (N,2) imagen, y mascara de puntos delante de la camara."""
    Q = np.column_stack([P, np.ones(len(P))]) @ H.T
    z = Q[:, 2]
    ok = z > 1e-6
    with np.errstate(divide="ignore", invalid="ignore"):
        uv = Q[:, :2] / z[:, None]
    return uv, ok


# ----------------------------------------------------------------- puntaje

class Escena:
    """Datos de un cuadro listos para puntuar candidatos."""

    def __init__(self, img, escala=0.25, tapar=None):
        self.h0, self.w0 = img.shape[:2]
        self.blanco, self.amarillo, self.cancha = mascaras(img, tapar)
        self.escala = escala
        bs = cv2.resize(self.blanco, None, fx=escala, fy=escala, interpolation=cv2.INTER_AREA)
        self.dt = cv2.distanceTransform((bs < 40).astype(np.uint8), cv2.DIST_L2, 3)
        self.cancha_s = cv2.resize(self.cancha, (bs.shape[1], bs.shape[0]), interpolation=cv2.INTER_NEAREST)
        self.n_lineas = int((bs >= 40).sum())


def puntaje_lote(escena, Hs, P, tau=3.0, sig=None):
    """Puntaje de muchas homografias (B,3,3) mundo->imagen. Mas alto = mejor.
    Cada punto del modelo pesa segun el largo en pixeles hasta el siguiente punto de su linea
    (si no, una camara muy lejana que junta todo en un punto "acierta" todo)."""
    s = escena.escala
    S = np.diag([s, s, 1.0])
    Hs = S[None] @ Hs
    Q = np.einsum("bij,nj->bni", Hs, np.column_stack([P, np.ones(len(P))]))
    z = Q[..., 2]
    hh, ww = escena.dt.shape
    with np.errstate(divide="ignore", invalid="ignore"):
        u = Q[..., 0] / z; v = Q[..., 1] / z
    vis = (z > 1e-6) & (u >= 0) & (u < ww - 1) & (v >= 0) & (v < hh - 1)
    ui = np.clip(np.nan_to_num(u), 0, ww - 1).astype(np.int32)
    vi = np.clip(np.nan_to_num(v), 0, hh - 1).astype(np.int32)
    d = escena.dt[vi, ui]
    en_cancha = escena.cancha_s[vi, ui] > 0
    vis = vis & en_cancha
    if sig is None:
        sig = np.ones(len(P), bool); sig[-1] = False
    du = np.zeros_like(u); dv = np.zeros_like(v)
    du[:, :-1] = u[:, 1:] - u[:, :-1]; dv[:, :-1] = v[:, 1:] - v[:, :-1]
    peso = np.clip(np.nan_to_num(np.hypot(du, dv)), 0, 3.0) * sig[None]
    acierto = np.exp(-(d / tau) ** 2 / 2) * vis * peso
    a = acierto.sum(1)
    nvis = (vis * peso).sum(1)
    return a - 0.25 * (nvis - a), a, nvis


def busqueda_inicial(escena, modelo=None, pasos=None):
    """Prueba una grilla de camaras puestas en el lateral cercano. Devuelve (H_mi, puntaje, params)."""
    modelo = modelo or cargar()
    L, W = modelo["params"]["largo"], modelo["params"]["ancho"]
    P, nom = muestras(modelo, paso=0.5, color="blanco")
    sig = np.array([nom[i] == nom[i + 1] for i in range(len(nom) - 1)] + [False])
    w, h = escena.w0, escena.h0
    grid = []
    for cy in (W + 1.0, W + 3.0, W + 5.0):
        for cz in (1.7, 2.6):
            for cx in np.arange(0, L + 0.1, 2.0):
                for pan in np.arange(-80, 81, 5):
                    for tilt in np.arange(4, 34, 3):
                        for f in (1000, 1400, 2000, 2800):
                            grid.append((cx, cy, cz, pan, tilt, 0.0, f))
    grid = np.array(grid)
    mejores = []
    for i in range(0, len(grid), 1000):  # de a poco: la RAM es compartida
        G = grid[i:i + 1000]
        Hs = np.stack([camara_a_H(*g, w=w, h=h) for g in G])
        sc, _, _ = puntaje_lote(escena, Hs, P, sig=sig)
        top = np.argsort(-sc)[:20]
        mejores += [(sc[j], G[j]) for j in top]
    mejores.sort(key=lambda t: -t[0])
    # re-ordenar con el puntaje completo (incluye cuantos pixeles de linea explica el modelo)
    cand = [(puntaje_total(escena, camara_a_H(*g, w=w, h=h), P, sig), g) for _, g in mejores[:150]]
    cand.sort(key=lambda t: -t[0])
    # refinar los 6 mejores con Nelder-Mead sobre los 7 parametros de camara
    from scipy.optimize import minimize
    res = []
    for sc0, g in cand[:6]:
        fun = lambda q: (1e6 if _fuera(q, W) else -puntaje_total(escena, camara_a_H(*q, w=w, h=h), P, sig, tau=2.0))
        r = minimize(fun, g, method="Nelder-Mead",
                     options=dict(maxiter=500, xatol=1e-3, fatol=1e-3, initial_simplex=_simplex(g)))
        # despues del ajuste de camara, ICP libre (8 grados) y volver a puntuar
        Hr, _ = refinar(camara_a_H(*r.x, w=w, h=h), escena.blanco, modelo)
        res.append((puntaje_total(escena, Hr, P, sig), Hr, r.x))
    res.sort(key=lambda t: -t[0])
    sc, Hr, q = res[0]
    return Hr, sc, q


def cobertura(escena, H, P, sig, grosor=3):
    """Cuantos pixeles de linea detectados quedan cerca del modelo proyectado (escala reducida)."""
    s = escena.escala
    uv, ok = proyectar(np.diag([s, s, 1.0]) @ H, P)
    hh, ww = escena.dt.shape
    lienzo = np.zeros((hh, ww), np.uint8)
    seg = ok[:-1] & ok[1:] & sig[:-1]
    a = uv[:-1][seg]; b = uv[1:][seg]
    dentro = (np.abs(a) < 4 * ww).all(1) & (np.abs(b) < 4 * ww).all(1)
    lin = np.stack([a[dentro], b[dentro]], 1).round().astype(np.int32)
    if len(lin):
        cv2.polylines(lienzo, list(lin), False, 255, grosor)
    return int(((escena.dt == 0) & (lienzo > 0) & (escena.cancha_s > 0)).sum())


def puntaje_total(escena, H, P, sig, tau=3.0):
    """Puntaje para elegir entre candidatos: largo de modelo que cae sobre lineas, menos largo de modelo
    que cae en cemento sin linea, mas pixeles de linea explicados."""
    _, a, nvis = puntaje_lote(escena, H[None], P, tau=tau, sig=sig)
    return float(a[0] - 0.7 * (nvis[0] - a[0]) + cobertura(escena, H, P, sig))

def _fuera(q, W):
    """Limites razonables para una camara en mano al costado de la cancha."""
    cx, cy, cz, pan, tilt, roll, f = q
    return not (-6 < cx < 34 and W - 1 < cy < W + 8 and 1.0 < cz < 4.0 and -95 < pan < 95
                and 1 < tilt < 45 and -8 < roll < 8 and 600 < f < 5000)


def _simplex(g):
    d = np.array([1.5, 1.0, 0.4, 4.0, 3.0, 2.0, 250.0])
    S = [g]
    for i in range(len(g)):
        x = g.copy(); x[i] += d[i]; S.append(x)
    return np.array(S)


# ----------------------------------------------------------------- refinamiento (ICP)

def _tabla_cercano(m):
    """Distancia al pixel de linea mas cercano y cual es (coordenadas)."""
    ys, xs = np.nonzero(m)
    dt, lab = cv2.distanceTransformWithLabels((m == 0).astype(np.uint8), cv2.DIST_L2, 5,
                                              labelType=cv2.DIST_LABEL_PIXEL)
    tabla = np.zeros((lab.max() + 1, 2), np.float32)
    tabla[lab[ys, xs]] = np.column_stack([xs, ys])
    return dt, lab, tabla, len(xs)


_CACHE_MUESTRAS = {}


def _muestras_color(modelo, color):
    k = (id(modelo), color)
    if k not in _CACHE_MUESTRAS:
        P, nom = muestras(modelo, paso=0.2, color=color)
        _CACHE_MUESTRAS[k] = (P, np.array(nom))
    return _CACHE_MUESTRAS[k]


def _direccion(modelo, nombre):
    """x = recta a lo largo, y = recta a lo ancho, c = curva."""
    P = np.array(modelo["lineas"][str(nombre)]["pts"])
    if len(P) > 5 or np.allclose(P[0], P[-1]):  # curva o rectangulo cerrado (voleibol)
        return "c"
    d = np.abs(P[-1] - P[0])
    return "x" if d[0] > d[1] else "y"


def refinar(H_mi, blanco, modelo=None, iters=6, tau0=25.0, tau1=5.0, amarillo=None):
    """Ajuste fino de la homografia (tipo ICP): cada punto del modelo se empareja con el pixel de linea
    mas cercano (blanco con blanco, amarillo con amarillo) y se recalcula H.
    tau en pixeles para video de 1920 de ancho (se escala solo).
    Devuelve (H_mi, info): inliers, visibles, frac (inliers/visibles), rmse, lineas (cuantas lineas distintas
    del modelo calzaron), ok (False si el calce es degenerado, ej. una sola linea)."""
    modelo = modelo or cargar()
    h, w = blanco.shape
    esc = w / 1920.0
    capas = []
    for color, m in (("blanco", blanco), ("amarillo", amarillo)):
        if m is None:
            continue
        P, nom = _muestras_color(modelo, color)
        dt, lab, tabla, n = _tabla_cercano(m)
        if n >= 50:
            capas.append((P, nom, dt, lab, tabla))
    info = dict(inliers=0, visibles=0, rmse=99.0, frac=0.0, lineas=0, ok=False)
    if not capas:
        return H_mi, info
    H = H_mi.copy()
    for it in range(iters):
        tau = (tau0 + (tau1 - tau0) * it / max(iters - 1, 1)) * esc
        org, dst, ds, noms, nvis = [], [], [], [], 0
        for P, nom, dt, lab, tabla in capas:
            uv, ok = proyectar(H, P)
            ok &= (uv[:, 0] >= 0) & (uv[:, 0] < w - 1) & (uv[:, 1] >= 0) & (uv[:, 1] < h - 1)
            if ok.sum() == 0:
                continue
            ui = uv[ok, 0].astype(int); vi = uv[ok, 1].astype(int)
            d = dt[vi, ui]
            sel = d < tau
            nvis += int(ok.sum())
            org.append(P[ok][sel]); dst.append(tabla[lab[vi[sel], ui[sel]]]); ds.append(d[sel]); noms.append(nom[ok][sel])
        if not org or sum(len(o) for o in org) < 30:
            break
        org = np.vstack(org); dst = np.vstack(dst); ds = np.concatenate(ds); noms = np.concatenate(noms)
        Hn, msk = cv2.findHomography(org.astype(np.float32), dst, cv2.RANSAC, max(tau, 2.0))
        if Hn is None:
            break
        H = orientar(Hn, org)
        u, cnt = np.unique(noms, return_counts=True)
        ev = np.linalg.eigvalsh(np.cov(org.T)) if len(org) > 2 else np.zeros(2)
        buenas = u[cnt >= 15]
        nl = len(buenas)
        dirs = {_direccion(modelo, n) for n in buenas}
        # no aceptar calces "degenerados": rectas todas paralelas, todo amontonado, o una H imposible
        bien = nl >= 2 and ("c" in dirs or {"x", "y"} <= dirs) and np.sqrt(max(ev[0], 0)) > 1.0 and sano(H, w, h)
        info = dict(inliers=len(org), visibles=nvis, rmse=float(np.sqrt(np.mean(ds ** 2)) / esc),
                    frac=len(org) / max(nvis, 1), lineas=nl, ok=bool(bien))
    return H, info

def calce(H, dt, modelo, color="blanco", tau=3.0):
    """Que tan bien calza H con una mascara de lineas (dt = distanceTransform de "no linea").
    Devuelve (fraccion de puntos visibles del modelo a < tau px de una linea, n visibles)."""
    P, _ = _muestras_color(modelo, color)
    h, w = dt.shape
    uv, ok = proyectar(H, P)
    ok &= (uv[:, 0] >= 0) & (uv[:, 0] < w - 1) & (uv[:, 1] >= 0) & (uv[:, 1] < h - 1)
    if ok.sum() < 20:
        return 0.0, int(ok.sum())
    d = dt[uv[ok, 1].astype(int), uv[ok, 0].astype(int)]
    return float((d < tau).mean()), int(ok.sum())


# ----------------------------------------------------------------- movimiento entre cuadros

def movimiento(gris_prev, gris, mascara_piso):
    """Homografia del piso entre dos cuadros (prev -> actual) con flujo optico sobre puntos del cemento.
    Devuelve (G, n_inliers) o (None, 0)."""
    p0 = cv2.goodFeaturesToTrack(gris_prev, maxCorners=600, qualityLevel=0.01, minDistance=12,
                                 mask=mascara_piso, blockSize=7)
    if p0 is None or len(p0) < 20:
        return None, 0
    p1, st, _ = cv2.calcOpticalFlowPyrLK(gris_prev, gris, p0, None, winSize=(21, 21), maxLevel=4)
    st = st.reshape(-1).astype(bool)
    if st.sum() < 20:
        return None, 0
    G, m = cv2.findHomography(p0[st], p1[st], cv2.RANSAC, 2.0)
    if G is None:
        return None, 0
    return G, int(m.sum())

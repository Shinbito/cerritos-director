"""Modelo de puntos clave de la cancha (36 puntos de modelo_cancha.json) y homografia por cuadro.

Entrena y, en la MISMA corrida (un solo proceso de GPU: con ROCm en Windows cada proceso queda retenido
al terminar), calcula la homografia de los videos pedidos.

Uso:
  python pipeline/cancha/puntos/entrenar.py --datos etiquetado/cancha_01 --inferir whisky_vs_union_la_villa_600s-720s,img_1679
  python pipeline/cancha/puntos/entrenar.py --pesos pipeline/cancha/puntos/pesos/mejor.pth --inferir NOMBRE   (sin entrenar)
  python pipeline/cancha/puntos/entrenar.py --datos pipeline/cancha/puntos/sintetico --prueba   (CPU, 2 epocas: revisa que todo ande)

Datos: COCO keypoints (una categoria, 36 puntos en el orden de modelo_cancha.json). Busca <datos>/<split>/*.json
para split = train, valid (y test); las rutas de las imagenes son relativas a la carpeta del json.
--datos acepta varias carpetas separadas por coma (ej. etiquetado/cancha_01,etiquetado/cancha_02_noche).
Salida: pesos/mejor.pth (solo state_dict + datos, se carga con weights_only) y cache/NOMBRE/cancha_puntos.parquet:
frame, h0..h8 (imagen -> cancha en metros), calidad, n_puntos, error_m.
"""
import argparse, glob, json, os, random, sys, time
import cv2
import numpy as np

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(os.path.dirname(AQUI)))
from comun import CACHE, RAIZ, info_video, leer_cuadros, leer_meta, salir

ANCHO, ALTO = 640, 384     # entrada de la red (los videos son 16:9, se achata un poco: igual en entrenamiento e inferencia)
PASO = 4                   # los mapas de calor salen a 1/4 de la entrada
SIGMA = 2.0                # ancho del punto en el mapa de calor (pixeles del mapa)
CONF_MIN = 0.3             # un punto con menos que esto no se usa para la homografia
RUTA_MODELO = os.path.join(os.path.dirname(AQUI), "modelo_cancha.json")
# Medidas corregidas contra lo pintado (frente C2): el triple, la llave y el semicirculo no son FIBA exactos
_AJUSTADO = os.path.join(os.path.dirname(AQUI), "anotar_auto", "modelo_ajustado.json")
if os.path.exists(_AJUSTADO):
    RUTA_MODELO = _AJUSTADO


def puntos_modelo():
    with open(RUTA_MODELO, encoding="utf-8") as f:
        m = json.load(f)
    pk = m["puntos_clave"]
    xy = np.array([[p["x"], p["y"]] for p in pk], np.float32)
    # Lo pintado no es simetrico: el lado derecho (llave, area) tiene sus propias medidas (frente C2)
    ruta_der = RUTA_MODELO.replace("modelo_ajustado.json", "modelo_ajustado_der.json")
    if ruta_der != RUTA_MODELO and os.path.exists(ruta_der):
        with open(ruta_der, encoding="utf-8") as f:
            der = json.load(f)["puntos_clave"]
        for i, (p, q) in enumerate(zip(pk, der)):
            if "_der" in p["nombre"]:
                xy[i] = (q["x"], q["y"])
    return [p["nombre"] for p in pk], xy, m["params"]["largo"]


def mapa_espejo(xy, largo):
    """Al dar vuelta la imagen (izquierda-derecha) la cancha queda espejada: el punto x pasa a largo - x."""
    espejo = []
    for x, y in xy:
        d = np.hypot(xy[:, 0] - (largo - x), xy[:, 1] - y)
        espejo.append(int(np.argmin(d)))
    return espejo


# ---------------------------------------------------------------- datos
def leer_coco(carpeta):
    rutas = sorted(glob.glob(os.path.join(carpeta, "*.json")))
    if not rutas:
        return []
    with open(rutas[0], encoding="utf-8") as f:
        c = json.load(f)
    imgs = {im["id"]: im for im in c["images"]}
    filas = []
    for an in c["annotations"]:
        im = imgs[an["image_id"]]
        k = np.array(an["keypoints"], np.float32).reshape(-1, 3)
        filas.append((os.path.join(carpeta, im["file_name"]), k, im.get("lado")))
    return filas


def leer_datos(datos, split):
    """--datos puede traer varias carpetas separadas por coma (ej. dia y noche): se suman."""
    filas = []
    for carpeta in datos.split(","):
        filas += leer_coco(os.path.join(carpeta.strip(), split))
    return filas


def preparar(ruta, kps, aumentar, espejo):
    """Imagen (ALTO, ANCHO, 3) float normalizada y puntos (N, 3) en pixeles de la entrada."""
    img = cv2.imread(ruta)
    h, w = img.shape[:2]
    k = kps.copy()
    if aumentar:
        # recorte al azar (70-100% del lado) y vuelta izquierda-derecha
        s = random.uniform(0.7, 1.0)
        cw, ch = int(w * s), int(h * s)
        x0, y0 = random.randint(0, w - cw), random.randint(0, h - ch)
        img = img[y0:y0 + ch, x0:x0 + cw]
        k[:, 0] -= x0
        k[:, 1] -= y0
        fuera = (k[:, 0] < 0) | (k[:, 1] < 0) | (k[:, 0] >= cw) | (k[:, 1] >= ch)
        k[fuera, 2] = 0
        h, w = ch, cw
        if espejo is not None and random.random() < 0.5:
            img = img[:, ::-1]
            k[:, 0] = w - 1 - k[:, 0]
            k = k[espejo]
        # color: brillo, contraste, tono
        hsv = cv2.cvtColor(np.ascontiguousarray(img), cv2.COLOR_BGR2HSV).astype(np.float32)
        hsv[..., 0] = (hsv[..., 0] + random.uniform(-6, 6)) % 180
        hsv[..., 1] *= random.uniform(0.7, 1.3)
        hsv[..., 2] = hsv[..., 2] * random.uniform(0.7, 1.3) + random.uniform(-20, 20)
        img = cv2.cvtColor(np.clip(hsv, 0, 255).astype(np.uint8), cv2.COLOR_HSV2BGR)
    img = cv2.resize(np.ascontiguousarray(img), (ANCHO, ALTO), interpolation=cv2.INTER_AREA)
    k[:, 0] *= ANCHO / w
    k[:, 1] *= ALTO / h
    return normalizar(img), k


def normalizar(img_bgr):
    x = img_bgr[:, :, ::-1].astype(np.float32) / 255.0
    return (x - np.array([0.485, 0.456, 0.406], np.float32)) / np.array([0.229, 0.224, 0.225], np.float32)


def mapas(k, n):
    hm, wm = ALTO // PASO, ANCHO // PASO
    yy, xx = np.mgrid[0:hm, 0:wm].astype(np.float32)
    out = np.zeros((n, hm, wm), np.float32)
    for i, (x, y, v) in enumerate(k):
        if v > 0:
            out[i] = np.exp(-((xx - x / PASO) ** 2 + (yy - y / PASO) ** 2) / (2 * SIGMA ** 2))
    return out


# ---------------------------------------------------------------- red
def crear_red(n, backbone="resnet34", preentrenada=True):
    import timm
    import torch.nn as nn
    import torch.nn.functional as F

    class Red(nn.Module):
        """Columna de timm + piramide simple hasta 1/4, un mapa de calor por punto."""
        def __init__(s):
            super().__init__()
            s.base = timm.create_model(backbone, features_only=True, pretrained=preentrenada, out_indices=(1, 2, 3, 4))
            s.lat = nn.ModuleList(nn.Conv2d(c, 128, 1) for c in s.base.feature_info.channels())
            s.cabeza = nn.Sequential(nn.Conv2d(128, 128, 3, padding=1), nn.BatchNorm2d(128), nn.ReLU(inplace=True),
                                     nn.Conv2d(128, n, 1))

        def forward(s, x):
            fs = s.base(x)
            y = s.lat[-1](fs[-1])
            for f, l in zip(reversed(fs[:-1]), reversed(list(s.lat)[:-1])):
                y = F.interpolate(y, size=f.shape[-2:], mode="bilinear", align_corners=False) + l(f)
            return s.cabeza(y)

    red = Red()
    sin_miopen_en_bn(red, nn)
    return red


def sin_miopen_en_bn(modulo, nn):
    """ROCm en Windows: MIOpen no logra compilar su kernel de BatchNorm (falta <type_traits> en hiprtc) y el
    entrenamiento se cae en el primer paso. Cada BatchNorm corre con la version propia de PyTorch; las
    convoluciones siguen usando MIOpen."""
    import torch

    class BN(nn.Module):
        def __init__(s, bn):
            super().__init__()
            s.bn = bn

        def forward(s, x):
            with torch.backends.cudnn.flags(enabled=False):
                return s.bn(x)

    for nombre, hijo in list(modulo.named_children()):
        if isinstance(hijo, nn.modules.batchnorm._BatchNorm):
            setattr(modulo, nombre, BN(hijo))
        else:
            sin_miopen_en_bn(hijo, nn)


def picos(hm):
    """(n, h, w) -> (n, 3) x, y en pixeles de la entrada y confianza. Subpixel con el promedio 3x3."""
    n, h, w = hm.shape
    out = np.zeros((n, 3), np.float32)
    for i in range(n):
        j = int(np.argmax(hm[i]))
        y, x = divmod(j, w)
        y0, y1, x0, x1 = max(0, y - 1), min(h, y + 2), max(0, x - 1), min(w, x + 2)
        v = np.clip(hm[i, y0:y1, x0:x1], 0, None)
        if v.sum() > 0:
            gy, gx = np.mgrid[y0:y1, x0:x1]
            x, y = (gx * v).sum() / v.sum(), (gy * v).sum() / v.sum()
        out[i] = ((x + 0.5) * PASO, (y + 0.5) * PASO, hm[i].max())
    return out


def homografia(p, xy_cancha, escala_x, escala_y):
    """Puntos predichos (entrada de la red) -> H imagen original -> cancha (metros), calidad y error."""
    ok = p[:, 2] >= CONF_MIN
    if ok.sum() < 4:
        return None, 0.0, int(ok.sum()), np.nan
    img = np.stack([p[ok, 0] * escala_x, p[ok, 1] * escala_y], 1).astype(np.float32)
    H, mask = cv2.findHomography(img, xy_cancha[ok], cv2.RANSAC, 0.5)
    if H is None:
        return None, 0.0, int(ok.sum()), np.nan
    inl = mask.ravel().astype(bool)
    proy = cv2.perspectiveTransform(img[None], H)[0]
    err = float(np.mean(np.hypot(*(proy[inl] - xy_cancha[ok][inl]).T)))
    calidad = float(inl.mean() * min(1.0, inl.sum() / 8) * np.exp(-err / 0.5))
    return H, calidad, int(inl.sum()), err


# ---------------------------------------------------------------- entrenamiento
def entrenar(a, nombres, xy, largo, torch, dev):
    # Sin volteo por defecto: el fondo (arboles, edificios) distingue un arco del otro y lo pintado no es simetrico
    espejo = mapa_espejo(xy, largo) if a.voltear else None
    tren = leer_datos(a.datos, "train")
    # el que graba casi siempre filma el arco izquierdo: las vistas del derecho se repiten para equilibrar
    tren = tren + [f for f in tren if f[2] == "der"] * (a.repetir_der - 1)
    valid = leer_datos(a.datos, "valid")
    if a.sintetico:
        # canchas dibujadas (sintetico.py): solo para entrenar; se valida con imagenes reales
        sint = leer_coco(os.path.join(a.sintetico, "train"))
        print(f"+ {len(sint)} imagenes sinteticas (las reales se repiten x{a.repetir_reales})", flush=True)
        tren = tren * a.repetir_reales + sint
    if a.prueba:
        tren, valid = tren[:20], valid[:8]
    print(f"Entrenamiento: {len(tren)} imagenes, validacion: {len(valid)}", flush=True)
    n = len(nombres)
    red = crear_red(n, a.backbone, preentrenada=not a.desde).to(dev)
    if a.desde:
        # seguir un entrenamiento anterior (ej. cortado por un reinicio)
        red.load_state_dict(torch.load(a.desde, map_location="cpu", weights_only=True)["red"])
        print("Partiendo de", a.desde, flush=True)
    opt = torch.optim.AdamW(red.parameters(), lr=a.lr, weight_decay=1e-4)
    pasos = a.epocas * max(1, len(tren) // a.lote)
    calentar = max(1, pasos // 20)
    # subida lineal al principio y despues bajada en coseno
    sched = torch.optim.lr_scheduler.LambdaLR(opt, lambda s: min(1.0, (s + 1) / calentar) *
                                              0.5 * (1 + np.cos(np.pi * min(1.0, s / pasos))))
    os.makedirs(os.path.join(AQUI, "pesos"), exist_ok=True)
    mejor = np.inf
    for ep in range(a.epocas):
        red.train()
        random.shuffle(tren)
        t0, perdidas = time.time(), []
        for i in range(0, len(tren) - a.lote + 1, a.lote):
            xs, ys = [], []
            for ruta, k, _ in tren[i:i + a.lote]:
                img, kk = preparar(ruta, k, True, espejo)
                xs.append(img.transpose(2, 0, 1))
                ys.append(mapas(kk, n))
            x = torch.from_numpy(np.stack(xs)).to(dev)
            y = torch.from_numpy(np.stack(ys)).to(dev)
            def paso():
                pred = red(x)
                # MSE con mas peso cerca de los puntos (si no, aprende a decir "nada en ningun lado")
                perdida = (((pred - y) ** 2) * (1 + 20 * y)).mean()
                opt.zero_grad()
                perdida.backward()
                return perdida

            try:
                perdida = paso()
            except RuntimeError as e:
                # Otro kernel de MIOpen que no compila: seguir sin MIOpen (mas lento) en vez de perder
                # el proceso (con ROCm en Windows cada proceso de GPU queda retenido al cerrarse)
                if "miopen" not in str(e).lower() or not torch.backends.cudnn.enabled:
                    raise
                print("MIOpen fallo; sigo sin MIOpen:", str(e)[:120], flush=True)
                torch.backends.cudnn.enabled = False
                perdida = paso()
            opt.step()
            sched.step()
            perdidas.append(float(perdida.detach()))
        err, encontrados = validar(red, valid, n, torch, dev)
        print(f"epoca {ep + 1}/{a.epocas}: perdida {np.mean(perdidas):.5f}, valid error {err:.1f} px (1080p), "
              f"puntos encontrados {100 * encontrados:.0f}% ({time.time() - t0:.0f} s)", flush=True)
        if err < mejor:
            mejor = err
            torch.save({"red": red.state_dict(), "nombres": nombres, "backbone": a.backbone,
                        "ancho": ANCHO, "alto": ALTO}, os.path.join(AQUI, "pesos", "mejor.pth"))
    print(f"Mejor error de validacion: {mejor:.1f} px", flush=True)
    prueba = leer_datos(a.datos, "test")
    if prueba:
        ck = torch.load(os.path.join(AQUI, "pesos", "mejor.pth"), map_location="cpu", weights_only=True)
        red.load_state_dict(ck["red"])
        err, enc = validar(red, prueba, n, torch, dev)
        print(f"TEST ({len(prueba)} imagenes nunca vistas): error {err:.1f} px, puntos encontrados {100 * enc:.0f}%", flush=True)
    return red


def validar(red, filas, n, torch, dev):
    if not filas:
        return np.inf, 0.0
    red.eval()
    errores, total, encontrados = [], 0, 0
    with torch.no_grad():
        for ruta, k, _ in filas:
            img, kk = preparar(ruta, k, False, None)
            hm = red(torch.from_numpy(img.transpose(2, 0, 1)[None]).to(dev))[0].float().cpu().numpy()
            p = picos(hm)
            vis = kk[:, 2] > 0
            total += vis.sum()
            ok = vis & (p[:, 2] >= CONF_MIN)
            encontrados += ok.sum()
            # error en pixeles de un video 1920x1080
            d = np.hypot((p[ok, 0] - kk[ok, 0]) * 1920 / ANCHO, (p[ok, 1] - kk[ok, 1]) * 1080 / ALTO)
            errores.extend(d.tolist())
    return (float(np.mean(errores)) if errores else np.inf), encontrados / max(1, total)


# ---------------------------------------------------------------- inferencia sobre videos
def inferir(red, nombre, xy, torch, dev, max_cuadros=None):
    import pandas as pd
    meta = leer_meta(nombre)
    if max_cuadros:
        meta["cuadro_fin"] = min(meta["cuadro_fin"], meta["cuadro_inicio"] + max_cuadros)
    info = (meta["fps"], meta["ancho"], meta["alto"], meta["cuadro_fin"])
    ex, ey = meta["ancho"] / ANCHO, meta["alto"] / ALTO
    red.eval()
    filas, t0 = [], time.time()
    with torch.no_grad():
        for f, cuadro in leer_cuadros(meta["video"], meta["cuadro_inicio"], meta["cuadro_fin"], info):
            x = normalizar(cv2.resize(cuadro, (ANCHO, ALTO), interpolation=cv2.INTER_AREA))
            hm = red(torch.from_numpy(x.transpose(2, 0, 1)[None]).to(dev))[0].float().cpu().numpy()
            H, cal, n_ok, err = homografia(picos(hm), xy, ex, ey)
            h = H.ravel() if H is not None else np.full(9, np.nan)
            filas.append([f, *h, cal, n_ok, err])
    df = pd.DataFrame(filas, columns=["frame"] + [f"h{i}" for i in range(9)] + ["calidad", "n_puntos", "error_m"])
    destino = os.path.join(CACHE, nombre, "cancha_puntos.parquet")
    if max_cuadros:
        destino = destino.replace(".parquet", "_prueba.parquet")
    df.to_parquet(destino, index=False)
    print(f"{nombre}: {len(df)} cuadros, con homografia {100 * df['h0'].notna().mean():.0f}%, "
          f"calidad media {df['calidad'].mean():.2f} ({time.time() - t0:.0f} s) -> {destino}", flush=True)


def main():
    global ANCHO, ALTO
    p = argparse.ArgumentParser()
    p.add_argument("--datos", default=None)
    p.add_argument("--pesos", default=None, help="saltarse el entrenamiento y usar estos pesos")
    p.add_argument("--desde", default=None, help="pesos para seguir entrenando")
    p.add_argument("--voltear", action="store_true", help="volteo izquierda-derecha al aumentar (apagado: rompe izq/der)")
    p.add_argument("--repetir-der", type=int, default=3, help="veces que entra cada vista del arco derecho por epoca")
    p.add_argument("--sintetico", default=None, help="carpeta de sintetico.py para sumar al entrenamiento")
    p.add_argument("--repetir-reales", type=int, default=3, help="con sinteticas: cuantas veces entra cada imagen real por epoca")
    p.add_argument("--inferir", default="", help="nombres de cache/ separados por coma")
    p.add_argument("--epocas", type=int, default=60)
    p.add_argument("--lote", type=int, default=8)
    p.add_argument("--lr", type=float, default=1e-3)
    p.add_argument("--backbone", default="resnet34")
    p.add_argument("--prueba", action="store_true", help="CPU, 2 epocas, pocas imagenes")
    p.add_argument("--max-cuadros", type=int, default=None, help="inferir solo estos cuadros (prueba)")
    p.add_argument("--entrada", default=f"{ANCHO}x{ALTO}", help="tamano de entrada de la red, ej. 960x544 (multiplos de 32)")
    a = p.parse_args()
    ANCHO, ALTO = (int(v) for v in a.entrada.lower().split("x"))
    assert ANCHO % 32 == 0 and ALTO % 32 == 0, "la entrada tiene que ser multiplo de 32"
    if a.prueba:
        a.epocas = 2

    # Info de los videos ANTES de tocar la GPU (ver comun.leer_cuadros)
    videos = [v for v in a.inferir.split(",") if v]
    for v in videos:
        leer_meta(v)
    import torch
    dev = "cpu" if a.prueba or not torch.cuda.is_available() else "cuda"
    print("Dispositivo:", dev, flush=True)
    nombres, xy, largo = puntos_modelo()

    if a.pesos:
        ck = torch.load(a.pesos, map_location="cpu", weights_only=True)
        ANCHO, ALTO = ck.get("ancho", ANCHO), ck.get("alto", ALTO)  # la red se usa con el tamano con que se entreno
        red = crear_red(len(ck["nombres"]), ck["backbone"], preentrenada=False)
        red.load_state_dict(ck["red"])
        red = red.to(dev)
        if a.datos:
            for split in ("valid", "test"):
                filas = leer_datos(a.datos, split)
                if filas:
                    err, enc = validar(red, filas, len(ck["nombres"]), torch, dev)
                    print(f"{split.upper()} ({len(filas)} imagenes): error {err:.1f} px, puntos encontrados {100 * enc:.0f}%", flush=True)
    else:
        red = entrenar(a, nombres, xy, largo, torch, dev)
        ck = torch.load(os.path.join(AQUI, "pesos", "mejor.pth"), map_location="cpu", weights_only=True)
        red.load_state_dict(ck["red"])
    for v in videos:
        inferir(red, v, xy, torch, dev, a.max_cuadros)
    salir()


if __name__ == "__main__":
    main()

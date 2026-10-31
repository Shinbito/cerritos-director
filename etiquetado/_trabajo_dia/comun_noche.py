"""Cosas compartidas por los scripts del lote de noche (lote_02_noche).

Copia para el lote de DIA: se escribe en etiquetado/_trabajo_dia/ y etiquetado/lote_03_dia/.
"""
import glob, os, shutil, subprocess, sys
import numpy as np

AQUI = os.path.dirname(os.path.abspath(__file__))
ETIQ = os.path.dirname(AQUI)
RAIZ = os.path.dirname(ETIQ)
SALIDA = os.path.join(ETIQ, "lote_03_dia")  # copia del flujo de noche, para DIA
sys.path.insert(0, os.path.join(RAIZ, "pipeline"))

from comun import info_video, nombre_corto, FFMPEG_WINGET  # noqa: E402

# Clases del modelo (indice del modelo) y su id en el COCO de Roboflow (= indice + 1)
NOMBRES_MODELO = ["arbitro", "arquero_a", "arquero_b", "balon", "banca", "espectador",
                  "futbol-5x5-stats", "jugador_a", "jugador_b"]
ID_COCO = {n: i + 1 for i, n in enumerate(NOMBRES_MODELO)}
PERSONAS = ["arbitro", "arquero_a", "arquero_b", "banca", "espectador", "jugador_a", "jugador_b"]

PESO_LAB = np.array([0.5, 1.0, 1.0])  # de noche la luz (L) cambia mucho: pesa menos que el color


def dist(c, ref):
    """Distancia de color Lab (OpenCV, 0-255) dando menos peso a la luminosidad."""
    return np.linalg.norm((np.asarray(c, float) - np.asarray(ref, float)) * PESO_LAB, axis=-1)


def mascara_cancha(lab, ref_ab):
    """Pixeles del piso de la cancha en este cuadro (True/False).
    La cancha es de concreto rosado: se reconoce por el tono (a, b de Lab), casi sin mirar la luz,
    partiendo del tono del partido (ref_ab) y ajustandolo a este cuadro. (Antes se usaba la franja de
    abajo del cuadro, pero muchas veces ahi hay reja, pasto o el arbitro y todo salia mal.)"""
    a = lab[..., 1].astype(np.int16)
    b = lab[..., 2].astype(np.int16)
    L = lab[..., 0]
    # El piso va de beige a rosado: se acepta un rango largo hacia el rojo (a) y corto en amarillo (b).
    # Los arboles/pasto tienen a mas bajo, el concreto gris y las camisetas blancas tienen b mas bajo.
    ra, rb = ref_ab
    m = (a >= ra - 5) & (a <= ra + 16) & (np.abs(b - rb) < 8) & (L > 35)
    if m.sum() > 5000:
        rb2 = np.median(b[m])  # el tono amarillo cambia un poco de cuadro a cuadro
        m = (a >= ra - 5) & (a <= ra + 16) & (np.abs(b - rb2) < 8) & (L > 35)
    # piso muy iluminado (bajo los focos, frente a los arcos) se ve casi blanco
    m |= (L > 185) & (a >= ra - 6) & (np.abs(b - rb) < 14)
    return m


def pixeles_torso(lab, caja, cancha):
    """Pixeles Lab de la camiseta (parte de arriba del cuerpo, centro), sin los del piso de la cancha.
    cancha: mascara de mascara_cancha()."""
    alto, ancho = lab.shape[:2]
    x1, y1, x2, y2 = [int(v) for v in caja]
    h, w = y2 - y1, x2 - x1
    if y2 >= alto - 12 and h < 1.8 * w:
        ya, yb = y1 + int(h * 0.40), y1 + int(h * 0.95)   # cortada por abajo: casi solo torso y cabeza
    elif y2 >= alto - 12:
        ya, yb = y1 + int(h * 0.15), y1 + int(h * 0.50)  # (cuerpo entero o cortada en las piernas)
    else:
        ya, yb = y1 + int(h * 0.17), y1 + int(h * 0.45)
    xa, xb = max(0, x1 + int(w * 0.25)), min(ancho, x2 - int(w * 0.25))
    ya, yb = max(0, ya), min(alto, yb)
    rec = lab[ya:yb, xa:xb].reshape(-1, 3).astype(float)
    return rec[~cancha[ya:yb, xa:xb].reshape(-1)]


def color_torso(lab, caja, cancha):
    rec = pixeles_torso(lab, caja, cancha)
    if len(rec) < 25:
        return None
    return np.median(rec, axis=0)


def frac_cancha_pies(lab, caja, cancha):
    """Fraccion de piso de cancha en una franja bajo los pies (1.0 si esta cortada por abajo)."""
    alto, ancho = lab.shape[:2]
    x1, y1, x2, y2 = [int(v) for v in caja]
    if y2 >= alto - 12:
        return 1.0  # cortada por abajo (primer plano): no se ve donde pisa
    h, w = y2 - y1, x2 - x1
    rec = cancha[max(0, y2 - int(0.04 * h)):min(alto, y2 + int(0.10 * h) + 3),
                 max(0, x1 - w // 3):min(ancho, x2 + w // 3)]
    if rec.size == 0:
        return 1.0
    return float(rec.mean())


def iou(a, b):
    """(IoU, interseccion / area de la mas chica, area chica / area grande)"""
    ix = max(0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    aa = (a[2] - a[0]) * (a[3] - a[1])
    ab = (b[2] - b[0]) * (b[3] - b[1])
    return inter / max(1, aa + ab - inter), inter / max(1, min(aa, ab)), min(aa, ab) / max(1, max(aa, ab))


def carpeta_videos():
    # La carpeta del usuario tiene un nombre raro (doble barra / caracteres invisibles): se busca
    for p in glob.glob("D:/User/Shinbo/*"):
        c = os.path.join(p, "escritorio nuevo", "cerritosleague")
        if os.path.isdir(c):
            return c
    raise SystemExit("No encontre la carpeta cerritosleague")


def leer_espaciados(ruta, cuadros=None, cada=None, ancho=None, info=None):
    """Como leer_cuadros() de comun.py (ffmpeg decodificando desde el inicio, exacto aunque el
    indice del mp4 este danado), pero ffmpeg entrega solo algunos cuadros: los multiplos de `cada`
    o los indices de la lista `cuadros`. Asi no pasan 6 MB por cuadro por la tuberia y es ~20 veces
    mas rapido. El indice es el numero de cuadro decodificado (igual que en leer_cuadros).
    Entrega (indice, cuadro BGR). `ancho`: reducir el cuadro a ese ancho (None = tamano original)."""
    exe = shutil.which("ffmpeg") or FFMPEG_WINGET
    fps, W, H, _ = info or info_video(ruta)
    if cuadros is not None:
        cuadros = sorted(set(int(c) for c in cuadros))
        expr = "+".join(f"eq(n\\,{c})" for c in cuadros)
        indices = iter(cuadros)
    else:
        expr = f"not(mod(n\\,{cada}))"
        indices = None
    filtro = f"select={expr}"
    w, h = W, H
    if ancho:
        w, h = ancho, int(round(H * ancho / W / 2)) * 2
        filtro += f",scale={w}:{h}"
    cmd = [exe, "-hide_banner", "-loglevel", "error", "-i", ruta, "-an"]
    if cuadros is not None:
        cmd += ["-frames:v", str(len(cuadros))]  # (la linea de comandos aguanta ~1500 cuadros)
    cmd += ["-vf", filtro]
    cmd += ["-fps_mode", "passthrough", "-f", "rawvideo", "-pix_fmt", "bgr24", "-"]
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, bufsize=w * h * 3 * 2)
    tam = w * h * 3
    k = 0
    try:
        while True:
            datos = proc.stdout.read(tam)
            if len(datos) < tam:
                break
            i = next(indices) if indices is not None else k * cada
            yield i, np.frombuffer(datos, np.uint8).reshape(h, w, 3)
            k += 1
    finally:
        proc.kill()


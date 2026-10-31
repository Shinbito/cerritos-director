"""Lector del marcador en pantalla de los partidos editados (verdad de goles y tiempo).

El marcador tiene siempre el mismo diseno (1080p):
  barra negra arriba a la izquierda:  LOGO  LOCAL [caja amarilla  a - b]  VISITA  LOGO
  cajita gris debajo:                 "1T 14:08"  (periodo + reloj, letra de ancho fijo)

No usamos OCR: comparamos cada digito con plantillas sacadas del mismo video
(carpeta plantillas/, ver crear_plantillas.py). Es mas robusto con este diseno fijo.

Uso:
  python marcador.py whisky_vs_union_la_villa          (un partido)
  python marcador.py todos                               (los 8 partidos editados)
  python marcador.py <ruta_video> --paso 1.0
Escribe verdad/<partido>_goles.json y verdad/<partido>_marcador.csv
"""
import argparse, json, os, shutil, subprocess, sys
import numpy as np
import cv2

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from rutas import AQUI, VERDAD, PARTIDOS, carpeta_liga, nombre_corto, ruta_partido

PLANTILLAS = os.path.join(AQUI, "plantillas")

# Zona que recortamos de cada cuadro (todo el marcador cabe aca)
ANCHO_ZONA, ALTO_ZONA = 760, 170

# Reloj: celdas fijas de la letra monoespaciada (x inicial de cada celda, 15 px de ancho)
RELOJ_Y = (119, 146)
CELDA_W = 16
CELDAS = {"periodo": 78, "m1": 123, "m2": 138, "s1": 168, "s2": 183}

# Marcador: filas donde estan los numeros dentro de la caja amarilla
CAJA_Y = (24, 111)
DIG_Y = (32, 104)
DIG_TAM = (30, 50)  # tamano normalizado (ancho, alto) para comparar digitos grandes


def buscar_ffmpeg():
    f = shutil.which("ffmpeg")
    if f:
        return f
    base = os.path.expanduser(r"~\AppData\Local\Microsoft\WinGet\Packages")
    for raiz, _, archivos in os.walk(base):
        if "ffmpeg.exe" in archivos:
            return os.path.join(raiz, "ffmpeg.exe")
    raise FileNotFoundError("no encontre ffmpeg")


def info_video(ruta):
    c = cv2.VideoCapture(ruta)
    fps = c.get(cv2.CAP_PROP_FPS) or 24.0
    n = int(c.get(cv2.CAP_PROP_FRAME_COUNT))
    c.release()
    return fps, n


def leer_zonas(ruta, paso_cuadros, inicio=0, fin=None):
    """Genera (indice_cuadro, zona_bgr) cada paso_cuadros cuadros, en UNA pasada de ffmpeg.
    Ojo: estos mp4 tienen el indice danado y saltar con -ss es lentisimo (decodifica desde
    el principio), por eso no partimos en tramos. Si ffmpeg se corta antes del final
    (pasa con poca RAM), se reintenta desde donde quedo."""
    fps, n = info_video(ruta)
    fin = fin if fin else n / fps
    t = inicio
    for intento in range(5):
        ultimo = None
        for f, z in _leer_tramo(ruta, paso_cuadros, t, fin if fin < n / fps - 0.5 else None, fps):
            ultimo = f
            yield f, z
        if ultimo is None or (ultimo + 2 * paso_cuadros) / fps >= fin:
            return
        print(f"  aviso: ffmpeg se corto en {ultimo / fps:.0f}s, reintento desde ahi", flush=True)
        t = (ultimo + paso_cuadros) / fps


def _leer_tramo(ruta, paso_cuadros, inicio, fin, fps):
    filtro = f"select='not(mod(n\\,{paso_cuadros}))',crop={ANCHO_ZONA}:{ALTO_ZONA}:0:0"
    cmd = [buscar_ffmpeg(), "-v", "error", "-threads", "4"]
    if inicio:
        cmd += ["-ss", str(inicio)]
    cmd += ["-i", ruta]
    if fin:
        cmd += ["-t", str(fin - inicio)]
    cmd += ["-vf", filtro, "-vsync", "0", "-f", "rawvideo", "-pix_fmt", "bgr24", "-"]
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE)
    tam = ANCHO_ZONA * ALTO_ZONA * 3
    k = 0
    base = int(round(inicio * fps))
    while True:
        buf = p.stdout.read(tam)
        if len(buf) < tam:
            break
        yield base + k * paso_cuadros, np.frombuffer(buf, np.uint8).reshape(ALTO_ZONA, ANCHO_ZONA, 3)
        k += 1
    p.wait()


# ---------------------------------------------------------------- recortes

def caja_amarilla(zona):
    """Devuelve (x0, x1) de la caja amarilla del resultado o None si no hay marcador."""
    hsv = cv2.cvtColor(zona[CAJA_Y[0]:CAJA_Y[1]], cv2.COLOR_BGR2HSV)
    am = (hsv[..., 0] > 15) & (hsv[..., 0] < 35) & (hsv[..., 1] > 120) & (hsv[..., 2] > 150)
    frac = am.mean(0)
    cols = np.where(frac > 0.35)[0]
    if len(cols) < 60:
        return None
    # tramo continuo mas largo
    cortes = np.where(np.diff(cols) > 3)[0]
    tramos = np.split(cols, cortes + 1)
    t = max(tramos, key=len)
    if not (80 <= len(t) <= 320):
        return None
    return int(t[0]), int(t[-1])


def reloj_visible(gris):
    """La cajita del reloj es gris oscura y pareja: lo usamos para saber si esta en pantalla."""
    fondo = gris[RELOJ_Y[0]:RELOJ_Y[1], 110:120]  # espacio entre 'T' y los minutos
    return fondo.mean() < 90 and fondo.std() < 25


def celdas_reloj(gris):
    out = {}
    for k, x in CELDAS.items():
        out[k] = gris[RELOJ_Y[0] - 2:RELOJ_Y[1] + 2, x - 3:x + CELDA_W + 3]
    return out


def digitos_marcador(gris, caja):
    """Separa los digitos oscuros dentro de la caja amarilla. Devuelve (izq, der) listas de recortes."""
    x0, x1 = caja
    sub = gris[DIG_Y[0]:DIG_Y[1], x0 + 3:x1 - 2]
    oscuro = (sub < 100).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(oscuro, 8)
    medio = sub.shape[1] / 2
    lados = ([], [])
    for i in range(1, n):
        x, y, w, h, a = st[i]
        if h < 35 or a < 80:  # el guion y la basura son chicos
            continue
        lado = 0 if x + w / 2 < medio else 1
        lados[lado].append((x, y, w, h, i))
    res = []
    for comps in lados:
        comps.sort()
        recs = []
        for x, y, w, h, i in comps:
            m = (lab[y:y + h, x:x + w] == i).astype(np.uint8) * 255
            recs.append(normalizar(m))
        res.append(recs)
    return res


def normalizar(m):
    """Lleva un digito binario a un tamano fijo, guardando la proporcion (se centra en el ancho)."""
    h, w = m.shape
    W, H = DIG_TAM
    nw = max(1, min(W, int(round(w * H / h))))
    r = cv2.resize(m, (nw, H), interpolation=cv2.INTER_AREA)
    lienzo = np.zeros((H, W), np.uint8)
    x = (W - nw) // 2
    lienzo[:, x:x + nw] = r
    return lienzo


# ---------------------------------------------------------------- plantillas

def cargar_plantillas():
    """plantillas/reloj_<d>.png y plantillas/marcador_<d>.png (uno o varios por digito)."""
    pl = {"reloj": {}, "marcador": {}}
    if not os.path.isdir(PLANTILLAS):
        return pl
    for f in os.listdir(PLANTILLAS):
        if not f.endswith(".png"):
            continue
        tipo, resto = f[:-4].split("_", 1)
        d = int(resto.split("_")[0])
        im = cv2.imread(os.path.join(PLANTILLAS, f), cv2.IMREAD_GRAYSCALE)
        pl[tipo].setdefault(d, []).append(im)
    return pl


def clasificar_reloj(celda, pl):
    """Busca la plantilla (15x27) dentro de la celda (con margen) -> (digito, parecido)."""
    mejor, dmejor = -1.0, None
    for d, ims in pl["reloj"].items():
        for t in ims:
            r = cv2.matchTemplate(celda, t, cv2.TM_CCOEFF_NORMED).max()
            if r > mejor:
                mejor, dmejor = float(r), d
    return dmejor, mejor


def clasificar_marcador(rec, pl):
    mejor, dmejor = -1.0, None
    a = rec.astype(np.float32)
    for d, ims in pl["marcador"].items():
        for t in ims:
            r = cv2.matchTemplate(a, t.astype(np.float32), cv2.TM_CCOEFF_NORMED).max()
            if r > mejor:
                mejor, dmejor = float(r), d
    return dmejor, mejor


def leer_zona(zona, pl):
    """Lee un cuadro. Devuelve dict con visible, goles_izq, goles_der, periodo, reloj_s y confianzas."""
    gris = cv2.cvtColor(zona, cv2.COLOR_BGR2GRAY)
    out = {"visible": False, "izq": None, "der": None, "conf_marcador": 0.0,
           "periodo": None, "reloj_s": None, "conf_reloj": 0.0}
    caja = caja_amarilla(zona)
    if caja is not None and pl["marcador"]:
        izq, der = digitos_marcador(gris, caja)
        if 1 <= len(izq) <= 2 and 1 <= len(der) <= 2:
            vals, confs = [], []
            for lado in (izq, der):
                v = 0
                for rec in lado:
                    d, c = clasificar_marcador(rec, pl)
                    v = v * 10 + d
                    confs.append(c)
                vals.append(v)
            out.update(visible=True, izq=vals[0], der=vals[1], conf_marcador=round(min(confs), 3),
                       caja_x0=caja[0])
    if reloj_visible(gris) and pl["reloj"]:
        c = celdas_reloj(gris)
        res = {k: clasificar_reloj(v, pl) for k, v in c.items()}
        conf = min(r[1] for r in res.values())
        m = res["m1"][0] * 10 + res["m2"][0]
        s = res["s1"][0] * 10 + res["s2"][0]
        if s < 60 and conf >= 0.5:  # cuadro negro o tapado: no hay reloj
            out.update(periodo=res["periodo"][0], reloj_s=m * 60 + s, conf_reloj=round(conf, 3))
    return out


# ---------------------------------------------------------------- analisis de la serie

def estable(valores, ventana=3):
    """Acepta un valor solo si se repite en `ventana` lecturas seguidas (filtra lecturas sueltas malas)."""
    res, actual, cuenta, previo = [], None, 0, None
    for v in valores:
        if v is not None and v == previo:
            cuenta += 1
        else:
            cuenta = 1 if v is not None else 0
        previo = v
        if v is not None and cuenta >= ventana:
            actual = v
        res.append(actual)
    return res


def fmt_reloj(p, s):
    if s is None:
        return None
    return f"{p}T {s // 60:02d}:{s % 60:02d}"


def analizar(lecturas, equipos, fps):
    """A partir de las lecturas por segundo arma goles, periodos y marcador final."""
    # La caja amarilla queda en otra posicion segun el largo del nombre del equipo local.
    # Si aparece en otra x es el marcador de OTRO partido (error de edicion: en Whisky vs
    # Union la Villa hay 30 s con el marcador de Tres Leches). Esas lecturas se ignoran.
    xs = [l.get("caja_x0") for l in lecturas if l["visible"] and l.get("caja_x0") is not None]
    x_partido = int(np.median(xs)) if xs else None
    ajenas = []
    for l in lecturas:
        l["ajeno"] = bool(l["visible"] and x_partido is not None and l.get("caja_x0") is not None
                          and abs(l["caja_x0"] - x_partido) > 8)
        if l["ajeno"]:
            ajenas.append(l["s"])
    marc = [(l["izq"], l["der"]) if l["visible"] and not l["ajeno"] and l["conf_marcador"] >= 0.6 else None
            for l in lecturas]
    est = estable(marc, 3)
    goles, avisos = [], []
    if ajenas:
        avisos.append({"s": ajenas[0], "hasta_s": ajenas[-1], "lecturas": len(ajenas),
                       "nota": "marcador de otro partido en pantalla (se ignoro)"})
    previo = None
    for i, m in enumerate(est):
        if m is None or m == previo:
            continue
        if previo is not None:
            di, dd = m[0] - previo[0], m[1] - previo[1]
            # momento del gol: primera lectura del nuevo marcador (no la confirmada)
            # (se saltan huecos sin lectura: el marcador se anima justo al cambiar)
            j, k = i, i
            while k > 0 and marc[k - 1] in (m, None):
                k -= 1
                if marc[k] == m:
                    j = k
            l = lecturas[j]
            if di < 0 or dd < 0 or di + dd != 1:
                avisos.append({"s": l["s"], "de": list(previo), "a": list(m),
                               "nota": "cambio raro (correccion de edicion o lectura mala)"})
            for lado, delta in (("izq", di), ("der", dd)):
                for _ in range(max(0, delta)):
                    goles.append({"s": l["s"], "frame": l["frame"], "lado": lado,
                                  "equipo": equipos[0] if lado == "izq" else equipos[1],
                                  "marcador": list(m), "periodo": l["periodo"],
                                  "reloj": fmt_reloj(l["periodo"], l["reloj_s"])})
        previo = m
    # periodos: primer y ultimo segundo de video con reloj de cada periodo
    periodos = {}
    for l in lecturas:
        if l["reloj_s"] is None or l["conf_reloj"] < 0.6:
            continue
        p = periodos.setdefault(str(l["periodo"]), {"inicio_s": l["s"], "fin_s": l["s"],
                                                    "reloj_inicio": l["reloj_s"], "reloj_fin": l["reloj_s"]})
        p["fin_s"] = l["s"]
        p["reloj_fin"] = max(p["reloj_fin"], l["reloj_s"])
        p["reloj_inicio"] = min(p["reloj_inicio"], l["reloj_s"])
    # consistencia del reloj: entre lecturas seguidas el reloj debe avanzar lo mismo que el video
    saltos = 0
    for a, b in zip(lecturas, lecturas[1:]):
        if a["reloj_s"] is not None and b["reloj_s"] is not None and a["periodo"] == b["periodo"]:
            d = (b["reloj_s"] - a["reloj_s"]) - (b["s"] - a["s"])
            if abs(d) > 2:
                saltos += 1
    final = next((m for m in reversed(est) if m is not None), None)
    n = len(lecturas)
    return {
        "goles": goles,
        "marcador_final": list(final) if final else None,
        "periodos": periodos,
        "avisos": avisos,
        "calidad": {
            "lecturas": n,
            "con_marcador": sum(1 for l in lecturas if l["visible"]),
            "con_reloj": sum(1 for l in lecturas if l["reloj_s"] is not None),
            "saltos_de_reloj": saltos,
            "conf_marcador_min": min((l["conf_marcador"] for l in lecturas if l["visible"]), default=None),
            "conf_reloj_min": min((l["conf_reloj"] for l in lecturas if l["reloj_s"] is not None), default=None),
            # parecido < 0.8 suele ser un digito sin plantilla (7, 8, 9) o el marcador medio tapado
            "marcador_dudosas": sum(1 for l in lecturas if l["visible"] and not l["ajeno"]
                                    and l["conf_marcador"] < 0.8),
            "marcador_ajeno": len(ajenas),
        },
    }


def procesar(ruta, paso_s=1.0, nombre=None, reanalizar=False):
    pl = cargar_plantillas()
    if not pl["reloj"] or not pl["marcador"]:
        sys.exit("faltan plantillas: correr crear_plantillas.py primero")
    fps, ncuadros = info_video(ruta)
    paso = max(1, int(round(paso_s * fps)))
    nombre = nombre or nombre_corto(ruta)
    base = os.path.splitext(os.path.basename(ruta))[0]
    partes = base.replace(" Vs ", " vs ").split(" vs ")
    equipos = [partes[0].strip(), partes[1].strip()] if len(partes) == 2 else ["izq", "der"]
    import pandas as pd
    csv = os.path.join(VERDAD, f"{nombre}_marcador.csv")
    if reanalizar and os.path.exists(csv):
        # rehace goles/periodos desde las lecturas guardadas, sin volver a leer el video
        df = pd.read_csv(csv)
        df = df.astype(object).where(df.notna(), None)
        lecturas = df.to_dict("records")
        for l in lecturas:
            for k in ("izq", "der", "periodo", "reloj_s", "caja_x0", "frame"):
                if l.get(k) is not None:
                    l[k] = int(l[k])
    else:
        lecturas = []
        for f, zona in leer_zonas(ruta, paso):
            l = leer_zona(zona, pl)
            l["frame"] = int(f)
            l["s"] = round(f / fps, 2)
            lecturas.append(l)
            if len(lecturas) % 600 == 0:
                print(f"  {nombre}: {l['s']:.0f} s", flush=True)
    res = analizar(lecturas, equipos, fps)
    salida = {"partido": nombre, "video": ruta, "fps": fps, "cuadros": ncuadros, "paso_s": paso_s,
              "equipos": {"izq": equipos[0], "der": equipos[1]}, **res}
    os.makedirs(VERDAD, exist_ok=True)
    with open(os.path.join(VERDAD, f"{nombre}_goles.json"), "w", encoding="utf-8") as fh:
        json.dump(salida, fh, ensure_ascii=False, indent=1)
    df = pd.DataFrame(lecturas)
    if "caja_x0" not in df.columns:
        df["caja_x0"] = None
    df[["s", "frame", "visible", "izq", "der", "conf_marcador", "caja_x0",
        "periodo", "reloj_s", "conf_reloj", "ajeno"]].to_csv(csv, index=False)
    print(f"{nombre}: final {salida['marcador_final']}, {len(res['goles'])} goles, "
          f"avisos {len(res['avisos'])}, calidad {res['calidad']}")
    return salida


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("partido", help="nombre corto, ruta de video, o 'todos'")
    ap.add_argument("--paso", type=float, default=1.0, help="segundos entre lecturas")
    ap.add_argument("--reanalizar", action="store_true",
                    help="no leer el video: rehacer goles desde verdad/<partido>_marcador.csv")
    a = ap.parse_args()
    if a.partido == "todos":
        for sub, arch in PARTIDOS:
            procesar(os.path.join(carpeta_liga(), sub, arch), a.paso, reanalizar=a.reanalizar)
    else:
        procesar(ruta_partido(a.partido), a.paso, reanalizar=a.reanalizar)

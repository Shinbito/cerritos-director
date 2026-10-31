"""Modelo de la cancha de Liga Cerritos (multicancha de basquetbol con arcos de baby futbol).

Sistema de coordenadas (metros), visto desde el lado donde se para la camara:
  x: a lo largo de la cancha, 0 = linea de fondo IZQUIERDA, L = linea de fondo DERECHA
  y: a lo ancho, 0 = lateral LEJANO (el del frente de la camara), W = lateral CERCANO (lado camara)
Asi un mapa de calor dibujado con y hacia abajo se ve igual que el video.

Las medidas salen de la cancha de basquetbol FIBA (28 x 15). Se verificaron en los videos
(ver NOTAS.md): llave 4.9 x 5.8, circulo de tiro libre r=1.8, arco de triple r=6.75 (centro a 1.575
del fondo), arcos de futbol de 3 m. Todo es parametrizable en PARAMS.
"""
import json, math, os
import numpy as np

AQUI = os.path.dirname(os.path.abspath(__file__))
RUTA_JSON = os.path.join(AQUI, "modelo_cancha.json")

PARAMS = {
    "largo": 28.0,            # L (fondo a fondo)
    "ancho": 15.0,            # W (lateral a lateral)
    "radio_circulo_central": 1.8,
    "llave_ancho": 4.9,       # rectangulo gris pintado frente al arco
    "llave_largo": 5.8,       # del fondo a la linea de tiro libre
    "radio_tiro_libre": 1.8,  # semicirculo despues de la linea de tiro libre
    "triple_radio": 6.75,
    "triple_centro": 1.575,   # distancia del fondo al centro del arco de triple (el aro)
    "triple_lateral": 0.9,    # tramo recto del triple: a 0.9 m del lateral
    "linea_4m": 4.0,          # linea blanca paralela al fondo a 4 m (medida en video, ancho completo)
    "arco_ancho": 3.0,        # arco de baby futbol (entre postes)
    "arco_alto": 2.0,         # supuesto, no medido
    "voley_largo": 18.0,      # lineas amarillas (voleibol), centradas. SIN verificar del todo
    "voley_ancho": 9.0,
}


def _arco(cx, cy, r, a0, a1, n=40):
    """Puntos de un arco de circulo (angulos en grados, 0 = +x, 90 = +y)."""
    a = np.radians(np.linspace(a0, a1, n))
    return [[float(cx + r * math.cos(t)), float(cy + r * math.sin(t))] for t in a]


def construir(p=PARAMS):
    """Devuelve dict con lineas (polilineas) y puntos clave numerados."""
    L, W = p["largo"], p["ancho"]
    cy = W / 2
    lineas = {}  # nombre -> {"color": blanco/amarillo, "pts": [[x,y],...]}

    def lin(nombre, pts, color="blanco"):
        lineas[nombre] = {"color": color, "pts": [[float(a), float(b)] for a, b in pts]}

    lin("lateral_lejano", [[0, 0], [L, 0]])
    lin("lateral_cercano", [[0, W], [L, W]])
    lin("fondo_izq", [[0, 0], [0, W]])
    lin("fondo_der", [[L, 0], [L, W]])
    lin("mitad", [[L / 2, 0], [L / 2, W]])
    lin("circulo_central", _arco(L / 2, cy, p["radio_circulo_central"], 0, 360, 60))

    rt = p["triple_radio"]; dl = p["triple_lateral"]
    for lado, s in (("izq", 1), ("der", -1)):
        x0 = 0 if s == 1 else L
        ha = p["llave_ancho"] / 2; ll = p["llave_largo"]
        # llave (rectangulo): dos lados largos + linea de tiro libre
        lin(f"llave_{lado}_lejos", [[x0, cy - ha], [x0 + s * ll, cy - ha]])
        lin(f"llave_{lado}_cerca", [[x0, cy + ha], [x0 + s * ll, cy + ha]])
        lin(f"tiro_libre_{lado}", [[x0 + s * ll, cy - ha], [x0 + s * ll, cy + ha]])
        # semicirculo de tiro libre (solo la mitad hacia el centro de la cancha)
        a0 = -90 if s == 1 else 90
        lin(f"semicirculo_{lado}", _arco(x0 + s * ll, cy, p["radio_tiro_libre"], a0, a0 + 180, 30))
        # triple: tramos rectos + arco
        xc = x0 + s * p["triple_centro"]
        dy = cy - dl                      # distancia lateral del tramo recto al centro
        dx = math.sqrt(max(rt ** 2 - dy ** 2, 0))
        lin(f"triple_{lado}_recto_lejos", [[x0, dl], [xc + s * dx, dl]])
        lin(f"triple_{lado}_recto_cerca", [[x0, W - dl], [xc + s * dx, W - dl]])
        ang = math.degrees(math.atan2(dy, dx))
        if s == 1:
            lin(f"triple_{lado}_arco", _arco(xc, cy, rt, -ang, ang, 50))
        else:
            lin(f"triple_{lado}_arco", _arco(xc, cy, rt, 180 - ang, 180 + ang, 50))
        # linea a 4 m del fondo (ancho completo)
        x4 = x0 + s * p["linea_4m"]
        lin(f"linea4_{lado}", [[x4, 0], [x4, W]])

    # voleibol (amarillo), centrado
    vl, va = p["voley_largo"] / 2, p["voley_ancho"] / 2
    xa, xb, ya, yb = L / 2 - vl, L / 2 + vl, cy - va, cy + va
    lin("voley_borde", [[xa, ya], [xb, ya], [xb, yb], [xa, yb], [xa, ya]], "amarillo")
    for xv in (L / 2 - 3, L / 2 + 3):  # lineas de ataque (3 m de la red)
        lin(f"voley_ataque_{xv:g}", [[xv, ya], [xv, yb]], "amarillo")

    # ---- puntos clave (numerados desde 1, el orden importa para Roboflow) ----
    ha = p["llave_ancho"] / 2; ll = p["llave_largo"]; ab = p["arco_ancho"] / 2
    x4 = p["linea_4m"]
    d4 = math.sqrt(rt ** 2 - (x4 - p["triple_centro"]) ** 2)  # cruce linea 4 m con triple
    pk = []

    def k(nombre, x, y, desc):
        pk.append({"id": len(pk) + 1, "nombre": nombre, "x": round(float(x), 3), "y": round(float(y), 3), "desc": desc})

    # centro
    k("mitad_lejos", L / 2, 0, "linea de mitad toca el lateral lejano")
    k("circulo_lejos", L / 2, cy - p["radio_circulo_central"], "circulo central corta la linea de mitad (lado lejano)")
    k("circulo_cerca", L / 2, cy + p["radio_circulo_central"], "circulo central corta la linea de mitad (lado cercano)")
    k("mitad_cerca", L / 2, W, "linea de mitad toca el lateral cercano")
    for lado, s in (("izq", 1), ("der", -1)):
        x0 = 0 if s == 1 else L
        k(f"esquina_{lado}_lejos", x0, 0, f"esquina {lado} lejana (fondo con lateral lejano)")
        k(f"triple_{lado}_fondo_lejos", x0, p["triple_lateral"], "tramo recto del triple toca el fondo (lejano)")
        k(f"llave_{lado}_fondo_lejos", x0, cy - ha, "rectangulo gris (llave) toca el fondo, lado lejano")
        k(f"poste_{lado}_lejos", x0, cy - ab, "base del poste lejano del arco")
        k(f"poste_{lado}_cerca", x0, cy + ab, "base del poste cercano del arco")
        k(f"llave_{lado}_fondo_cerca", x0, cy + ha, "rectangulo gris (llave) toca el fondo, lado cercano")
        k(f"triple_{lado}_fondo_cerca", x0, W - p["triple_lateral"], "tramo recto del triple toca el fondo (cercano)")
        k(f"esquina_{lado}_cerca", x0, W, f"esquina {lado} cercana (fondo con lateral cercano)")
        k(f"linea4_{lado}_lejos", x0 + s * x4, 0, "linea de 4 m toca el lateral lejano")
        k(f"linea4_triple_{lado}_lejos", x0 + s * x4, cy - d4, "linea de 4 m cruza el arco del triple (lejano)")
        k(f"linea4_triple_{lado}_cerca", x0 + s * x4, cy + d4, "linea de 4 m cruza el arco del triple (cercano)")
        k(f"linea4_{lado}_cerca", x0 + s * x4, W, "linea de 4 m toca el lateral cercano")
        k(f"tiro_libre_{lado}_lejos", x0 + s * ll, cy - ha, "esquina de la llave en la linea de tiro libre (lejana)")
        k(f"tiro_libre_{lado}_cerca", x0 + s * ll, cy + ha, "esquina de la llave en la linea de tiro libre (cercana)")
        k(f"semicirculo_{lado}_punta", x0 + s * (ll + p["radio_tiro_libre"]), cy, "punta del semicirculo de tiro libre")
        k(f"triple_{lado}_punta", x0 + s * (p["triple_centro"] + rt), cy, "punta del arco del triple (mas cerca del centro)")
    return {"params": dict(p), "sistema": "x: 0=fondo izq .. largo=fondo der; y: 0=lateral lejano .. ancho=lateral cercano (lado camara). metros",
            "lineas": lineas, "puntos_clave": pk}


def cargar():
    """Lee modelo_cancha.json (si no existe lo crea)."""
    if not os.path.exists(RUTA_JSON):
        guardar()
    with open(RUTA_JSON, encoding="utf-8") as f:
        return json.load(f)


def guardar(p=PARAMS):
    m = construir(p)
    with open(RUTA_JSON, "w", encoding="utf-8") as f:
        json.dump(m, f, ensure_ascii=False, indent=1)
    return m


def muestras(modelo, paso=0.25, color=None):
    """Puntos cada `paso` metros sobre todas las lineas. Devuelve (N,2) y lista de nombre por punto."""
    pts, nom = [], []
    for nombre, l in modelo["lineas"].items():
        if color and l["color"] != color:
            continue
        P = np.array(l["pts"], float)
        for a, b in zip(P[:-1], P[1:]):
            n = max(int(np.linalg.norm(b - a) / paso), 1)
            t = np.linspace(0, 1, n, endpoint=False)[:, None]
            pts.append(a + t * (b - a)); nom += [nombre] * n
        pts.append(P[-1:]); nom.append(nombre)
    return np.vstack(pts), nom


if __name__ == "__main__":
    m = guardar()
    print(len(m["lineas"]), "lineas,", len(m["puntos_clave"]), "puntos clave ->", RUTA_JSON)

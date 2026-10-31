"""Paso 5 (solo CPU): arma el lote etiquetado lote_02_noche a partir de las detecciones.

  venv/Scripts/python.exe etiquetado/_trabajo_noche/armar.py colores   # 5a: agrupa colores de camiseta por partido
  venv/Scripts/python.exe etiquetado/_trabajo_noche/armar.py armar     # 5b: etiqueta y escribe lote_02_noche/

5a escribe _trabajo_noche/colores/<partido>.json (centros de color) y <partido>.jpg (muestras de cada
grupo). Mirando esas muestras se nombra cada grupo en partidos.json (jugador_a, jugador_b, arbitro,
arquero_a, arquero_b u otro). jugador_a es SIEMPRE el mismo equipo en cada partido (ver partidos.json).

5b junta las detecciones de la imagen entera y de las dos mitades, decide la clase de cada persona
por color de camiseta + posicion (pies fuera de la cancha = banca/espectador), filtra balones,
aplica las correcciones hechas a mano (correcciones.json) y escribe el COCO, las vistas previas,
dudosas.csv y revisar_primero.txt.
"""
import glob, json, os, sys, time
import cv2
import numpy as np
import pandas as pd
from comun_noche import (AQUI, SALIDA, ID_COCO, PERSONAS, dist, mascara_cancha, color_torso,
                         pixeles_torso, frac_cancha_pies, iou)

W, H = 1920, 1080
CONF_PERSONA = 0.30       # confianza normal para aceptar una persona
CONF_PERSONA_BAJA = 0.20  # personas grandes o en el borde se aceptan desde aqui (dudosas)
CONF_MITAD = 0.40         # personas que solo vio una mitad agrandada
CONF_BALON = 0.30
CONF_BALON_BAJA = 0.20    # balon con cancha alrededor y tamano bueno: se acepta como dudoso
MAX_BALON = 50            # lado maximo del balon en pixeles (1920x1080)
MIN_ALTO = 18             # personas mas chicas que esto no se etiquetan
CANCHA_PIES = 0.15        # fraccion de piso de cancha bajo los pies para decir "esta en la cancha"
K_GRUPOS = 10             # grupos de color por partido (de noche el arbitro celeste se ve gris/azul: hacen falta varios)

CLAVES_DIBUJO = {"arbitro": "R", "arquero_a": "Pa", "arquero_b": "Pb", "balon": "o", "banca": "bn",
                 "espectador": "es", "jugador_a": "a", "jugador_b": "b"}
COLORES_DIBUJO = {"arbitro": (255, 255, 0), "arquero_a": (0, 140, 255), "arquero_b": (255, 0, 255),
                  "balon": (0, 255, 255), "banca": (150, 150, 150), "espectador": (255, 255, 255),
                  "jugador_a": (0, 0, 255), "jugador_b": (0, 220, 0)}


def cargar_json(nombre, defecto=None):
    ruta = os.path.join(AQUI, nombre)
    if not os.path.exists(ruta):
        return defecto
    return json.load(open(ruta, encoding="utf-8-sig"))


def seleccion():
    return pd.read_csv(os.path.join(AQUI, "seleccion.csv"))


# ---------------------------------------------------------------- juntar detecciones
def juntar(d, marcador):
    """Junta las detecciones de la imagen entera y de las mitades en una lista de personas y balones.
    Cada persona: caja, puntajes por clase (max), conf, fuentes."""
    d = d[d.conf >= 0.12].copy()
    # en las mitades, las cajas que tocan el corte interior son personas cortadas: no sirven
    corte = ((d.fuente == "mitad0") & (d.x2 > 1075)) | ((d.fuente == "mitad1") & (d.x1 < 845))
    d = d[~corte]
    if marcador:  # el marcador del video editado no se etiqueta
        cx, cy = (d.x1 + d.x2) / 2, (d.y1 + d.y2) / 2
        d = d[~((cx < 0.36 * W) & (cy < 0.12 * H))]
    personas, balones = [], []
    # primero la imagen entera (sus cajas mandan), despues las mitades
    d = d.assign(orden=(d.fuente != "entera").astype(int)).sort_values(["orden", "conf"], ascending=[True, False])
    for r in d.itertuples():
        caja = [float(r.x1), float(r.y1), float(r.x2), float(r.y2)]
        if r.clase == "balon":
            for b in balones:
                # el mismo balon visto dos veces (cajas chicas corridas): centros cerca
                lado = max(caja[2] - caja[0], caja[3] - caja[1], 8)
                cerca = (abs((caja[0] + caja[2]) - (b["caja"][0] + b["caja"][2])) / 2 < 1.5 * lado and
                         abs((caja[1] + caja[3]) - (b["caja"][1] + b["caja"][3])) / 2 < 1.5 * lado)
                if iou(caja, b["caja"])[0] > 0.3 or cerca:
                    b["conf"] = max(b["conf"], r.conf)
                    b["fuentes"].add(r.fuente)
                    break
            else:
                balones.append(dict(caja=caja, conf=r.conf, fuentes={r.fuente}))
            continue
        if r.clase not in PERSONAS:
            continue
        for p in personas:
            u, dentro, prop = iou(caja, p["caja"])
            if u > 0.55 or (dentro > 0.85 and prop > 0.5):
                p["puntos"][r.clase] = max(p["puntos"].get(r.clase, 0), r.conf)
                p["fuentes"].add(r.fuente)
                if r.fuente == "entera":
                    p["conf_entera"] = max(p["conf_entera"], r.conf)
                break
        else:
            personas.append(dict(caja=caja, puntos={r.clase: r.conf}, fuentes={r.fuente},
                                 conf_entera=r.conf if r.fuente == "entera" else 0.0))
    for p in personas:
        p["conf"] = max(p["puntos"].values())
    return personas, balones


def aceptar_persona(p):
    """Devuelve (aceptar, dudas)"""
    x1, y1, x2, y2 = p["caja"]
    h = y2 - y1
    if h < MIN_ALTO:
        return False, []
    borde = x1 < 8 or x2 > W - 8 or y2 > H - 8
    grande = h / H > 0.22
    if p["conf_entera"] >= CONF_PERSONA:
        return True, []
    if "entera" in p["fuentes"] and p["conf_entera"] >= CONF_PERSONA_BAJA and (borde or grande):
        return True, [f"persona grande/en el borde con poca confianza ({p['conf_entera']:.2f})"]
    if p["conf"] >= CONF_MITAD:
        dudas = [] if p["conf"] >= 0.6 else [f"agregada al mirar la mitad agrandada ({p['conf']:.2f})"]
        return True, dudas
    if p["conf"] >= CONF_PERSONA and len(p["fuentes"]) >= 2:
        return True, [f"poca confianza ({p['conf']:.2f}), la vieron dos pasadas"]
    return False, []


# ---------------------------------------------------------------- 5a: colores por partido
def colores():
    from sklearn.cluster import KMeans
    sel = seleccion()
    partidos = cargar_json("partidos.json", {})
    os.makedirs(os.path.join(AQUI, "colores"), exist_ok=True)
    for partido, g in sel.groupby("partido"):
        muestras = []
        for ar in g.archivo:
            rd = os.path.join(AQUI, "detecciones", ar[:-4] + ".csv")
            if not os.path.exists(rd):
                continue
            im = cv2.imread(os.path.join(AQUI, "cuadros", ar))
            lab = cv2.cvtColor(im, cv2.COLOR_BGR2LAB)
            cancha = mascara_cancha(lab, tono_cancha(partido))
            personas, _ = juntar(pd.read_csv(rd), partidos.get(partido, {}).get("marcador", False))
            for p in personas:
                if p["conf_entera"] < 0.5 or p["caja"][3] - p["caja"][1] < 60:
                    continue
                c = color_torso(lab, p["caja"], cancha)
                if c is None or frac_cancha_pies(lab, p["caja"], cancha) < CANCHA_PIES:
                    continue
                x1, y1, x2, y2 = [int(v) for v in p["caja"]]
                recorte = cv2.resize(im[y1:y2, x1:x2], (48, 96))
                muestras.append((c, recorte, max(p["puntos"], key=p["puntos"].get)))
        if len(muestras) < K_GRUPOS * 3:
            print(partido, ": pocas muestras", len(muestras))
            continue
        X = np.array([m[0] for m in muestras])
        km = KMeans(n_clusters=K_GRUPOS, n_init=10, random_state=0).fit(X * [0.5, 1, 1])
        centros = km.cluster_centers_ / [0.5, 1, 1]
        filas = []
        info = []
        for k in range(K_GRUPOS):
            idx = np.where(km.labels_ == k)[0]
            clases = pd.Series([muestras[i][2] for i in idx]).value_counts().head(3).to_dict()
            info.append(dict(grupo=k, centro=np.round(centros[k], 1).tolist(), n=int(len(idx)), modelo=clases))
            # muestras mas cercanas al centro
            idx = idx[np.argsort(dist(X[idx], centros[k]))][:16]
            fila = [muestras[i][1] for i in idx] + [np.zeros((96, 48, 3), np.uint8)] * (16 - len(idx))
            fila = np.hstack(fila)
            etiqueta = np.zeros((96, 90, 3), np.uint8)
            cv2.putText(etiqueta, f"g{k}", (5, 40), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (0, 255, 255), 2)
            cv2.putText(etiqueta, f"n={len(np.where(km.labels_ == k)[0])}", (5, 80), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 1)
            filas.append(np.hstack([etiqueta, fila]))
        cv2.imwrite(os.path.join(AQUI, "colores", partido + ".jpg"), np.vstack(filas))
        json.dump(info, open(os.path.join(AQUI, "colores", partido + ".json"), "w", encoding="utf-8"), indent=1)
        print(partido, len(muestras), "muestras")
        for i in info:
            print("  ", i)


# ---------------------------------------------------------------- tono de la cancha por partido
_TONO = {}


def tono_cancha(partido):
    """Tono (a, b de Lab) del piso de la cancha en este partido: se mide justo bajo los pies de las
    personas que el modelo ve con seguridad en la mitad de la imagen (ahi casi siempre hay piso)."""
    if partido in _TONO:
        return _TONO[partido]
    ruta = os.path.join(AQUI, "colores", partido + "_cancha.json")
    if os.path.exists(ruta):
        _TONO[partido] = json.load(open(ruta))
        return _TONO[partido]
    sel = seleccion()
    muestras = []
    for ar in sel[sel.partido == partido].archivo:
        rd = os.path.join(AQUI, "detecciones", ar[:-4] + ".csv")
        if not os.path.exists(rd):
            continue
        d = pd.read_csv(rd)
        d = d[(d.fuente == "entera") & (d.conf >= 0.6) & d.clase.isin(["jugador_a", "jugador_b"]) &
              (d.y2 > 0.35 * H) & (d.y2 < 0.95 * H) & (d.y2 - d.y1 > 80)]
        if d.empty:
            continue
        lab = cv2.cvtColor(cv2.imread(os.path.join(AQUI, "cuadros", ar)), cv2.COLOR_BGR2LAB)
        for r in d.itertuples():
            cx, w = int((r.x1 + r.x2) / 2), int((r.x2 - r.x1) / 2)
            y = int(r.y2)
            muestras.append(lab[y + 3:y + 12, cx - w:cx + w].reshape(-1, 3))
    m = np.vstack(muestras).astype(float)
    m = m[m[:, 0] > 35]
    _TONO[partido] = [float(np.median(m[:, 1])), float(np.median(m[:, 2]))]
    json.dump(_TONO[partido], open(ruta, "w"))
    print(f"  tono de cancha {partido}: {_TONO[partido]}")
    return _TONO[partido]


# ---------------------------------------------------------------- 5b: clase de cada persona
_CFG = {}


def config_partido(partidos, partido):
    """partidos.json da el nombre de cada grupo de color (g0, g1, ...) de colores/<partido>.json."""
    if partido not in _CFG:
        cfg = dict(partidos[partido])
        info = json.load(open(os.path.join(AQUI, "colores", partido + ".json"), encoding="utf-8"))
        cfg["grupos"] = [dict(centro=g["centro"], nombre=cfg["grupos_nombres"][f"g{g['grupo']}"]) for g in info]
        cfg["grupos"] += cfg.get("grupos_extra", [])  # colores agregados a mano (ej. arbitro celeste)
        _CFG[partido] = cfg
    return _CFG[partido]


def grupo_de(c, cfg):
    """Grupo de color mas parecido: (nombre, distancia, segunda distancia de OTRO nombre)."""
    d = [(dist(c, g["centro"]), g["nombre"]) for g in cfg["grupos"]]
    d.sort(key=lambda x: x[0])
    otra = next((x[0] for x in d if x[1] != d[0][1]), 999)
    return d[0][1], d[0][0], otra


def votos_pixeles(pix, cfg):
    """Cada pixel de la camiseta vota por el nombre de grupo mas parecido (sirve con franjas/petos)."""
    centros = np.array([g["centro"] for g in cfg["grupos"]])
    nombres = [g["nombre"] for g in cfg["grupos"]]
    d = np.stack([dist(pix, c) for c in centros], axis=1)
    cerca = d.min(axis=1) < 30
    if cerca.sum() < 20:
        return {}
    v = pd.Series([nombres[i] for i in d[cerca].argmin(axis=1)]).value_counts(normalize=True)
    return v.to_dict()


def clasificar(p, lab, cancha, cfg):
    """Decide la clase de una persona. Devuelve (clase, dudas)."""
    dudas = []
    modelo = max(p["puntos"], key=p["puntos"].get)
    c = color_torso(lab, p["caja"], cancha)
    pies = frac_cancha_pies(lab, p["caja"], cancha)
    fuera = pies < CANCHA_PIES
    if c is None:
        nombre, d0, d1, votos = None, 999, 999, {}
    else:
        nombre, d0, d1 = grupo_de(c, cfg)
        votos = votos_pixeles(pixeles_torso(lab, p["caja"], cancha), cfg)
        # con camisetas a franjas o petos la mediana engana: si los pixeles votan claro por otro nombre, manda el voto
        if votos:
            top = max(votos, key=votos.get)
            if top != nombre and votos[top] >= 0.55:
                nombre = top
            # el arbitro de cerca muestra mucho pantalon/mangas negras: basta con un tercio de camiseta
            # de su color (su color es distinto al de los equipos en todos estos partidos)
            if votos.get("arbitro", 0) >= 0.3 and nombre != "arbitro":
                nombre = "arbitro"
    lejos = d0 > cfg.get("dist_max", 40)
    if nombre and "|" in nombre:
        # grupo de color mezclado (ej. arbitro celeste que de noche se ve azul como un equipo):
        # decide lo que dijo el modelo entre las opciones del grupo
        opciones = nombre.split("|")
        validas = [o for o in opciones if p["puntos"].get(o, 0) >= 0.25]
        nombre = max(validas, key=lambda o: p["puntos"][o]) if validas else opciones[0]
        dudas.append(f"color ambiguo ({' o '.join(opciones)})")

    # 1) arbitro: por color (el modelo le dice arbitro a mucha gente de primer plano)
    # (aunque tenga los pies fuera: el arbitro camina por la orilla de concreto gris)
    if nombre == "arbitro" and not lejos:
        if modelo != "arbitro":
            dudas.append(f"el modelo dijo {modelo}, el color es de arbitro")
        if d1 - d0 < 8:
            dudas.append("color de arbitro parecido al de otro grupo")
        return "arbitro", dudas
    if modelo == "arbitro" and p["puntos"]["arbitro"] >= 0.5 and nombre != "arbitro":
        dudas.append("el modelo dijo arbitro pero la camiseta no es del arbitro")

    # 2) fuera de la cancha: banca (suplentes, gente al borde) o espectador (publico)
    if fuera:
        pb, pe = p["puntos"].get("banca", 0), p["puntos"].get("espectador", 0)
        if nombre in ("jugador_a", "jugador_b", "arquero_a", "arquero_b") and not lejos:
            clase = "banca"   # con camiseta de un equipo: suplente
        elif pb >= 0.4 and pb > pe:
            clase = "banca"       # el modelo esta seguro de que es banca (ej. sentado al borde)
        else:
            clase = "espectador"  # ropa que no es de ningun equipo: publico
        if modelo in ("jugador_a", "jugador_b", "arquero_a", "arquero_b", "arbitro") and p["puntos"][modelo] >= 0.5:
            dudas.append(f"pies fuera de la cancha pero el modelo dijo {modelo}: quedo {clase}")
        elif clase == "espectador" and nombre in ("jugador_a", "jugador_b"):
            dudas.append("espectador con color de un equipo")
        return clase, dudas

    # 3) arqueros: el modelo los reconoce por la postura/guantes; el equipo sale del color
    p_arq = max(p["puntos"].get("arquero_a", 0), p["puntos"].get("arquero_b", 0))
    color_equipo = nombre in ("jugador_a", "jugador_b") and not lejos
    if color_equipo and p_arq >= 0.45:
        # el modelo dice arquero pero viste como un jugador de campo: casi siempre es un jugador
        # cerca del arco (de noche pasa mucho). Solo si el modelo esta muy seguro queda arquero.
        if p_arq < 0.75:
            dudas.append(f"el modelo dijo arquero ({p_arq:.2f}) pero viste como {nombre}")
            p_arq = 0
    if (nombre in ("arquero_a", "arquero_b", "arquero") and not lejos) or p_arq >= 0.45:
        if nombre in ("arquero_a", "arquero_b") and not lejos and cfg.get("arqueros_dudosos"):
            dudas.append("equipo del arquero no confirmado (se decidio por color de camiseta del arquero)")
        if nombre in ("arquero_a", "jugador_a") and not lejos:
            clase = "arquero_a"
        elif nombre in ("arquero_b", "jugador_b") and not lejos:
            clase = "arquero_b"
        else:
            clase = "arquero_a" if p["puntos"].get("arquero_a", 0) >= p["puntos"].get("arquero_b", 0) else "arquero_b"
            dudas.append("arquero: el color no dice de que equipo es")
        if p_arq < 0.45:
            dudas.append(f"color de arquero pero el modelo dijo {modelo}")
        elif nombre in ("arquero_a", "arquero_b") and nombre != clase:
            dudas.append("arquero con color del otro arquero")
        return clase, dudas

    # 4) jugadores
    if nombre in ("jugador_a", "jugador_b") and not lejos:
        clase = nombre
        if d1 - d0 < 6 and (not votos or max(votos.values()) < 0.6):
            dudas.append("equipo dudoso (colores parecidos)")
    else:
        # color desconocido (otro / muy lejos de todo): se usa lo que dijo el modelo
        clase = modelo if modelo in ("jugador_a", "jugador_b") else "jugador_a"
        if clase != modelo and modelo not in ("arbitro",):
            pass
        dudas.append("color no calza con ningun equipo" if c is not None else "no se pudo medir el color")
        if modelo in ("banca", "espectador") and p["puntos"][modelo] >= 0.4:
            clase = modelo
    if pies < 0.3 and clase in ("jugador_a", "jugador_b") and p["caja"][3] < 0.55 * H:
        dudas.append("pies casi fuera de la cancha (jugador o banca?)")
    return clase, dudas


def aceptar_balon(b, im, lab, cancha):
    x1, y1, x2, y2 = b["caja"]
    w, h = x2 - x1, y2 - y1
    if w < 4 or h < 4 or w > MAX_BALON or h > MAX_BALON or not (0.5 < w / h < 2.0):
        return False, []
    conf = b["conf"]
    if conf < CONF_BALON_BAJA:
        return False, []
    rec = cv2.cvtColor(im[int(y1):int(y2) + 1, int(x1):int(x2) + 1], cv2.COLOR_BGR2HSV)
    cy = (y1 + y2) / 2
    # focos: muy brillantes y sin color, en la parte de arriba
    if cy < 0.5 * H and rec[..., 2].mean() > 215 and rec[..., 1].mean() < 50:
        return False, []
    # cancha alrededor o debajo (si no, es un foco, un auto o algo detras de la reja)... salvo balon en el aire
    lado = max(10, int(h))
    zona = cancha[int(y1):min(H, int(y2) + 4 * lado), max(0, int(x1) - 2 * lado):int(x2) + 2 * lado]
    piso = float(zona.mean()) if zona.size else 0
    dudas = []
    if piso < 0.1:
        if conf < 0.5:
            return False, []
        dudas.append("balon sin cancha alrededor (en el aire o fuera?)")
    if conf < CONF_BALON:
        dudas.append(f"balon con poca confianza ({conf:.2f})")
    elif conf < 0.5:
        dudas.append(f"balon con confianza media ({conf:.2f})")
    return True, dudas


def etiquetar(ar, partido, cfg):
    im = cv2.imread(os.path.join(AQUI, "cuadros", ar))
    lab = cv2.cvtColor(im, cv2.COLOR_BGR2LAB)
    cancha = mascara_cancha(lab, tono_cancha(partido))
    d = pd.read_csv(os.path.join(AQUI, "detecciones", ar[:-4] + ".csv"))
    personas, balones = juntar(d, cfg.get("marcador", False))
    cajas = []
    for p in sorted(personas, key=lambda p: -p["conf"]):
        ok, dudas = aceptar_persona(p)
        if not ok:
            continue
        clase, dudas2 = clasificar(p, lab, cancha, cfg)
        cajas.append(dict(caja=p["caja"], clase=clase, conf=p["conf"], dudas=dudas + dudas2))
    # un solo arbitro: si hay mas, los otros se marcan
    arbs = sorted([c for c in cajas if c["clase"] == "arbitro"], key=lambda c: -c["conf"])
    for c in arbs[1:]:
        c["dudas"].append("hay mas de un arbitro en la imagen")
    for clase in ("arquero_a", "arquero_b"):
        for c in [c for c in cajas if c["clase"] == clase][1:]:
            c["dudas"].append(f"hay mas de un {clase}")
    bal = []
    for b in sorted(balones, key=lambda b: -b["conf"]):
        ok, dudas = aceptar_balon(b, im, lab, cancha)
        if ok:
            bal.append(dict(caja=b["caja"], clase="balon", conf=b["conf"], dudas=dudas))
    # normalmente hay un balon en juego: los demas solo si el modelo esta seguro (y quedan dudosos)
    bal = bal[:1] + [c for c in bal[1:] if c["conf"] >= 0.5]
    for c in bal[1:]:
        c["dudas"].append("hay mas de un balon")
    cajas += bal
    # orden fijo de izquierda a derecha (los numeros de las vistas previas)
    cajas.sort(key=lambda c: (round(c["caja"][0]), round(c["caja"][1])))
    return im, cajas


# ---------------------------------------------------------------- correcciones a mano
def aplicar_correcciones(ar, cajas, corr, fija):
    """corr: lista de cambios vistos a mano para esta imagen. Cada uno se refiere a una caja por su
    numero en la numeracion FIJA (la de la primera vez que se dibujo la imagen), asi los numeros no se
    corren aunque cambien las reglas. Tipos:
      {"n": 3, "clase": "banca"}            cambiar clase (la caja queda revisada, sin dudas)
      {"n": 3, "borrar": true}              borrar la caja
      {"n": 3, "caja": [x1,y1,x2,y2]}       mover/ajustar la caja
      {"n": 3, "duda": "motivo"}            dejarla marcada como dudosa
      {"agregar": [x1,y1,x2,y2], "clase": "balon", "duda": "..."(opcional)}
      {"revisada": true}                    toda la imagen revisada: se quitan las dudas automaticas
                                            (quedan solo las "duda" escritas a mano)
    """
    if not corr:
        return cajas
    def buscar(n):
        if n >= len(fija):
            return None
        ref = fija[n]["caja"]
        mejor = max(cajas, key=lambda c: iou(c["caja"], ref)[0], default=None)
        if mejor is not None and iou(mejor["caja"], ref)[0] > 0.5:
            return mejor
        return None
    revisada = any(c.get("revisada") for c in corr)
    tocadas = set()
    for c in corr:
        if "n" in c:
            caja = buscar(c["n"])
            if caja is None:
                print(f"  {ar}: correccion {c} no encontro su caja")
                continue
            tocadas.add(id(caja))
            if c.get("borrar"):
                caja["borrar"] = True
            if "clase" in c:
                caja["clase"] = c["clase"]
                caja["dudas"] = []
            if "caja" in c:
                caja["caja"] = [float(v) for v in c["caja"]]
            if "duda" in c:
                caja["dudas"] = [c["duda"]]
                caja["a_mano"] = True
            else:
                caja["a_mano"] = True
    cajas = [c for c in cajas if not c.get("borrar")]
    for c in corr:
        if "agregar" in c:
            cajas.append(dict(caja=[float(v) for v in c["agregar"]], clase=c["clase"], conf=1.0,
                              dudas=[c["duda"]] if "duda" in c else [], a_mano=True))
    if revisada:
        for c in cajas:
            if not c.get("a_mano"):
                c["dudas"] = []
    return cajas


# ---------------------------------------------------------------- salida
def dibujar(im, cajas, numeros=True, escala=2 / 3):
    out = im.copy()
    for n, c in enumerate(cajas):
        x1, y1, x2, y2 = [int(v) for v in c["caja"]]
        color = COLORES_DIBUJO[c["clase"]]
        cv2.rectangle(out, (x1, y1), (x2, y2), color, 2)
        if c["dudas"]:
            cv2.rectangle(out, (x1 - 4, y1 - 4), (x2 + 4, y2 + 4), (255, 0, 200), 2)
        texto = (f"{n}:" if numeros else "") + CLAVES_DIBUJO[c["clase"]] + ("?" if c["dudas"] else "")
        yt = max(16, y1 - 5)
        cv2.putText(out, texto, (x1, yt), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 0, 0), 4)
        cv2.putText(out, texto, (x1, yt), cv2.FONT_HERSHEY_SIMPLEX, 0.7, color, 2)
    if escala != 1:
        out = cv2.resize(out, (int(out.shape[1] * escala), int(out.shape[0] * escala)), interpolation=cv2.INTER_AREA)
    return out


def armar():
    sel = seleccion()
    partidos = cargar_json("partidos.json")
    correcciones = cargar_json("correcciones.json", {})
    fija_ruta = os.path.join(AQUI, "numeracion_fija.json")
    fija = cargar_json("numeracion_fija.json", {})
    descartar = set(cargar_json("descartar.json", []))
    os.makedirs(os.path.join(SALIDA, "vistas_previas"), exist_ok=True)
    os.makedirs(os.path.join(AQUI, "revision"), exist_ok=True)
    categorias = json.load(open(os.path.join(AQUI, "..", "lote_01", "_annotations.coco.json"),
                                encoding="utf-8"))["categories"]
    imagenes, anotaciones, dudosas, resumen = [], [], [], []
    for n_img, f in enumerate(sel.sort_values("archivo").itertuples()):
        ar = f.archivo
        if ar in descartar or not os.path.exists(os.path.join(AQUI, "detecciones", ar[:-4] + ".csv")):
            continue
        cfg = config_partido(partidos, f.partido)
        im, cajas = etiquetar(ar, f.partido, cfg)
        if ar not in fija:
            fija[ar] = [dict(n=n, clase=c["clase"], caja=[round(v) for v in c["caja"]]) for n, c in enumerate(cajas)]
        cajas = aplicar_correcciones(ar, cajas, correcciones.get(ar), fija[ar])
        # numeracion de revision = la fija; las cajas agregadas a mano van al final
        id_img = len(imagenes)
        imagenes.append(dict(id=id_img, license=1, file_name=ar, height=H, width=W,
                             date_captured=time.strftime("%Y-%m-%dT%H:%M:%S+00:00")))
        for c in cajas:
            x1, y1, x2, y2 = c["caja"]
            anotaciones.append(dict(id=len(anotaciones) + 1, image_id=id_img, category_id=ID_COCO[c["clase"]],
                                    bbox=[round(x1, 1), round(y1, 1), round(x2 - x1, 1), round(y2 - y1, 1)],
                                    area=round((x2 - x1) * (y2 - y1), 1), iscrowd=0, segmentation=[]))
            if c["dudas"]:
                dudosas.append(dict(imagen=ar, partido=f.partido, clase=c["clase"], conf=round(c["conf"], 2),
                                    caja=[int(x1), int(y1), int(x2), int(y2)], motivo="; ".join(c["dudas"])))
        resumen.append(dict(imagen=ar, partido=f.partido, revisada=bool(correcciones.get(ar)),
                            **{k: sum(c["clase"] == k for c in cajas) for k in CLAVES_DIBUJO}))
        destino = os.path.join(SALIDA, ar)
        if not os.path.exists(destino):
            import shutil
            shutil.copyfile(os.path.join(AQUI, "cuadros", ar), destino)
        # vistas previas para el usuario (sin numeros) y para revisar a mano (con la numeracion fija)
        cv2.imwrite(os.path.join(SALIDA, "vistas_previas", ar), dibujar(im, cajas, numeros=False),
                    [cv2.IMWRITE_JPEG_QUALITY, 80])
        cv2.imwrite(os.path.join(AQUI, "revision", ar), dibujar_revision(im, cajas, fija[ar]),
                    [cv2.IMWRITE_JPEG_QUALITY, 85])
    json.dump(fija, open(fija_ruta, "w", encoding="utf-8"))
    coco = dict(info=dict(year=time.strftime("%Y"), version="1",
                          description="futbol-bot lote_02_noche: pre-etiquetado (modelo actual) + reglas + revision a mano",
                          contributor="", url="", date_created=time.strftime("%Y-%m-%dT%H:%M:%S+00:00")),
                licenses=[dict(id=1, url="", name="privado")], categories=categorias,
                images=imagenes, annotations=anotaciones)
    ruta = os.path.join(SALIDA, "_annotations.coco.json")
    json.dump(coco, open(ruta + ".tmp", "w", encoding="utf-8"), ensure_ascii=False)
    os.replace(ruta + ".tmp", ruta)
    dd = pd.DataFrame(dudosas, columns=["imagen", "partido", "clase", "conf", "caja", "motivo"])
    dd.to_csv(os.path.join(SALIDA, "dudosas.csv"), index=False, encoding="utf-8-sig")
    rs = pd.DataFrame(resumen)
    rs["dudas"] = rs.imagen.map(dd.groupby("imagen").size()).fillna(0).astype(int)
    rs.to_csv(os.path.join(AQUI, "resumen_imagenes.csv"), index=False)
    with open(os.path.join(SALIDA, "revisar_primero.txt"), "w", encoding="utf-8") as fh:
        fh.write("Imagenes ordenadas por cantidad de cajas dudosas (las de arriba primero). Detalle en dudosas.csv\n")
        fh.write("'revisada' = ya la revise a mano en mosaicos.\n\n")
        for r in rs.sort_values(["dudas", "imagen"], ascending=[False, True]).itertuples():
            if r.dudas == 0:
                continue
            motivos = sorted(set("; ".join(dd[dd.imagen == r.imagen].motivo).split("; ")))
            fh.write(f"{r.dudas:2d}  {r.imagen}{'  (revisada)' if r.revisada else ''}   ({', '.join(motivos)[:300]})\n")
    cuenta = pd.Series([a["category_id"] for a in anotaciones]).map({c["id"]: c["name"] for c in categorias})
    print("Cajas por clase:", cuenta.value_counts().to_dict())
    print(f"Listo: {len(imagenes)} imagenes, {len(anotaciones)} cajas, {len(dudosas)} dudosas")


def dibujar_revision(im, cajas, fija):
    """Vista para revisar a mano: cada caja con su numero FIJO (el que usan las correcciones)."""
    out = im.copy()
    usados = set()
    for c in cajas:
        n = None
        for x in fija:
            if x["n"] not in usados and iou(c["caja"], x["caja"])[0] > 0.5:
                n = x["n"]
                break
        if n is not None:
            usados.add(n)
        x1, y1, x2, y2 = [int(v) for v in c["caja"]]
        color = COLORES_DIBUJO[c["clase"]]
        cv2.rectangle(out, (x1, y1), (x2, y2), color, 2)
        if c["dudas"]:
            cv2.rectangle(out, (x1 - 4, y1 - 4), (x2 + 4, y2 + 4), (255, 0, 200), 2)
        texto = (f"{n}:" if n is not None else "+") + CLAVES_DIBUJO[c["clase"]] + ("?" if c["dudas"] else "")
        yt = max(18, y1 - 5)
        cv2.putText(out, texto, (x1, yt), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 0, 0), 5)
        cv2.putText(out, texto, (x1, yt), cv2.FONT_HERSHEY_SIMPLEX, 0.8, color, 2)
    return out


if __name__ == "__main__":
    if sys.argv[1:] == ["colores"]:
        colores()
    elif sys.argv[1:] == ["armar"]:
        armar()
    else:
        print(__doc__)



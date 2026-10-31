"""Paso 6 del tracking: unir tramos del mismo jugador y escribir cache/NOMBRE/tracks.parquet.

Cada tramo (tracklet) tiene: apariencia (DINOv2 + SigLIP), color de camiseta, dorsal y
nombre leidos (votados), y posicion al empezar/terminar en coordenadas "estabilizadas"
(compensando el paneo de la camara). Se agrupan tramos con clustering aglomerativo y
restricciones:
  - dos tramos que estan en pantalla al mismo tiempo NO pueden ser la misma persona
  - camisetas de color muy distinto NO pueden ser la misma persona
  - dorsales (o nombres) leidos con seguridad y distintos NO pueden ser la misma persona
  - mismo dorsal + mismo color de camiseta: se unen primero
  - si el hueco entre tramos es corto, la posicion tiene que ser alcanzable corriendo

Uso: python pipeline/tracking/identidad.py NOMBRE [--metodo botsort]
"""
import argparse, json, os
from collections import Counter, defaultdict
import numpy as np
import pandas as pd
from comun_tracking import CACHE, trabajo, leer_meta, leer_movimiento, acumulado, a_mundo, leer_cortes

# --- Ajustes ---
PERSONA_MIN = 0.5      # puntaje SigLIP "es una persona": menos es palmera, auto, cartel...
LARGO_MIN = 0.25       # segundos minimos de un tramo para tomarlo en cuenta
SOLAPE_MAX = 0         # cuadros que dos tramos pueden coexistir y aun ser la misma persona
CAMISETA_MIN = 0.45    # parecido minimo del color de camiseta (SigLIP) para ser la misma persona
CROMA_MAX = 30         # distancia maxima en a,b (Lab) del color mediano de camiseta
MARGEN_CORTE = 15      # cuadros alrededor de un corte de tramo donde no se usan lecturas de dorsal
LECTURA_CROMA = 20     # una lectura de dorsal cuenta solo si su recorte tiene el color del tramo
LECTURA_TAPADO = 0.15  # fraccion maxima de la caja tapada por otra persona para usar su lectura
SUELTO_CROMA = 30      # un recorte suelto con color a esta distancia del tramo se saca del tramo
CORTE_CROMA = 40       # cambio de color a,b (Lab) dentro de un tramo que obliga a cortarlo
CAMISETA_DORSAL = 0.6   # parecido de camiseta minimo para que un mismo dorsal sume
CORTE_CAMISETA = 0.4   # si dentro de un tramo la camiseta cambia tanto (parecido < esto), se corta
UMBRAL_CERCA = 0.80    # parecido minimo si el movimiento confirma y el hueco es < 1 s
UMBRAL_CERCA_2 = 0.86  # idem con hueco de 1 a 2 s
UMBRAL_DORSAL = 0.75   # parecido minimo si ademas tienen el mismo dorsal
APP_PROMEDIO_MIN = 0.80  # parecido promedio minimo entre todos los tramos de dos grupos que se unen
UMBRAL_LEJOS = 0.93   # parecido minimo sin ayuda del movimiento (jugador que sale y vuelve)
HUECO_MOV = 2.5        # segundos: hasta aca se usa la posicion para unir/descartar
VEL_MAX = 5.0          # alturas de persona por segundo (~9 m/s) que puede correr un jugador
DORSAL_VOTOS = 3       # cuadros distintos minimos con el dorsal leido para creerlo
DORSAL_CONF = 0.6      # confianza OCR minima de esas lecturas
ZONA_MARCADOR = (760, 160)  # partidos editados (1080p): cajas enteras dentro de x<760, y<160 son el marcador
                            # en pantalla (ver pipeline/evaluacion/marcador.py: zona de 760x170)
DURACION_ID = 1.0      # grupos mas cortos que esto y sin dorsal quedan sin jugador_id (NaN)


def votar(lect, tipo):
    """Dorsal (o nombre) de cada tramo: el texto con mas confianza sumada, si es claro."""
    res = {}
    for tid, g in lect[lect.tipo == tipo].groupby("track_id"):
        if tipo == "nombre":
            # juntar variantes de un mismo nombre (ERICH / ERICHM / ERICM) en la mas leida
            g = g.copy()
            orden = g.groupby("texto").conf.sum().sort_values(ascending=False).index
            canon = {}
            for x in orden:
                canon[x] = next((c for c in canon.values() if nombres_compatibles(x, c)), x)
            g["texto"] = g.texto.map(canon)
        suma = g.groupby("texto").conf.sum().sort_values(ascending=False)
        mejor = suma.index[0]
        # el dorsal solo cuenta si se leyo en varios cuadros distintos con buena confianza
        # (3 cuadros con conf >= 0.6, o 2 cuadros muy claros con conf >= 0.85)
        buenas = g[(g.texto == mejor) & (g.conf >= DORSAL_CONF)]
        muy_claras = g[(g.texto == mejor) & (g.conf >= 0.85)]
        claro = buenas.frame.nunique() >= DORSAL_VOTOS or muy_claras.frame.nunique() >= 2
        if claro and suma.iloc[0] >= 0.6 * suma.sum():
            res[tid] = (mejor, float(suma.iloc[0]), int(buenas.frame.nunique()))
    return res


def nombres_compatibles(a, b):
    """ERICH y ERICHM son el mismo nombre (uno empieza como el otro, o difieren en 1 letra)."""
    if a.startswith(b) or b.startswith(a):
        return True
    if len(a) == len(b) and sum(x != y for x, y in zip(a, b)) <= 1:
        return True
    return False


def trozos_nombre(lect):
    """Trozos de 3 letras que se repiten en las lecturas de nombre de cada tramo.
    El OCR lee KEVINRONALDQ, RONALDO, KEVIN...: comparar trozos aguanta mejor esos errores."""
    res = {}
    for tid, g in lect[(lect.tipo == "nombre") & (lect.conf >= 0.4)].groupby("track_id"):
        c = Counter()
        for txt in g.texto:
            c.update(set(txt[k:k + 3] for k in range(len(txt) - 2)))
        fuertes = {x for x, n in c.items() if n >= 2}
        if fuertes:
            res[tid] = fuertes
    return res


def numeros_parecidos(a, b):
    """Confusiones tipicas del OCR: 15/75, 4/14 (un digito tapado), 1/7."""
    if a.endswith(b) or b.endswith(a):
        return True
    if len(a) == len(b):
        dif = [(x, y) for x, y in zip(a, b) if x != y]
        return len(dif) == 1 and set(dif[0]) <= {"1", "7"}
    return False


def punto_de_corte(c, ab):
    """Donde cortar un tramo (indice del primer recorte de la 2a parte) o None.
    c: colores SigLIP por recorte, ab: color a,b (Lab) por recorte, en orden de tiempo."""
    n = len(c)
    # 1) Lab (a,b): rojo vs rayas verde/blanco (distancia ~55), amarillo vs rojo, etc.
    #    Se corta SIEMPRE que cambie claro (minimo 2 recortes por lado: 1 solo es ruido).
    mejor, s_mejor = 0.0, None
    for s in range(2, n - 1):
        izq, der = ab[:s], ab[s:]
        d = float(np.linalg.norm(np.nanmedian(izq, axis=0) - np.nanmedian(der, axis=0)))
        if d > CORTE_CROMA and d - CORTE_CROMA > mejor:
            mejor, s_mejor = d - CORTE_CROMA, s
    if s_mejor is not None:
        return s_mejor
    # 2) distribucion de colores SigLIP (minimo 3 recortes por lado)
    if n < 6:
        return None
    mejor, s_mejor = 1.0, None
    for s in range(3, n - 2):
        d = float(np.minimum(c[:s].mean(0), c[s:].mean(0)).sum())
        if d < mejor:
            mejor, s_mejor = d, s
    return s_mejor if mejor < CORTE_CAMISETA else None


def cortar_cambios(t, r, lect, camiseta, color):
    """El tracker a veces pasa un tramo de una persona a otra (cruces, paneos).
    Si el color de camiseta cambia claramente a mitad de tramo, se corta en dos."""
    t, r, lect = t.copy(), r.copy(), lect.copy()
    nuevo = int(t.track_id.max()) + 1
    cortes = 0
    # cola de tramos por revisar: cada mitad cortada se vuelve a revisar (puede haber varios cambios)
    pendientes = sorted(r.track_id.unique())
    while pendientes:
        tid = pendientes.pop(0)
        idx = np.where(r.track_id.values == tid)[0]
        idx = idx[np.argsort(r.frame.values[idx])]
        ok = (r.tapado.values[idx] < 0.5) & ~np.isnan(color[idx, 1:3]).any(axis=1)
        idx = idx[ok]
        if len(idx) < 2:
            continue
        s_mejor = punto_de_corte(camiseta[idx], color[idx, 1:3])
        if s_mejor is not None:
            f = r.frame.values[idx[s_mejor]]
            t.loc[(t.track_id == tid) & (t.frame >= f), "track_id"] = nuevo
            r.loc[(r.track_id == tid) & (r.frame >= f), "track_id"] = nuevo
            lect.loc[(lect.track_id == tid) & (lect.frame >= f), "track_id"] = nuevo
            # cerca del punto de cambio la caja tiene a las dos personas: esos dorsales no sirven
            lect = lect[~(lect.track_id.isin([tid, nuevo]) & ((lect.frame - f).abs() <= MARGEN_CORTE))]
            pendientes += [tid, nuevo]
            nuevo += 1
            cortes += 1
    print(f"Tramos cortados por cambio de color de camiseta: {cortes}")

    # Recortes sueltos de OTRA camiseta dentro de un tramo (el tracker se paso un instante a otra
    # persona; con 1 solo recorte no se puede cortar): se sacan esas filas del tramo y sus lecturas.
    quitar_t, quitar_r, quitar_l = [], [], set()
    for tid in r.track_id.unique():
        idx = np.where(r.track_id.values == tid)[0]
        idx = idx[np.argsort(r.frame.values[idx])]
        ab = color[idx, 1:3]
        valido = ~np.isnan(ab).any(axis=1) & (r.tapado.values[idx] < 1.0)
        base = valido & (r.tapado.values[idx] < 0.5)
        if base.sum() < 3:
            continue
        med = np.nanmedian(ab[base], axis=0)
        raro = valido & (np.linalg.norm(ab - med, axis=1) > SUELTO_CROMA)
        if not raro.any():
            continue
        fr = r.frame.values[idx]
        quitar_r += list(idx[raro])
        quitar_l |= {(tid, f) for f in fr[raro]}
        # filas del tramo cuyo recorte mas cercano es uno de los raros
        filas = np.where(t.track_id.values == tid)[0]
        cerca = np.abs(t.frame.values[filas][:, None] - fr[None, :]).argmin(axis=1)
        quitar_t += list(filas[raro[cerca]])
    t = t.drop(t.index[quitar_t])
    r.loc[r.index[quitar_r], "track_id"] = -1
    lect = lect[[(a, b) not in quitar_l for a, b in zip(lect.track_id, lect.frame)]]
    print(f"Recortes sueltos de otra camiseta sacados de sus tramos: {len(quitar_r)} ({len(quitar_t)} filas)")
    return t, r, lect


def lecturas_coherentes(lect, r, color):
    """Un dorsal leido en un recorte cuyo color no es el del tramo es de OTRA persona que pasa
    por delante (ej. el rojo #23 tapando a uno de rayas): esa lectura no cuenta."""
    ab = color[:, 1:3]
    med = {}
    for tid in r.track_id.unique():
        s = (r.track_id.values == tid) & (r.tapado.values < 0.5) & ~np.isnan(ab).any(axis=1)
        if s.sum() >= 3:
            med[tid] = np.median(ab[s], axis=0)
    dist = {}
    for i, (tid, f) in enumerate(zip(r.track_id.values, r.frame.values)):
        if tid in med and not np.isnan(ab[i]).any():
            dist[(tid, f)] = float(np.linalg.norm(ab[i] - med[tid]))
    # y si otra persona se mete en la caja (tapado), el numero puede ser del otro (ej. #23 rojo
    # asomando al borde de la caja de uno de rayas): solo cuentan recortes casi sin tapar
    tapado = dict(zip(zip(r.track_id.values, r.frame.values), r.tapado.values))
    ok = [dist.get((a, b), 0.0) <= LECTURA_CROMA and tapado.get((a, b), 0.0) <= LECTURA_TAPADO
          for a, b in zip(lect.track_id, lect.frame)]
    print(f"Lecturas de dorsal/nombre descartadas por color distinto al del tramo: {len(ok) - sum(ok)}")
    return lect[ok]


def parecido_camiseta(a, b):
    """1 = misma distribucion de colores de camiseta, 0 = nada en comun.
    Las dos clases "a rayas" (11 y 12) cuentan a medias entre si."""
    p = float(np.minimum(a, b).sum())
    return p + 0.5 * float(min(a[11], b[12]) + min(a[12], b[11]))


def cos(a, b):
    return float(a @ b / (np.linalg.norm(a) * np.linalg.norm(b) + 1e-9))


# roles de la etapa 4 que no pueden ser la misma persona (banca y espectador se tratan igual)
GRUPO_ROL = {"equipo1": "e1", "equipo2": "e2", "arquero1": "a1", "arquero2": "a2", "arbitro": "arb",
             "banca": "fuera", "espectador": "fuera"}
ROL_MAYORIA = 0.6  # el rol de un tramo se cree si al menos esta fraccion de sus filas lo dice


def roles_por_tramo(nombre, t):
    """Si existe cache/NOMBRE/roles.parquet (etapa 4, una fila por deteccion), rol mayoritario de cada tramo."""
    ruta = os.path.join(CACHE, nombre, "roles.parquet")
    if not os.path.exists(ruta):
        return {}
    ro = pd.read_parquet(ruta)
    if "frame" not in ro.columns:
        return {}
    ro = ro[ro.rol.isin(GRUPO_ROL)][["frame", "x1", "y1", "rol"]].copy()
    for c in ("x1", "y1"):
        ro[c] = ro[c].round(1)
    tt = t[["frame", "x1", "y1", "track_id"]].copy()
    for c in ("x1", "y1"):
        tt[c] = tt[c].round(1)
    m = tt.merge(ro.drop_duplicates(["frame", "x1", "y1"]), on=["frame", "x1", "y1"], how="inner")
    res = {}
    for tid, g in m.groupby("track_id"):
        v = g.rol.map(GRUPO_ROL).value_counts()
        if len(g) >= 5 and v.iloc[0] >= ROL_MAYORIA * len(g):
            res[tid] = g.rol[g.rol.map(GRUPO_ROL) == v.index[0]].iloc[0]
    print(f"Roles de la etapa 4: {len(res)} tramos con rol claro (de {t.track_id.nunique()})")
    return res


EN_CANCHA_MIN = 0.3  # grupos con menos de esta fraccion de filas con los pies en la cancha: sin jugador_id


def grupos_fuera_de_cancha(nombre, t, resumen):
    """Si existe cache/NOMBRE/en_cancha.parquet (frame, x1, y1, x2, y2, en_cancha), indices de los grupos
    que casi nunca pisan la cancha (banca, publico): no reciben jugador_id."""
    ruta = os.path.join(CACHE, nombre, "en_cancha.parquet")
    if not os.path.exists(ruta):
        return set()
    ec = pd.read_parquet(ruta)[["frame", "x1", "y1", "en_cancha"]].copy()
    tt = t[["frame", "x1", "y1", "track_id"]].copy()
    for d in (ec, tt):
        d["x1"] = d.x1.round(1)
        d["y1"] = d.y1.round(1)
    m = tt.merge(ec.drop_duplicates(["frame", "x1", "y1"]), on=["frame", "x1", "y1"], how="inner")
    frac = m.groupby("track_id").en_cancha.agg(["sum", "size"])
    fuera = set()
    for i, g in enumerate(resumen):
        f = frac[frac.index.isin(g["miembros"])]
        if f["size"].sum() > 0 and f["sum"].sum() / f["size"].sum() < EN_CANCHA_MIN:
            fuera.add(i)
    print(f"en_cancha.parquet: {len(fuera)} grupos fuera de la cancha quedan sin jugador_id")
    return fuera


def main(nombre, metodo):
    meta = leer_meta(nombre)
    fps = meta["fps"]
    c0 = meta["cuadro_inicio"]
    tr = trabajo(nombre)
    t = pd.read_parquet(os.path.join(tr, f"tracklets_{metodo}.parquet"))
    r = pd.read_parquet(os.path.join(tr, "recortes.parquet"))
    z = np.load(os.path.join(tr, "apariencia.npz"))
    lect = pd.read_parquet(os.path.join(tr, "lecturas.parquet"))
    M = acumulado(leer_movimiento(nombre))

    r["persona"] = z["persona"]
    z = dict(z)
    # SigLIP confunde blanco con gris: se suman. (Las franjas verde/blanco y rojo/negro tambien se
    # confunden, pero una camiseta roja con mangas blancas sale "rojo/negro": eso se trata en parecido_camiseta)
    cam = z["camiseta"].astype(np.float32).copy()
    cam[:, 0] += cam[:, 9]; cam[:, 9] = 0
    z["camiseta"] = cam
    # Partidos editados: lo que cae dentro del marcador en pantalla no es una persona
    if not os.path.basename(meta["video"]).upper().startswith("IMG_"):
        dentro = lambda d: (d.x2 <= ZONA_MARCADOR[0]) & (d.y2 <= ZONA_MARCADOR[1])
        antes = len(t)
        t = t[~dentro(t)].copy()
        en_marcador = set(zip(r.track_id[dentro(r)], r.frame[dentro(r)]))
        lect = lect[[(a, b) not in en_marcador for a, b in zip(lect.track_id, lect.frame)]]  # "2-0" no es dorsal
        r.loc[dentro(r), "persona"] = np.nan  # no se borran filas: r esta alineado con apariencia.npz
        r.loc[dentro(r), "tapado"] = 1.0
        print(f"Cajas dentro del marcador en pantalla descartadas: {antes - len(t)}")
    t, r, lect = cortar_cambios(t, r, lect, z["camiseta"], z["color"])
    r.to_parquet(os.path.join(tr, "recortes_final.parquet"), index=False)  # con los ids ya cortados (para mosaico.py)
    bueno = (r.tapado.values < 0.2) & (~r.borde.values)
    lect = lecturas_coherentes(lect, r, z["color"])
    dorsal = votar(lect, "numero")
    nombre_cam = votar(lect, "nombre")
    trozos = trozos_nombre(lect)
    cortes = leer_cortes(nombre, meta["cuadro_fin"] - c0)
    rol_tramo = roles_por_tramo(nombre, t)

    # 1) Resumen de cada tramo
    info = {}
    for tid, g in t.groupby("track_id"):
        g = g.sort_values("frame")
        sel = (r.track_id.values == tid)
        selb = sel & bueno
        if selb.sum() < 2:
            selb = sel & np.isfinite(r.persona.values)  # todo menos recortes del marcador
        persona = float(np.nanmean(r.persona.values[sel])) if np.isfinite(r.persona.values[sel]).any() else np.nan
        dur = (g.frame.iloc[-1] - g.frame.iloc[0] + 1) / fps
        if np.isnan(persona):
            valido = g.conf.mean() >= 0.3  # persona chica y lejana: se confia en el detector
        else:
            valido = persona >= PERSONA_MIN
        valido = valido and dur >= LARGO_MIN

        def pos(filas):  # pie (centro abajo) en coordenadas estabilizadas + alto de la caja
            p = []
            for x in filas.itertuples():
                p.append(a_mundo(M[x.frame - c0], np.array([[(x.x1 + x.x2) / 2, x.y2]]))[0])
            return np.median(p, axis=0), float((filas.y2 - filas.y1).median())
        p_ini, h_ini = pos(g.head(5))
        p_fin, h_fin = pos(g.tail(5))
        info[tid] = dict(
            ini=int(g.frame.iloc[0]), fin=int(g.frame.iloc[-1]), n=len(g), dur=dur, valido=bool(valido),
            persona=persona,
            dino=z["dino"][selb].astype(np.float32).mean(0) if selb.any() else None,
            siglip=z["siglip"][selb].astype(np.float32).mean(0) if selb.any() else None,
            camiseta=z["camiseta"][selb].mean(0) if selb.any() else None,
            croma=np.nanmedian(z["color"][selb][:, 1:3], axis=0) if selb.any() else None,
            p_ini=p_ini, h_ini=h_ini, p_fin=p_fin, h_fin=h_fin,
            numero=dorsal.get(tid), nombre=nombre_cam.get(tid), trozos=trozos.get(tid, set()),
            frames=set(g.frame.values), rol=rol_tramo.get(tid),
        )
    validos = [k for k, v in info.items() if v["valido"]]
    print(f"Tramos: {len(info)}, validos (persona y >= {LARGO_MIN}s): {len(validos)}")

    # 2) Puntaje entre pares de tramos (None = no pueden ser la misma persona)
    detalle = []

    def par(i, j):
        a, b = info[i], info[j]
        if len(a["frames"] & b["frames"]) > SOLAPE_MAX:
            return None
        ok_app = a["dino"] is not None and b["dino"] is not None
        app = 0.5 * cos(a["dino"], b["dino"]) + 0.5 * cos(a["siglip"], b["siglip"]) if ok_app else 0.80
        # camiseta: parecido entre las distribuciones de color (1 = igual, 0 = nada en comun)
        cam = parecido_camiseta(a["camiseta"], b["camiseta"]) if ok_app else 1.0
        primero, segundo = (a, b) if a["ini"] <= b["ini"] else (b, a)
        hueco = max(0, segundo["ini"] - primero["fin"]) / fps
        dist = np.linalg.norm(primero["p_fin"] - segundo["p_ini"]) / max(1, (primero["h_fin"] + segundo["h_ini"]) / 2)
        detalle.append(dict(i=i, j=j, cam=cam, app=app, hueco=hueco, dist=dist))
        if cam < CAMISETA_MIN:
            return None  # otro equipo / arbitro / arquero
        if ok_app and np.linalg.norm(a["croma"] - b["croma"]) > CROMA_MAX:
            return None  # color (sin contar el brillo) muy distinto: rojo vs rayas verde/blanco
        bonus = 0.0
        if a["numero"] and b["numero"]:
            na, nb = a["numero"][0], b["numero"][0]
            # el mismo dorsal puede estar en los dos equipos: solo cuenta si la camiseta tambien se parece
            if na == nb and cam >= CAMISETA_DORSAL:
                bonus += 1.0
            elif numeros_parecidos(na, nb) and cam >= CAMISETA_DORSAL:
                bonus += 0.5  # 15 leido como 75, etc.
            elif min(a["numero"][2], b["numero"][2]) >= 3:
                return None  # dos dorsales bien leidos y distintos
        # el nombre leido es mas ruidoso (CAMP / MODRIC en la misma camiseta): solo suma, no prohibe
        if len(a["trozos"] & b["trozos"]) >= 2:
            bonus += 0.5
        # movimiento: solo para huecos cortos (el error de la camara acumulado crece con el tiempo)
        if a["rol"] and b["rol"] and GRUPO_ROL[a["rol"]] != GRUPO_ROL[b["rol"]]:
            return None  # la etapa 4 (equipos) dice que son de grupos distintos
        umbral = UMBRAL_LEJOS
        # con un cambio de plano en el medio la posicion en pantalla no dice nada
        hay_corte = cortes[max(0, primero["fin"] - c0 + 1):max(0, segundo["ini"] - c0 + 1)].any()
        if hueco <= HUECO_MOV and not hay_corte:
            if dist > 1.0 + VEL_MAX * hueco:
                return None  # no alcanza a llegar corriendo
            if dist < 1.0 + 1.0 * hueco:
                umbral = UMBRAL_CERCA if hueco <= 1.0 else UMBRAL_CERCA_2
        if bonus >= 1.0:
            umbral = min(umbral, UMBRAL_DORSAL)
        return (app + bonus - umbral, app)  # puntaje >= 0: se pueden unir

    puntaje = {}
    for x in range(len(validos)):
        for y in range(x + 1, len(validos)):
            i, j = validos[x], validos[y]
            puntaje[(i, j)] = puntaje[(j, i)] = par(i, j)
    pares = pd.DataFrame(detalle)
    if len(pares):
        pares["res"] = [puntaje[(i, j)][0] if puntaje[(i, j)] else -9 for i, j in zip(pares.i, pares.j)]
    pares.to_parquet(os.path.join(tr, "pares.parquet"), index=False)

    # 3) Clustering aglomerativo con restricciones.
    # Dos grupos se unen si su mejor par de tramos lo permite (enlace simple), ningun par
    # lo prohibe (mismo cuadro, otra camiseta, otro dorsal) y el parecido promedio no es bajo.
    grupos = {i: [i] for i in validos}

    def entre(ga, gb):
        vals, apps = [], []
        for i in ga:
            for j in gb:
                p = puntaje[(i, j)]
                if p is None:
                    return None
                vals.append(p[0])
                apps.append(p[1])
        if np.mean(apps) < APP_PROMEDIO_MIN:
            return None
        return max(vals)

    # puntaje entre grupos guardado; al unir dos grupos solo se recalcula lo del grupo nuevo
    claves = list(grupos)
    cache = {}
    for x in range(len(claves)):
        for y in range(x + 1, len(claves)):
            s = entre(grupos[claves[x]], grupos[claves[y]])
            if s is not None and s >= 0:
                cache[(claves[x], claves[y])] = s
    uniones = []
    while cache:
        (a, b), mejor = max(cache.items(), key=lambda kv: kv[1])
        uniones.append((a, b, round(float(mejor), 3)))
        grupos[a] += grupos.pop(b)
        cache = {k: v for k, v in cache.items() if a not in k and b not in k}
        for c in grupos:
            if c != a:
                s = entre(grupos[a], grupos[c])
                if s is not None and s >= 0:
                    cache[(a, c)] = s

    # 4) Asignar jugador_id (los grupos mas largos primero) y dorsal del grupo
    resumen = []
    for miembros in grupos.values():
        dur = sum(info[m]["dur"] for m in miembros)
        votos, votos_nom = Counter(), Counter()
        for m in miembros:
            if info[m]["numero"]:
                votos[info[m]["numero"][0]] += info[m]["numero"][1]
            if info[m]["nombre"]:
                votos_nom[info[m]["nombre"][0]] += info[m]["nombre"][1]
        num = votos.most_common(1)[0] if votos else (None, 0)
        nom = votos_nom.most_common(1)[0][0] if votos_nom else None
        resumen.append(dict(miembros=sorted(miembros), dur=dur, numero=num[0], num_conf=num[1], nombre=nom))
    resumen.sort(key=lambda x: -x["dur"])
    fuera = grupos_fuera_de_cancha(nombre, t, resumen)
    jugador = {}
    k = 0
    for i, g in enumerate(resumen):
        if (g["dur"] < DURACION_ID and g["numero"] is None) or i in fuera:
            g["jugador_id"] = None  # muy corto, o gente que esta fuera de la cancha (en_cancha.parquet)
            continue
        k += 1
        g["jugador_id"] = k
        for m in g["miembros"]:
            jugador[m] = (k, g["numero"], g["num_conf"], g["nombre"])

    # 5) Escribir tracks.parquet: solo tramos validos (persona); los demas se descartan
    out = t[t.track_id.isin(validos)].copy()
    out["jugador_id"] = out.track_id.map(lambda x: jugador.get(x, (np.nan,))[0]).astype(float)
    out["numero"] = out.track_id.map(lambda x: jugador.get(x, (np.nan, None))[1])
    out["numero"] = pd.to_numeric(out["numero"], errors="coerce")
    tope = max([g["num_conf"] for g in resumen] + [1])
    out["num_conf"] = out.track_id.map(lambda x: jugador.get(x, (0, 0, 0))[2] if x in jugador else np.nan) / tope
    out["nombre_camiseta"] = out.track_id.map(lambda x: jugador.get(x, (0, 0, 0, None))[3])
    # misma persona dos veces en un cuadro (solape corto entre tramos unidos): queda la mas segura
    out = out.sort_values("conf", ascending=False)
    dup = out.jugador_id.notna() & out.duplicated(["frame", "jugador_id"])
    # control: con SOLAPE_MAX = 0 un jugador_id nunca deberia estar dos veces en el mismo cuadro
    print(f"Control: filas con el mismo jugador_id dos veces en un cuadro: {int(dup.sum())}")
    out = out[~dup].sort_values(["frame", "track_id"]).reset_index(drop=True)
    destino = os.path.join(CACHE, nombre, "tracks.parquet")
    out.to_parquet(destino, index=False)

    with open(os.path.join(tr, "identidad.json"), "w", encoding="utf-8") as f:
        json.dump(dict(grupos=resumen, uniones=uniones), f, indent=1, default=str)
    con_id = [g for g in resumen if g["jugador_id"]]
    print(f"jugador_id distintos: {len(con_id)} (con dorsal: {sum(1 for g in con_id if g['numero'])})")
    for g in con_id:
        print(f"  jugador {g['jugador_id']:2d}: {g['dur']:5.1f}s  dorsal {g['numero'] or '-':>3}  nombre {g['nombre'] or '-':8s}"
              f" tramos {g['miembros']}")
    print("Escrito:", destino)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("nombre")
    p.add_argument("--metodo", default="botsort")
    a = p.parse_args()
    main(a.nombre, a.metodo)

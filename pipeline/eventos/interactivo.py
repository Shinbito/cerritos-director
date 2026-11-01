"""Reporte interactivo (una pagina HTML sola, se abre con doble clic): resumen del partido + mapa de calor
y estadisticas por jugador, eligiendo de una lista.

Uso: python pipeline/eventos/interactivo.py NOMBRE [--planilla planilla.json] [--logos logos.json]
Escribe cache/NOMBRE/reporte.html. Necesita eventos.py corrido antes (estadisticas.json).

Jugadores: las identidades del tracking (jugador_id) se juntan por equipo + dorsal leido; las que no tienen
dorsal quedan como "sin numero" (solo se muestran las que estuvieron al menos MIN_SEG en pantalla).
planilla.json (opcional): {"equipo1": {"10": "Juan Perez", ...}, "equipo2": {...}}; con planilla, un dorsal que
no esta en la planilla de su equipo no se usa (lectura mala).
"""
import argparse, json, os, re, sys, unicodedata
import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from comun import CACHE, leer_meta
import eventos as E
import reporte as R

MIN_SEG = 20          # identidades sin dorsal con menos tiempo en pantalla que esto no se listan
LARGO, ANCHO = 28.0, 15.0
NX, NY = 14, 8        # grilla del mapa de calor: zonas de ~2 m (con medio metro salia muy pixelado y disperso)


def dorsal_por_quien(tracks):
    """quien ('j12' / 't340') -> dorsal mas leido (str) o None."""
    if "numero" not in tracks:
        return {}
    t = tracks.dropna(subset=["numero"])
    t = t.assign(quien=np.where(t["jugador_id"].notna(), "j" + t["jugador_id"].fillna(-1).astype(int).astype(str),
                                "t" + t["track_id"].astype(str)))
    return {q: str(int(g["numero"].mode().iloc[0])) for q, g in t.groupby("quien")}


TERCIOS = ["propio", "medio", "ataque"]
CARRILES = ["izquierda", "centro", "derecha"]


def zona(x, y, lado_defiende):
    """(tercio, carril) del punto (metros) visto por el equipo que defiende ese lado y ataca el otro.
    Mirando hacia el arco rival: izquierda/derecha del que ataca (y=0 es el lateral lejano de la camara)."""
    ataca_der = lado_defiende == "izq"
    avance = x if ataca_der else LARGO - x            # 0 = su propio fondo
    tercio = TERCIOS[min(2, max(0, int(avance / (LARGO / 3))))]
    lat = y if ataca_der else ANCHO - y                 # mirando al ataque, la izquierda es y chico si ataca a la der.
    carril = CARRILES[min(2, max(0, int(lat / (ANCHO / 3))))]
    return tercio, carril


def analisis_dt(ev, lados, eq_nombre, quien_txt, pos, clave, etiqueta_de, meta, fps):
    """Datos para el DT, por equipo: red de pases, perdidas (donde y quien), remates con la jugada que los armo,
    por donde ataca y por donde le hacen dano. Todo en metros de cancha (x 0-28, y 0-15)."""
    if len(lados) != 2:
        return {}
    otro = {"equipo1": "equipo2", "equipo2": "equipo1"}
    dentro = lambda x, y: pd.notna(x) and pd.notna(y) and -1 <= x <= LARGO + 1 and -1 <= y <= ANCHO + 1
    clip = lambda x, y: (round(float(min(max(x, 0), LARGO)), 1), round(float(min(max(y, 0), ANCHO)), 1))
    seg = lambda f: round((f - meta["cuadro_inicio"]) / fps, 1)
    res = {}
    for eq in ("equipo1", "equipo2"):
        res[eq] = dict(nombre=eq_nombre.get(eq, eq), defiende=lados[eq], red=[], nodos={}, perdidas=[], remates=[],
                       perdidas_zona={}, remates_carril={}, recibe_remates_carril={}, recupera_rival_zona={})
    # red de pases (completos, entre jugadores identificados)
    pares = {}
    for e in ev[(ev.tipo == "pase") & (ev.resultado == "completo")].itertuples():
        de, a = quien_txt(e.de, e.equipo), quien_txt(e.a, e.equipo)
        if de in ("?", "sin identificar") or a in ("?", "sin identificar") or de == a:
            continue
        pares[(e.equipo, de, a)] = pares.get((e.equipo, de, a), 0) + 1
    for (eq, de, a), n in sorted(pares.items(), key=lambda kv: -kv[1]):
        res[eq]["red"].append(dict(de=de, a=a, n=n))
    # posicion media de cada jugador (para dibujar la red)
    if pos is not None:
        p = pos.assign(etq=[etiqueta_de.get(clave(q, e), None) for q, e in zip(pos["quien"], pos["equipo"])])
        for (eq, etq), g in p.dropna(subset=["etq"]).groupby(["equipo", "etq"]):
            if eq in res and len(g) >= 3 * fps:
                res[eq]["nodos"][etq] = [round(float(g["mx"].median()), 1), round(float(g["my"].median()), 1)]
    # perdidas: el equipo que pierde es el contrario del que recupera
    for e in ev[(ev.tipo == "recuperacion") & ev.resultado.isin(["robo", "intercepcion"])].itertuples():
        perdio = otro.get(e.equipo)
        if perdio not in res or not dentro(e.x, e.y):
            continue
        x, y = clip(e.x, e.y)
        t, c = zona(x, y, lados[perdio])
        res[perdio]["perdidas"].append(dict(x=x, y=y, quien=quien_txt(e.de, perdio), seg=seg(e.frame),
                                            tipo="le quitaron la pelota" if e.resultado == "robo" else "pase cortado"))
        k = f"{t}|{c}"
        res[perdio]["perdidas_zona"][k] = res[perdio]["perdidas_zona"].get(k, 0) + 1
        res[e.equipo]["recupera_rival_zona"][k] = res[e.equipo]["recupera_rival_zona"].get(k, 0) + 1
    # remates con la jugada previa (desde que el equipo gano la pelota hasta el remate)
    filas = list(ev.itertuples())
    for i, e in enumerate(filas):
        if e.tipo != "remate" or e.equipo not in res:
            continue
        cadena = []
        for f in reversed(filas[:i]):
            if f.equipo != e.equipo or f.tipo in ("posesion_inicio", "recuperacion", "salida"):
                if f.tipo in ("posesion_inicio", "recuperacion") and f.equipo == e.equipo and dentro(f.x, f.y):
                    cadena.insert(0, dict(zip(("x", "y"), clip(f.x, f.y)), quien=quien_txt(f.a if f.tipo == "recuperacion" else f.de, e.equipo), que="gana la pelota"))
                break
            if f.tipo in ("pase", "conduccion") and dentro(f.x, f.y):
                cadena.insert(0, dict(zip(("x", "y"), clip(f.x, f.y)), quien=quien_txt(f.de, e.equipo), que=f.tipo))
            if len(cadena) >= 8:
                break
        x, y = clip(e.x, e.y) if dentro(e.x, e.y) else (None, None)
        punto = cadena[0] if cadena else (dict(x=x, y=y) if x is not None else None)
        carril = zona(punto["x"], punto["y"], lados[e.equipo])[1] if punto and punto.get("x") is not None else "?"
        res[e.equipo]["remates"].append(dict(x=x, y=y, seg=seg(e.frame), frame=int(e.frame), resultado=e.resultado,
                                             fuera_area=getattr(e, "zona", None) == "fuera",
                                             quien=quien_txt(e.de, e.equipo), cadena=cadena, carril=carril,
                                             pases=sum(1 for c in cadena if c["que"] == "pase")))
        res[e.equipo]["remates_carril"][carril] = res[e.equipo]["remates_carril"].get(carril, 0) + 1
        rival = otro[e.equipo]
        # el carril visto desde el rival que defiende: su izquierda es la derecha del que ataca
        espejo = {"izquierda": "derecha", "derecha": "izquierda"}.get(carril, carril)
        res[rival]["recibe_remates_carril"][espejo] = res[rival]["recibe_remates_carril"].get(espejo, 0) + 1
    # --- mas datos para el DT
    dur_min = max(1e-6, (meta["cuadro_fin"] - meta["cuadro_inicio"]) / fps / 60)
    for eq, r in res.items():
        rival = otro[eq]
        mios = ev[ev.equipo == eq]
        # 1) donde recupera la pelota (altura de la presion): tercio de cada recuperacion
        rec = [zona(*clip(f.x, f.y), lados[eq])[0] for f in mios[mios.tipo == "recuperacion"].itertuples() if dentro(f.x, f.y)]
        r["recupera_tercio"] = {t: rec.count(t) for t in TERCIOS}
        # 2) donde juega: pases por tercio (dominio territorial)
        pas = [zona(*clip(f.x, f.y), lados[eq])[0] for f in mios[mios.tipo == "pase"].itertuples() if dentro(f.x, f.y)]
        r["pases_tercio"] = {t: pas.count(t) for t in TERCIOS}
        # 3) contragolpes recibidos: perdio la pelota y el rival remato en <= 12 s
        contras = []
        for p in r["perdidas"]:
            rem = [x for x in res[rival]["remates"] if 0 <= x["seg"] - p["seg"] <= 12]
            if rem:
                contras.append(dict(seg=p["seg"], quien=p["quien"], x=p["x"], y=p["y"], remate_seg=rem[0]["seg"]))
        r["contragolpes_recibidos"] = contras
        # 4) velocidad de ataque: segundos entre ganar la pelota y rematar
        tiempos = []
        for x in r["remates"]:
            ini = [f for f in mios[mios.tipo.isin(["posesion_inicio", "recuperacion"])].itertuples() if seg(f.frame) <= x["seg"]]
            if ini:
                tiempos.append(x["seg"] - seg(ini[-1].frame))
        r["seg_hasta_remate"] = round(float(np.median(tiempos)), 1) if tiempos else None
        # 5) evolucion por bloques de 5 min: perdidas y pases errados (cansancio / desorden)
        bloques = {}
        for p in r["perdidas"]:
            b = int(p["seg"] // 300)
            bloques[b] = bloques.get(b, 0) + 1
        r["perdidas_por_bloque"] = [dict(desde_min=b * 5, perdidas=bloques.get(b, 0)) for b in range(int(dur_min // 5) + 1)]
        # 6) salida desde el arquero: pases del arquero y cuantos se pierden
        arq = [n for n in r["nodos"] if "rquero" in n] or []
        pa = ev[(ev.tipo == "pase") & (ev.equipo == eq)]
        del_arq = [f for f in pa.itertuples() if quien_txt(f.de, eq) in arq]
        if del_arq:
            r["salida_arquero"] = dict(pases=len(del_arq), errados=sum(f.resultado == "fallido" for f in del_arq))
        # 7) jugadores: pases que reciben (los mas buscados) y "conectores" (dan y reciben mucho)
        recibe, da = {}, {}
        for x in r["red"]:
            recibe[x["a"]] = recibe.get(x["a"], 0) + x["n"]
            da[x["de"]] = da.get(x["de"], 0) + x["n"]
        r["mas_buscados"] = sorted(recibe.items(), key=lambda kv: -kv[1])[:5]
        r["conectores"] = sorted(((k, da.get(k, 0) + recibe.get(k, 0)) for k in set(da) | set(recibe)), key=lambda kv: -kv[1])[:5]
    # conclusiones en texto simple
    for eq, r in res.items():
        txt = []
        rt = r["recupera_tercio"]
        if sum(rt.values()):
            alta = rt["ataque"] / sum(rt.values())
            txt.append(f"Presion: {round(100 * alta)}% de sus recuperaciones son en campo rival"
                       + (" (presiona alto)." if alta >= 0.3 else " (espera mas atras)."))
        if r["contragolpes_recibidos"]:
            txt.append(f"Contragolpes recibidos: {len(r['contragolpes_recibidos'])} perdidas terminaron en remate rival en menos de 12 s.")
        if r.get("salida_arquero") and r["salida_arquero"]["pases"] >= 5:
            s = r["salida_arquero"]
            txt.append(f"Salida desde el arquero: {s['pases']} pases, {s['errados']} errados.")
        if r["red"]:
            top = r["red"][0]
            txt.append(f"Sociedad que mas se repite: {top['de']} -> {top['a']} ({top['n']} pases).")
        if r["perdidas"]:
            quien = pd.Series([p["quien"] for p in r["perdidas"] if p["quien"] not in ("?", "sin identificar")])
            if len(quien):
                txt.append(f"Mas pelotas perdidas: {quien.value_counts().index[0]} ({quien.value_counts().iloc[0]}).")
            z = max(r["perdidas_zona"], key=r["perdidas_zona"].get)
            t, c = z.split("|")
            n, tot = r["perdidas_zona"][z], len(r["perdidas"])
            txt.append(f"Donde mas pierde la pelota: tercio {t}, carril {c} ({n} de {tot}).")
            propias = sum(v for k, v in r["perdidas_zona"].items() if k.startswith("propio"))
            if propias / tot >= 0.3:
                txt.append(f"Riesgo: {round(100 * propias / tot)}% de sus perdidas son en su propio tercio (cerca de su arco).")
        if r["recibe_remates_carril"]:
            c = max(r["recibe_remates_carril"], key=r["recibe_remates_carril"].get)
            txt.append(f"Por donde le hacen dano: el rival le arma mas remates por su carril {c}.")
        if r["remates"]:
            c = max(r["remates_carril"], key=r["remates_carril"].get)
            media = np.mean([x["pases"] for x in r["remates"]])
            txt.append(f"Sus remates nacen mas por el carril {c}; en promedio {media:.1f} pases antes de rematar.")
        r["conclusiones"] = txt
    return res


def main():
    p = argparse.ArgumentParser()
    p.add_argument("nombres", nargs="+", help="uno o varios analisis de cache/ (varios = una pestana por cada uno)")
    p.add_argument("--planilla", default=None)
    p.add_argument("--logos", default=None, help="JSON con las URL de los escudos local y visita")
    p.add_argument("--etiquetas", default=None, help="nombres de las pestanas separados por coma")
    p.add_argument("--salida", default=None, help="html de salida (por defecto cache/NOMBRE/reporte.html)")
    a = p.parse_args()
    logos = json.load(open(a.logos, encoding="utf-8")) if a.logos else None
    todos = [construir(n, a.planilla, logos=logos) for n in a.nombres]
    etiquetas = a.etiquetas.split(",") if a.etiquetas else [n.split("__")[1] if "__" in n else "normal" for n in a.nombres]
    for dat, et in zip(todos, etiquetas):
        dat["pestana"] = et.strip()
    ruta = a.salida or os.path.join(CACHE, a.nombres[0], "reporte.html")
    html = (PLANTILLA.replace("__NX__", str(NX)).replace("__NY__", str(NY))
            .replace("__DATOS__", json.dumps(todos, ensure_ascii=False).replace("<", "\\u003c")
                     .replace(">", "\\u003e").replace("&", "\\u0026")))
    open(ruta, "w", encoding="utf-8").write(html)
    for n, dat in zip(a.nombres, todos):
        con_num = sum(x["con_numero"] for x in dat["jugadores"])
        print(f"{n}: {len(dat['jugadores'])} jugadores ({con_num} con dorsal)")
    print(f"-> {ruta}")


def normalizar_planilla(v):
    """{"10": "Juan"} o [{"numero": 10, "nombre": "Juan"}, ...] -> {"10": "Juan"} (sin los que no tienen numero)."""
    if isinstance(v, list):
        v = {str(j.get("numero")): j.get("nombre", "") for j in v if isinstance(j, dict) and j.get("numero") not in (None, "")}
    return {str(k): n for k, n in (v or {}).items()}


def construir(nombre, ruta_planilla=None, logos=None):
    """Datos de un analisis (cache/NOMBRE/) para la pagina."""
    a = argparse.Namespace(nombre=nombre, planilla=ruta_planilla)
    d = os.path.join(CACHE, a.nombre)
    meta = leer_meta(a.nombre)
    fps = meta["fps"]
    est = json.load(open(os.path.join(d, "estadisticas.json"), encoding="utf-8"))
    partido = re.sub(r"_\d+s-(\d+|fin)s$", "", a.nombre.split("__")[0])
    if a.planilla is None:  # planillas/<partido>.json si existe (partido = nombre sin tramo ni variante)
        ruta = os.path.join(os.path.dirname(CACHE), "planillas", partido + ".json")
        a.planilla = ruta if os.path.exists(ruta) else None
    planilla = json.load(open(a.planilla, encoding="utf-8")) if a.planilla else {}
    eq_nombre = R.nombres_equipos(a.nombre)
    # El local puede ser equipo2: se usa la misma correspondencia que la planilla del sitio.
    nombre_local = planilla.get("_local") or partido.split("_vs_", 1)[0].replace("_", " ")
    # Los nombres del video vienen de un slug sin tildes; los del sitio pueden conservarlas.
    sin_tildes = lambda s: "".join(c for c in unicodedata.normalize("NFKD", str(s).casefold()) if not unicodedata.combining(c))
    loc = next((k for k, v in eq_nombre.items() if sin_tildes(v) == sin_tildes(nombre_local)), "equipo1")
    vis = "equipo2" if loc == "equipo1" else "equipo1"
    if logos is None:
        rutas = [os.path.splitext(a.planilla)[0] + ".logos.json"] if a.planilla else []
        rutas += [os.path.join(os.path.dirname(CACHE), "planillas", partido + ".logos.json")]
        ruta_logos = next((r for r in rutas if os.path.isfile(r)), None)
        logos = json.load(open(ruta_logos, encoding="utf-8")) if ruta_logos else {}
    escudos = {loc: logos.get("local"), vis: logos.get("visita")}
    if "local" in planilla or "visita" in planilla:  # planilla del sitio (worker): local/visita -> equipo1/equipo2
        planilla = {loc: planilla.get("local") or {}, vis: planilla.get("visita") or {}}
    planilla = {k: normalizar_planilla(v) for k, v in planilla.items() if not k.startswith("_")}
    sin_numeros = [eq for eq in ("equipo1", "equipo2") if planilla and not planilla.get(eq)]

    tracks, roles, pelota, cancha, en_cancha = E.cargar(a.nombre)
    jug = E.preparar_jugadores(tracks, roles, en_cancha)
    pos = E.a_metros(cancha, jug)
    dorsal = dorsal_por_quien(tracks)

    # cada identidad es de UN equipo (el de la mayoria de sus cuadros): si no, un mismo jugador aparece unos
    # segundos en el otro equipo cuando el color fallo
    equipo_de = pos.groupby("quien")["equipo"].agg(lambda s: s.value_counts().index[0]).to_dict() if pos is not None else {}
    # Arqueros: el equipo se decide por el ARCO donde se paran (no por el color: los dos arqueros pueden vestir
    # parecido, ej. Cuervos vs 3 Leches, los dos de rosado). El lado que defiende cada equipo sale de eventos
    # (con_cancha.lado_que_defiende, por donde esta su arquero la mayor parte del tiempo).
    import con_cancha as CC
    cc = CC.Cancha(a.nombre, CACHE)
    lados = CC.lado_que_defiende(cc, E.candidatos(jug, roles, en_cancha)) if cc.ok and pos is not None else {}
    if pos is not None and pos["arquero"].any():
        equipo_lado = {v: k for k, v in lados.items()}
        if len(equipo_lado) == 2:
            arq = pos.groupby("quien").agg(frac_arq=("arquero", "mean"), x=("mx", "median"))
            for q, f in arq[arq["frac_arq"] >= 0.5].iterrows():
                equipo_de[q] = equipo_lado["izq" if f["x"] < LARGO / 2 else "der"]
    if pos is not None:
        pos = pos.assign(equipo=pos["quien"].map(equipo_de))

    # Dos pedazos con el mismo dorsal solo se juntan si NUNCA estan en pantalla a la vez (son la misma persona).
    # Si coinciden mas de 1 s, son dos personas (dorsal mal leido en una): el pedazo mas largo se queda con el
    # numero y el otro queda aparte como "#N?" (dudoso). (Paso en Cuervos vs 3 Leches a 12 c/s: dos "#10" a la vez.)
    cuadros_de = tracks.dropna(subset=["jugador_id"]).groupby("jugador_id")["frame"].apply(set).to_dict()
    cuadros_de = {f"j{int(k)}": v for k, v in cuadros_de.items()}
    dudoso = set()
    por_num = {}
    for q, n in dorsal.items():
        por_num.setdefault((equipo_de.get(q), n), []).append(q)
    for qs in por_num.values():
        qs.sort(key=lambda q: -len(cuadros_de.get(q, ())))
        aceptados = set()
        for q in qs:
            fr = cuadros_de.get(q, set())
            if len(fr & aceptados) > fps:
                dudoso.add(q)
            else:
                aceptados |= fr

    def clave(quien, equipo):
        equipo = equipo_de.get(quien, equipo)
        n = dorsal.get(quien)
        if n is not None and planilla.get(equipo) and n not in planilla[equipo]:
            n = None  # dorsal que no esta en la planilla: lectura mala
        if n is not None and quien in dudoso:
            return f"{equipo}~{quien}?{n}"
        return f"{equipo}#{n}" if n is not None else f"{equipo}~{quien}"

    jugadores = {}
    # tiempo en pantalla y posiciones
    if pos is not None:
        pos = pos[pos["mx"].between(0, LARGO) & pos["my"].between(0, ANCHO)]
        for (quien, equipo), g in pos.groupby(["quien", "equipo"]):
            k = clave(quien, equipo)
            j = jugadores.setdefault(k, dict(equipo=k.split("#")[0].split("~")[0], grid=np.zeros((NY, NX)), cuadros=0, ids=set(),
                                             segundos_con_pelota=0.0, pases_completos=0, pases_fallidos=0,
                                             recuperaciones=0, perdidas=0, robos_sufridos=0, pelotas_afuera=0))
            h, _, _ = np.histogram2d(g["my"], g["mx"], bins=[NY, NX], range=[[0, ANCHO], [0, LARGO]])
            j["grid"] += h
            j["cuadros"] += len(g)
            j["ids"].add(quien)
    # estadisticas de eventos.py (por quien)
    for quien, s in est.get("jugadores", {}).items():
        k = clave(quien, s["equipo"])
        j = jugadores.setdefault(k, dict(equipo=k.split("#")[0].split("~")[0], grid=np.zeros((NY, NX)), cuadros=0, ids=set(),
                                         segundos_con_pelota=0.0, pases_completos=0, pases_fallidos=0,
                                         recuperaciones=0, perdidas=0, robos_sufridos=0, pelotas_afuera=0))
        for c in ("segundos_con_pelota", "pases_completos", "pases_fallidos", "recuperaciones", "perdidas",
                  "robos_sufridos", "pelotas_afuera"):
            j[c] += s.get(c, 0)
        j["ids"].add(quien)

    lista = []
    for k, j in jugadores.items():
        num = k.split("#", 1)[1] if "#" in k else None
        seg = j["cuadros"] / fps
        if seg < MIN_SEG:
            continue  # pedazos muy cortos (o lecturas sueltas de un dorsal): ruido
        nombre = planilla.get(j["equipo"], {}).get(num, "") if num else ""
        if num:
            etiqueta = f"#{num} {nombre}".strip()
        elif "?" in k:
            etiqueta = f"#{k.split('?')[1]}? (otra persona con el mismo dorsal leido)"
        else:
            etiqueta = f"sin numero ({sorted(j['ids'])[0]})"
        lista.append(dict(clave=k, equipo=j["equipo"], equipo_nombre=eq_nombre.get(j["equipo"], j["equipo"]),
                          etiqueta=etiqueta, con_numero=num is not None, seg_pantalla=round(seg),
                          seg_pelota=round(j["segundos_con_pelota"], 1), pases_ok=j["pases_completos"],
                          pases_mal=j["pases_fallidos"], recuperaciones=j["recuperaciones"], perdidas=j["perdidas"],
                          robos=j["robos_sufridos"], afuera=j["pelotas_afuera"],
                          piezas=len(j["ids"]), grid=np.round(j["grid"], 1).tolist()))
    lista.sort(key=lambda x: (x["equipo"], not x["con_numero"], -x["seg_pantalla"]))
    # equipo entero (sin arqueros, como calor_*.png)
    equipos = {}
    if pos is not None:
        for eq, g in pos[~pos["arquero"]].groupby("equipo"):
            h, _, _ = np.histogram2d(g["my"], g["mx"], bins=[NY, NX], range=[[0, ANCHO], [0, LARGO]])
            equipos[eq] = dict(nombre=eq_nombre.get(eq, eq), grid=np.round(h, 1).tolist())
    # Jugadas con su minuto (clic = el video salta ahi): remates, robos (le quitaron la pelota) y pases cortados.
    # Goles: el bot no los confirma (sin marcador en pantalla); un remate "al arco" se marca como posible gol.
    etiqueta_de = {x["clave"]: x["etiqueta"] for x in lista}

    def quien_txt(q, equipo):
        if not isinstance(q, str):
            return "?"
        return etiqueta_de.get(clave(q, equipo), "sin identificar")

    def quien_publico(q, equipo):
        return "jugador de " + eq_nombre.get(equipo, equipo) if equipo in sin_numeros else quien_txt(q, equipo)

    ev = pd.read_parquet(os.path.join(d, "eventos.parquet"))
    otro = {"equipo1": "equipo2", "equipo2": "equipo1"}
    jugadas = []
    for e in ev.itertuples():
        seg = (e.frame - meta["cuadro_inicio"]) / fps
        if e.tipo in ("remate", "gol"):
            tipo = "posible gol" if e.tipo == "gol" or e.resultado == "al_arco" else "remate"
            txt = {"al_arco": "al arco (posible gol: confirmar en el video)", "atajado": "atajado", "bloqueado": "bloqueado",
                   "desviado": "desviado"}.get(e.resultado, e.resultado)
            fuera = getattr(e, "zona", None) == "fuera"
            if fuera:
                tipo = "remate"  # desde fuera del area el gol no vale (salvo rebote en un defensa = autogol)
            jugadas.append(dict(seg=seg, frame=int(e.frame), tipo=tipo, equipo=eq_nombre.get(e.equipo, e.equipo),
                                quien=quien_publico(e.de, e.equipo),
                                detalle=("Remate DE FUERA DEL AREA " if fuera else "Remate ") + txt))
        elif e.tipo == "recuperacion" and e.resultado in ("robo", "intercepcion"):
            perdio = otro.get(e.equipo, e.equipo)
            jugadas.append(dict(seg=seg, tipo="perdida" if e.resultado == "robo" else "pase cortado",
                                equipo=eq_nombre.get(perdio, perdio), quien=quien_publico(e.de, perdio),
                                detalle=("Le quito la pelota " if e.resultado == "robo" else "Corto el pase ")
                                + quien_publico(e.a, e.equipo) + f" ({eq_nombre.get(e.equipo, e.equipo)})"))
    dt = analisis_dt(ev, lados, eq_nombre, quien_txt, pos, clave, etiqueta_de, meta, fps)
    # Regla del usuario: equipo sin numeros en su planilla = sin estadisticas por jugador (no se puede saber quien
    # es quien). Se entregan solo las del equipo. Solo aplica si hay planilla (en el sitio siempre la hay).
    for eq in sin_numeros:
        lista = [x for x in lista if x["equipo"] != eq]
        anonimo = "jugador de " + eq_nombre.get(eq, eq)
        if eq in dt:
            r = dt[eq]
            r.update(red=[], nodos={}, mas_buscados=[], conectores=[], salida_arquero=None)
            for k in ("perdidas", "contragolpes_recibidos"):
                r[k] = [dict(p, quien=anonimo) for p in r[k]]
            r["remates"] = [dict(x, quien=anonimo, cadena=[dict(c, quien=anonimo) for c in x["cadena"]]) for x in r["remates"]]
            r["conclusiones"] = [t for t in r["conclusiones"] if not t.startswith(("Sociedad", "Mas pelotas", "Salida"))] \
                + ["Sin numeros de camiseta en la planilla: no hay estadisticas por jugador."]
    # Vincular por cuadro, sin el redondeo de segundos del DT. Se conserva la geometria original.
    remates = {(r["nombre"], x["frame"]): x for r in dt.values() for x in r["remates"]}
    for j in jugadas:
        if j["tipo"] in ("remate", "posible gol", "gol"):
            j["cadena"] = remates.get((j["equipo"], j["frame"]), {}).get("cadena", [])
    from pathlib import Path
    datos_video = Path(meta["video"]).resolve().as_uri()  # codifica tildes y los caracteres raros de la carpeta
    # Video de YouTube del partido (lo pone el worker en planillas/<partido>.logos.json): dentro de la pagina web el
    # archivo local no existe, asi que si hay YouTube el reproductor usa YouTube.
    m_yt = re.search(r"(?:v=|youtu\.be/|embed/|shorts/)([A-Za-z0-9_-]{11})", str((logos or {}).get("youtube_url") or ""))
    datos = dict(partido=a.nombre, jugadas=jugadas, video=datos_video, youtube=m_yt.group(1) if m_yt else None, inicio_video=meta["cuadro_inicio"] / fps, minutos=round((meta["cuadro_fin"] - meta["cuadro_inicio"]) / fps / 60),
                 reporte=open(os.path.join(d, "reporte.txt"), encoding="utf-8").read(),
                 equipos=equipos, jugadores=lista, con_planilla=bool(planilla), dt=dt, sin_numeros=sin_numeros,
                 nombres_equipos=eq_nombre, local=loc, visita=vis, logos=escudos,
                 estadisticas={k: v for k, v in est.items() if k != "jugadores"})
    tiempos = os.path.join(d, "tiempos.json")
    if os.path.exists(tiempos):
        datos["tiempos"] = json.load(open(tiempos, encoding="utf-8"))
    return datos


PLANTILLA = r"""<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><title>Reporte</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700;800&family=Space+Mono:wght@400;700&family=Arimo:wght@400;600;700&display=swap" rel="stylesheet">
<style>
:root{
 --pro-bg:#111315;--pro-surface:#1F2328;--pro-surface-alt:#181B1F;--pro-border:#3A4047;--pro-divider:#292E34;
 --pro-text:#F7F5EF;--pro-text-secondary:#D9D9D4;--pro-text-muted:#8D9295;
 --pro-gold-300:#D2B273;--pro-gold-500:#B08A2E;--pro-gold-700:#8C6C2C;--pro-gold-100:#F1E7D0;
 --pro-success:#39705A;--pro-success-bg:#17251F;--pro-danger:#9B4545;--pro-danger-bg:#2B1C1D;
 --pro-warning:#A07B34;--pro-warning-bg:#2A2418;--pro-info:#526F88;--pro-info-bg:#1B242A;
}
*{box-sizing:border-box}[hidden]{display:none!important} body{font:14px/1.5 "Helvetica Neue",Helvetica,Arimo,Arial,sans-serif;background:var(--pro-bg);color:var(--pro-text-secondary);margin:0;padding:28px 24px 48px}
main{max-width:1200px;margin:auto} h1,h2,h3,p{margin:0} h1,h2,h3{color:var(--pro-text);font-family:'Barlow Condensed',Arial,sans-serif;font-weight:800;text-transform:uppercase;letter-spacing:.01em;line-height:1}
h1{font-size:clamp(26px,4vw,34px)} h2{font-size:30px} h3{font-size:22px} button,select,summary{font:inherit} button,summary{cursor:pointer}
.kicker{font:700 12px/1 'Space Mono',monospace;letter-spacing:.14em;text-transform:uppercase;color:var(--pro-gold-300)}
.masthead{display:flex;align-items:center;gap:18px;margin-bottom:22px}.marca{width:64px;height:64px;object-fit:contain}.masthead .kicker{display:block;margin-bottom:10px}.sub,.nota{color:var(--pro-text-muted);font-size:12px;line-height:1.6}.sub{margin-top:8px}.nota{margin-top:12px}
.hero{background:linear-gradient(110deg,var(--pro-surface),var(--pro-surface-alt));border:1px solid var(--pro-border);border-top:2px solid var(--pro-gold-700);border-radius:12px;padding:26px 32px;margin-bottom:24px}
.encuentro{display:grid;grid-template-columns:minmax(0,1fr) 150px minmax(0,1fr);align-items:center;gap:24px}.equipo{display:flex;align-items:center;justify-content:center;gap:18px;min-width:0}.equipo.visita{flex-direction:row-reverse}.equipo .kicker{font-size:10px;margin-bottom:8px}.equipo h2{font-size:clamp(24px,3vw,34px);overflow-wrap:anywhere}.equipo.visita .nombre{text-align:right}
.escudo{width:76px;height:76px;flex:0 0 76px;border:1px solid var(--pro-border);border-radius:50%;background:var(--pro-bg);display:grid;place-items:center;position:relative;overflow:hidden}.escudo span{font:800 34px 'Barlow Condensed',Arial,sans-serif;color:var(--pro-gold-300)}.visita .escudo span{color:var(--pro-text-secondary)}.escudo img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;padding:8px;background:var(--pro-bg)}.escudo img[hidden]{display:none}
.marcador{text-align:center}.marcador strong{font:800 36px/1 'Barlow Condensed',Arial,sans-serif;letter-spacing:.06em;color:var(--pro-text)}.marcador small{display:block;font:10px/1.5 'Space Mono',monospace;color:var(--pro-text-muted);margin-top:8px}.estado{display:inline-flex;align-items:center;gap:7px;font:10px 'Space Mono',monospace;text-transform:uppercase;color:var(--pro-gold-300);margin-top:12px}.estado:before{content:'';width:5px;height:5px;background:var(--pro-gold-500);border-radius:50%}
.paneles{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:20px;align-items:start}.caja{background:var(--pro-surface);border:1px solid var(--pro-border);border-radius:12px;padding:22px;min-width:0}.cabecera{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:20px}.cabecera .kicker{margin-bottom:8px;display:block}.indice{color:var(--pro-border);font:700 30px 'Space Mono',monospace}
.tabs{display:flex;flex-wrap:wrap;gap:6px}.tabs button{background:var(--pro-surface-alt);color:var(--pro-text-muted);border:1px solid var(--pro-border);border-radius:6px;padding:8px 12px;font-size:12px;line-height:1.4;min-height:36px}.tabs button:hover{color:var(--pro-text);border-color:var(--pro-gold-700)}.tabs button.on{background:var(--pro-warning-bg);border-color:var(--pro-gold-700);color:var(--pro-gold-300)}button:focus-visible,select:focus-visible,summary:focus-visible,a:focus-visible{outline:2px solid var(--pro-gold-300);outline-offset:3px}
#versiones:empty{display:none}#versiones{margin-bottom:16px}select{background:var(--pro-surface-alt);color:var(--pro-text-secondary);border:1px solid var(--pro-border);border-radius:6px;padding:10px 12px;font-size:14px;width:100%;margin:14px 0 0;min-height:42px}#dtmodos{margin-top:10px}.selector-label{display:block;color:var(--pro-text-muted);font-size:12px;margin-top:14px}.selector-label+select{margin-top:6px}
canvas{display:block;width:100%;height:auto;margin-top:16px;border-radius:8px;background:var(--pro-surface-alt)}.escala{display:flex;align-items:center;gap:10px;color:var(--pro-text-muted);font:9px 'Space Mono',monospace;text-transform:uppercase;margin-top:8px}.escala i{width:108px;height:5px;border-radius:3px;background:linear-gradient(90deg,#181B1F,#8C6C2C,#D2B273,#9B4545)}
.stats{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:7px 16px;font-size:13px;margin-top:18px}.stats b{text-align:right;color:var(--pro-text)}.stats span,.stats b{overflow-wrap:anywhere}.stats .dt-titulo{grid-column:1/-1;color:var(--pro-gold-300);font:700 11px 'Space Mono',monospace;text-transform:uppercase;margin-top:16px;padding-top:16px;border-top:1px solid var(--pro-border)}.conclusiones{grid-column:1/-1;padding:16px;background:var(--pro-surface-alt);border-radius:8px}.conclusiones p+p{margin-top:8px}.conclusiones h3{margin-bottom:12px}.beta{display:inline-block;font:600 9px 'Space Mono',monospace;text-transform:uppercase;color:var(--pro-gold-300);background:var(--pro-warning-bg);border-radius:4px;padding:2px 4px;vertical-align:middle}
.leyenda-equipos{display:flex;justify-content:space-between;gap:12px;font:10px 'Space Mono',monospace;text-transform:uppercase;margin-bottom:18px}.local-color{color:var(--pro-gold-300)}.visita-color{color:var(--pro-text-secondary)}.fila-stat{display:grid;grid-template-columns:52px 1fr 52px;align-items:center;text-align:center;padding:12px 0;border-bottom:1px solid var(--pro-divider)}.fila-stat b{font:700 18px 'Space Mono',monospace;color:var(--pro-text)}.fila-stat>b:first-child{text-align:left;color:var(--pro-gold-300)}.fila-stat>b:last-child{text-align:right}.fila-stat .etiqueta{font-size:12px}.barras{display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-top:7px}.barras>div{height:6px;border-radius:3px;background:var(--pro-divider);overflow:hidden;display:flex}.barras .l{justify-content:flex-end}.barras i{height:100%;background:var(--pro-text-secondary);opacity:.4}.barras .l i{background:var(--pro-gold-500)}.barras i.mas{opacity:1}
.bloques{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px;margin-top:14px}.bloque{text-align:center;font:9px 'Space Mono',monospace;color:var(--pro-text-muted)}.bloque .pista{height:6px;display:flex;margin:8px 0;border-radius:3px;overflow:hidden;background:var(--pro-divider)}.bloque i{height:100%;background:var(--pro-gold-500)}.bloque i+i{background:var(--pro-text-muted)}.separador{font:700 11px 'Space Mono',monospace;color:var(--pro-text-muted);text-transform:uppercase;letter-spacing:.08em;margin-top:22px}
details{border-top:1px solid var(--pro-border);padding-top:16px;margin-top:20px}summary{font-size:12px;color:var(--pro-gold-300)}pre{font:11px/1.7 'Space Mono',monospace;margin:14px 0 0;white-space:pre;overflow:auto;max-width:100%}
.revision{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:20px;margin-top:20px;align-items:start}.tabla-scroll{max-height:430px;overflow:auto;margin-top:16px}table{border-collapse:collapse;font-size:12px;width:100%;text-align:left}td,th{padding:12px 8px;border-bottom:1px solid var(--pro-divider);vertical-align:top}th{font:9px 'Space Mono',monospace;text-transform:uppercase;color:var(--pro-text-muted);background:var(--pro-surface);position:sticky;top:0;z-index:1}th:first-child,td:first-child{padding-left:0}td:first-child{font:11px 'Space Mono',monospace;color:var(--pro-gold-300);white-space:nowrap}tr[data-s]:hover,tr[data-s]:focus-visible{background:var(--pro-surface-alt);outline-offset:-2px}tr[data-s].activa{background:var(--pro-warning-bg)}.jugada-equipo{display:block;font-size:11px;color:var(--pro-text-muted);margin-top:4px}.cadena{display:block;margin-top:6px;color:var(--pro-gold-300);line-height:1.6;font-size:12px}.tipo{font-weight:600;color:var(--pro-text)}.vacio{padding:24px 0;color:var(--pro-text-muted)}.remates-dt{grid-column:1/-1;display:grid;gap:8px}.remate-dt{background:var(--pro-surface-alt);border:1px solid var(--pro-divider);padding:12px;border-radius:8px;color:var(--pro-text-secondary);text-align:left}.remate-dt:hover{border-color:var(--pro-gold-700)}.remate-dt time{color:var(--pro-gold-300);font:11px 'Space Mono',monospace;margin-right:8px}
#ytlink{display:inline-block;color:var(--pro-gold-300);margin-top:6px}video,#yt{display:block;width:100%;aspect-ratio:16/9;border:0;border-radius:8px;background:var(--pro-bg);margin-top:4px}.pie{display:flex;justify-content:space-between;gap:16px;color:var(--pro-text-muted);font:10px/1.7 'Space Mono',monospace;margin-top:24px;padding-top:18px;border-top:1px solid var(--pro-divider)}
@media(max-width:900px){.paneles,.revision{grid-template-columns:minmax(0,1fr)}.encuentro{grid-template-columns:minmax(0,1fr) 100px minmax(0,1fr);gap:12px}.equipo,.equipo.visita{flex-direction:column;gap:10px}.equipo .nombre,.equipo.visita .nombre{text-align:center}}
@media(max-width:480px){body{padding:18px 12px 28px}.masthead{gap:12px;margin-bottom:18px}.marca{width:48px;height:48px}.kicker{font-size:10px}.masthead .kicker{font-size:9px}h2{font-size:24px}.hero{padding:20px 12px;margin-bottom:16px}.encuentro{grid-template-columns:minmax(0,1fr) 70px minmax(0,1fr);gap:6px}.escudo{width:58px;height:58px;flex-basis:58px}.equipo h2{font-size:20px;line-height:1.1}.equipo .kicker{font-size:8px}.marcador strong{font-size:30px}.marcador small{font-size:8px}.estado{font-size:8px}.caja{padding:18px}.paneles,.revision{gap:16px}.tabs button{padding:8px 10px;font-size:11px}.cabecera{margin-bottom:16px}.indice{font-size:24px}.tabla-scroll td{padding:12px 5px}.stats{font-size:12px;gap:7px 10px}.pie{display:block}.pie span{display:block}.fila-stat{grid-template-columns:44px 1fr 44px}}
</style></head><body>
<main>
<header class="masthead"><img class="marca" src="https://liga-web.srv1727399.hstgr.cloud/escudo-pro-ig.png" alt="Cerritos Pro" onerror="this.hidden=true">
 <div><span class="kicker">Cerritos Pro / Reporte completo</span><h1 id="titulo">Análisis del partido</h1><p class="sub" id="sub"></p></div></header>
<section class="hero" aria-label="Equipos del partido"><div class="encuentro">
 <div class="equipo local"><div class="escudo" id="escudo-local"><span></span><img hidden alt=""></div><div class="nombre"><p class="kicker">Local</p><h2 id="nombre-local"></h2></div></div>
 <div class="marcador"><strong>VS</strong><small>Marcador no disponible</small><span class="estado">Análisis listo</span></div>
 <div class="equipo visita"><div class="escudo" id="escudo-visita"><span></span><img hidden alt=""></div><div class="nombre"><p class="kicker">Visita</p><h2 id="nombre-visita"></h2></div></div>
</div></section>
<div class="tabs" id="versiones" aria-label="Versiones del análisis"></div>
<div class="paneles">
 <section class="caja">
  <div class="cabecera"><div><span class="kicker">Lectura del juego</span><h2>El partido en la cancha</h2></div><span class="indice" aria-hidden="true">01</span></div>
  <div class="tabs" id="tabs" aria-label="Vista de cancha"></div>
  <label class="selector-label" id="sel-label" for="sel">Selecciona un jugador</label><select id="sel"></select>
  <div class="tabs" id="dtmodos" style="display:none" aria-label="Vistas para el DT"></div>
  <canvas id="cv" width="600" height="340" role="img" aria-label="Mapa de calor en la cancha"></canvas>
  <div class="escala" id="escala"><span>Menos presencia</span><i></i><span>Más presencia</span></div>
  <div class="stats" id="stats"></div>
  <div class="nota" id="nota"></div>
 </section>
 <section class="caja">
  <div class="cabecera"><div><span class="kicker">Frente a frente</span><h2>El partido en números</h2></div><span class="indice" aria-hidden="true">02</span></div>
  <div class="leyenda-equipos"><span class="local-color" id="leyenda-local"></span><span class="visita-color" id="leyenda-visita"></span></div>
  <div id="comparacion"></div><p class="separador">Posesión por tiempo</p><div class="bloques" id="bloques"></div>
  <p class="nota">Los datos cuentan lo que el bot logró seguir. Los remates están en beta: revisa las jugadas en el video.</p>
  <details><summary>Ver todas las estadísticas</summary><pre id="rep"></pre></details>
 </section>
</div>
<div class="revision">
 <section class="caja">
  <div class="cabecera"><div><span class="kicker">Las acciones clave</span><h2>Minuto a minuto</h2></div><span class="indice" aria-hidden="true">03</span></div>
  <div class="tabs" id="filtros" aria-label="Filtrar jugadas"></div>
  <div class="tabla-scroll"><table id="tabla" aria-label="Jugadas minuto a minuto"></table></div>
  <div class="nota">Elige una jugada para ver los 3 segundos previos. Los posibles goles deben confirmarse en el video.</div>
 </section>
 <section class="caja" id="reproductor">
  <div class="cabecera"><div><span class="kicker">Vuelve a la jugada</span><h2>El partido en video</h2></div><span class="indice" aria-hidden="true">04</span></div>
  <video id="vid" controls preload="metadata" playsinline></video>
  <iframe id="yt" hidden title="Video del partido en YouTube" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>
  <div class="nota" id="vidnota"></div>
  <a id="ytlink" class="nota" hidden target="_blank" rel="noopener noreferrer">Ver en YouTube en este minuto ↗</a>
 </section>
</div>
<footer class="pie"><span>CERRITOS PRO · EL JUEGO, EN DETALLE.</span><span>Análisis automático · Estadísticas parciales</span></footer>
</main>
<script>
const TODOS = __DATOS__;
let D = TODOS[0], modo='jug', dtmodo='red', filtro='todas', saltoPendiente=null;
const LARGO=28, ANCHO=15, NX=__NX__, NY=__NY__, ESC=20, M=10;
const $=id=>document.getElementById(id);
// Todo texto de datos se escapa al insertar HTML; las URL se asignan como atributos del DOM.
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const beta='<span class="beta">beta</span>';
const esRemate=j=>['remate','posible gol','gol'].includes(j.tipo);
function activo(b,on){b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));}
function boton(padre,k,texto,alClic,conBeta=false){
 const b=document.createElement('button');b.type='button';b.dataset.k=k;b.textContent=texto;
 if(conBeta)b.insertAdjacentHTML('beforeend',' '+beta);b.onclick=alClic;padre.appendChild(b);return b;
}
function mmss(s){s=Math.max(0,Math.round(s));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');}
function participantes(x){
 const nombres=[...(x.cadena||[]).map(c=>c.quien),x.quien];
 const etiquetas=nombres.map(n=>String(n||'sin identificar').match(/^#\d+\??/)?.[0]||String(n||'sin identificar'));
 return etiquetas.filter((n,i)=>i===0||n!==etiquetas[i-1]).join(' → ')+' (remate)';
}
function ponerEscudo(lado,eq){
 const nombre=D.nombres_equipos[eq], caja=$('escudo-'+lado), img=caja.querySelector('img');
 $('nombre-'+lado).textContent=nombre;
 caja.querySelector('span').textContent=Array.from(nombre.trim())[0]?.toUpperCase()||'?';
 img.hidden=true;img.removeAttribute('src');img.alt='Escudo de '+nombre;
 img.onload=()=>{img.hidden=false;};img.onerror=()=>{img.hidden=true;};
 const url=D.logos?.[eq];
 if(typeof url==='string'&&/^https?:\/\//i.test(url))img.setAttribute('src',url);
}
function resumen(){
 const e=D.estadisticas,l=D.local,v=D.visita,suma=o=>Object.values(o||{}).reduce((a,b)=>a+b,0);
 const pases=k=>(e.pases?.[k]?.completos||0)+(e.pases?.[k]?.fallidos||0);
 const acierto=k=>pases(k)?Math.round(100*e.pases[k].completos/pases(k)):null;
 const filas=[['Posesión',e.posesion?.[l],e.posesion?.[v],'%'],['Pases totales',pases(l),pases(v)],
  ['Pases acertados',e.pases?.[l]?.completos,e.pases?.[v]?.completos],['Acierto en pases',acierto(l),acierto(v),'%'],
  ['Remates',suma(e.remates?.[l]),suma(e.remates?.[v]),'',true],
  ['Remates al arco',(e.remates?.[l]?.al_arco||0)+(e.remates?.[l]?.atajado||0),(e.remates?.[v]?.al_arco||0)+(e.remates?.[v]?.atajado||0),'',true],
  ['Recuperaciones',suma(e.recuperaciones?.[l]),suma(e.recuperaciones?.[v])],['Pérdidas',e.perdidas?.[l],e.perdidas?.[v]]];
 $('comparacion').innerHTML=filas.map(([t,a,b,u='',rem=false])=>{
  const total=(a||0)+(b||0),ancho=n=>total?100*(n||0)/total:0,valor=n=>n==null?'—':esc(Math.round(n)+u);
  return `<div class="fila-stat"><b>${valor(a)}</b><div><span class="etiqueta">${t} ${rem?beta:''}</span><div class="barras" aria-hidden="true"><div class="l"><i class="${a>=b?'mas':''}" style="width:${ancho(a)}%"></i></div><div><i class="${b>=a?'mas':''}" style="width:${ancho(b)}%"></i></div></div></div><b>${valor(b)}</b></div>`;
 }).join('');
 $('leyenda-local').textContent=D.nombres_equipos[l];$('leyenda-visita').textContent=D.nombres_equipos[v];
 $('bloques').innerHTML=(e.posesion_por_bloque||[]).map(b=>
  `<div class="bloque"><span>${Math.round(b.desde_min)}–${Math.round(b.hasta_min)}′</span><div class="pista" aria-hidden="true"><i style="width:${Math.max(0,Math.min(100,b[l]||0))}%"></i><i style="width:${Math.max(0,Math.min(100,b[v]||0))}%"></i></div><span class="local-color">${b[l]==null?'—':Math.round(b[l])+'%'}</span> / <span>${b[v]==null?'—':Math.round(b[v])+'%'}</span></div>`).join('');
}
const tabs=$('tabs'),sel=$('sel'),dtm=$('dtmodos');
[['jug','Por jugador'],['eq','Por equipo'],['dt','Para el DT']].forEach(([k,t])=>boton(tabs,k,t,()=>{modo=k;llenar();}));
[['red','Red de pases'],['perd','Pérdidas'],['rem','Remates y su jugada']].forEach(([k,t])=>boton(dtm,k,t,()=>{dtmodo=k;mostrar();},k==='rem'));
function opcion(padre,valor,texto){const o=document.createElement('option');o.value=valor;o.textContent=texto;padre.appendChild(o);}
function llenar(){
 [...tabs.children].forEach(b=>activo(b,b.dataset.k===modo));sel.replaceChildren();
 dtm.style.display=modo==='dt'?'':'none';$('escala').hidden=modo==='dt';
 $('sel-label').textContent=modo==='jug'?'Selecciona un jugador':'Selecciona un equipo';
 $('cv').setAttribute('aria-label',modo==='dt'?'Diagrama táctico del equipo':'Mapa de calor en la cancha');
 if(modo==='dt')Object.entries(D.dt||{}).forEach(([k,e])=>opcion(sel,k,e.nombre));
 else if(modo==='eq')Object.entries(D.equipos).forEach(([k,e])=>opcion(sel,k,e.nombre+' (jugadores de campo)'));
 else{
  let grupo=null,og=null;
  D.jugadores.forEach((j,i)=>{if(j.equipo_nombre!==grupo){grupo=j.equipo_nombre;og=document.createElement('optgroup');og.label=grupo;sel.appendChild(og);}
   opcion(og,i,j.etiqueta+' ('+j.seg_pantalla+' s en pantalla)');});
 }
 if(!sel.options.length)opcion(sel,'',modo==='jug'?'Sin jugadores identificados':'Sin datos de cancha');
 mostrar();
}
sel.onchange=mostrar;
function color(v){ // fondo oscuro -> dorado -> rojo
 const s=[[24,27,31],[70,59,35],[140,108,44],[210,178,115],[155,69,69]];v=Math.max(0,Math.min(1,v))*(s.length-1);
 const i=Math.min(s.length-2,Math.floor(v)),f=v-i;return s[i].map((c,k)=>Math.round(c+(s[i+1][k]-c)*f));
}
function suavizar(g){const out=g.map(f=>f.map(()=>0));
 for(let y=0;y<NY;y++)for(let x=0;x<NX;x++){let s=0,w=0;
  for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
   const yy=y+dy,xx=x+dx;if(yy<0||yy>=NY||xx<0||xx>=NX)continue;
   const p=Math.exp(-(dx*dx+dy*dy)/0.8);s+=g[yy][xx]*p;w+=p;
  }out[y][x]=s/w;
 }return out;
}
const P=(x,y)=>[M+x*ESC,M+y*ESC];
function lineas(c,tactica=false){
 c.strokeStyle='rgba(217,217,212,.55)';c.lineWidth=2;c.strokeRect(M,M,LARGO*ESC,ANCHO*ESC);c.lineWidth=1;
 c.beginPath();c.moveTo(...P(LARGO/2,0));c.lineTo(...P(LARGO/2,ANCHO));c.stroke();
 c.beginPath();c.arc(...P(LARGO/2,ANCHO/2),1.8*ESC,0,2*Math.PI);c.stroke();
 if(tactica){c.setLineDash([4,4]);[4.04,LARGO-4.04].forEach(x=>{c.beginPath();c.moveTo(...P(x,0));c.lineTo(...P(x,ANCHO));c.stroke();});c.setLineDash([]);}
 else{c.beginPath();c.arc(...P(0,ANCHO/2),6.6*ESC,-Math.PI/2,Math.PI/2);c.stroke();c.beginPath();c.arc(...P(LARGO,ANCHO/2),6.6*ESC,Math.PI/2,3*Math.PI/2);c.stroke();}
 c.fillStyle='#111315';c.fillRect(M-4,M+(ANCHO/2-1.5)*ESC,5,3*ESC);c.fillRect(M+LARGO*ESC-1,M+(ANCHO/2-1.5)*ESC,5,3*ESC);
}
function canchaVacia(){
 const cv=$('cv'),c=cv.getContext('2d');c.fillStyle='#181B1F';c.fillRect(0,0,cv.width,cv.height);c.fillStyle='#1F2328';
 for(let i=0;i<7;i++)if(i%2)c.fillRect(M+i*LARGO*ESC/7,M,LARGO*ESC/7,ANCHO*ESC);
 lineas(c,true);return c;
}
function dibujar(grid){
 const cv=$('cv'),c=cv.getContext('2d');c.fillStyle='#181B1F';c.fillRect(0,0,cv.width,cv.height);
 const g=suavizar(grid),vals=g.flat().sort((a,b)=>a-b),tope=vals[Math.floor(vals.length*0.995)]||1;
 const cw=LARGO*ESC/NX,ch=ANCHO*ESC/NY;
 for(let y=0;y<NY;y++)for(let x=0;x<NX;x++){c.fillStyle='rgb('+color(g[y][x]/tope).join(',')+')';c.fillRect(M+x*cw,M+y*ch,cw+0.6,ch+0.6);}
 lineas(c);
}
function filasStats(titulo,filas,rem=false){
 return filas.length?`<span class="dt-titulo">${esc(titulo)} ${rem?beta:''}</span>`+filas.map(([a,b])=>`<span>${esc(a)}</span><b>${esc(b)}</b>`).join(''):'';
}
function mostrarDT(){
 const st=$('stats'),nota=$('nota');[...dtm.children].forEach(b=>activo(b,b.dataset.k===dtmodo));
 const r=(D.dt||{})[sel.value],c=canchaVacia();
 if(!r){st.replaceChildren();nota.textContent='Este análisis no tiene la cancha ubicada: no hay datos para el DT.';return;}
 const der=r.defiende==='izq';c.fillStyle='#8D9295';c.font='12px Arimo,Arial,sans-serif';c.fillText(der?'ataca →':'← ataca',der?M+LARGO*ESC-70:M+8,M+ANCHO*ESC+16);
 if(dtmodo==='red'){
  const max=Math.max(1,...r.red.map(p=>p.n)),rgb=sel.value===D.local?'210,178,115':'217,217,212';
  r.red.forEach(p=>{const a=r.nodos[p.de],b=r.nodos[p.a];if(!a||!b||p.n<2)return;
   c.strokeStyle=`rgba(${rgb},${0.25+0.75*p.n/max})`;c.lineWidth=1+6*p.n/max;c.beginPath();c.moveTo(...P(...a));c.lineTo(...P(...b));c.stroke();});
  c.lineWidth=1;Object.entries(r.nodos).forEach(([k,[x,y]])=>{const [px,py]=P(x,y);
   c.fillStyle=sel.value===D.local?'#B08A2E':'#8D9295';c.beginPath();c.arc(px,py,9,0,2*Math.PI);c.fill();
   c.fillStyle='#F7F5EF';c.font='bold 11px Arimo,Arial,sans-serif';c.fillText(k.match(/^#\d+\??/)?.[0]||'?',px+11,py+4);});
  nota.textContent=D.sin_numeros.includes(sel.value)?'Sin números de camiseta en la planilla: no hay red de pases por jugador. Las estadísticas del equipo siguen disponibles.':'Cada punto es la posición media de un jugador. Una línea más gruesa indica más pases entre ellos (mínimo 2).';
 }else if(dtmodo==='perd'){
  r.perdidas.forEach(p=>{const [px,py]=P(p.x,p.y);c.fillStyle=p.tipo==='pase cortado'?'#D2B273':'#9B4545';c.beginPath();c.arc(px,py,6,0,2*Math.PI);c.fill();});
  nota.textContent='Rojo: le quitaron la pelota. Dorado: le cortaron el pase. La línea punteada es el borde del área (4 m).';
 }else{
  r.remates.forEach(x=>{const pts=x.cadena.map(k=>P(k.x,k.y));if(x.x!=null)pts.push(P(x.x,x.y));
   c.strokeStyle=x.fuera_area?'#8D9295':'#D2B273';c.lineWidth=2;
   if(pts.length>1){c.beginPath();c.moveTo(...pts[0]);pts.slice(1).forEach(p=>c.lineTo(...p));c.stroke();}
   pts.forEach((p,i)=>{c.fillStyle=i===pts.length-1?'#9B4545':'#F1E7D0';c.beginPath();c.arc(p[0],p[1],i===pts.length-1?6:3,0,2*Math.PI);c.fill();});});
  nota.textContent='Cada línea sigue la jugada hasta el remate (punto rojo). Dorado: desde el área; gris: fuera del área. Elige un remate para verlo en el video.';
 }
 const zonaTxt=z=>{const [t,cc]=z.split('|');return 'tercio '+t+', carril '+cc;};
 st.innerHTML=`<div class="conclusiones"><h3>Lo que dicen los datos</h3>${r.conclusiones.map(t=>'<p>'+esc(t)+'</p>').join('')}</div>`+
  filasStats('Sociedades de pases',r.red.slice(0,8).map(p=>[p.de+' → '+p.a,p.n]))+
  filasStats('Jugadores más buscados',r.mas_buscados)+
  filasStats('Quién pierde más pelotas',D.sin_numeros.includes(sel.value)?[]:Object.entries(r.perdidas.reduce((m,p)=>(m[p.quien]=(m[p.quien]||0)+1,m),{})).filter(([k])=>k!=='?'&&k!=='sin identificar').sort((a,b)=>b[1]-a[1]).slice(0,6))+
  filasStats('Dónde pierde la pelota',Object.entries(r.perdidas_zona).sort((a,b)=>b[1]-a[1]).slice(0,5).map(([k,v])=>[zonaTxt(k),v]))+
  filasStats('Dónde recupera la pelota (presión)',Object.entries(r.recupera_tercio).map(([k,v])=>['tercio '+k,v]))+
  filasStats('Pases por zona del campo',Object.entries(r.pases_tercio).map(([k,v])=>['tercio '+k,v]))+
  filasStats('Pérdidas cada 5 minutos',r.perdidas_por_bloque.map(b=>[b.desde_min+'–'+(b.desde_min+5)+' min',b.perdidas]))+
  filasStats('Remates',[['Total',r.remates.length],['Desde fuera del área',r.remates.filter(x=>x.fuera_area).length],['Segundos desde recuperar hasta rematar (mediana)',r.seg_hasta_remate??'—'],['Contragolpes recibidos',r.contragolpes_recibidos.length]],true);
 if(dtmodo==='rem'){
  const lista=document.createElement('div');lista.className='remates-dt';
  r.remates.forEach(x=>{const b=document.createElement('button');b.type='button';b.className='remate-dt';
   b.innerHTML=`<time>${mmss(x.seg)}</time>${esc(String(x.resultado).replace(/_/g,' '))} ${beta}<span class="cadena">${esc(participantes(x))}</span>`;
   b.onclick=()=>irAJugada(x.seg);lista.appendChild(b);});
  if(!r.remates.length)lista.textContent='No hay remates registrados para este equipo.';st.prepend(lista);
 }
}
function mostrar(){
 if(modo==='dt')return mostrarDT();
 const st=$('stats'),nota=$('nota');st.replaceChildren();
 const j=modo==='eq'?D.equipos[sel.value]:D.jugadores[sel.value];
 if(!j){canchaVacia();nota.textContent='No hay datos individuales disponibles. Revisa la vista Por equipo.';return;}
 dibujar(j.grid);
 if(modo==='eq'){nota.textContent='Jugadores de campo del equipo, sin arquero. Las zonas que la cámara filmó más tiempo aparecen más calientes.';return;}
 const tot=j.pases_ok+j.pases_mal;
 const filas=[['Equipo',j.equipo_nombre],['Tiempo en pantalla',j.seg_pantalla+' s'],['Tiempo con la pelota',j.seg_pelota+' s'],
  ['Pases acertados',j.pases_ok],['Pases errados',j.pases_mal],['Acierto',tot?Math.round(100*j.pases_ok/tot)+'%':'?'],
  ['Recuperaciones',j.recuperaciones],['Le quitaron la pelota',j.robos],['Pelotas que sacó afuera',j.afuera],
  ['Pérdidas en total',j.perdidas+' (robos + pases cortados + afuera + sueltas)']];
 st.innerHTML=filas.map(([a,b])=>`<span>${esc(a)}</span><b>${esc(b)}</b>`).join('');
 nota.textContent=(j.con_numero?'Agrupado por dorsal leído ('+j.piezas+' partes del seguimiento). ':'Sin dorsal leído: es una parte del seguimiento, no un jugador completo. ')+
  'Cuenta sólo lo que el bot logró seguir: los números son parciales.'+(D.con_planilla?'':' Sin planilla: faltan los nombres.');
}
const vid=$('vid');
vid.onerror=()=>{$('vidnota').textContent='No se pudo abrir el video. Comprueba que esté disponible para revisar las jugadas.';};
function saltar(){
 if(saltoPendiente==null)return;
 try{vid.currentTime=saltoPendiente;saltoPendiente=null;vid.play().catch(()=>{$('vidnota').textContent='Pulsa reproducir para ver la jugada seleccionada.';});}
 catch{$('vidnota').textContent='Carga el video para ver la jugada seleccionada.';}
}
vid.addEventListener('loadedmetadata',saltar);
const yt=$('yt'),ytlink=$('ytlink');
function enlaceYouTube(t){ytlink.href='https://www.youtube.com/watch?v='+encodeURIComponent(D.youtube)+'&t='+Math.floor(t)+'s';ytlink.hidden=false;}
function urlYouTube(t,auto){return 'https://www.youtube-nocookie.com/embed/'+encodeURIComponent(D.youtube)+'?rel=0&playsinline=1&start='+Math.floor(t)+(auto?'&autoplay=1':'');}
function irAJugada(seg){
 saltoPendiente=Math.max(0,seg+D.inicio_video-3);$('vidnota').textContent='Jugada '+mmss(seg)+' · desde 3 segundos antes.';
 if(D.youtube){yt.src=urlYouTube(saltoPendiente,true);enlaceYouTube(saltoPendiente);saltoPendiente=null;}
 else if(vid.readyState>=1)saltar();
 $('reproductor').scrollIntoView({behavior:'smooth',block:'nearest'});
}
const FILTROS=[['todas','Todas'],['perdida','Robos'],['pase cortado','Pases cortados'],['remate','Remates'],['posible gol','Posibles goles']];
function coincide(j){return filtro==='todas'||j.tipo===filtro||(filtro==='remate'&&esRemate(j));}
function filtros(){
 $('filtros').replaceChildren();
 FILTROS.forEach(([k,t])=>{const n=k==='todas'?D.jugadas.length:D.jugadas.filter(j=>j.tipo===k||(k==='remate'&&esRemate(j))).length;
  boton($('filtros'),k,t+' ('+n+')',()=>{filtro=k;tabla();},k==='remate'||k==='posible gol');});
}
function tabla(){
 [...$('filtros').children].forEach(b=>activo(b,b.dataset.k===filtro));
 const filas=D.jugadas.filter(coincide),t=$('tabla');
 t.innerHTML='<thead><tr><th>Min</th><th>Jugada</th><th>Qué pasó</th></tr></thead><tbody>'+filas.map(j=>
  `<tr data-s="${Number(j.seg)}" tabindex="0" role="button" aria-label="Ver jugada a ${mmss(j.seg)}"><td>${mmss(j.seg)}</td><td><span class="tipo">${esc(j.tipo)}</span> ${esRemate(j)?beta:''}<div class="jugada-equipo">${esc(j.equipo)}</div></td><td>${esc(j.detalle)}${esRemate(j)?'<span class="cadena">'+esc(participantes(j))+'</span>':'<span class="jugada-equipo">'+esc(j.quien)+'</span>'}</td></tr>`).join('')+
  (filas.length?'':'<tr><td colspan="3" class="vacio">No hay jugadas para este filtro.</td></tr>')+'</tbody>';
 t.querySelectorAll('tr[data-s]').forEach(r=>{r.onclick=()=>{t.querySelector('.activa')?.classList.remove('activa');r.classList.add('activa');irAJugada(+r.dataset.s);};
  r.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();r.click();}};});
}
function elegir(i){
 D=TODOS[i];saltoPendiente=null;[...$('versiones').children].forEach((b,k)=>activo(b,k===i));
 $('titulo').textContent='Análisis del partido';document.title=D.nombres_equipos[D.local]+' vs '+D.nombres_equipos[D.visita]+' · Cerritos Pro';
 $('sub').textContent=D.minutos+' minutos analizados · '+(D.pestana||'Reporte')+' · Liga Cerritos';
 $('rep').textContent=D.reporte;ponerEscudo('local',D.local);ponerEscudo('visita',D.visita);resumen();
 vid.hidden=!!D.youtube;yt.hidden=!D.youtube;
 ytlink.hidden=true;
 if(D.youtube){if(!yt.getAttribute('src'))yt.src=urlYouTube(D.inicio_video,false);enlaceYouTube(D.inicio_video);vid.removeAttribute('src');$('vidnota').textContent='Elige una acción del minuto a minuto para verla aquí.';}
 else if(vid.getAttribute('src')!==D.video){vid.src=D.video;$('vidnota').textContent='Elige una acción del minuto a minuto para verla aquí.';}
 llenar();filtros();tabla();
}
if(TODOS.length>1)TODOS.forEach((t,i)=>boton($('versiones'),i,t.pestana,()=>elegir(i)));
elegir(0);
</script></body></html>"""

if __name__ == "__main__":
    main()




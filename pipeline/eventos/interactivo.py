"""Reporte interactivo (una pagina HTML sola, se abre con doble clic): resumen del partido + mapa de calor
y estadisticas por jugador, eligiendo de una lista.

Uso: python pipeline/eventos/interactivo.py NOMBRE [--planilla planilla.json]
Escribe cache/NOMBRE/reporte.html. Necesita eventos.py corrido antes (estadisticas.json).

Jugadores: las identidades del tracking (jugador_id) se juntan por equipo + dorsal leido; las que no tienen
dorsal quedan como "sin numero" (solo se muestran las que estuvieron al menos MIN_SEG en pantalla).
planilla.json (opcional): {"equipo1": {"10": "Juan Perez", ...}, "equipo2": {...}}; con planilla, un dorsal que
no esta en la planilla de su equipo no se usa (lectura mala).
"""
import argparse, json, os, sys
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
        res[e.equipo]["remates"].append(dict(x=x, y=y, seg=seg(e.frame), resultado=e.resultado,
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
    p.add_argument("--etiquetas", default=None, help="nombres de las pestanas separados por coma")
    p.add_argument("--salida", default=None, help="html de salida (por defecto cache/NOMBRE/reporte.html)")
    a = p.parse_args()
    todos = [construir(n, a.planilla) for n in a.nombres]
    etiquetas = a.etiquetas.split(",") if a.etiquetas else [n.split("__")[1] if "__" in n else "normal" for n in a.nombres]
    for dat, et in zip(todos, etiquetas):
        dat["pestana"] = et.strip()
    ruta = a.salida or os.path.join(CACHE, a.nombres[0], "reporte.html")
    html = (PLANTILLA.replace("__NX__", str(NX)).replace("__NY__", str(NY))
            .replace("__DATOS__", json.dumps(todos, ensure_ascii=False)))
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


def construir(nombre, ruta_planilla=None):
    """Datos de un analisis (cache/NOMBRE/) para la pagina."""
    a = argparse.Namespace(nombre=nombre, planilla=ruta_planilla)
    d = os.path.join(CACHE, a.nombre)
    meta = leer_meta(a.nombre)
    fps = meta["fps"]
    est = json.load(open(os.path.join(d, "estadisticas.json"), encoding="utf-8"))
    if a.planilla is None:  # planillas/<partido>.json si existe (partido = nombre sin tramo ni variante)
        import re
        partido = re.sub(r"_\d+s-(\d+|fin)s$", "", a.nombre.split("__")[0])
        ruta = os.path.join(os.path.dirname(CACHE), "planillas", partido + ".json")
        a.planilla = ruta if os.path.exists(ruta) else None
    planilla = json.load(open(a.planilla, encoding="utf-8")) if a.planilla else {}
    eq_nombre = R.nombres_equipos(a.nombre)
    if "local" in planilla or "visita" in planilla:  # planilla del sitio (worker): local/visita -> equipo1/equipo2
        loc = next((k for k, v in eq_nombre.items() if v.lower() == str(planilla.get("_local", "")).lower()), None)
        otro = "equipo2" if loc == "equipo1" else "equipo1"
        planilla = {loc: planilla.get("local") or {}, otro: planilla.get("visita") or {}} if loc else {}
    planilla = {k: normalizar_planilla(v) for k, v in planilla.items() if not k.startswith("_")}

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

    ev = pd.read_parquet(os.path.join(d, "eventos.parquet"))
    otro = {"equipo1": "equipo2", "equipo2": "equipo1"}
    jugadas = []
    for e in ev.itertuples():
        seg = (e.frame - meta["cuadro_inicio"]) / fps
        if e.tipo == "remate":
            tipo = "posible gol" if e.resultado == "al_arco" else "remate"
            txt = {"al_arco": "al arco (posible gol: confirmar en el video)", "atajado": "atajado", "bloqueado": "bloqueado",
                   "desviado": "desviado"}.get(e.resultado, e.resultado)
            fuera = getattr(e, "zona", None) == "fuera"
            if fuera:
                tipo = "remate"  # desde fuera del area el gol no vale (salvo rebote en un defensa = autogol)
            jugadas.append(dict(seg=seg, tipo=tipo, equipo=eq_nombre.get(e.equipo, e.equipo),
                                quien=quien_txt(e.de, e.equipo),
                                detalle=("Remate DE FUERA DEL AREA " if fuera else "Remate ") + txt))
        elif e.tipo == "recuperacion" and e.resultado in ("robo", "intercepcion"):
            perdio = otro.get(e.equipo, e.equipo)
            jugadas.append(dict(seg=seg, tipo="perdida" if e.resultado == "robo" else "pase cortado",
                                equipo=eq_nombre.get(perdio, perdio), quien=quien_txt(e.de, perdio),
                                detalle=("Le quito la pelota " if e.resultado == "robo" else "Corto el pase ")
                                + quien_txt(e.a, e.equipo) + f" ({eq_nombre.get(e.equipo, e.equipo)})"))
    dt = analisis_dt(ev, lados, eq_nombre, quien_txt, pos, clave, etiqueta_de, meta, fps)
    # Regla del usuario: equipo sin numeros en su planilla = sin estadisticas por jugador (no se puede saber quien
    # es quien). Se entregan solo las del equipo. Solo aplica si hay planilla (en el sitio siempre la hay).
    sin_numeros = [eq for eq in ("equipo1", "equipo2") if planilla and not planilla.get(eq)]
    for eq in sin_numeros:
        lista = [x for x in lista if x["equipo"] != eq]
        jugadas = [dict(x, quien="-") if x["equipo"] == eq_nombre.get(eq, eq) else x for x in jugadas]
        if eq in dt:
            r = dt[eq]
            r.update(red=[], nodos={}, mas_buscados=[], conectores=[], salida_arquero=None)
            for k in ("perdidas", "contragolpes_recibidos"):
                r[k] = [dict(p, quien="-") for p in r[k]]
            r["remates"] = [dict(x, quien="-", cadena=[dict(c, quien="-") for c in x["cadena"]]) for x in r["remates"]]
            r["conclusiones"] = [t for t in r["conclusiones"] if not t.startswith(("Sociedad", "Mas pelotas", "Salida"))] \
                + ["Sin numeros de camiseta en la planilla: no hay estadisticas por jugador."]
    from pathlib import Path
    datos_video = Path(meta["video"]).resolve().as_uri()  # codifica tildes y los caracteres raros de la carpeta
    datos = dict(partido=a.nombre, jugadas=jugadas, video=datos_video, inicio_video=meta["cuadro_inicio"] / fps, minutos=round((meta["cuadro_fin"] - meta["cuadro_inicio"]) / fps / 60),
                 reporte=open(os.path.join(d, "reporte.txt"), encoding="utf-8").read(),
                 equipos=equipos, jugadores=lista, con_planilla=bool(planilla), dt=dt, sin_numeros=sin_numeros)
    tiempos = os.path.join(d, "tiempos.json")
    if os.path.exists(tiempos):
        datos["tiempos"] = json.load(open(tiempos, encoding="utf-8"))
    return datos


PLANTILLA = r"""<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><title>Reporte</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
 body{font-family:system-ui,Segoe UI,sans-serif;background:#16181d;color:#e8e8e8;margin:0;padding:16px}
 h1{font-size:20px;margin:0 0 4px} .sub{color:#9aa;font-size:13px;margin-bottom:14px}
 .fila{display:flex;gap:16px;flex-wrap:wrap} .caja{background:#20232a;border-radius:10px;padding:14px}
 select{background:#2a2e36;color:#eee;border:1px solid #444;border-radius:6px;padding:6px;font-size:14px;width:100%}
 pre{font-size:12px;line-height:1.35;margin:0;white-space:pre} canvas{display:block;max-width:100%}
 .stats{display:grid;grid-template-columns:1fr auto;gap:4px 18px;font-size:14px;margin-top:10px}
 .stats b{text-align:right} table{border-collapse:collapse;font-size:13px;width:100%} td,th{padding:4px 8px;border-bottom:1px solid #2c3038} tr[data-s]:hover{background:#2a2e36} .nota{color:#9aa;font-size:12px;margin-top:8px;max-width:560px}
 .tabs button{background:#2a2e36;color:#ddd;border:0;border-radius:6px;padding:6px 10px;margin:0 6px 8px 0;cursor:pointer}
 .tabs button.on{background:#3b82f6;color:#fff}
</style></head><body>
<h1 id="titulo"></h1><div class="sub" id="sub"></div>
<div class="tabs" id="versiones" style="margin-bottom:6px"></div>
<div class="fila">
 <div class="caja" style="flex:1 1 600px">
  <div class="tabs" id="tabs"></div>
  <select id="sel"></select>
  <div class="tabs" id="dtmodos" style="margin-top:8px;display:none"></div>
  <canvas id="cv" width="600" height="340" style="margin-top:10px"></canvas>
  <div class="stats" id="stats"></div>
  <div class="nota" id="nota"></div>
 </div>
 <div class="caja" style="flex:0 1 auto"><pre id="rep"></pre></div>
</div>
<div class="fila" style="margin-top:16px">
 <div class="caja" style="flex:1 1 520px">
  <h2 style="font-size:16px;margin:0 0 8px">Jugadas minuto a minuto</h2>
  <div class="tabs" id="filtros"></div>
  <div style="max-height:420px;overflow:auto"><table id="tabla"></table></div>
  <div class="nota">Clic en una jugada: el video salta 3 s antes. Los goles no se confirman (el video no tiene marcador):
   los remates "al arco" son posibles goles para revisar.</div>
 </div>
 <div class="caja" style="flex:1 1 520px">
  <video id="vid" controls preload="metadata" style="width:100%;border-radius:8px;background:#000"></video>
  <div class="nota" id="vidnota"></div>
 </div>
</div>
<script>
const TODOS = __DATOS__;
let D = TODOS[0];
const LARGO=28, ANCHO=15, NX=__NX__, NY=__NY__, ESC=20, M=10;
let modo = 'jug';
const tabs = document.getElementById('tabs');
[['jug','Por jugador'],['eq','Por equipo'],['dt','Para el DT']].forEach(([k,t])=>{const b=document.createElement('button');b.textContent=t;
 b.onclick=()=>{modo=k;llenar();};b.dataset.k=k;tabs.appendChild(b);});
const sel = document.getElementById('sel');
function llenar(){
 [...tabs.children].forEach(b=>b.classList.toggle('on',b.dataset.k===modo));
 sel.innerHTML='';
 document.getElementById('dtmodos').style.display = modo==='dt' ? '' : 'none';
 if(modo==='dt'){ Object.entries(D.dt||{}).forEach(([k,e])=>{const o=document.createElement('option');o.value=k;o.textContent=e.nombre;sel.appendChild(o);});
  if(!sel.options.length){const o=document.createElement('option');o.textContent='Sin datos de cancha para este analisis';sel.appendChild(o);} }
 else if(modo==='eq'){ Object.entries(D.equipos).forEach(([k,e])=>{const o=document.createElement('option');o.value=k;o.textContent=e.nombre+' (jugadores de campo)';sel.appendChild(o);}); }
 else { let grupo=null, og=null;
  D.jugadores.forEach((j,i)=>{ if(j.equipo_nombre!==grupo){grupo=j.equipo_nombre;og=document.createElement('optgroup');og.label=grupo;sel.appendChild(og);}
   const o=document.createElement('option');o.value=i;o.textContent=j.etiqueta+'  ('+j.seg_pantalla+' s en pantalla)';og.appendChild(o);}); }
 mostrar();
}
sel.onchange = mostrar;
function color(v){ // azul -> cian -> verde -> amarillo -> rojo
 const s=[[0,0,130],[0,120,255],[0,220,160],[240,230,0],[230,30,0]]; v=Math.max(0,Math.min(1,v))*(s.length-1);
 const i=Math.min(s.length-2,Math.floor(v)), f=v-i; return s[i].map((c,k)=>Math.round(c+(s[i+1][k]-c)*f));
}
function suavizar(g){ const r=1, out=g.map(f=>f.map(()=>0));
 for(let y=0;y<NY;y++)for(let x=0;x<NX;x++){let s=0,w=0;for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){
  const yy=y+dy,xx=x+dx; if(yy<0||yy>=NY||xx<0||xx>=NX)continue; const p=Math.exp(-(dx*dx+dy*dy)/0.8); s+=g[yy][xx]*p; w+=p;} out[y][x]=s/w;}
 return out;}
function dibujar(grid){
 const cv=document.getElementById('cv'), c=cv.getContext('2d');
 c.fillStyle='#16181d'; c.fillRect(0,0,cv.width,cv.height);
 const g=suavizar(grid); const vals=g.flat().sort((a,b)=>a-b); const tope=vals[Math.floor(vals.length*0.995)]||1;
 const cw=LARGO*ESC/NX, ch=ANCHO*ESC/NY;
 for(let y=0;y<NY;y++)for(let x=0;x<NX;x++){const [r,gg,b]=color(g[y][x]/tope); c.fillStyle=`rgb(${r},${gg},${b})`;
  c.fillRect(M+x*cw, M+y*ch, cw+0.6, ch+0.6);}
 c.strokeStyle='#fff'; c.lineWidth=2; c.strokeRect(M,M,LARGO*ESC,ANCHO*ESC); c.lineWidth=1;
 c.beginPath(); c.moveTo(M+LARGO*ESC/2,M); c.lineTo(M+LARGO*ESC/2,M+ANCHO*ESC); c.stroke();
 c.beginPath(); c.arc(M+LARGO*ESC/2,M+ANCHO*ESC/2,1.8*ESC,0,2*Math.PI); c.stroke();
 c.beginPath(); c.arc(M,M+ANCHO*ESC/2,6.6*ESC,-Math.PI/2,Math.PI/2); c.stroke();
 c.beginPath(); c.arc(M+LARGO*ESC,M+ANCHO*ESC/2,6.6*ESC,Math.PI/2,3*Math.PI/2); c.stroke();
 c.fillStyle='#000'; c.fillRect(M-4,M+(ANCHO/2-1.5)*ESC,5,3*ESC); c.fillRect(M+LARGO*ESC-1,M+(ANCHO/2-1.5)*ESC,5,3*ESC);
}
// ---- Para el DT
let dtmodo='red';
const dtm=document.getElementById('dtmodos');
[['red','Red de pases'],['perd','Donde pierde la pelota'],['rem','Remates y como se armaron']].forEach(([k,t])=>{
 const b=document.createElement('button');b.textContent=t;b.dataset.k=k;b.onclick=()=>{dtmodo=k;mostrar();};dtm.appendChild(b);});
function canchaVacia(){
 const cv=document.getElementById('cv'), c=cv.getContext('2d');
 c.fillStyle='#1d4d2b'; c.fillRect(0,0,cv.width,cv.height); c.fillStyle='#235a33';
 for(let i=0;i<7;i++) if(i%2) c.fillRect(M+i*LARGO*ESC/7,M,LARGO*ESC/7,ANCHO*ESC);
 c.strokeStyle='#fff'; c.lineWidth=2; c.strokeRect(M,M,LARGO*ESC,ANCHO*ESC); c.lineWidth=1;
 c.beginPath(); c.moveTo(M+LARGO*ESC/2,M); c.lineTo(M+LARGO*ESC/2,M+ANCHO*ESC); c.stroke();
 c.beginPath(); c.arc(M+LARGO*ESC/2,M+ANCHO*ESC/2,1.8*ESC,0,2*Math.PI); c.stroke();
 c.setLineDash([4,4]); [4.04, LARGO-4.04].forEach(x=>{c.beginPath();c.moveTo(M+x*ESC,M);c.lineTo(M+x*ESC,M+ANCHO*ESC);c.stroke();}); c.setLineDash([]);
 c.fillStyle='#000'; c.fillRect(M-4,M+(ANCHO/2-1.5)*ESC,5,3*ESC); c.fillRect(M+LARGO*ESC-1,M+(ANCHO/2-1.5)*ESC,5,3*ESC);
 return c;
}
const P=(x,y)=>[M+x*ESC,M+y*ESC];
function flechaAtaque(c,r){ // indica hacia donde ataca el equipo
 const der=r.defiende==='izq'; c.fillStyle='rgba(255,255,255,.85)'; c.font='12px system-ui';
 c.fillText(der?'ataca  →':'←  ataca', der?M+LARGO*ESC-70:M+8, M+ANCHO*ESC+16);
}
function mostrarDT(){
 const st=document.getElementById('stats'), nota=document.getElementById('nota');
 [...dtm.children].forEach(b=>b.classList.toggle('on',b.dataset.k===dtmodo));
 const r=(D.dt||{})[sel.value]; if(!r){st.innerHTML='';nota.textContent='Este analisis no tiene la cancha ubicada: no hay datos para el DT.';canchaVacia();return;}
 const c=canchaVacia(); flechaAtaque(c,r);
 if(dtmodo==='red'){
  const max=Math.max(1,...r.red.map(p=>p.n));
  r.red.forEach(p=>{const a=r.nodos[p.de], b=r.nodos[p.a]; if(!a||!b||p.n<2)return;
   c.strokeStyle=`rgba(250,204,21,${0.25+0.75*p.n/max})`; c.lineWidth=1+6*p.n/max;
   c.beginPath(); c.moveTo(...P(...a)); c.lineTo(...P(...b)); c.stroke();});
  c.lineWidth=1; Object.entries(r.nodos).forEach(([k,[x,y]])=>{const [px,py]=P(x,y);
   c.fillStyle='#3b82f6'; c.beginPath(); c.arc(px,py,9,0,2*Math.PI); c.fill();
   c.fillStyle='#fff'; c.font='bold 11px system-ui'; c.fillText(k.replace(/^sin numero \((.*)\)$/,'$1').slice(0,18),px+11,py+4);});
  nota.textContent='Cada punto es la posicion media del jugador; la linea es mas gruesa cuanto mas pases se dieron entre los dos (minimo 2).';
 } else if(dtmodo==='perd'){
  r.perdidas.forEach(p=>{const [px,py]=P(p.x,p.y); c.fillStyle=p.tipo==='pase cortado'?'#fbbf24':'#f87171';
   c.beginPath(); c.arc(px,py,6,0,2*Math.PI); c.fill();});
  nota.textContent='Rojo: le quitaron la pelota. Amarillo: le cortaron el pase. La linea punteada es el borde del area (4 m).';
 } else {
  r.remates.forEach(x=>{ const pts=x.cadena.map(k=>P(k.x,k.y)); if(x.x!=null) pts.push(P(x.x,x.y));
   c.strokeStyle=x.fuera_area?'#fbbf24':'#34d399'; c.lineWidth=2;
   if(pts.length>1){c.beginPath();c.moveTo(...pts[0]);pts.slice(1).forEach(p=>c.lineTo(...p));c.stroke();}
   pts.forEach((p,i)=>{c.fillStyle=i===pts.length-1?'#ef4444':'#fff';c.beginPath();c.arc(p[0],p[1],i===pts.length-1?6:3,0,2*Math.PI);c.fill();});});
  nota.textContent='Cada linea es la jugada desde que el equipo gano la pelota hasta el remate (punto rojo). Verde: remate desde el area; amarillo: de fuera del area.';
 }
 const tabla=(titulo,filas)=>filas.length?`<span style="grid-column:1/3;color:#9aa;margin-top:8px">${titulo}</span>`+filas.map(([a,b])=>`<span>${a}</span><b>${b}</b>`).join(''):'';
 const zonaTxt=z=>{const [t,cc]=z.split('|');return 'tercio '+t+', carril '+cc;};
 st.innerHTML=
  `<span style="grid-column:1/3"><b style="text-align:left;display:block">Lo que dicen los datos</b>${r.conclusiones.map(t=>'• '+t).join('<br>')}</span>`+
  tabla('Sociedades de pases (mas repetidas)', r.red.slice(0,8).map(p=>[p.de+' → '+p.a, p.n]))+
  tabla('Jugadores mas buscados (pases recibidos)', r.mas_buscados.map(([k,v])=>[k,v]))+
  tabla('Quien pierde mas pelotas', Object.entries(r.perdidas.reduce((m,p)=>(m[p.quien]=(m[p.quien]||0)+1,m),{})).filter(([k])=>k!=='?'&&k!=='sin identificar').sort((a,b)=>b[1]-a[1]).slice(0,6))+
  tabla('Donde pierde la pelota', Object.entries(r.perdidas_zona).sort((a,b)=>b[1]-a[1]).slice(0,5).map(([k,v])=>[zonaTxt(k),v]))+
  tabla('Donde recupera la pelota (presion)', Object.entries(r.recupera_tercio).map(([k,v])=>['tercio '+k,v]))+
  tabla('Pases por zona del campo', Object.entries(r.pases_tercio).map(([k,v])=>['tercio '+k,v]))+
  tabla('Perdidas cada 5 minutos', r.perdidas_por_bloque.map(b=>[b.desde_min+'-'+(b.desde_min+5)+' min',b.perdidas]))+
  tabla('Remates', [['total',r.remates.length],['desde fuera del area',r.remates.filter(x=>x.fuera_area).length],
   ['seg. desde recuperar hasta rematar (mediana)', r.seg_hasta_remate??'-'],['contragolpes recibidos', r.contragolpes_recibidos.length]]);
}
function mostrar(){
 if(modo==='dt') return mostrarDT();
 const st=document.getElementById('stats'), nota=document.getElementById('nota');
 if(modo==='eq'){ const e=D.equipos[sel.value]; if(!e)return; dibujar(e.grid); st.innerHTML='';
  nota.textContent='Todos los jugadores de campo del equipo (sin arquero). Las zonas que la camara filmo mas tiempo salen mas calientes.'; return; }
 const j=D.jugadores[sel.value]; if(!j)return; dibujar(j.grid);
 const tot=j.pases_ok+j.pases_mal;
 const filas=[['Equipo',j.equipo_nombre],['Tiempo en pantalla',j.seg_pantalla+' s'],['Tiempo con la pelota',j.seg_pelota+' s'],
  ['Pases acertados',j.pases_ok],['Pases errados',j.pases_mal],['% acierto',tot?Math.round(100*j.pases_ok/tot)+'%':'-'],
  ['Recuperaciones',j.recuperaciones],['Le quitaron la pelota',j.robos],['Pelotas que saco afuera',j.afuera],
  ['Perdidas en total',j.perdidas+' (robos + pases cortados + afuera + sueltas)']];
 st.innerHTML=filas.map(([a,b])=>`<span>${a}</span><b>${b}</b>`).join('');
 nota.textContent=(j.con_numero?'Juntado por dorsal leido ('+j.piezas+' pedazos del seguimiento). ':'Sin dorsal leido: es un pedazo del seguimiento, no un jugador completo. ')
  +'Cuenta solo lo que el bot logro seguir: los numeros son parciales.'+(D.con_planilla?'':' Sin planilla: falta poner nombres.');
}
// ---- jugadas
const vid=document.getElementById('vid');
vid.onerror=()=>{document.getElementById('vidnota').textContent='No se pudo abrir el video: '+decodeURI(D.video);};
const FILTROS=[['todas','Todas'],['perdida','Le quitaron la pelota'],['pase cortado','Pases cortados'],['remate','Remates'],['posible gol','Posibles goles']];
let filtro='todas';
const fil=document.getElementById('filtros');
function filtros(){ fil.innerHTML='';
 FILTROS.forEach(([k,t])=>{const b=document.createElement('button');b.dataset.k=k;
  b.textContent=t+' ('+(k==='todas'?D.jugadas.length:D.jugadas.filter(j=>j.tipo===k||(k==='remate'&&j.tipo==='posible gol')).length)+')';
  b.onclick=()=>{filtro=k;tabla();};fil.appendChild(b);}); }
// ---- pestanas de version (normal / optimizado / 12 cuadros/s): todo lo de arriba se rehace con esa version
const vers=document.getElementById('versiones');
function minTotal(t){ return t? Math.round(Object.values(t).reduce((a,b)=>a+b,0)) : null; }
function elegir(i){
 D=TODOS[i];
 [...vers.children].forEach((b,k)=>b.classList.toggle('on',k===i));
 document.getElementById('titulo').textContent = D.partido.split('__')[0].replace(/_/g,' ');
 const mt=minTotal(D.tiempos);
 document.getElementById('sub').textContent = D.minutos+' min de video analizados'+(mt?' en '+mt+' min de computador':'')
  +'. Lo mide el bot: puede equivocarse.';
 document.getElementById('rep').textContent = D.reporte;
 if(vid.getAttribute('src')!==D.video) vid.src=D.video;
 llenar(); filtros(); tabla();
}
if(TODOS.length>1) TODOS.forEach((t,i)=>{const b=document.createElement('button');b.textContent=t.pestana;b.onclick=()=>elegir(i);vers.appendChild(b);});
function mmss(s){s=Math.max(0,Math.round(s));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');}
const COL={'perdida':'#f87171','pase cortado':'#fbbf24','remate':'#60a5fa','posible gol':'#34d399'};
function tabla(){
 [...fil.children].forEach(b=>b.classList.toggle('on',b.dataset.k===filtro));
 const t=document.getElementById('tabla');
 const filas=D.jugadas.filter(j=>filtro==='todas'||j.tipo===filtro||(filtro==='remate'&&j.tipo==='posible gol'));
 t.innerHTML='<tr style="color:#9aa;text-align:left"><th>Min</th><th></th><th>Equipo</th><th>Jugador</th><th>Que paso</th></tr>'+
  filas.map((j,i)=>`<tr data-s="${j.seg}" style="cursor:pointer"><td>${mmss(j.seg)}</td>
   <td><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${COL[j.tipo]}"></span></td>
   <td>${j.equipo}</td><td>${j.quien}</td><td>${j.detalle}</td></tr>`).join('');
 [...t.querySelectorAll('tr[data-s]')].forEach(r=>r.onclick=()=>{vid.currentTime=Math.max(0,+r.dataset.s+D.inicio_video-3);vid.play();});
}
elegir(0);
</script></body></html>"""

if __name__ == "__main__":
    main()




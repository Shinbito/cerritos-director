"""Reporte final de un partido en texto: posesion (total y por bloques de tiempo), pases y remates (solo CPU).

Uso:
  python pipeline/eventos/reporte.py NOMBRE
Lee cache/NOMBRE/estadisticas.json (de eventos.py) y roles para saber cual es el local.
Escribe cache/NOMBRE/reporte.txt. Tambien lo llama eventos.py al terminar.
Los numeros son lo que mide el bot, con sus errores (ver ESTADO.md): pases ~80% bien, remates poco confiables.
"""
import argparse, json, os, re, sys
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from comun import CACHE, leer_meta


def nombres_equipos(nombre):
    """equipo1/equipo2 -> nombre del equipo, si roles dice cual es el local y el nombre trae 'a_vs_b'."""
    d = os.path.join(CACHE, nombre)
    nombres = {"equipo1": "Equipo 1", "equipo2": "Equipo 2"}
    partido = re.sub(r"_\d+s-(\d+|fin)s$", "", nombre.split("__")[0])  # sin "__variante" ni el tramo
    if "_vs_" not in partido:
        return nombres
    local, visita = (p.replace("_", " ").title() for p in partido.split("_vs_", 1))
    for arch in ("roles_detecciones.parquet", "roles.parquet"):
        ruta = os.path.join(d, arch)
        if not os.path.exists(ruta):
            continue
        r = pd.read_parquet(ruta)
        if "es_local" not in r:
            continue
        m = r[r["rol"].isin(["equipo1", "equipo2"])].groupby("rol")["es_local"].mean()
        if m.notna().all() and len(m) == 2:
            loc = m.idxmax()
            vis = "equipo2" if loc == "equipo1" else "equipo1"
            return {loc: local, vis: visita}
    return nombres


def reporte(nombre):
    d = os.path.join(CACHE, nombre)
    with open(os.path.join(d, "estadisticas.json"), encoding="utf-8") as f:
        est = json.load(f)
    meta = leer_meta(nombre)
    eq = nombres_equipos(nombre)
    e1, e2 = "equipo1", "equipo2"
    minutos = (meta["cuadro_fin"] - meta["cuadro_inicio"]) / meta["fps"] / 60
    ancho = max(14, max(len(v) for v in eq.values()) + 2)

    def fila(titulo, a, b):
        return f"  {titulo:<26}{str(a):>{ancho}}{str(b):>{ancho}}"

    L = [f"REPORTE: {nombre}  ({minutos:.0f} min de video analizados)",
         "Ojo: lo mide el bot; puede equivocarse (pases ~80% bien, remates poco confiables).", "",
         fila("", eq[e1], eq[e2]), fila("", "-" * (ancho - 2), "-" * (ancho - 2))]
    pos = est["posesion"]
    L.append(fila("Posesion", f"{pos[e1]:.0f}%", f"{pos[e2]:.0f}%"))
    pa = est["pases"]
    for k in (e1, e2):
        pa[k]["total"] = pa[k]["completos"] + pa[k]["fallidos"]
        pa[k]["pct"] = f"{100 * pa[k]['completos'] / pa[k]['total']:.0f}%" if pa[k]["total"] else "-"
    L.append(fila("Pases totales", pa[e1]["total"], pa[e2]["total"]))
    L.append(fila("  acertados", pa[e1]["completos"], pa[e2]["completos"]))
    L.append(fila("  errados", pa[e1]["fallidos"], pa[e2]["fallidos"]))
    L.append(fila("  % acierto", pa[e1]["pct"], pa[e2]["pct"]))
    rem = est.get("remates", {})
    r1, r2 = rem.get(e1, {}), rem.get(e2, {})
    L.append(fila("Remates", sum(r1.values()), sum(r2.values())))
    L.append(fila("  al arco", r1.get("al_arco", 0) + r1.get("atajado", 0), r2.get("al_arco", 0) + r2.get("atajado", 0)))
    L.append(fila("  atajados", r1.get("atajado", 0), r2.get("atajado", 0)))
    fu = est.get("remates_fuera_area", {})
    L.append(fila("  de fuera del area", fu.get(e1, 0), fu.get(e2, 0)))
    L.append(fila("  bloqueados", r1.get("bloqueado", 0), r2.get("bloqueado", 0)))
    L.append(fila("  desviados", r1.get("desviado", 0), r2.get("desviado", 0)))
    co = est.get("conducciones")
    if co:
        L.append(fila("Conducciones", co[e1]["total"], co[e2]["total"]))
        L.append(fila("  hacia el arco rival", co[e1]["progresivas"], co[e2]["progresivas"]))
        L.append(fila("  metros con pelota", f"{co[e1]['metros']:.0f} m", f"{co[e2]['metros']:.0f} m"))
    rec = est.get("recuperaciones", {})
    L.append(fila("Recuperaciones", sum(rec.get(e1, {}).values()), sum(rec.get(e2, {}).values())))
    per = est.get("perdidas", {})
    L.append(fila("Perdidas", per.get(e1, 0), per.get(e2, 0)))

    bloques = est.get("posesion_por_bloque", [])
    if bloques:
        L += ["", "POSESION POR TIEMPO (minutos del video)", fila("", eq[e1], eq[e2])]
        for b in bloques:
            if b[e1] is None:
                txt = (f"{b['desde_min']:.0f}-{b['hasta_min']:.0f} min", "-", "-")
            else:
                txt = (f"{b['desde_min']:.0f}-{b['hasta_min']:.0f} min", f"{b[e1]:.0f}%", f"{b[e2]:.0f}%")
            barra = "#" * round((b[e1] or 0) / 5) if b[e1] is not None else ""
            L.append(fila(*txt) + f"   {barra}")
        L.append(f"  (# = 5% de posesion de {eq[e1]})")
    if eq[e1] == "Equipo 1":
        L += ["", "Quien es Equipo 1 / Equipo 2: ver pipeline/equipos/revision/" + meta["nombre"] + "/equipos_muestras.jpg",
              "(para que salgan los nombres: agregar el partido a pipeline/equipos/locales.json)"]
    L += ["", f"Cuadros con dueno de la pelota: {100 * est.get('cuadros_con_dueno', 0):.0f}% "
              "(si es bajo, los numeros cuentan menos jugadas de las que hubo)"]
    texto = "\n".join(L)
    with open(os.path.join(d, "reporte.txt"), "w", encoding="utf-8") as f:
        f.write(texto + "\n")
    return texto


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("nombre")
    print(reporte(p.parse_args().nombre))


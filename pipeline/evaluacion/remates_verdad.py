"""Pasa la anotacion de remates del usuario (Excel/CSV con el reloj del marcador) a segundos de video y la compara
con los remates del bot.

Uso:
  venv_etiquetar/Scripts/python.exe pipeline/evaluacion/remates_verdad.py anotaciones/whisky_remates_1T_07-15.xlsx \
      --partido whisky_vs_union_la_villa [--nombre whisky_vs_union_la_villa_400s-890s] [--tol 3]
(el venv_etiquetar tiene openpyxl para leer .xlsx; el venv del bot no)

Reloj -> video: con los periodos leidos del marcador (verdad/<partido>_goles.json): video_s = inicio_s + (reloj - reloj_inicio).
OJO (lo vio el usuario): el marcador cambia 5-27 s DESPUES del gol; la jugada real es la anotada a mano.
Columnas: reloj (mm:ss), equipo, jugador, que_fue (gol / remate al arco / remate / asistencia / pase_largo...), notas.
Con --nombre compara con cache/NOMBRE/eventos.parquet: cuantos remates anotados encontro el bot (+-tol s)
y cuantos remates del bot no estan anotados.
"""
import argparse, json, os, re
import pandas as pd

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(os.path.dirname(AQUI))


def a_seg(v):
    """'07:34', '07:34:00' (Excel lo lee como hh:mm:ss) o un datetime.time -> segundos de reloj."""
    if hasattr(v, "hour"):
        return v.hour * 60 + v.minute  # Excel: 07:34 quedo como 07 h 34 min
    p = [int(x) for x in str(v).strip().split(":") if x != ""]
    return p[0] * 60 + p[1]


def tipo_de(que, notas):
    t = f"{que} {notas}".lower()
    if "gol" in que.lower():
        return "gol"
    if "asistencia" in t or "pase" in t:
        return "pase"
    return "remate"


def main():
    p = argparse.ArgumentParser()
    p.add_argument("anotacion")
    p.add_argument("--partido", required=True)
    p.add_argument("--nombre", default=None)
    p.add_argument("--tol", type=float, default=3.0)
    a = p.parse_args()
    d = pd.read_excel(a.anotacion) if a.anotacion.endswith(".xlsx") else pd.read_csv(a.anotacion, sep=None, engine="python")
    d = d.dropna(subset=["reloj"])
    g = json.load(open(os.path.join(AQUI, "verdad", f"{a.partido}_goles.json"), encoding="utf-8"))
    per = g["periodos"]["1"]  # (el tramo anotado es del 1er tiempo)
    filas = []
    for r in d.itertuples():
        reloj = a_seg(r.reloj)
        notas = "" if pd.isna(r.notas) else str(r.notas)
        filas.append(dict(reloj=f"{reloj // 60:02d}:{reloj % 60:02d}", video_s=per["inicio_s"] + reloj - per["reloj_inicio"],
                          equipo=str(r.equipo).strip(), jugador=str(r.jugador).strip(), que_fue=str(r.que_fue).strip(),
                          tipo=tipo_de(str(r.que_fue), notas), notas=notas,
                          fuera_area="fuera" in notas.lower() and "area" in notas.lower(),
                          anulado="anulado" in notas.lower()))
    v = pd.DataFrame(filas)
    salida = os.path.splitext(a.anotacion)[0] + ".json"
    v.to_json(salida, orient="records", force_ascii=False, indent=1)
    print(v[["reloj", "video_s", "equipo", "jugador", "tipo", "notas"]].to_string(index=False))
    print(f"-> {salida}")
    if not a.nombre:
        return
    meta = json.load(open(os.path.join(RAIZ, "cache", a.nombre, "meta.json"), encoding="utf-8"))
    ev = pd.read_parquet(os.path.join(RAIZ, "cache", a.nombre, "eventos.parquet"))
    bot = ev[ev.tipo == "remate"].copy()
    bot["video_s"] = bot["frame"] / meta["fps"]
    verdad = v[v.tipo.isin(["remate", "gol"])]
    usados, encontrados = set(), 0
    print("\nRemates anotados -> que encontro el bot:")
    for r in verdad.itertuples():
        cerca = bot[(bot.video_s - r.video_s).abs() <= a.tol]
        cerca = cerca[[i not in usados for i in cerca.index]]
        if len(cerca):
            i = (cerca.video_s - r.video_s).abs().idxmin()
            usados.add(i)
            encontrados += 1
            b = bot.loc[i]
            print(f"  {r.reloj} {r.tipo:6s} {r.equipo:15s} OK   bot: {b.resultado} ({b.get('zona', '')}) a {b.video_s - r.video_s:+.1f} s")
        else:
            print(f"  {r.reloj} {r.tipo:6s} {r.equipo:15s} NO lo encontro")
    sobran = bot[[i not in usados for i in bot.index]]
    print(f"\nEncontrados {encontrados} de {len(verdad)} remates/goles anotados; remates del bot que no estan anotados: {len(sobran)}")
    for b in sobran.itertuples():
        reloj = b.video_s - per["inicio_s"] + per["reloj_inicio"]
        print(f"  {int(reloj // 60):02d}:{int(reloj % 60):02d} {b.equipo} {b.resultado} ({getattr(b, 'zona', '')})")


if __name__ == "__main__":
    main()

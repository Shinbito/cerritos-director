"""Estima donde se para el que graba en un partido (x, y, z de la camara), con una busqueda amplia en unos
pocos cuadros con muchas lineas (los de las hojas de lineas.py). Despues propagar.py usa esa posicion fija.

Uso: python posicion.py NOMBRE [--n 6]
Escribe _trabajo/NOMBRE/posicion.json: {"centro": [x, y, z], "por_cuadro": [...]}.
"""
import argparse, os
import numpy as np

from base import (lineas, leer_chico, info_trabajo, carpeta_trabajo, camara, ajustar_camara, evaluar, guardar_json)
import buscar
import lineas as lin


def main(nombre, n=6):
    info = info_trabajo(nombre)
    d = os.path.join(carpeta_trabajo(nombre), "hojas")
    # cuadros con muchas lineas: los mismos criterios de las hojas
    frs = lin.cuadros_chicos(nombre)
    paso = max(1, int(round(25 * info["fps"] / info["paso_chico"])))
    cand = []
    for fr in frs[::paso]:
        L = lineas(leer_chico(nombre, fr), info["marcador"])
        rs = lin.rectas(L)
        cand.append((sum(g["largo"] for g in rs) + 150 * len(lin.cruces(L, rs)), fr))
    cand.sort(reverse=True)
    elegidos = []
    for s, fr in cand:
        if all(abs(fr - e) > 90 * info["fps"] for e in elegidos):
            elegidos.append(fr)
        if len(elegidos) >= n:
            break
    out = []
    for fr in elegidos:
        L = lineas(leer_chico(nombre, fr), info["marcador"])
        G = np.vstack([buscar.grilla([cx], [cy], czs=[cz], pans=np.arange(-84, 85, 4), tilts=np.arange(2, 26, 2),
                                     fs=np.geomspace(900, 4000, 8))
                       for cx in (6, 10, 14, 18, 22) for cy in (16.5, 18.5, 21) for cz in (1.8, 2.6)])
        sc = np.empty(len(G))
        for i in range(0, len(G), 2000):
            Hs = buscar.H_lote(G[i:i + 2000], L["w"], L["h"])
            sc[i:i + 2000] = np.maximum(buscar.puntaje_lote(Hs, L, sigma=10), 0) * buscar.calce_zona(Hs, L) ** 2
        mejores = []
        for j in np.argsort(-sc)[:6]:
            q = ajustar_camara(G[j], L, sigmas=(16, 8, 4, 2.5), maxfev=600)
            H = camara(q, L["w"], L["h"])
            s = float(max(buscar.puntaje_lote(H[None], L, sigma=3)[0], 0) * buscar.calce_zona(H[None], L)[0] ** 2)
            e = evaluar(H, L, info["marcador"])
            mejores.append((s, q, e["cob"]))
        mejores.sort(key=lambda t: -t[0])
        s, q, cob = mejores[0]
        out.append(dict(cuadro=fr, s=s, cob=cob, q=[round(float(v), 3) for v in q]))
        print(nombre, fr, round(s), round(cob, 2), np.round(q, 2).tolist(), flush=True)
    buenos = [o for o in out if o["cob"] >= 0.4] or out
    centro = np.median([o["q"][:3] for o in buenos], axis=0)
    guardar_json(os.path.join(carpeta_trabajo(nombre), "posicion.json"),
                 dict(centro=[round(float(v), 2) for v in centro], por_cuadro=out))
    print(nombre, "camara en", np.round(centro, 2).tolist(), flush=True)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("nombre")
    ap.add_argument("--n", type=int, default=6)
    a = ap.parse_args()
    main(a.nombre, a.n)

"""Ayuda para semillas: dibuja el modelo con una camara adivinada a mano (x y z giro inclinacion roll foco)
y el resultado de ajustarla contra las lineas, para ver rapido si la adivinanza esta cerca.

Con --local: antes del ajuste prueba una grilla ALREDEDOR de la adivinanza (giro +-8, inclinacion +-4,
foco x0.75-1.33, x +-3 m, y +-1.5 m) con el puntaje vectorizado de buscar.py y afina las 4 mejores
(mucho mas robusto que afinar desde un solo punto).

Uso: python probar_q.py NOMBRE CUADRO x y z giro incl roll foco [--der] [--local] [--sigmas 40 20 10 5 2.5]
Escribe _trabajo/NOMBRE/semillas/CUADRO_q.jpg (arriba: adivinanza, abajo: ajustada) e imprime la q ajustada.
"""
import argparse, os
import cv2
import numpy as np

import base
from base import (lineas, leer_chico, leer_grande, info_trabajo, carpeta_trabajo, camara, ajustar_camara, evaluar,
                  puntos_clave, dibujar, leer_json)
import buscar


def busqueda_local(q0, L, marcador, sigmas=(16, 8, 4, 2.5)):
    q0 = np.asarray(q0, float)
    G = np.array(np.meshgrid(q0[0] + np.array([-3, -1.5, 0, 1.5, 3]), q0[1] + np.array([-1.5, 0, 1.5]), [q0[2]],
                             q0[3] + np.arange(-8, 8.1, 2), q0[4] + np.arange(-4, 4.1, 1.33), [q0[5] - 2, q0[5], q0[5] + 2],
                             q0[6] * np.geomspace(0.75, 1.33, 6), indexing="ij")).reshape(7, -1).T
    G = G[(G[:, 1] > 15.3)]
    sc = np.empty(len(G))
    for i in range(0, len(G), 2000):
        Hs = buscar.H_lote(G[i:i + 2000], L["w"], L["h"])
        sc[i:i + 2000] = np.maximum(buscar.puntaje_lote(Hs, L, sigma=8), 0) * buscar.calce_zona(Hs, L) ** 2
    elegidos = []
    for j in np.argsort(-sc):
        if all(np.abs(G[j][[0, 3, 4]] - G[k][[0, 3, 4]]).max() > 2.5 or abs(np.log(G[j][6] / G[k][6])) > 0.15
               for k in elegidos):
            elegidos.append(j)
        if len(elegidos) >= 4:
            break
    res = []
    for j in elegidos:
        q = ajustar_camara(G[j], L, sigmas=sigmas, maxfev=600, centro=G[j][:3], radio=np.array([3.0, 2.0, 1.0]))
        e = evaluar(camara(q, L["w"], L["h"]), L, marcador)
        res.append((e["cob"], q))
    res.sort(key=lambda t: -t[0])
    return res[0][1]


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("nombre")
    ap.add_argument("cuadro", type=int)
    ap.add_argument("q", nargs=7, type=float)
    ap.add_argument("--der", action="store_true", help="usar el modelo medido del arco derecho")
    ap.add_argument("--local", action="store_true")
    ap.add_argument("--sigmas", nargs="+", type=float, default=[40, 20, 10, 5, 2.5])
    ap.add_argument("--fija", action="store_true", help="no mover la posicion de la camara")
    a = ap.parse_args()
    if a.der:
        base.usar_modelo(leer_json(os.path.join(base.AQUI, "modelo_ajustado_der.json")))
    info = info_trabajo(a.nombre)
    img = leer_chico(a.nombre, a.cuadro)
    if img is None:
        img = cv2.resize(leer_grande(a.nombre, a.cuadro), (960, 540), interpolation=cv2.INTER_AREA)
    L = lineas(img, info["marcador"])
    q0 = np.array(a.q)
    if a.local:
        q1 = busqueda_local(q0, L, info["marcador"])
    else:
        q1 = ajustar_camara(q0, L, sigmas=tuple(a.sigmas), libres=[3, 4, 5, 6] if a.fija else None,
                            radio=np.array([6.0, 4.0, 1.5]))
    salida = []
    for q in (q0, q1):
        H = camara(q, L["w"], L["h"])
        e = evaluar(H, L, info["marcador"])
        fondo = (img * 0.6).astype(np.uint8)
        fondo[L["blanco"] > 0] = (0, 200, 0)
        salida.append(dibujar(fondo, H, puntos_clave(H, L, info["marcador"]),
                              f"cob={e['cob']:.2f} err={e['err']:.1f} lin={e['lineas']}{e['dirs']} q={np.round(q, 2).tolist()}"))
        print(f"cob={e['cob']:.3f} err={e['err']:.2f} lineas={e['lineas']}{e['dirs']} q={np.round(q, 2).tolist()}", flush=True)
    os.makedirs(os.path.join(carpeta_trabajo(a.nombre), "semillas"), exist_ok=True)
    cv2.imwrite(os.path.join(carpeta_trabajo(a.nombre), "semillas", f"{a.cuadro:06d}_q.jpg"), np.vstack(salida),
                [cv2.IMWRITE_JPEG_QUALITY, 88])

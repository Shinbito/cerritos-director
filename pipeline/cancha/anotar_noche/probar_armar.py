"""Ayuda: corre el paso final de armar.py (ajuste a 1920x1080 + puntos + criterios) en UN cuadro grande,
partiendo de la camara de una semilla (semillas_H.json) o de una q dada. Para revisar semillas.

Uso: python probar_armar.py NOMBRE CUADRO [--q x y z giro incl roll foco]
Escribe _trabajo/NOMBRE/semillas/CUADRO_armar.jpg
"""
import argparse, os
import cv2
import numpy as np

from base import leer_grande, info_trabajo, carpeta_trabajo, leer_json, camara_de_H, escalar
import armar

ap = argparse.ArgumentParser()
ap.add_argument("nombre")
ap.add_argument("cuadro", type=int)
ap.add_argument("--q", nargs=7, type=float)
a = ap.parse_args()
info = info_trabajo(a.nombre)
if a.q:
    q = np.array(a.q)
else:
    s = leer_json(os.path.join(carpeta_trabajo(a.nombre), "semillas_H.json"))[str(a.cuadro)]
    q, _ = camara_de_H(escalar(np.array(s["H"]).reshape(3, 3), 0.5), 960, 540)
img = leer_grande(a.nombre, a.cuadro)
r = armar.anotar(img, q, info["marcador"])
ok = armar.aceptable(r)
print(f"acepta={ok} cob={r['cob']:.3f} err_lin={r['err']:.2f} lineas={r['lineas']}{r['dirs']} zona={r['zona']:.2f} "
      f"n_vis={r['n_vis']} medidos={r['n_medidos']} err_pts={r['err_kp']} modelo={r['modelo']} lado={armar.lado(np.array(r['q']))}")
print("q", np.round(r["q"], 3).tolist())
txt = f"{a.nombre} {a.cuadro} cob={r['cob']:.2f} err_lin={r['err']:.1f} err_pts={r['err_kp'] or -1:.1f} ({r['n_medidos']} medidos)"
cv2.imwrite(os.path.join(carpeta_trabajo(a.nombre), "semillas", f"{a.cuadro:06d}_armar.jpg"),
            armar.vista_previa(img, r, txt), [cv2.IMWRITE_JPEG_QUALITY, 88])
# vista desde arriba (imagen rectificada con H): las lineas blancas de la imagen deben caer sobre el modelo
import base
base.usar_modelo(armar.MODELO_DER if r["modelo"] == "der" else armar.MODELO_GENERAL)
cv2.imwrite(os.path.join(carpeta_trabajo(a.nombre), "semillas", f"{a.cuadro:06d}_planta.jpg"),
            base.planta(img, np.array(r["H"]).reshape(3, 3), s=45, o=30), [cv2.IMWRITE_JPEG_QUALITY, 88])

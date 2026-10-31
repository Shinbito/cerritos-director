"""Candidatos (con coordenadas estabilizadas) cerca de un punto: _zona.py NOMBRE X Y RADIO"""
import sys, json, numpy as np, pandas as pd
sys.path.insert(0, r"D:\futbol-bot\pipeline\pelota")
from seguimiento import puntaje, acumular, a_fijo
n = sys.argv[1]; X0, Y0, R = map(float, sys.argv[2:5])
meta = json.load(open(rf"D:\futbol-bot\cache\{n}\meta.json"))
T = rf"D:\futbol-bot\pipeline\pelota\trabajo\{n}"
c = pd.read_parquet(T + r"\candidatos.parquet")
r = pd.read_parquet(T + r"\refinados.parquet"); c = pd.concat([c, r[r.fuente != "revisado"]], ignore_index=True)
c["e"] = puntaje(c, meta["ancho"]); c = c[c.e > -1].reset_index(drop=True)
mats, esc = acumular(pd.read_parquet(T + r"\movimiento.parquet"))
XY = np.array([a_fijo(mats, f, (a + b) / 2, (d + e) / 2) for f, a, b, d, e in zip(c.frame, c.x1, c.x2, c.y1, c.y2)])
c["X"], c["Y"] = XY[:, 0], XY[:, 1]
q = c[np.hypot(c.X - X0, c.Y - Y0) < R]
print(len(q), q.frame.min(), q.frame.max(), "conf max", q.conf.max(), "mediana", q.conf.median())
print(q.conf.describe().round(2).to_string())
print(q.sort_values("conf").tail(8)[["frame", "conf", "amarillo", "X", "Y", "fuente"]].round(2).to_string())

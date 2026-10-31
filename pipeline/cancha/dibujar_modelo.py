"""Dibuja el esquema de la cancha con los puntos clave numerados -> modelo_cancha.png
Uso: python pipeline/cancha/dibujar_modelo.py
"""
import os, sys
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)
from modelo import guardar  # noqa: E402

m = guardar()
L, W = m["params"]["largo"], m["params"]["ancho"]
fig, ax = plt.subplots(figsize=(16, 9.6), dpi=110)
ax.add_patch(plt.Rectangle((0, 0), L, W, color="#d98880", zorder=0))  # cemento rosado
p = m["params"]
for x0, s in ((0, 1), (L, -1)):  # llave gris
    ax.add_patch(plt.Rectangle((min(x0, x0 + s * p["llave_largo"]), W / 2 - p["llave_ancho"] / 2),
                               p["llave_largo"], p["llave_ancho"], color="#a9a9a9", zorder=1))
for nombre, l in m["lineas"].items():
    P = np.array(l["pts"])
    ax.plot(P[:, 0], P[:, 1], color="white" if l["color"] == "blanco" else "#f1c40f", lw=2.2, zorder=2)
for x0, s in ((0, 1), (L, -1)):  # arcos (dibujados por fuera de la linea de fondo)
    ax.plot([x0, x0 - s * 0.8, x0 - s * 0.8, x0], [W / 2 - 1.5, W / 2 - 1.5, W / 2 + 1.5, W / 2 + 1.5],
            color="black", lw=3, zorder=3)
for k in m["puntos_clave"]:
    ax.plot(k["x"], k["y"], "o", ms=9, color="#1f4e79", zorder=4)
    dx = 0.35 if k["x"] < L / 2 + 0.1 else -0.35
    ax.text(k["x"] + dx, k["y"] - 0.3, str(k["id"]), fontsize=11, weight="bold", color="#0b2545",
            ha="left" if dx > 0 else "right", zorder=5,
            bbox=dict(boxstyle="round,pad=0.15", fc="white", ec="none", alpha=0.85))
ax.set_xlim(-2, L + 2); ax.set_ylim(W + 2.2, -1.5)  # y hacia abajo = lado de la camara abajo
ax.set_aspect("equal")
ax.set_xticks(range(0, int(L) + 1, 2)); ax.set_yticks(range(0, int(W) + 1, 3))
ax.set_xlabel("x (m)  0 = fondo IZQUIERDO visto desde la camara")
ax.set_ylabel("y (m)  0 = lateral LEJANO")
ax.text(L / 2, W + 1.6, "CAMARA (lateral cercano)", ha="center", fontsize=12, weight="bold")
ax.set_title(f"Cancha Liga Cerritos {L:g} x {W:g} m (basquetbol FIBA + arcos de 3 m + voleibol amarillo) - puntos clave")
fig.tight_layout()
fig.savefig(os.path.join(AQUI, "modelo_cancha.png"))
print("ok", os.path.join(AQUI, "modelo_cancha.png"))
for k in m["puntos_clave"]:
    print(f'{k["id"]:>2}  {k["nombre"]:<26} ({k["x"]:6.2f}, {k["y"]:6.2f})  {k["desc"]}')

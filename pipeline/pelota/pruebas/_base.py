"""Linea base (regla de equipos.py) vs resultado actual + resumen de cadenas."""
import sys, json, pandas as pd, numpy as np
n = sys.argv[1]
meta = json.load(open(rf"D:\futbol-bot\cache\{n}\meta.json"))
c = pd.read_parquet(rf"D:\futbol-bot\pipeline\pelota\trabajo\{n}\candidatos.parquet")
mov = pd.read_parquet(rf"D:\futbol-bot\pipeline\pelota\trabajo\{n}\movimiento.parquet")
N = len(mov)
w = c.x2 - c.x1
b = c[(c.conf >= 0.6) & (w < 0.04 * meta["ancho"])].sort_values("conf").groupby("frame").tail(1)
print(f"cuadros {N}  fps {meta['fps']:.1f}  cortes de escena (mov no ok) {int((~mov.ok).sum())}")
print(f"BASE equipos.py: cuadros con balon {100*len(b)/N:.1f}%  sin amarillo(<0.1, probable falso) {100*(b.amarillo<0.1).mean():.1f}%")
for u in [0.1, 0.3, 0.5]:
    print(f"  cualquier balon conf>={u}: {100*c[c.conf>=u].frame.nunique()/N:.1f}%")
tr = pd.read_parquet(rf"D:\futbol-bot\cache\{n}\pelota.parquet")
print(f"NUEVO: vista {100*tr.visible.mean():.1f}%  interpolada {100*tr.interpolada.mean():.1f}%")
s = pd.read_parquet(rf"D:\futbol-bot\pipeline\pelota\trabajo\{n}\elegidos.parquet")
print("elegidos por fuente:", s.fuente.value_counts().to_dict(), " amarillo<0.1:", int((s.amarillo < 0.1).sum()))
print(s.groupby("cadena").frame.agg(["min", "max", "count"]).to_string())
# tramos sin pelota
sin = tr[~tr.visible & ~tr.interpolada].frame.to_numpy()
if len(sin):
    cortes = np.where(np.diff(sin) > 1)[0]
    ini = np.r_[sin[0], sin[cortes + 1]]; fin = np.r_[sin[cortes], sin[-1]]
    print("tramos sin pelota:", [(int(a), int(b)) for a, b in zip(ini, fin) if b - a > 5])

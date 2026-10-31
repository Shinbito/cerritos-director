import pandas as pd, numpy as np
d=pd.read_parquet(r"D:\futbol-bot\cache\img_1679\detecciones.parquet")
print(d.frame.min(), d.frame.max(), len(d))
b=d[d.clase=="balon"].copy()
b["w"]=b.x2-b.x1; b["h"]=b.y2-b.y1; b["cx"]=(b.x1+b.x2)/2; b["cy"]=(b.y1+b.y2)/2
n=d.frame.max()-d.frame.min()+1
for u in [0.1,0.3,0.5,0.6,0.7]:
    s=b[b.conf>=u]; print(u, "cuadros con balon %.1f%%"%(100*s.frame.nunique()/n), "dets/cuadro %.2f"%(len(s)/max(1,s.frame.nunique())))
print(b.describe().round(1))
# agrupar posiciones repetidas (fondo fijo)
b["gx"]=(b.cx//40).astype(int); b["gy"]=(b.cy//40).astype(int)
print(b[b.conf<0.5].groupby(["gx","gy"]).size().sort_values(ascending=False).head(15))

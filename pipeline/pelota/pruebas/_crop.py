"""Prueba: que tamano de recorte detecta mejor la pelota (vistas e interpoladas)."""
import os, sys, time
os.environ["OPENBLAS_NUM_THREADS"] = "1"
sys.path.insert(0, r"D:\futbol-bot\pipeline")
import numpy as np, pandas as pd, cv2
from comun import cargar_modelo
m = cargar_modelo()
names = m.class_names; names = dict(names) if isinstance(names, dict) else dict(enumerate(names))
bal = [k for k, v in names.items() if v == "balon"][0]
tr = pd.read_parquet(r"D:\futbol-bot\cache\img_1679\pelota.parquet").set_index("frame")
rng = np.random.default_rng(0)
vis = tr[tr.visible].sample(25, random_state=1).index.tolist()
itp = tr[tr.interpolada].sample(25, random_state=1).index.tolist()
cap = cv2.VideoCapture(r"D:\futbol-bot\IMG_1679.MOV")
res = []
for tipo, frs in [("vis", vis), ("itp", itp)]:
    for f in frs:
        cap.set(1, f); ok, im = cap.read(); H, W = im.shape[:2]
        x, y = tr.loc[f].x, tr.loc[f].y
        for S in [480, 640, 960, 0]:
            if S == 0:
                x0, y0, crop = 0, 0, np.ascontiguousarray(im[:, :, ::-1])
            else:
                ox, oy = rng.uniform(-S / 5, S / 5, 2)
                x0 = int(np.clip(x + ox - S / 2, 0, W - S)); y0 = int(np.clip(y + oy - S / 2, 0, H - S))
                crop = np.ascontiguousarray(im[y0:y0 + S, x0:x0 + S, ::-1])
            t = time.time(); d = m.predict(crop, threshold=0.1); dt = time.time() - t
            best = 0
            for (a, b, c, e), cf, cid in zip(d.xyxy, d.confidence, d.class_id):
                if cid != bal: continue
                if np.hypot((a + c) / 2 + x0 - x, (b + e) / 2 + y0 - y) < 40 and cf > best: best = cf
            res.append((tipo, f, S, best, int((d.class_id == bal).sum()), dt))
r = pd.DataFrame(res, columns=["tipo", "f", "S", "best", "nbal", "dt"])
r["hit1"] = r.best >= 0.1; r["hit3"] = r.best >= 0.3
print(r.groupby(["tipo", "S"])[["hit1", "hit3", "best", "nbal", "dt"]].mean().round(3))
r.to_csv(r"D:\futbol-bot\pipeline\pelota\trabajo\prueba_recortes.csv")
os._exit(0)

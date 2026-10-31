"""Secuencia de cuadros completos con la pelota estimada: _sec.py NOMBRE desde hasta paso salida.jpg"""
import sys, json, cv2, numpy as np, pandas as pd
n = sys.argv[1]; a, b, st = map(int, sys.argv[2:5]); out = sys.argv[5]
meta = json.load(open(rf"D:\futbol-bot\cache\{n}\meta.json"))
tr = pd.read_parquet(rf"D:\futbol-bot\cache\{n}\pelota.parquet").set_index("frame")
cap = cv2.VideoCapture(meta["video"]); tiles = []
for f in range(a, b, st):
    cap.set(1, f); ok, im = cap.read()
    if not ok: break
    r = tr.loc[f]
    if r.visible or r.interpolada:
        cv2.circle(im, (int(r.x), int(r.y)), 30, (0, 255, 0) if r.visible else (0, 140, 255), 5)
    im = cv2.resize(im, (480, int(480 * im.shape[0] / im.shape[1])))
    cv2.putText(im, str(f), (5, 20), 0, 0.7, (255, 255, 255), 2); tiles.append(im)
while len(tiles) % 3: tiles.append(np.zeros_like(tiles[0]))
cv2.imwrite(out, np.vstack([np.hstack(tiles[i:i + 3]) for i in range(0, len(tiles), 3)]))

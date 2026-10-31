"""Mosaico de los candidatos elegidos que vienen de una fuente dada (para revisar a ojo)."""
import sys, cv2, numpy as np, pandas as pd, json
n, fuente, out = sys.argv[1], sys.argv[2], sys.argv[3]
meta = json.load(open(rf"D:\futbol-bot\cache\{n}\meta.json"))
s = pd.read_parquet(rf"D:\futbol-bot\pipeline\pelota\trabajo\{n}\elegidos.parquet")
s = s[s.fuente == fuente] if fuente != "todos" else s
q = sys.argv[4] if len(sys.argv) > 4 else None
if q: s = s.query(q)
s = s.sample(min(36, len(s)), random_state=0).sort_values("frame")
cap = cv2.VideoCapture(meta["video"]); tiles = []
for r in s.itertuples():
    cap.set(1, r.frame); ok, im = cap.read()
    R = 80; im = cv2.copyMakeBorder(im, R, R, R, R, cv2.BORDER_CONSTANT)
    x, y = int((r.x1 + r.x2) / 2) + R, int((r.y1 + r.y2) / 2) + R
    t = cv2.resize(im[y - R:y + R, x - R:x + R], (200, 200))
    cv2.putText(t, f"{r.frame} c{r.conf:.2f} a{r.amarillo:.2f}", (3, 15), 0, 0.45, (255, 255, 255), 1)
    tiles.append(t)
while len(tiles) % 6: tiles.append(np.zeros((200, 200, 3), np.uint8))
cv2.imwrite(out, np.vstack([np.hstack(tiles[i:i + 6]) for i in range(0, len(tiles), 6)]))
print(len(s))

import pandas as pd, numpy as np, cv2, sys
sel=sys.argv[1]; out=sys.argv[2]
c=pd.read_parquet(r"D:\futbol-bot\pipeline\pelota\trabajo\img_1679\candidatos.parquet")
c["w"]=c.x2-c.x1
s=c.query(sel).sample(24,random_state=1).sort_values("frame")
cap=cv2.VideoCapture(r"D:\futbol-bot\IMG_1679.MOV")
tiles=[]
for r in s.itertuples():
    cap.set(1,r.frame); ok,im=cap.read()
    cx,cy=int((r.x1+r.x2)/2),int((r.y1+r.y2)/2); R=max(60,int(r.w))
    im=cv2.copyMakeBorder(im,300,300,300,300,cv2.BORDER_CONSTANT)
    cv2.rectangle(im,(int(r.x1)+300,int(r.y1)+300),(int(r.x2)+300,int(r.y2)+300),(0,0,255),1)
    t=cv2.resize(im[cy+300-R:cy+300+R,cx+300-R:cx+300+R],(200,200))
    cv2.putText(t,f"{r.frame} c{r.conf:.2f} a{r.amarillo:.2f} w{r.w:.0f}",(2,14),0,0.42,(255,255,255),1)
    tiles.append(t)
rows=[np.hstack(tiles[i:i+6]) for i in range(0,24,6)]
cv2.imwrite(out,np.vstack(rows))

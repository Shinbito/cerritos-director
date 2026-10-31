import pandas as pd, numpy as np, cv2
c=pd.read_parquet(r"D:\futbol-bot\pipeline\pelota\trabajo\img_1679\candidatos.parquet")
c["w"]=c.x2-c.x1
c["cb"]=pd.cut(c.conf,[0,.2,.3,.5,.6,.8,1])
c["am"]=c.amarillo>0.2
print(pd.crosstab(c.cb,c.am))
print(c.groupby("cb").w.median())
# hue hist of confident balls
cap=cv2.VideoCapture(r"D:\futbol-bot\IMG_1679.MOV")
hs=[]; tiles=[]
for r in c[(c.conf>0.85)].sample(12,random_state=0).itertuples():
    cap.set(1,r.frame); ok,im=cap.read()
    x1,y1,x2,y2=map(int,[r.x1,r.y1,r.x2,r.y2])
    p=cv2.cvtColor(im[y1:y2,x1:x2],cv2.COLOR_BGR2HSV).reshape(-1,3)
    hs.append(p)
    cx,cy=(x1+x2)//2,(y1+y2)//2
    t=im[max(0,cy-40):cy+40,max(0,cx-40):cx+40]; t=cv2.resize(t,(160,160),interpolation=cv2.INTER_NEAREST); tiles.append(t)
p=np.concatenate(hs)
p=p[p[:,1]>60]
print(np.histogram(p[:,0],bins=range(0,90,5)))
cv2.imwrite(r"C:\Users\Shinbo\AppData\Local\Temp\claude\C--WINDOWS-system32\798200d3-cecf-4d48-af96-606c04bbe865\scratchpad\balls.jpg",np.vstack([np.hstack(tiles[:6]),np.hstack(tiles[6:])]))

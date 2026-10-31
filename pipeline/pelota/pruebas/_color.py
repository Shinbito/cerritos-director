import pandas as pd, numpy as np, cv2, json
nombre="img_1679"
meta=json.load(open(rf"D:\futbol-bot\cache\{nombre}\meta.json"))
d=pd.read_parquet(rf"D:\futbol-bot\cache\{nombre}\detecciones.parquet")
b=d[d.clase=="balon"].copy(); b["w"]=b.x2-b.x1; b["h"]=b.y2-b.y1
cap=cv2.VideoCapture(meta["video"])
fr=sorted(b.frame.unique())[::10]
rows=[]
for f in fr:
    cap.set(cv2.CAP_PROP_POS_FRAMES,f); ok,im=cap.read()
    hsv=cv2.cvtColor(im,cv2.COLOR_BGR2HSV)
    for r in b[b.frame==f].itertuples():
        x1,y1,x2,y2=map(int,[r.x1,r.y1,r.x2,r.y2])
        p=hsv[max(0,y1):y2,max(0,x1):x2].reshape(-1,3)
        if len(p)==0: continue
        am=((p[:,0]>=22)&(p[:,0]<=45)&(p[:,1]>=90)&(p[:,2]>=110)).mean()
        rows.append((f,r.conf,r.w,r.h,am,np.median(p[:,0]),np.median(p[:,1]),np.median(p[:,2]), (r.y1+r.y2)/2))
x=pd.DataFrame(rows,columns="f conf w h amar hmed smed vmed cy".split())
x["cb"]=pd.cut(x.conf,[0,.2,.3,.5,.6,.8,1])
print(x.groupby("cb")[["w","h","amar","hmed","smed","vmed"]].median().round(2))
print(x.groupby("cb").size())
print(x[x.conf>=.6].describe().round(2))
print((x.amar>0.15).groupby(x.cb).mean())

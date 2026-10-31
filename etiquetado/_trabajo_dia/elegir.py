"""Paso 2 (solo CPU): elige los cuadros de noche a etiquetar, a partir de explorar/*.csv.

  venv/Scripts/python.exe etiquetado/_trabajo_noche/elegir.py

Reglas:
- solo tramos de noche (cielo negro: medido en la franja de arriba del cuadro, ver es_noche())
  y solo los tramos indicados en TRAMOS (revisados a mano mirando mosaicos);
- nada de IMG_1679 ni Whisky vs Union la Villa (reservados para evaluar);
- sin cuadros a menos de 4 s de una imagen del lote_01;
- sin cuadros negros/fundidos, borrosos o casi iguales a otro ya elegido;
- en los partidos editados sin repeticiones (cuando hay repeticion no se ve el marcador);
- a lo menos SEPARACION segundos entre cuadros del mismo video, repartidos parejo en el tiempo.
Escribe _trabajo_noche/seleccion.csv (video, frame, seg, archivo, partido).
"""
import glob, json, os
import cv2
import numpy as np
import pandas as pd
from comun_noche import AQUI, ETIQ, nombre_corto

SEPARACION = 8.0  # segundos minimos entre cuadros elegidos del mismo video

# Por video: partido al que pertenece, cupo de imagenes y tramos (s) a usar. None = todo el video.
# (los partidos y tramos se decidieron mirando mosaicos de cuadros cada 2 s; ver NOTAS.md)
VIDEOS = json.load(open(os.path.join(AQUI, "videos_dia.json"), encoding="utf-8"))


def es_noche(fila):
    # Los tramos de noche se eligieron a mano (mosaicos de cuadros cada 2 s); aqui solo se saca algun
    # cuadro suelto con mucho cielo claro (los focos y la neblina iluminada dan ~0.05-0.2 de "cielo")
    return fila.cielo >= 0.3  # LOTE DE DIA: se queda con los cuadros de cielo claro (nombre heredado)


def nitidez(im):
    g = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY)
    return float(cv2.Laplacian(g, cv2.CV_64F).var())


def main():
    evitar = {}
    j = os.path.join(ETIQ, "lote_01", "_annotations.coco.json")
    for im in json.load(open(j, encoding="utf-8"))["images"]:
        v, s = im["file_name"].rsplit("_", 1)
        evitar.setdefault(v, []).append(int(s[:-5]))
    filas = []
    for v in VIDEOS["videos"]:
        nombre = nombre_corto(v["video"])
        d = pd.read_csv(os.path.join(AQUI, "explorar", nombre + ".csv"))
        d = d[d.L_total > 35]  # fuera cuadros negros (fundidos, cortes)
        if v.get("tramos"):
            d = d[np.any([(d.seg >= a) & (d.seg < b) for a, b in v["tramos"]], axis=0)]
        if v.get("marcador"):
            d = d[d.marcador > 0.3]  # sin marcador = repeticion o cortina
        d = d[[es_noche(f) for f in d.itertuples()]]
        d = d[[all(abs(f.seg - s) >= 4 for s in evitar.get(nombre, [])) for f in d.itertuples()]]
        if d.empty:
            print(nombre, ": nada de noche")
            continue
        # medidas de cada candidato con su miniatura
        cand = []
        for f in d.itertuples():
            im = cv2.imread(os.path.join(AQUI, "mini", nombre, f"{int(f.frame):07d}.jpg"))
            if im is None:
                continue
            chico = cv2.resize(cv2.cvtColor(im, cv2.COLOR_BGR2GRAY), (64, 36), interpolation=cv2.INTER_AREA)
            cand.append(dict(frame=int(f.frame), seg=f.seg, nitidez=nitidez(im), mini=chico.astype(np.float32)))
        if not cand:
            continue
        nit = np.array([c["nitidez"] for c in cand])
        corte = np.percentile(nit, 20)  # el 20% mas borroso (camara moviendose rapido) no se usa
        cand = [c for c in cand if c["nitidez"] >= corte]
        cupo = v["cupo"]
        # repartir parejo: se recorre el tiempo con un paso que de el cupo, y se toma el candidato
        # mas nitido de cada ventana que no se parezca a los ya elegidos
        t0, t1 = cand[0]["seg"], cand[-1]["seg"]
        paso = max(SEPARACION, (t1 - t0) / max(1, cupo))
        elegidos = []
        t = t0
        while t <= t1 and len(elegidos) < cupo:
            ventana = [c for c in cand if t <= c["seg"] < t + paso]
            ventana.sort(key=lambda c: -c["nitidez"])
            for c in ventana:
                if any(abs(c["seg"] - e["seg"]) < SEPARACION for e in elegidos):
                    continue
                if any(np.abs(c["mini"] - e["mini"]).mean() < 8 for e in elegidos[-30:]):
                    continue
                elegidos.append(c)
                break
            t += paso
        for c in elegidos:
            filas.append(dict(video=v["video"], partido=v["partido"], frame=c["frame"], seg=round(c["seg"], 2),
                              archivo=f"{nombre}_{int(c['seg']):05d}s.jpg"))
        print(f"{nombre}: {len(elegidos)} elegidos de {len(cand)} candidatos (cupo {cupo})")
    sel = pd.DataFrame(filas)
    sel.to_csv(os.path.join(AQUI, "seleccion.csv"), index=False)
    print("Total:", len(sel))
    print(sel.groupby("partido").size().to_string())


if __name__ == "__main__":
    main()


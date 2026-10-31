"""Paso 5: arma el dataset COCO keypoints en etiquetado/cancha_02_noche/ con lo aceptado por armar.py.
(Copia de anotar_auto/coco.py; de noche no hay test reservado: solo train/ y valid/.)

  train/ valid/         imagenes .jpg (1920x1080) + _annotations.coco.json (formato que importa Roboflow)
  vistas_previas/       cada imagen con el modelo reproyectado y los puntos (verde = medido en la imagen,
                        amarillo = proyectado con la homografia, rojo = tapado)
  resumen.json          numeros para el LEEME
Los videos de nombre test_* van a test/ (Whisky 600-720 s e IMG_1679, reservados para evaluar).
train/valid: por bloques de 2 minutos de cada partido (~15% a valid), para que valid no tenga cuadros
casi iguales a los de train.
descartar.json (en esta carpeta): ["nombre_cuadro", ...] imagenes que se vieron malas al revisar.

Uso: python coco.py
"""
import glob, os, shutil, zlib
import numpy as np

import base
from armar import lado
from base import (SALIDA, TRABAJO, KP, NOMBRES_KP, leer_json, guardar_json, proyectar, carpeta_trabajo, AQUI)

ESQUELETO = [  # pares de puntos unidos por una linea de la cancha (1-based, solo para dibujar en Roboflow)
    [1, 2], [2, 3], [3, 4],
    [5, 6], [6, 7], [7, 8], [8, 9], [9, 10], [10, 11], [11, 12],
    [13, 14], [14, 15], [15, 16], [7, 17], [10, 18], [17, 18], [18, 19], [14, 20], [20, 15],
    [21, 22], [22, 23], [23, 24], [24, 25], [25, 26], [26, 27], [27, 28],
    [29, 30], [30, 31], [31, 32], [23, 33], [26, 34], [33, 34], [34, 35], [30, 36], [36, 31],
    [5, 13], [13, 1], [1, 29], [29, 21], [12, 16], [16, 4], [4, 32], [32, 28],
]
_G = np.array([[x, y] for x in np.arange(0, 28.01, 0.25) for y in np.arange(0, 15.01, 0.25)])


def caja(H, w=1920, h=1080):
    uv, ok = proyectar(H, _G)
    ok &= (uv[:, 0] >= 0) & (uv[:, 0] < w) & (uv[:, 1] >= 0) & (uv[:, 1] < h)
    if ok.sum() < 3:
        return [0, 0, w, h]
    x0, y0 = uv[ok].min(0); x1, y1 = uv[ok].max(0)
    return [round(float(x0), 1), round(float(y0), 1), round(float(x1 - x0), 1), round(float(y1 - y0), 1)]


def particion(nombre, seg):
    if nombre.startswith("test_"):
        return "test"
    bloque = int(seg // 120)
    return "valid" if zlib.crc32(f"{nombre}_{bloque}".encode()) % 7 == 0 else "train"


def main():
    descartar = set(leer_json(os.path.join(AQUI, "descartar.json"), []))
    nombres = sorted(os.path.basename(os.path.dirname(p)) for p in glob.glob(os.path.join(TRABAJO, "*", "anotaciones.json")))
    datos = {s: dict(images=[], annotations=[]) for s in ("train", "valid")}
    resumen = dict(por_partido={}, por_particion={}, descartadas=[])
    for s in datos:
        d = os.path.join(SALIDA, s)
        if os.path.isdir(d):
            shutil.rmtree(d)
        os.makedirs(d)
    prev = os.path.join(SALIDA, "vistas_previas")
    if os.path.isdir(prev):
        shutil.rmtree(prev)
    os.makedirs(prev)
    errs, vis2, vis12, medidos = [], [], [], []
    for nombre in nombres:
        an = leer_json(os.path.join(carpeta_trabajo(nombre), "anotaciones.json"), {})
        n_ok = 0
        for fr, r in sorted(an.items(), key=lambda t: int(t[0])):
            arch = f"{nombre}_{int(fr):06d}"
            if arch in descartar:
                resumen["descartadas"].append(arch)
                continue
            s = particion(nombre, r["seg"])
            img_id = len(datos[s]["images"]) + 1
            shutil.copyfile(os.path.join(carpeta_trabajo(nombre), "grande", f"{int(fr):06d}.jpg"),
                            os.path.join(SALIDA, s, arch + ".jpg"))
            shutil.copyfile(os.path.join(carpeta_trabajo(nombre), "previas", arch + ".jpg"),
                            os.path.join(prev, arch + ".jpg"))
            kp = []
            for u, v, vv, _ in r["kps"]:
                kp += [round(u, 2), round(v, 2), int(vv)] if vv > 0 else [0, 0, 0]
            H = np.array(r["H"]).reshape(3, 3)
            bb = caja(H)
            datos[s]["images"].append(dict(id=img_id, file_name=arch + ".jpg", width=1920, height=1080,
                                           fuente=nombre, cuadro=int(fr), seg=r["seg"], lado=lado(np.array(r["q"]))))
            datos[s]["annotations"].append(dict(id=img_id, image_id=img_id, category_id=1, keypoints=kp,
                                                num_keypoints=sum(1 for k in r["kps"] if k[2] > 0),
                                                bbox=bb, area=round(bb[2] * bb[3], 1), iscrowd=0,
                                                err_reproy_px=round(r["err_kp"], 2), cob_lineas=round(r["cob"], 3)))
            resumen["por_particion"][s] = resumen["por_particion"].get(s, 0) + 1
            ld = lado(np.array(r["q"])); resumen.setdefault("por_lado", {}).setdefault(s, {}); resumen["por_lado"][s][ld] = resumen["por_lado"][s].get(ld, 0) + 1
            n_ok += 1
            errs.append(r["err_kp"]); medidos.append(r["n_medidos"])
            vis2.append(sum(1 for k in r["kps"] if k[2] == 2) / 36)
            vis12.append(sum(1 for k in r["kps"] if k[2] > 0) / 36)
        resumen["por_partido"][nombre] = n_ok
    cat = [dict(id=1, name="cancha", supercategory="cancha", keypoints=NOMBRES_KP, skeleton=ESQUELETO)]
    for s, d in datos.items():
        guardar_json(os.path.join(SALIDA, s, "_annotations.coco.json"),
                     dict(info=dict(description="Puntos clave de la cancha Liga Cerritos DE NOCHE (anotacion semiautomatica, frente C3)"),
                          images=d["images"], annotations=d["annotations"], categories=cat))
    resumen.update(total=len(errs), err_reproy_medio_px=round(float(np.mean(errs)), 2) if errs else None,
                   err_reproy_mediana_px=round(float(np.median(errs)), 2) if errs else None,
                   frac_puntos_visibles_v2=round(float(np.mean(vis2)), 3) if errs else None,
                   frac_puntos_en_imagen=round(float(np.mean(vis12)), 3) if errs else None,
                   puntos_medidos_medio=round(float(np.mean(medidos)), 1) if errs else None)
    guardar_json(os.path.join(SALIDA, "resumen.json"), resumen)
    print(resumen)


if __name__ == "__main__":
    main()

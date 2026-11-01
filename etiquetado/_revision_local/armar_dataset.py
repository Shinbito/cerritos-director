"""Arma la carpeta de entrenamiento de RF-DETR (formato Roboflow COCO) con los lotes revisados.

Uso: python armar_dataset.py [--salida D:/futbol-bot/dataset_v2]
  train = dataset_train + lote_01 + lote_02_noche + lote_03_dia (menos lo reservado)
  valid = dataset_valid + ~15% de lote_01, lote_02_noche y lote_03_dia (por partido y bloque, con crc32)
  test  = dataset_test + PARTIDO_TEST entero (partido de noche que el modelo nunca ve)
Las imagenes van como hardlinks (mismo disco: no ocupan espacio). Mismas categorias que dataset/ (ids 0-9).
Se sacan las cajas de la categoria 'futbol-5x5-stats' (la supercategoria de Roboflow, no es una clase real).
--juntar_equipos (desde v4): jugador_a/jugador_b -> jugador y arquero_a/arquero_b -> arquero (el equipo lo decide el
pipeline por color; en la imagen no se puede saber cual es "a"). Las etiquetas de los lotes NO se tocan.
--estandar: usa etiquetado/<lote>_estandar/ (2a pasada con etiquetado/REGLAS.md) cuando existe, si no <lote>_revisado/.
"""
import argparse, json, os, re, zlib

from numerar import RAIZ, PROYECTO

PARTIDO_TEST = "paltas_vs_pulmone"  # noche, ed. 9 fecha 2 (45 imagenes del lote de noche)


JUNTAR = {"jugador_a": "jugador", "jugador_b": "jugador", "arquero_a": "arquero", "arquero_b": "arquero"}
ESTANDAR = False


def cargar(lote):
    d = os.path.join(RAIZ, f"{lote}_estandar")
    if not (ESTANDAR and os.path.exists(os.path.join(d, "_annotations.coco.json"))):
        d = os.path.join(RAIZ, f"{lote}_revisado")
    return d, json.load(open(os.path.join(d, "_annotations.coco.json"), encoding="utf-8"))


def particion(lote, nombre):
    if lote.startswith("dataset_"):
        return lote[len("dataset_"):]
    if nombre.startswith(PARTIDO_TEST):
        return "test"
    # partido + bloque de ~2 min (las imagenes vecinas se parecen: van juntas)
    m = re.match(r"(.+)_(\d+)s\.jpg$", nombre)
    clave = f"{m.group(1)}_{int(m.group(2)) // 120}" if m else nombre
    return "valid" if zlib.crc32(clave.encode()) % 7 == 0 else "train"


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--salida", default=os.path.join(PROYECTO, "dataset_v2"))
    p.add_argument("--juntar_equipos", action="store_true")
    p.add_argument("--estandar", action="store_true")
    a = p.parse_args()
    global ESTANDAR
    ESTANDAR = a.estandar
    nuevas = None
    if a.juntar_equipos:  # categorias finales: supercategoria 0 + clases sin equipo, en orden alfabetico
        nuevas = ["futbol-5x5-stats", "arbitro", "arquero", "balon", "banca", "espectador", "jugador"]
    salida = {s: dict(images=[], annotations=[]) for s in ("train", "valid", "test")}
    cats = None
    for lote in ("dataset_train", "dataset_valid", "dataset_test", "lote_01", "lote_02_noche", "lote_03_dia"):
        d, c = cargar(lote)
        if nuevas:
            cats = cats or [{"id": i, "name": n, "supercategory": "none" if i == 0 else nuevas[0]} for i, n in enumerate(nuevas)]
            nombre_cat = {k["id"]: JUNTAR.get(k["name"], k["name"]) for k in c["categories"]}
            id_nuevo = {old: nuevas.index(n) for old, n in nombre_cat.items() if n in nuevas[1:]}
        else:
            cats = cats or c["categories"]
            assert [k["name"] for k in c["categories"]] == [k["name"] for k in cats], lote
            id_nuevo = {k["id"]: k["id"] for k in c["categories"]}
        fuera = {k["id"] for k in c["categories"] if k["name"] == "futbol-5x5-stats"}
        cajas = {}
        for an in c["annotations"]:
            if an["category_id"] not in fuera:
                cajas.setdefault(an["image_id"], []).append(an)
        for im in c["images"]:
            origen = os.path.normpath(os.path.join(d, im["file_name"]))
            base = os.path.basename(origen)
            s = particion(lote, base)
            nombre = f"{lote}__{base}"
            dest_dir = os.path.join(a.salida, s)
            os.makedirs(dest_dir, exist_ok=True)
            dest = os.path.join(dest_dir, nombre)
            if not os.path.exists(dest):
                os.link(origen, dest)
            o = salida[s]
            nid = len(o["images"])
            o["images"].append({k: v for k, v in im.items() if k != "cambios_claude"} | {"id": nid, "file_name": nombre})
            for an in cajas.get(im["id"], []):
                o["annotations"].append(dict(an, id=len(o["annotations"]), image_id=nid, category_id=id_nuevo[an["category_id"]]))
    for s, o in salida.items():
        json.dump(dict(info={"description": "futbol-bot v2 revisado por Claude 31-10-2026"}, categories=cats, **o),
                  open(os.path.join(a.salida, s, "_annotations.coco.json"), "w", encoding="utf-8"), ensure_ascii=False)
        print(f"{s}: {len(o['images'])} imagenes, {len(o['annotations'])} cajas")


if __name__ == "__main__":
    main()

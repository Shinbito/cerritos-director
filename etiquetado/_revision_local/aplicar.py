"""Aplica correcciones.json a un lote y escribe etiquetado/<lote>_revisado/ (COCO listo para entrenar).

Uso: python aplicar.py LOTE [--solo_revisadas]
  LOTE: lote_01, lote_02_noche, dataset_train, dataset_valid, dataset_test (ver numerar.carpeta_lote)
  --solo_revisadas: el lote nuevo trae solo las imagenes que alguien reviso (las '(revisada)' del LEEME
  y las que estan en correcciones.json); si no, trae todas menos las descartadas.
correcciones.json, por imagen (clave = archivo, o "#N" = numero de la hoja de numerar.py):
  clase {indice: nueva_clase}, borrar [indices], agregar [[x, y, w, h, clase]] (pixeles de una imagen 1920x1080:
  se escalan al tamano real, ej. 512x512 en dataset/), ok true = revisada sin cambios.
Las imagenes no se copian: file_name apunta a la imagen original (ruta relativa). En cada imagen queda
"cambios_claude" (texto) para mostrarlo en Label Studio.
"""
import argparse, json, os, re

from numerar import AQUI, RAIZ, carpeta_lote, orden_lote


def aplicar(lote, solo_revisadas):
    carpeta = carpeta_lote(lote)
    coco = json.load(open(os.path.join(carpeta, "_annotations.coco.json"), encoding="utf-8"))
    corr = dict(json.load(open(os.path.join(AQUI, "correcciones.json"), encoding="utf-8")).get(lote, {}))
    orden = orden_lote(lote)
    for k in [k for k in corr if k.startswith("#")]:
        corr[orden[int(k[1:])]] = corr.pop(k)
    claude = json.load(open(os.path.join(AQUI, "notas_claude.json"), encoding="utf-8")).get(lote, {})
    fuera = set(claude.get("_descartar", []))
    revisadas_antes = set()
    lista = os.path.join(carpeta, "revisar_primero.txt")
    for linea in (open(lista, encoding="utf-8") if os.path.exists(lista) else []):
        m = re.match(r"\s*\d+\s+(\S+\.jpg)\s+\(revisada\)", linea)
        if m:
            revisadas_antes.add(m.group(1))
    cid = {k["name"]: k["id"] for k in coco["categories"]}
    cats = {k["id"]: k["name"] for k in coco["categories"]}
    cajas = {}
    for an in coco["annotations"]:
        cajas.setdefault(an["image_id"], []).append(an)
    destino = os.path.join(RAIZ, f"{lote}_revisado")
    os.makedirs(destino, exist_ok=True)
    imgs, anns, cambios = [], [], {"clase": 0, "borrar": 0, "agregar": 0}
    for im in coco["images"]:
        f = im["file_name"]
        if f in fuera or (solo_revisadas and f not in corr and f not in revisadas_antes):
            continue
        c = corr.get(f, {})
        texto = []
        nuevo = dict(im, id=len(imgs), file_name=os.path.relpath(os.path.join(carpeta, f), destino).replace("\\", "/"))
        imgs.append(nuevo)
        borrar = set(c.get("borrar", []))
        for j, an in enumerate(cajas.get(im["id"], [])):
            viejo = cats[an["category_id"]]
            if j in borrar:
                cambios["borrar"] += 1
                texto.append(f"borre la caja {j} ({viejo})")
                continue
            cl = c.get("clase", {}).get(str(j), viejo)
            if cl != viejo:
                cambios["clase"] += 1
                texto.append(f"caja {j}: {viejo} -> {cl}")
            anns.append(dict(an, id=len(anns), image_id=nuevo["id"], category_id=cid[cl]))
        ex, ey = im["width"] / 1920, im["height"] / 1080
        for x, y, w, h, cl in c.get("agregar", []):
            bb = [round(x * ex, 1), round(y * ey, 1), round(w * ex, 1), round(h * ey, 1)]
            anns.append({"id": len(anns), "image_id": nuevo["id"], "category_id": cid[cl], "bbox": bb,
                         "area": round(bb[2] * bb[3], 1), "iscrowd": 0, "segmentation": []})
            cambios["agregar"] += 1
            texto.append(f"agregue {cl}")
        # duplicadas (misma persona o pelota marcada dos veces, IoU >= 0.7): queda la caja mas grande
        mias = [k for k in range(len(anns)) if anns[k]["image_id"] == nuevo["id"]]
        fuera_dup = set()
        for x in range(len(mias)):
            for y in range(x + 1, len(mias)):
                p, q = anns[mias[x]], anns[mias[y]]
                if mias[x] in fuera_dup or mias[y] in fuera_dup:
                    continue
                if (cats[p["category_id"]] == "balon") != (cats[q["category_id"]] == "balon"):
                    continue
                (x1, y1, w1, h1), (x2, y2, w2, h2) = p["bbox"], q["bbox"]
                inter = max(0, min(x1 + w1, x2 + w2) - max(x1, x2)) * max(0, min(y1 + h1, y2 + h2) - max(y1, y2))
                if inter / (w1 * h1 + w2 * h2 - inter + 1e-9) >= 0.7:
                    fuera_dup.add(mias[y] if w2 * h2 <= w1 * h1 else mias[x])
        if fuera_dup:
            cambios["duplicadas"] = cambios.get("duplicadas", 0) + len(fuera_dup)
            texto.append(f"saque {len(fuera_dup)} caja(s) duplicada(s)")
            anns = [an for k, an in enumerate(anns) if k not in fuera_dup]
            for k, an in enumerate(anns):
                an["id"] = k
        nuevo["cambios_claude"] = ("; ".join(texto) if texto else "revisada, sin cambios" if f in corr
                                   else "revisada antes (lote original)" if f in revisadas_antes else "sin revisar")
    json.dump(dict(coco, images=imgs, annotations=anns), open(os.path.join(destino, "_annotations.coco.json"), "w",
              encoding="utf-8"), ensure_ascii=False)
    pendientes = len([f for f in orden if f not in corr])
    print(f"{lote}_revisado: {len(imgs)} imagenes, {len(anns)} cajas; cambios {cambios}; "
          f"revisadas por Claude {len(corr)}, faltan {pendientes}")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("lote")
    p.add_argument("--solo_revisadas", action="store_true")
    a = p.parse_args()
    aplicar(a.lote, a.solo_revisadas)

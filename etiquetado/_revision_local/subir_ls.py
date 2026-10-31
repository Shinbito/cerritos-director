"""Sube un lote ya corregido (etiquetado/<lote>_revisado/) a Label Studio como proyecto nuevo, para mirarlo.

Uso (venv_etiquetar, Label Studio abierto con iniciar_ls.ps1, raiz D:/futbol-bot):
  python subir_ls.py lote_02_noche [--reemplazar]
Arriba de cada imagen: que cambio Claude ("caja 5: jugador_a -> banca", ...). Las cajas que se ven son las corregidas.
--reemplazar: borra antes el proyecto con el mismo titulo (solo si nadie etiqueto nada en el).
"""
import argparse, json, os
import requests

from preparar_ls import URL, CONFIG, token
from numerar import RAIZ, PROYECTO


def main():
    p = argparse.ArgumentParser()
    p.add_argument("lote")
    p.add_argument("--reemplazar", action="store_true")
    a = p.parse_args()
    s = requests.Session()
    s.headers["Authorization"] = f"Token {token()}"
    destino = os.path.join(RAIZ, f"{a.lote}_revisado")
    coco = json.load(open(os.path.join(destino, "_annotations.coco.json"), encoding="utf-8"))
    cats = {k["id"]: k["name"] for k in coco["categories"]}
    titulo = f"{a.lote} (corregido por Claude)"
    for pr in s.get(f"{URL}/api/projects", params={"page_size": 100}).json().get("results", []):
        if pr["title"] == titulo and a.reemplazar:
            if pr.get("total_annotations_number"):
                raise SystemExit(f"El proyecto {pr['id']} tiene anotaciones del usuario: no lo borro")
            s.delete(f"{URL}/api/projects/{pr['id']}").raise_for_status()
    r = s.post(f"{URL}/api/projects", json={"title": titulo, "label_config": CONFIG, "model_version": "claude"})
    r.raise_for_status()
    pid = r.json()["id"]
    carpetas = {os.path.dirname(os.path.normpath(os.path.join(destino, im["file_name"]))) for im in coco["images"]}
    for c in carpetas:
        s.post(f"{URL}/api/storages/localfiles", json={"project": pid, "path": c, "use_blob_urls": False,
                                                       "title": os.path.basename(c)}).raise_for_status()
    cajas = {}
    for an in coco["annotations"]:
        cajas.setdefault(an["image_id"], []).append(an)
    tareas = []
    for im in coco["images"]:
        W, H = im["width"], im["height"]
        ruta = os.path.relpath(os.path.normpath(os.path.join(destino, im["file_name"])), PROYECTO).replace("\\", "/")
        res = [{"from_name": "label", "to_name": "image", "type": "rectanglelabels",
                "original_width": W, "original_height": H, "image_rotation": 0,
                "value": {"x": 100 * x / W, "y": 100 * y / H, "width": 100 * w / W, "height": 100 * h / H,
                          "rotation": 0, "rectanglelabels": [cats[an["category_id"]]]}}
               for an in cajas.get(im["id"], []) for x, y, w, h in [an["bbox"]]]
        tareas.append({"data": {"image": f"/data/local-files/?d={ruta}", "archivo": os.path.basename(ruta),
                                "partido": os.path.basename(ruta),
                                "notas": "Claude: " + im.get("cambios_claude", "")},
                       "predictions": [{"model_version": "claude", "result": res}]})
    s.post(f"{URL}/api/projects/{pid}/import", json=tareas).raise_for_status()
    print(f"Proyecto {pid} '{titulo}': {len(tareas)} imagenes -> {URL}/projects/{pid}")


if __name__ == "__main__":
    main()

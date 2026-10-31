"""Crea en Label Studio (local, http://localhost:8080) un proyecto para revisar un lote COCO de deteccion.

Uso (con el venv de etiquetar y Label Studio corriendo con LOCAL_FILES_SERVING_ENABLED y
LOCAL_FILES_DOCUMENT_ROOT=D:/futbol-bot/etiquetado, ver LEEME.md):
  venv_etiquetar/Scripts/python.exe etiquetado/_revision_local/preparar_ls.py lote_02_noche --solo_sin_revisar

Las cajas del lote entran como prediccion (pre-etiquetas): el usuario solo corrige.
Arriba de cada imagen: notas de revisar_reglas.py / de Claude y que color es a y b en ese partido.
Orden: las de mas dudas primero (revisar_primero.txt).
"""
import argparse, json, os, re, sqlite3
import requests

URL = "http://localhost:8080"
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # etiquetado/
AQUI = os.path.dirname(os.path.abspath(__file__))

CLASES = [("jugador_a", "#e02020"), ("jugador_b", "#20c020"), ("arbitro", "#20c0e0"), ("arquero_a", "#ff9020"),
          ("arquero_b", "#9040e0"), ("balon", "#ffe000"), ("banca", "#909090"), ("espectador", "#ffffff")]

CONFIG = """<View>
  <Header value="$partido"/>
  <Text name="notas" value="$notas"/>
  <Image name="image" value="$image" zoom="true" zoomControl="true" rotateControl="false"/>
  <RectangleLabels name="label" toName="image">
%s
  </RectangleLabels>
</View>""" % "\n".join(f'    <Label value="{n}" background="{c}" hotkey="{i + 1}"/>' for i, (n, c) in enumerate(CLASES))

# que color es a y b en cada partido (de lote_02_noche/LEEME.md)
EQUIPOS = {
    "primitos_vs_pulpos": "a = rojo con franjas negras (Primitos) | b = negro (Pulpos) | arbitro = fluor | arqueros: a azul oscuro, b gris",
    "pulmone_vs_3leches": "a = verde camuflado (Pulmone) | b = negro (3Leches) | arbitro = fluor | arqueros: a azul/morado, b naranjo",
    "don_hector_vs_paltas": "a = azul marino (Don Hector) | b = blanco/gris claro (Paltas) | arbitro = fluor | arqueros: a rojo/negro, b blanco",
    "don_hector_vs_pulpos": "a = azul marino (Don Hector) | b = petos amarillos (Pulpos) | arbitro = celeste (de noche gris azulado) | arqueros: a rojo/negro, b oscuro con amarillo",
    "pulpos_vs_cuervos": "a = petos amarillos (Pulpos) | b = morado (Cuervos) | arbitro = celeste | arqueros: a rosado, b buzo negro",
    "paltas_vs_pulmone": "a = verde/negro FIAT (Paltas) | b = gris/blanco (Pulmone) | arbitro = celeste | arqueros: a oscuro FIAT, b blanco",
    "paltas_vs_whisky": "a = verde/negro FIAT (Paltas) | b = franjas verde/blanco (Whisky) | arbitro = celeste TCL | arqueros: a oscuro FIAT, b amarillo",
}


def token():
    db = os.path.join(os.environ["LOCALAPPDATA"], "label-studio", "label-studio", "label_studio.sqlite3")
    return sqlite3.connect(db).execute("select key from authtoken_token limit 1").fetchone()[0]


def main():
    p = argparse.ArgumentParser()
    p.add_argument("lote")
    p.add_argument("--solo_sin_revisar", action="store_true", help="dejar fuera las marcadas '(revisada)'")
    a = p.parse_args()
    s = requests.Session()
    s.headers["Authorization"] = f"Token {token()}"
    carpeta = os.path.join(RAIZ, a.lote)
    coco = json.load(open(os.path.join(carpeta, "_annotations.coco.json"), encoding="utf-8"))
    cats = {k["id"]: k["name"] for k in coco["categories"]}
    notas = json.load(open(os.path.join(carpeta, "notas_revision.json"), encoding="utf-8"))
    claude = json.load(open(os.path.join(AQUI, "notas_claude.json"), encoding="utf-8")).get(a.lote, {})
    descartar = set(claude.get("_descartar", []))
    orden, revisadas, dudas = [], set(), {}
    for linea in open(os.path.join(carpeta, "revisar_primero.txt"), encoding="utf-8"):
        m = re.match(r"\s*\d+\s+(\S+\.jpg)(?:\s+\(revisada\))?\s+\((.*)\)\s*$", linea)
        if m:
            orden.append(m.group(1))
            dudas[m.group(1)] = m.group(2)
            if re.search(r"\.jpg\s+\(revisada\)", linea):
                revisadas.add(m.group(1))
    imgs = {im["file_name"]: im for im in coco["images"]}
    orden += [f for f in sorted(imgs) if f not in orden]
    cajas = {}
    for an in coco["annotations"]:
        cajas.setdefault(an["image_id"], []).append(an)

    r = s.post(f"{URL}/api/projects", json={"title": f"Revisar {a.lote}", "label_config": CONFIG,
                                            "show_collab_predictions": True, "model_version": "lote"})
    r.raise_for_status()
    pid = r.json()["id"]
    # permiso para servir las imagenes desde el disco (no importa nada por si sola)
    s.post(f"{URL}/api/storages/localfiles", json={"project": pid, "path": carpeta, "use_blob_urls": False,
                                                   "title": a.lote}).raise_for_status()
    tareas = []
    for f in orden:
        if f in descartar or (a.solo_sin_revisar and f in revisadas):
            continue
        im = imgs[f]
        W, H = im["width"], im["height"]
        partido = re.sub(r"_\d+s\.jpg$", "", f)
        nt = claude.get(f, []) + notas.get(f, []) + ([f"dudas del modelo: {dudas[f]}"] if f in dudas else [])
        res = [{"from_name": "label", "to_name": "image", "type": "rectanglelabels",
                "original_width": W, "original_height": H, "image_rotation": 0,
                "value": {"x": 100 * x / W, "y": 100 * y / H, "width": 100 * w / W, "height": 100 * h / H,
                          "rotation": 0, "rectanglelabels": [cats[an["category_id"]]]}}
               for an in cajas.get(im["id"], []) for x, y, w, h in [an["bbox"]]]
        tareas.append({"data": {"image": f"/data/local-files/?d={a.lote}/{f}", "archivo": f,
                                "partido": f"{partido}:  {EQUIPOS.get(partido, '')}",
                                "notas": ("REVISAR: " + " / ".join(nt)) if nt else "sin notas: revisar rapido"},
                       "predictions": [{"model_version": "lote", "result": res}]})
    s.post(f"{URL}/api/projects/{pid}/import", json=tareas).raise_for_status()
    print(f"Proyecto {pid}: {len(tareas)} imagenes ({len(descartar)} descartadas, "
          f"{len(revisadas) if a.solo_sin_revisar else 0} ya revisadas fuera) -> {URL}/projects/{pid}")


if __name__ == "__main__":
    main()

"""Revision automatica de un lote COCO antes de pasarlo a Label Studio: marca cajas e imagenes sospechosas.

Uso:
  python revisar_reglas.py ../lote_02_noche
Escribe <lote>/notas_revision.json: {imagen: ["nota", ...]} (las lee preparar_ls.py y salen en pantalla).
"""
import json, os, sys
from collections import defaultdict

PERSONAS = {"arbitro", "arquero_a", "arquero_b", "banca", "espectador", "jugador_a", "jugador_b"}


def revisar(lote):
    c = json.load(open(os.path.join(lote, "_annotations.coco.json"), encoding="utf-8"))
    cats = {k["id"]: k["name"] for k in c["categories"]}
    cajas = defaultdict(list)
    for a in c["annotations"]:
        cajas[a["image_id"]].append(a)
    notas = {}
    for im in c["images"]:
        W, H = im["width"], im["height"]
        n = []
        lista = cajas[im["id"]]
        per = [a for a in lista if cats[a["category_id"]] in PERSONAS]
        bal = [a for a in lista if cats[a["category_id"]] == "balon"]
        for a in lista:
            x, y, w, h = a["bbox"]
            cl = cats[a["category_id"]]
            if w * h > 0.15 * W * H:
                n.append(f"caja GIGANTE de {cl} ({w:.0f}x{h:.0f}): casi seguro mala (o la imagen es una intro/grafico)")
            elif cl in PERSONAS and w > 1.3 * h:
                n.append(f"{cl} mas ancho que alto ({w:.0f}x{h:.0f}) en x={x:.0f}: revisar (dos personas juntas o no es persona)")
            elif cl == "balon" and max(w, h) > 90:
                n.append(f"balon muy grande ({w:.0f}x{h:.0f}) en x={x:.0f}: revisar")
            elif cl == "balon" and h > 2.2 * w:
                n.append(f"balon alargado ({w:.0f}x{h:.0f}) en x={x:.0f}: revisar")
        if len(bal) > 1:
            n.append(f"{len(bal)} balones: normalmente hay 1 en juego (el resto: pelotas fuera o la misma dos veces)")
        if not bal:
            n.append("sin balon: ver si hay una pelota sin caja")
        if len(per) < 4:
            n.append(f"solo {len(per)} personas: puede ser una intro/repeticion o faltan cajas")
        for cl in ("arbitro", "arquero_a", "arquero_b"):
            k = sum(cats[a["category_id"]] == cl for a in lista)
            if k > 1:
                n.append(f"{k} cajas de {cl}: normalmente hay 1")
        for cl in ("jugador_a", "jugador_b"):
            k = sum(cats[a["category_id"]] == cl for a in lista)
            if k > 5:
                n.append(f"{k} {cl}: en cancha hay maximo 4 (+arquero); los demas serian banca")
        if n:
            notas[im["file_name"]] = n
    json.dump(notas, open(os.path.join(lote, "notas_revision.json"), "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    tipos = defaultdict(int)
    for v in notas.values():
        for t in v:
            tipos[t.split(" (")[0].split(":")[0][:40]] += 1
    print(f"{len(c['images'])} imagenes, {len(notas)} con alguna nota")
    for t, k in sorted(tipos.items(), key=lambda kv: -kv[1])[:20]:
        print(f"  {k:4d}  {t}")


if __name__ == "__main__":
    revisar(sys.argv[1])

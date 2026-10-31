"""Agrega correcciones hechas a mano (mirando mosaicos/ con los numeros fijos) a correcciones.json.

  python corregir.py correcciones_lote.txt

Cada linea:  archivo.jpg  [n=clase] [n=x] [n=?motivo] [n=caja:x1,y1,x2,y2] [+clase:x1,y1,x2,y2] [ok]
  n=clase      cambia la clase de la caja n (a, b, R, Pa, Pb, bn, es, o o el nombre completo)
  n=x          borra la caja n
  n=?motivo    deja la caja n marcada como dudosa con ese motivo (usar _ en vez de espacios)
  +clase:...   agrega una caja nueva (coordenadas en la imagen 1920x1080)
  ok           la imagen quedo revisada entera (se quitan las dudas automaticas)
Una imagen que se vuelve a escribir reemplaza sus correcciones anteriores.
"""
import json, os, sys

AQUI = os.path.dirname(os.path.abspath(__file__))
CORTO = {"a": "jugador_a", "b": "jugador_b", "R": "arbitro", "Pa": "arquero_a", "Pb": "arquero_b",
         "bn": "banca", "es": "espectador", "o": "balon"}


def main():
    ruta = os.path.join(AQUI, "correcciones.json")
    corr = json.load(open(ruta, encoding="utf-8")) if os.path.exists(ruta) else {}
    for linea in open(sys.argv[1], encoding="utf-8"):
        partes = linea.split("#")[0].split()
        if not partes:
            continue
        ar, lista = partes[0], []
        for p in partes[1:]:
            if p == "ok":
                lista.append({"revisada": True})
            elif p.startswith("+"):
                clase, coords = p[1:].split(":")
                lista.append({"agregar": [float(v) for v in coords.split(",")], "clase": CORTO.get(clase, clase)})
            else:
                n, v = p.split("=", 1)
                n = int(n)
                if v == "x":
                    lista.append({"n": n, "borrar": True})
                elif v.startswith("?"):
                    lista.append({"n": n, "duda": v[1:].replace("_", " ") or "revisar"})
                elif v.startswith("caja:"):
                    lista.append({"n": n, "caja": [float(c) for c in v[5:].split(",")]})
                else:
                    lista.append({"n": n, "clase": CORTO.get(v, v)})
        corr[ar] = lista
    json.dump(corr, open(ruta, "w", encoding="utf-8"), indent=0, ensure_ascii=False)
    print(len(corr), "imagenes con correcciones")


if __name__ == "__main__":
    main()

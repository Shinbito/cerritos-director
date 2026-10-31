"""Sube las notas de notas_claude.json a las tareas ya importadas en Label Studio (campo 'notas').

Uso: python notas_a_ls.py lote_02_noche PROYECTO
No toca las cajas ni lo que el usuario ya etiqueto: solo el texto de arriba de la imagen.
"""
import json, os, sys
import requests

from preparar_ls import URL, AQUI, token

lote, pid = sys.argv[1], int(sys.argv[2])
claude = json.load(open(os.path.join(AQUI, "notas_claude.json"), encoding="utf-8")).get(lote, {})
s = requests.Session()
s.headers["Authorization"] = f"Token {token()}"
tareas = s.get(f"{URL}/api/projects/{pid}/tasks", params={"page_size": 10000}).json()
hechas = 0
for t in tareas:
    f = t["data"].get("archivo")
    nuevas = [n for n in claude.get(f, []) if n not in t["data"]["notas"]]
    if not nuevas:
        continue
    viejas = t["data"]["notas"].removeprefix("REVISAR: ").replace("sin notas: revisar rapido", "")
    t["data"]["notas"] = "REVISAR: " + " / ".join(nuevas + ([viejas] if viejas else []))
    s.patch(f"{URL}/api/tasks/{t['id']}", json={"data": t["data"]}).raise_for_status()
    hechas += 1
print(f"{hechas} tareas con notas nuevas de Claude")

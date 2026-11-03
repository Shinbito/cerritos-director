"""Chequeo estructural sin SDK: todo Swift de la app debe pertenecer a la fase Sources.

No compila Swift. Las pruebas de perfiles Swift se ejecutan en crear_ipa.sh, en Mac/GitHub.
"""
import re
from pathlib import Path

raiz = Path(__file__).resolve().parents[1]
texto = (raiz / "CerritosCamera.xcodeproj/project.pbxproj").read_text(encoding="utf-8")
objetos = dict(re.findall(r"([A-F0-9]{24}) = \{(.*?)\};", texto))
sources = next(v for v in objetos.values() if "isa = PBXSourcesBuildPhase;" in v)
ids = re.findall(r"[A-F0-9]{24}", sources)
compilados = set()
for identificador in ids:
    build = objetos[identificador]
    ref = re.search(r"fileRef = ([A-F0-9]{24})", build)[1]
    archivo = re.search(r"path = ([^;]+)", objetos[ref])[1].strip('"')
    compilados.add(archivo)
esperados = {p.name for p in (raiz / "CerritosCamera").glob("*.swift")}
assert compilados == esperados, f"Swift sin compilar: {esperados - compilados}; extra: {compilados - esperados}"
assert len(ids) == len(set(ids)), "Fuentes duplicadas en Sources"
print(f"Proyecto correcto: {len(esperados)} fuentes Swift en Sources (sin compilar)")

"""Rutas compartidas del frente de evaluacion.

La carpeta de videos tiene un nombre raro (caracteres DEL, se ve como doble barra),
por eso la buscamos en vez de escribirla.
"""
import os, re, unicodedata

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(os.path.dirname(AQUI))
CACHE = os.path.join(RAIZ, "cache")
VERDAD = os.path.join(AQUI, "verdad")
REPORTES = os.path.join(AQUI, "reportes")
BASE_USUARIO = r"D:\User\Shinbo"


def carpeta_liga():
    """Devuelve ...\\escritorio nuevo\\cerritosleague buscando la carpeta de nombre raro."""
    for n in os.listdir(BASE_USUARIO):
        p = os.path.join(BASE_USUARIO, n, "escritorio nuevo", "cerritosleague")
        if os.path.isdir(p):
            return p
    raise FileNotFoundError("no encontre cerritosleague bajo " + BASE_USUARIO)


# Partidos editados conocidos (carpeta relativa, archivo)
PARTIDOS = [
    ("edicion 9\\fecha 2", "Deportivo Volachos vs Don Héctor.mp4"),
    ("edicion 9\\fecha 2", "Paltas vs Pulmone.mp4"),
    ("edicion 9\\fecha 2", "Pulpos vs Cuervos.mp4"),
    ("edicion 9\\fecha 2", "TresLeches vs Beibilacticos.mp4"),
    ("edicion 9\\fecha 2", "Whisky vs Unión la Villa.mp4"),
    ("edicion 8\\final", "Don Hector Vs Paltas.mp4"),
    ("edicion 8\\final", "Primitos vs Pulpos.mp4"),
    ("edicion 8\\final", "Pulmone vs 3Leches.mp4"),
]


def nombre_corto(ruta):
    """Mismo criterio que pipeline/comun.py (sin importar para no depender de rfdetr)."""
    base = os.path.splitext(os.path.basename(ruta))[0]
    base = unicodedata.normalize("NFKD", base).encode("ascii", "ignore").decode()
    return re.sub(r"[^A-Za-z0-9]+", "_", base).strip("_").lower()


def buscar_anotacion(video, modo):
    """Busca anotaciones/<video>_<modo>.csv; si no hay, cualquier clip del mismo partido
    (los frames son absolutos, asi que un clip de 600s-660s sirve para un cache de 600s-720s)."""
    carpeta = os.path.join(AQUI, "anotaciones")
    for c in (os.path.join(carpeta, f"{video}_{modo}.csv"), os.path.join(VERDAD, f"{video}_{modo}.csv")):
        if os.path.exists(c):
            return c
    partido = re.sub(r"_\d+s-(\d+|fin)s$", "", video)
    if os.path.isdir(carpeta):
        for f in sorted(os.listdir(carpeta)):
            if re.fullmatch(re.escape(partido) + r"(_\d+s-\d+s)?_" + modo + r"\.csv", f):
                return os.path.join(carpeta, f)
    return None


def ruta_partido(nombre):
    """Busca un partido por nombre corto (ej. 'whisky_vs_union_la_villa') o por texto parcial."""
    if os.path.isfile(nombre):
        return nombre
    liga = carpeta_liga()
    for sub, arch in PARTIDOS:
        p = os.path.join(liga, sub, arch)
        if nombre_corto(arch) == nombre or nombre.lower() in arch.lower():
            return p
    if os.path.isfile(nombre):
        return nombre
    raise FileNotFoundError(nombre)

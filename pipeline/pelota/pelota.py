"""Etapa 5: trayectoria de la pelota -> cache/<nombre>/pelota.parquet

Uso:
  python pipeline/pelota/pelota.py NOMBRE [NOMBRE2 ...] [--refinar] [--sin-cache]

Pasos:
  1. rasgos.py: una pasada por el video (CPU): movimiento de camara + color amarillo de cada candidato.
  2. (opcional, --refinar, usa GPU) refinar.py: vuelve a correr el detector en recortes de mayor
     resolucion alrededor de donde deberia estar la pelota en los cuadros donde no se vio.
  3. seguimiento.py: elige la mejor cadena de candidatos, interpola huecos cortos.
Salida: una fila por cuadro: frame, x, y, visible, interpolada, conf (ver CONTRATO.md).
Archivos intermedios en pipeline/pelota/trabajo/<nombre>/.
"""
import argparse, json, os, sys, time

os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")  # la maquina anda corta de memoria
import pandas as pd

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(os.path.dirname(AQUI))
sys.path.insert(0, AQUI)
sys.path.insert(0, os.path.dirname(AQUI))
from comun import salir
from rasgos import pasada
from seguimiento import elegir_cadena, armar_trayectoria


def juntar(cand, extra):
    """Candidatos del detector + los de recortes (sin las filas que solo marcan cuadros revisados)."""
    if extra is None or len(extra) == 0:
        return cand
    extra = extra[extra["fuente"] != "revisado"]
    return pd.concat([cand, extra], ignore_index=True)


def correr(nombre, refinar=False, usar_cache=True, rondas=2):
    cache = os.path.join(RAIZ, "cache", nombre)
    trabajo = os.path.join(AQUI, "trabajo", nombre)
    os.makedirs(trabajo, exist_ok=True)
    with open(os.path.join(cache, "meta.json"), encoding="utf-8") as f:
        meta = json.load(f)
    det = pd.read_parquet(os.path.join(cache, "detecciones.parquet"))
    if not meta.get("completo"):
        print("Aviso: detecciones.parquet todavia incompleto, se usa lo que hay", flush=True)
    fps, ancho = meta["fps"], meta["ancho"]

    # 1. movimiento de camara + rasgos (se guarda; se rehace si cambiaron las detecciones)
    r_mov, r_cand = os.path.join(trabajo, "movimiento.parquet"), os.path.join(trabajo, "candidatos.parquet")
    fin_det = int(det["frame"].max())
    if usar_cache and os.path.exists(r_mov) and os.path.exists(r_cand) and \
            int(pd.read_parquet(r_mov)["frame"].max()) == fin_det:
        mov, cand = pd.read_parquet(r_mov), pd.read_parquet(r_cand)
    else:
        t = time.time()
        mov, cand = pasada(meta, det)
        esperados = fin_det - int(meta["cuadro_inicio"]) + 1
        if len(mov) < esperados:  # el video no se pudo leer entero (pasa si falta memoria)
            raise RuntimeError(f"Solo se leyeron {len(mov)} de {esperados} cuadros del video; reintentar")
        mov.to_parquet(r_mov); cand.to_parquet(r_cand)
        print(f"Pasada por el video: {len(mov)} cuadros en {time.time() - t:.0f} s", flush=True)

    # 2. refinamiento con recortes (GPU)
    r_ref = os.path.join(trabajo, "refinados.parquet")
    extra = pd.read_parquet(r_ref) if os.path.exists(r_ref) and usar_cache else None
    todos = juntar(cand, extra)
    if refinar:
        from refinar import refinar_huecos
        for ronda in range(rondas):
            sel, mats, escena = elegir_cadena(todos, mov, fps, ancho)
            tr = armar_trayectoria(sel, mats, escena, mov["frame"].tolist(), fps)
            ya = set(extra["frame"].unique()) if extra is not None and len(extra) else set()
            nuevos = refinar_huecos(meta, tr, sel, mats, escena, ya)
            if nuevos is None or len(nuevos) == 0:
                break
            extra = pd.concat([extra, nuevos]) if extra is not None else nuevos
            extra.to_parquet(r_ref)
            todos = juntar(cand, extra)
            print(f"Ronda {ronda + 1}: {nuevos['frame'].nunique()} cuadros revisados", flush=True)

    # 3. seguimiento
    sel, mats, escena = elegir_cadena(todos, mov, fps, ancho)
    sel.to_parquet(os.path.join(trabajo, "elegidos.parquet"))
    tr = armar_trayectoria(sel, mats, escena, mov["frame"].tolist(), fps)
    tr.to_parquet(os.path.join(cache, "pelota.parquet"), index=False)
    vis, itp = tr["visible"].mean(), tr["interpolada"].mean()
    print(f"{nombre}: {len(tr)} cuadros | vista {100 * vis:.1f}% | interpolada {100 * itp:.1f}% | "
          f"sin pelota {100 * (1 - vis - itp):.1f}% | cadenas {sel['cadena'].nunique()}", flush=True)
    return tr


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("nombres", nargs="+", help="uno o varios videos de cache/ (mejor varios en una sola corrida de GPU)")
    p.add_argument("--refinar", action="store_true", help="usa la GPU para buscar la pelota en los huecos")
    p.add_argument("--sin-cache", action="store_true")
    a = p.parse_args()
    for nombre in a.nombres:
        correr(nombre, a.refinar, not a.sin_cache)
    salir(0)  # con ROCm en Windows hay que cerrar asi (ver CONTRATO.md)

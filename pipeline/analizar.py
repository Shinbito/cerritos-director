"""Analiza un partido de punta a punta y deja el reporte final (cache/NOMBRE/reporte.txt).

Uso:
  python pipeline/analizar.py VIDEO [--inicio SEG] [--fin SEG] [--variante NOMBRE] [--rapido] [--detector PESOS.pth]
  ej: python pipeline/analizar.py "D:/.../edicion 9/Cuervos vs 3 Leches.mp4" --inicio 0 --fin 600   (prueba: 10 min)
  --variante X: todo va a cache/NOMBRE__X/ (para comparar versiones del mismo partido)
  --rapido: deteccion optimizada (media precision, de a 4 cuadros); --detector: otros pesos del detector
Los minutos de cada etapa quedan en cache/NOMBRE/tiempos.json.

Corre las etapas en orden, cada una en su propio proceso (ver CONTRATO.md). Si se corta, volver a correr
el mismo comando: las etapas que ya dejaron su archivo en cache/NOMBRE/ se saltan.
  1 detectar.py          detecciones (GPU)
  2 equipos/roles.py     roles por deteccion, SIN tracks -> roles_detecciones.parquet (lo usa eventos)
  3 tracking/tracking.py jugadores (GPU en gpu.py; --cpu para no usarla)
  4 equipos/roles.py     roles por track -> roles.parquet
  5 pelota/pelota.py     pelota
  6 cancha/superficie.py quien pisa la cancha
  7 cancha/puntos        cancha por cuadro (GPU) + suavizado
  8 eventos/eventos.py   posesion, pases, remates -> estadisticas.json + reporte.txt
Usa la GPU en 2-3 procesos (detectar, tracking, cancha): con ROCm en Windows cada uno deja ~1,3 GB de RAM
retenidos hasta reiniciar. No correr con otros dos procesos pesados a la vez.
"""
import argparse, json, os, subprocess, sys, time

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)
from comun import CACHE, nombre_corto

PY = sys.executable
PESOS_CANCHA = os.path.join(AQUI, "cancha", "puntos", "pesos", "mejor.pth")
TIEMPOS = None  # ruta de tiempos.json del partido (se llena en main)


def correr(titulo, args, hecho=None):
    """hecho: funcion que dice si la etapa ya dejo su resultado. Con ROCm en Windows un proceso de GPU a veces
    queda pegado al cerrarse (paso con detectar.py el 31-10): si el resultado esta y el proceso sigue vivo
    2 minutos despues, se cierra a la fuerza y se sigue."""
    print(f"\n=== {titulo}", flush=True)
    t0 = time.time()
    r = subprocess.Popen([PY, "-u"] + args)
    listo_desde = None
    while r.poll() is None:
        time.sleep(10)
        try:
            esta = hecho is not None and hecho()
        except (OSError, ValueError):  # archivo a medio escribir
            esta = False
        if esta:
            listo_desde = listo_desde or time.time()
            if time.time() - listo_desde > 120:
                print(f"{titulo}: el resultado esta pero el proceso no termina; lo cierro", flush=True)
                r.kill()
                r.wait()
                r.returncode = 0
                break
    if r.returncode != 0:
        print(f"FALLO {titulo} (codigo {r.returncode}). Corregir y volver a correr: sigue desde aqui.", flush=True)
        sys.exit(1)
    minutos = (time.time() - t0) / 60
    print(f"=== {titulo}: listo en {minutos:.1f} min", flush=True)
    t = json.load(open(TIEMPOS, encoding="utf-8")) if os.path.exists(TIEMPOS) else {}
    t[titulo] = round(minutos, 1)
    json.dump(t, open(TIEMPOS, "w", encoding="utf-8"), indent=1, ensure_ascii=False)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("video")
    p.add_argument("--inicio", type=float, default=0)
    p.add_argument("--fin", type=float, default=None)
    p.add_argument("--cpu", action="store_true", help="tracking sin GPU (mas lento, un proceso de GPU menos)")
    p.add_argument("--variante", default=None, help="sufijo de la carpeta en cache/ (NOMBRE__VARIANTE)")
    p.add_argument("--rapido", action="store_true", help="deteccion en media precision y de a 4 cuadros")
    p.add_argument("--detector", default=None, help="pesos del detector (por defecto resultados/checkpoint_best_total.pth)")
    a = p.parse_args()
    global TIEMPOS
    nombre = nombre_corto(a.video, a.inicio, a.fin) + (f"__{a.variante}" if a.variante else "")
    d = os.path.join(CACHE, nombre)
    os.makedirs(d, exist_ok=True)
    TIEMPOS = os.path.join(d, "tiempos.json")
    hay = lambda arch: os.path.exists(os.path.join(d, arch))
    if a.detector:
        os.environ["DETECTOR_PESOS"] = os.path.abspath(a.detector)  # lo heredan los procesos de cada etapa
    print(f"Partido: {nombre} -> {d}", flush=True)

    meta = os.path.join(d, "meta.json")
    if not (hay("meta.json") and json.load(open(meta, encoding="utf-8")).get("completo")):
        args = [os.path.join(AQUI, "detectar.py"), a.video, "--inicio", str(a.inicio), "--nombre", nombre]
        if a.fin:
            args += ["--fin", str(a.fin)]
        if a.rapido:
            args += ["--fp16", "--lote", "4"]
        correr("1 deteccion", args, hecho=lambda: hay("meta.json") and
               json.load(open(meta, encoding="utf-8")).get("completo", False))
    if not hay("roles_detecciones.parquet"):
        if hay("tracks.parquet"):
            sys.exit("Hay tracks.parquet pero no roles_detecciones.parquet: borrar tracks.parquet y volver a correr")
        correr("2 roles por deteccion", [os.path.join(AQUI, "equipos", "roles.py"), nombre])
        os.replace(os.path.join(d, "roles.parquet"), os.path.join(d, "roles_detecciones.parquet"))
    if not hay("tracks.parquet"):
        correr("3 tracking", [os.path.join(AQUI, "tracking", "tracking.py"), nombre] + (["--cpu"] if a.cpu else []))
    if not hay("roles.parquet"):
        correr("4 roles por track", [os.path.join(AQUI, "equipos", "roles.py"), nombre, "--revisar", "10"])
    if not hay("pelota.parquet"):
        correr("5 pelota", [os.path.join(AQUI, "pelota", "pelota.py"), nombre])
    if not hay("en_cancha.parquet"):
        correr("6 gente en cancha", [os.path.join(AQUI, "cancha", "superficie.py"), nombre])
    if not hay("cancha_puntos.parquet"):
        correr("7 cancha", [os.path.join(AQUI, "cancha", "puntos", "entrenar.py"), "--pesos", PESOS_CANCHA, "--inferir", nombre])
    if not hay("cancha_suave.parquet"):
        correr("7b cancha suavizada", [os.path.join(AQUI, "cancha", "puntos", "suavizar.py"), nombre])
    correr("8 eventos y reporte", [os.path.join(AQUI, "eventos", "eventos.py"), nombre])
    correr("9 reporte interactivo", [os.path.join(AQUI, "eventos", "interactivo.py"), nombre])
    print(f"\nReporte: {os.path.join(d, 'reporte.txt')} y {os.path.join(d, 'reporte.html')}", flush=True)


if __name__ == "__main__":
    main()

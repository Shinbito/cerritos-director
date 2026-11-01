r"""Worker: toma partidos de la cola del VPS (Liga Cerritos), los analiza en este PC y sube los resultados.

Uso:  venv\Scripts\python.exe pipeline\worker.py [--una-vez] [--sin-12fps]
Token: variable de entorno FUTBOL_TOKEN_WORKER (setx). API: FUTBOL_API (por defecto la de prueba).
Contrato: INTEGRACION.md. El PC no recibe conexiones: pregunta cada minuto (PULL).

Por cada partido:
 1. GET /bot/siguiente -> {id, youtube_url | video_url, datos}
 2. descarga el video (yt-dlp 1080p desde YouTube, o video_url del VPS) a videos/cola/<id>/
 3. lo pasa a 12 cuadros/s (casi los mismos numeros, mucho mas rapido) y corre analizar.py --rapido
    (con datos.tramo si viene); va avisando la etapa con POST /bot/{id}/estado
 4. arma los resultados con local/visita resueltos y los sube (POST /bot/{id}/resultado)
 5. BORRA el video (regla del usuario: los videos son temporales)
Si hay otro trabajo de GPU (archivo gpu.lock en la raiz), espera. Un partido a la vez.
"""
import argparse, glob, json, os, re, shutil, subprocess, sys, time, traceback

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(AQUI)
sys.path.insert(0, AQUI)
sys.path.insert(0, os.path.join(AQUI, "eventos"))
from comun import CACHE, nombre_corto

API = os.environ.get("FUTBOL_API", "https://liga-web.srv1727399.hstgr.cloud/api").rstrip("/")
PY = sys.executable
YTDLP = os.path.join(RAIZ, "venv_etiquetar", "Scripts", "yt-dlp.exe")
COLA = os.path.join(RAIZ, "videos", "cola")
LOCK = os.path.join(RAIZ, "gpu.lock")
ESPERA_S = 60

# Nombre de color (como lo escribe el usuario) -> Lab de OpenCV (0-255). Aproximado: solo sirve para decidir cual
# de los dos equipos detectados es el local.
COLORES = {
    "blanco": [225, 128, 128], "negro": [40, 128, 128], "gris": [140, 128, 128], "plomo": [140, 128, 128],
    "rojo": [120, 175, 155], "burdeo": [70, 155, 135], "granate": [70, 155, 135], "naranjo": [170, 150, 185],
    "naranja": [170, 150, 185], "amarillo": [215, 120, 195], "dorado": [170, 135, 175], "verde": [130, 90, 150],
    "verde claro": [190, 95, 170], "fluor": [215, 90, 195], "celeste": [185, 115, 105], "azul": [70, 145, 85],
    "azul marino": [50, 135, 105], "morado": [80, 155, 95], "lila": [160, 145, 110], "rosado": [180, 160, 125],
    "cafe": [90, 140, 150], "beige": [200, 130, 145],
}
ETAPAS = {"1": "deteccion", "2": "equipos", "3": "seguimiento de jugadores", "4": "equipos por jugador",
          "5": "pelota", "6": "cancha", "7": "cancha", "8": "jugadas", "9": "reporte"}


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def llamar(metodo, ruta, **kw):
    import requests
    h = {"Authorization": "Bearer " + os.environ["FUTBOL_TOKEN_WORKER"]}
    r = requests.request(metodo, API + ruta, headers=h, timeout=kw.pop("timeout", 60), **kw)
    if r.status_code >= 400:
        raise RuntimeError(f"{metodo} {ruta}: HTTP {r.status_code} {r.text[:200]}")
    return r


def estado(pid, etapa, avance, mensaje="", est="analizando"):
    try:
        llamar("POST", f"/bot/{pid}/estado", json=dict(estado=est, etapa=etapa, avance_0_1=round(avance, 2), mensaje=mensaje))
    except Exception as e:  # el estado es informativo: no se corta el analisis por esto
        log("no pude avisar el estado:", e)


def color_lab(nombre):
    n = (nombre or "").lower().strip()
    for k in sorted(COLORES, key=len, reverse=True):  # "azul marino" antes que "azul"
        if k in n:
            return COLORES[k]
    return None


def preparar_partido(pid, datos):
    """Nombre del analisis (<local>_vs_<visita>__id<pid>), locales.json, planilla y logos, para que el reporte salga
    con los nombres de los equipos y jugadores."""
    local, visita = datos.get("equipo_local") or "Local", datos.get("equipo_visita") or datos.get("equipo_visitante") or "Visita"
    partido = nombre_corto(f"{local} vs {visita}.mp4")
    lab = color_lab(datos.get("color_local"))
    ruta = os.path.join(AQUI, "equipos", "locales.json")
    tabla = json.load(open(ruta, encoding="utf-8"))
    if lab:
        tabla[partido] = {"local": local, "camiseta": datos.get("color_local"), "ab": lab[1:], "lab": lab,
                          "como_se_vio": f"worker, partido {pid} del sitio (color escrito por el usuario)"}
        json.dump(tabla, open(ruta, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    pl = datos.get("planilla") or {}
    os.makedirs(os.path.join(RAIZ, "planillas"), exist_ok=True)
    with open(os.path.join(RAIZ, "planillas", partido + ".logos.json"), "w", encoding="utf-8") as archivo:
        json.dump({"local": datos.get("logo_local"), "visita": datos.get("logo_visita"),
                   "youtube_url": datos.get("youtube_url")},  # el reporte lo usa como reproductor en la pagina
                  archivo, ensure_ascii=False, indent=2)
    if pl.get("local") or pl.get("visita"):
        json.dump({"_nota": f"del sitio, partido {pid}", "_local": local,  # interactivo pasa local/visita a equipoN
                   "local": pl.get("local", {}), "visita": pl.get("visita", {}),
                   "arqueros": datos.get("arqueros", {})},
                  open(os.path.join(RAIZ, "planillas", partido + ".json"), "w", encoding="utf-8"), ensure_ascii=False)
    return local, visita, partido, bool(lab)


def descargar(pid, trabajo):
    os.makedirs(trabajo, exist_ok=True)
    salida = os.path.join(trabajo, "video.%(ext)s")
    return salida


def bajar_video(pid, job, trabajo, local, visita):
    os.makedirs(trabajo, exist_ok=True)
    destino = os.path.join(trabajo, f"{local} vs {visita}.mp4")
    if job.get("youtube_url"):
        estado(pid, "descargando video de YouTube", 0.0)
        cmd = [YTDLP, "--no-playlist", "-f", "bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[height<=1080][ext=mp4]/b",
               "--merge-output-format", "mp4", "-o", destino, job["youtube_url"]]
        r = subprocess.run(cmd, capture_output=True, text=True)
        if r.returncode != 0 or not os.path.exists(destino):
            raise RuntimeError("no se pudo bajar el video de YouTube (privado, borrado o link malo): "
                               + (r.stderr or r.stdout)[-300:])
    elif job.get("video_url"):
        estado(pid, "descargando video", 0.0)
        url = job["video_url"] if job["video_url"].startswith("http") else API.rsplit("/api", 1)[0] + job["video_url"]
        import requests
        with requests.get(url, headers={"Authorization": "Bearer " + os.environ["FUTBOL_TOKEN_WORKER"]},
                          stream=True, timeout=120) as r:
            r.raise_for_status()
            with open(destino, "wb") as f:
                for parte in r.iter_content(8 << 20):
                    f.write(parte)
        try:  # el VPS borra su copia apenas la tengo (videos temporales)
            llamar("POST", f"/bot/{pid}/descargado")
        except Exception as e:
            log("aviso descargado:", e)
    else:
        raise RuntimeError("el partido no trae youtube_url ni video_url")
    return destino


def a_12fps(origen):
    """Copia a 12 cuadros/s (probado en Cuervos vs 3 Leches: casi los mismos numeros, deteccion 3 veces mas rapida)."""
    destino = os.path.join(os.path.dirname(origen), "12fps", os.path.basename(origen))
    os.makedirs(os.path.dirname(destino), exist_ok=True)
    r = subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", origen, "-vf", "fps=12",
                        "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-an", destino])
    if r.returncode != 0:
        raise RuntimeError("ffmpeg no pudo pasar el video a 12 cuadros/s")
    return destino


def analizar(pid, video, datos, variante):
    tramo = datos.get("tramo") or {}
    cmd = [PY, "-u", os.path.join(AQUI, "analizar.py"), video, "--rapido", "--variante", variante]
    if tramo.get("inicio_s"):
        cmd += ["--inicio", str(tramo["inicio_s"])]
    if tramo.get("fin_s"):
        cmd += ["--fin", str(tramo["fin_s"])]
    log("corriendo:", " ".join(cmd[2:]))
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8",
                         errors="replace", cwd=RAIZ)
    ultimo_aviso, etapa, ultimas = 0, "deteccion", []
    for linea in p.stdout:
        ultimas = (ultimas + [linea.rstrip()])[-40:]
        m = re.match(r"=== (\d)\w? ", linea)
        if m and "listo en" not in linea:
            etapa = ETAPAS.get(m.group(1), etapa)
            estado(pid, etapa, int(m.group(1)) / 10)
            ultimo_aviso = time.time()
        elif time.time() - ultimo_aviso > 300:  # latido cada 5 min (el VPS re-encola si pasan 24 h sin noticias)
            estado(pid, etapa, -1 if False else 0.05 + 0.1 * list(ETAPAS.values()).index(etapa))
            ultimo_aviso = time.time()
    if p.wait() != 0:
        raise RuntimeError("el analisis fallo en la etapa " + etapa + ": " + " | ".join(ultimas[-5:]))


def renombrar(o, mapa):
    """equipo1/equipo2 -> local/visita en claves y valores."""
    if isinstance(o, dict):
        return {mapa.get(k, k): renombrar(v, mapa) for k, v in o.items()}
    if isinstance(o, list):
        return [renombrar(x, mapa) for x in o]
    if isinstance(o, str) and o in mapa:
        return mapa[o]
    return o


def subir_resultado(pid, nombre, local, visita):
    import pandas as pd
    import interactivo as I
    import reporte as R
    d = os.path.join(CACHE, nombre)
    eq = R.nombres_equipos(nombre)  # {equipo1: nombre, equipo2: nombre} si se supo cual es el local
    loc = next((k for k, v in eq.items() if v.lower() == local.lower()), None)
    aviso = ""
    if loc is None:
        loc, aviso = "equipo1", "no se pudo decidir cual equipo es el local por el color: revisar"
    mapa = {loc: "local", ("equipo2" if loc == "equipo1" else "equipo1"): "visita"}
    est = renombrar(json.load(open(os.path.join(d, "estadisticas.json"), encoding="utf-8")), mapa)
    est.pop("mapas_calor", None)
    est["equipos"] = {"local": local, "visita": visita}
    if aviso:
        est["aviso"] = aviso
    ev = pd.read_parquet(os.path.join(d, "eventos.parquet"))
    ev["equipo"] = ev["equipo"].map(lambda e: mapa.get(e, e))
    fps = json.load(open(os.path.join(d, "meta.json"), encoding="utf-8"))["fps"]
    ev.insert(1, "seg", (ev["frame"] / fps).round(1))
    datos = I.construir(nombre)
    analisis = renombrar({k: datos[k] for k in ("jugadores", "equipos", "dt", "jugadas", "sin_numeros")}, mapa)
    for j in analisis["jugadores"]:
        j.pop("clave", None)
    archivos = {
        "estadisticas.json": json.dumps(est, ensure_ascii=False),
        "eventos.json": ev.to_json(orient="records", force_ascii=False),
        "analisis.json": json.dumps(analisis, ensure_ascii=False),
    }
    files = {k: (k, v.encode("utf-8"), "application/json") for k, v in archivos.items()}
    if os.path.exists(os.path.join(d, "reporte.html")):
        files["reporte.html"] = ("reporte.html", open(os.path.join(d, "reporte.html"), "rb").read(), "text/html")
    for src, dst in ((loc, "calor_equipo1.png"), (mapa and ("equipo2" if loc == "equipo1" else "equipo1"), "calor_equipo2.png")):
        ruta = os.path.join(d, f"calor_{src}.png")  # calor_equipo1 = LOCAL para el sitio
        if os.path.exists(ruta):
            files[dst] = (dst, open(ruta, "rb").read(), "image/png")
    llamar("POST", f"/bot/{pid}/resultado", files=files, timeout=300)


def un_partido(job, sin_12fps=False):
    pid, datos = job["id"], job.get("datos") or {}
    trabajo = os.path.join(COLA, str(pid))
    try:
        datos.setdefault("youtube_url", job.get("youtube_url"))
        local, visita, partido, color_ok = preparar_partido(pid, datos)
        video = bajar_video(pid, job, trabajo, local, visita)
        if not sin_12fps:
            estado(pid, "preparando video", 0.02)
            video = a_12fps(video)
        variante = f"id{pid}"
        analizar(pid, video, datos, variante)
        tramo = datos.get("tramo") or {}
        nombre = nombre_corto(video, tramo.get("inicio_s") or 0, tramo.get("fin_s")) + "__" + variante
        estado(pid, "subiendo resultados", 0.98)
        subir_resultado(pid, nombre, local, visita)
        log(f"partido {pid} listo")
    except Exception as e:
        log(f"partido {pid} fallo:", e)
        traceback.print_exc()
        estado(pid, "error", 0, str(e)[:500], est="error")
    finally:
        shutil.rmtree(trabajo, ignore_errors=True)  # videos temporales: no queda nada


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--una-vez", action="store_true", help="revisa la cola una vez y termina")
    p.add_argument("--sin-12fps", action="store_true", help="analizar a los cuadros/s originales (mas lento)")
    a = p.parse_args()
    if not os.environ.get("FUTBOL_TOKEN_WORKER"):
        sys.exit("Falta FUTBOL_TOKEN_WORKER (setx FUTBOL_TOKEN_WORKER \"...\" y abrir una consola nueva)")
    log("worker listo, API", API)
    while True:
        if os.path.exists(LOCK):
            log("GPU ocupada por otro trabajo (gpu.lock): espero")
        else:
            try:
                r = llamar("GET", "/bot/siguiente")
                if r.status_code == 200:
                    job = r.json()
                    log(f"partido {job['id']}: {job.get('youtube_url') or job.get('video_url')}")
                    un_partido(job, a.sin_12fps)
                    continue
            except Exception as e:
                log("no pude consultar la cola:", e)
        if a.una_vez:
            break
        time.sleep(ESPERA_S)


if __name__ == "__main__":
    main()


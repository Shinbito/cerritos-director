"""Video de resultado: jugadores por equipo, pelota, quien la tiene, eventos y posesion acumulada (solo CPU).

Uso:
  python pipeline/eventos/video_eventos.py NOMBRE [--ancho 1280]
Escribe cache/NOMBRE/analisis.mp4 (necesita haber corrido eventos.py antes).
"""
import argparse, os, shutil, subprocess, sys, unicodedata
import cv2
import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from comun import CACHE, FFMPEG_WINGET, leer_cuadros, leer_meta

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from eventos import candidatos, cargar, dueno_por_cuadro, posesiones, preparar_jugadores

p = argparse.ArgumentParser()
p.add_argument("nombre")
p.add_argument("--ancho", type=int, default=1280)
a = p.parse_args()

meta = leer_meta(a.nombre)
fps = meta["fps"]
d = os.path.join(CACHE, a.nombre)
tracks, roles, pelota, _, en_cancha = cargar(a.nombre)
jug = preparar_jugadores(tracks, roles, en_cancha)
cand = candidatos(jug, roles, en_cancha)
duenos = dueno_por_cuadro(cand, pelota)
tramos = posesiones(duenos, pelota, fps)
duenos = duenos.set_index("frame")
ev = pd.read_parquet(os.path.join(d, "eventos.parquet"))
ev = ev[ev["tipo"] != "posesion_inicio"]
pel = pelota.set_index("frame")
numeros = tracks.dropna(subset=["jugador_id", "numero"]).groupby("jugador_id")["numero"].agg(lambda s: s.mode().iloc[0])

# Quien tiene la pelota en cada cuadro (tramos confirmados)
dueno = {}
for t in tramos:
    for f in range(t["inicio"], t["fin"] + 1):
        dueno[f] = t
jug_por_cuadro = dict(tuple(cand.groupby("frame")))

info = (fps, meta["ancho"], meta["alto"], meta["cuadro_fin"])


def color_equipos():
    """Color de camiseta de cada equipo (mediana del pecho en ~100 cuadros), para dibujar con su color real."""
    muestras = {"equipo1": [], "equipo2": []}
    fin = min(meta["cuadro_fin"], meta["cuadro_inicio"] + int(60 * fps))
    for f, cuadro in leer_cuadros(meta["video"], meta["cuadro_inicio"], fin, info):
        if f % 12 or f not in jug_por_cuadro:
            continue
        for r in jug_por_cuadro[f].itertuples():
            h = r.y2 - r.y1
            rec = cuadro[int(r.y1 + 0.2 * h):int(r.y1 + 0.45 * h), int(r.x1 + 0.3 * (r.x2 - r.x1)):int(r.x2 - 0.3 * (r.x2 - r.x1))]
            if rec.size:
                muestras[r.equipo].append(np.median(rec.reshape(-1, 3), axis=0))
    colores = {}
    for eq, m in muestras.items():
        c = np.median(m, axis=0) if m else np.array([200, 200, 200])
        hsv = cv2.cvtColor(np.uint8([[c]]), cv2.COLOR_BGR2HSV)[0, 0].astype(int)
        # Camisetas grises/blancas/a rayas: blanco. Si no, el mismo tono bien saturado
        hsv = [0, 0, 255] if hsv[1] < 70 else [hsv[0], 255, 255]
        colores[eq] = tuple(int(v) for v in cv2.cvtColor(np.uint8([[hsv]]), cv2.COLOR_HSV2BGR)[0, 0])
    if colores["equipo1"] == colores["equipo2"]:
        colores["equipo2"] = (230, 120, 30)
    return colores


def nombres_equipos():
    """Nombre de cada equipo desde el nombre del archivo ("Local vs Visita") y es_local de roles."""
    base = os.path.splitext(os.path.basename(meta["video"]))[0]
    partes = base.split(" vs ")
    nombres = {"equipo1": "Equipo 1", "equipo2": "Equipo 2"}
    if len(partes) == 2 and "es_local" in roles.columns:
        loc = roles.dropna(subset=["es_local"])
        loc = loc[loc["rol"].isin(["equipo1", "equipo2"])].groupby("rol")["es_local"].mean()
        if len(loc) == 2:
            local = loc.idxmax()
            visita = "equipo2" if local == "equipo1" else "equipo1"
            # OpenCV no dibuja tildes: "Unión" saldria "Uni??n"
            sin_tilde = lambda s: unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().strip()
            nombres = {local: sin_tilde(partes[0]), visita: sin_tilde(partes[1])}
    return nombres


COLOR = color_equipos()  # BGR
NOMBRE_EQ = nombres_equipos()
print("Colores:", COLOR, "Nombres:", NOMBRE_EQ)
TEXTO_EV = {"pase": "PASE", "recuperacion": "RECUPERACION", "salida": "PELOTA PERDIDA / SALIDA"}

escala = a.ancho / meta["ancho"]
alto_sal = int(round(meta["alto"] * escala / 2) * 2)
exe = shutil.which("ffmpeg") or FFMPEG_WINGET
destino = os.path.join(d, "analisis.mp4")
enc = subprocess.Popen([exe, "-y", "-hide_banner", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "bgr24",
                        "-s", f"{a.ancho}x{alto_sal}", "-r", str(fps), "-i", "-",
                        "-c:v", "libx264", "-preset", "medium", "-crf", "24", "-pix_fmt", "yuv420p", destino],
                       stdin=subprocess.PIPE)

cuadros_eq = {"equipo1": 0, "equipo2": 0}
ultimo_ev = None
evs = ev.set_index("frame")
for f, cuadro in leer_cuadros(meta["video"], meta["cuadro_inicio"], meta["cuadro_fin"], info):
    img = cv2.resize(cuadro, (a.ancho, alto_sal))
    t = dueno.get(f)
    if t:
        cuadros_eq[t["equipo"]] += 1

    for r in jug_por_cuadro.get(f, pd.DataFrame()).itertuples():
        x1, y1, x2, y2 = (int(v * escala) for v in (r.x1, r.y1, r.x2, r.y2))
        cv2.rectangle(img, (x1, y1), (x2, y2), COLOR[r.equipo], 2)
        if r.quien is not None and pd.notna(r.quien):
            num = numeros.get(int(r.quien[1:])) if r.quien.startswith("j") else None
            etiqueta = f"#{int(num)}" if num is not None and pd.notna(num) else r.quien
            cv2.putText(img, etiqueta, (x1, max(12, y1 - 5)), cv2.FONT_HERSHEY_SIMPLEX, 0.5, COLOR[r.equipo], 2)
    # Quien tiene la pelota: triangulo sobre su cabeza (en los cuadros sin dueno visible, en su ultima posicion)
    if t:
        if f in duenos.index and duenos.at[f, "equipo"] == t["equipo"]:
            px, py, h = duenos.at[f, "pie_x"], duenos.at[f, "pie_y"], duenos.at[f, "alto"]
        else:
            px, py, h = t["x_fin"], t["y_fin"], t["alto"]
        cv2.drawMarker(img, (int(px * escala), int((py - h) * escala) - 14), (0, 255, 255), cv2.MARKER_TRIANGLE_DOWN, 18, 3)

    if f in pel.index and pd.notna(pel.at[f, "x"]):
        c = (int(pel.at[f, "x"] * escala), int(pel.at[f, "y"] * escala))
        cv2.circle(img, c, 12, (0, 255, 255) if pel.at[f, "visible"] else (0, 160, 160), 2)

    if f in evs.index:
        e = evs.loc[[f]].iloc[0]
        ultimo_ev = (f, e)
    # Cartel del ultimo evento durante 1.5 s
    if ultimo_ev and f - ultimo_ev[0] < 1.5 * fps:
        e = ultimo_ev[1]
        texto = TEXTO_EV.get(e["tipo"], e["tipo"].upper())
        if e["tipo"] == "pase":
            texto += " COMPLETO" if e["resultado"] == "completo" else " FALLIDO"
            if e.get("parte") == "mano":
                texto += " (CON LA MANO)"
        elif e["tipo"] == "recuperacion" and pd.notna(e["resultado"]):
            texto += " (" + str(e["resultado"]).replace("_", " ").upper() + ")"
        cv2.rectangle(img, (0, alto_sal - 50), (a.ancho, alto_sal), (0, 0, 0), -1)
        cv2.putText(img, f"{texto} - {NOMBRE_EQ.get(e['equipo'], '')}", (15, alto_sal - 15),
                    cv2.FONT_HERSHEY_SIMPLEX, 1.0, COLOR.get(e["equipo"], (255, 255, 255)), 2)

    # Posesion acumulada (barra arriba a la derecha)
    tot = sum(cuadros_eq.values())
    if tot:
        p1 = cuadros_eq["equipo1"] / tot
        bx, by, bw = a.ancho - 390, 15, 360
        cv2.rectangle(img, (bx - 10, by - 5), (bx + bw + 10, by + 50), (0, 0, 0), -1)
        cv2.rectangle(img, (bx, by + 25), (bx + int(bw * p1), by + 42), COLOR["equipo1"], -1)
        cv2.rectangle(img, (bx + int(bw * p1), by + 25), (bx + bw, by + 42), COLOR["equipo2"], -1)
        cv2.putText(img, f"{NOMBRE_EQ['equipo1']} {100 * p1:.0f}%", (bx, by + 17),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.55, COLOR["equipo1"], 1)
        derecha = f"{100 * (1 - p1):.0f}% {NOMBRE_EQ['equipo2']}"
        ancho_txt = cv2.getTextSize(derecha, cv2.FONT_HERSHEY_SIMPLEX, 0.55, 1)[0][0]
        cv2.putText(img, derecha, (bx + bw - ancho_txt, by + 17), cv2.FONT_HERSHEY_SIMPLEX, 0.55, COLOR["equipo2"], 1)

    enc.stdin.write(img.tobytes())
    if (f - meta["cuadro_inicio"]) % 480 == 0:
        print(f"  cuadro {f - meta['cuadro_inicio']} de {meta['cuadro_fin'] - meta['cuadro_inicio']}", flush=True)

enc.stdin.close()
enc.wait()
print(f"Listo: {destino} ({os.path.getsize(destino) / 1e6:.1f} MB)")

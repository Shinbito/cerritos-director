"""Clips MP4 de los mejores/peores tramos y reporte HTML autocontenido (solo CPU: ffmpeg + opencv).

Lee lo que dejo gimbal_en_video.mjs en --salida (senales.json, metricas.json, ventanas.json, movimiento_humano.parquet).
Cada clip: video original (con margen gris = lo que el camarografo NO grabo), pelota del pipeline (amarillo),
detecciones de balon (rojo), recorte virtual del gimbal (verde = siguiendo, naranjo = perdida/buscando), centro del
cuadro del humano (cruz blanca) y abajo la velocidad de pan/tilt del gimbal (orden) vs la del humano.

Uso: python clips_reporte.py --cache D:/futbol-bot/cache/<partido> --salida <carpeta> [--video ruta] [--sin-clips]
"""
import argparse
import html
import json
import math
import os
import subprocess

import cv2
import numpy as np
import pandas as pd

VW, VH = 640, 360          # video dentro del clip
MX, MY = 160, 90           # margen (fuera del cuadro del humano)
CW, CH = VW + 2 * MX, VH + 2 * MY
PH = 200                   # alto del grafico inferior
C_HUM = (255, 220, 120)    # BGR celeste: humano
C_GIM = (40, 160, 255)     # BGR naranjo: gimbal (orden)


def leer_video(video, inicio, n, fps):
    cmd = ["ffmpeg", "-v", "error", "-ss", f"{inicio / fps:.6f}", "-i", video, "-frames:v", str(n),
           "-vf", f"scale={VW}:{VH}", "-pix_fmt", "bgr24", "-f", "rawvideo", "-"]
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE)
    try:
        for _ in range(n):
            b = p.stdout.read(VW * VH * 3)
            if len(b) < VW * VH * 3:
                return
            yield np.frombuffer(b, np.uint8).reshape(VH, VW, 3)
    finally:
        p.stdout.close()
        p.kill()


def escritor(ruta, fps, w, h):
    cmd = ["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{w}x{h}", "-r", str(fps), "-i", "-",
           "-c:v", "libx264", "-preset", "veryfast", "-crf", "24", "-pix_fmt", "yuv420p", "-movflags", "+faststart", ruta]
    return subprocess.Popen(cmd, stdin=subprocess.PIPE)


def a_video(pose, x, y, sen, W, H):
    """mundo (anchos/altos del recorte) -> pixel del video original"""
    pan, tilt, f = pose
    ax = x * math.radians(sen["Wg_grados"]) - pan
    ay = y * math.radians(sen["Hg_grados"]) - tilt
    if abs(ax) >= math.pi / 2 - 0.01 or abs(ay) >= math.pi / 2 - 0.01:
        return None
    return W / 2 + f * math.tan(ax), H / 2 + f * math.tan(ay)


def lienzo(px, W):
    s = VW / W
    return int(round(MX + px[0] * s)), int(round(MY + px[1] * s))


def grafico(sen, a, b, i_actual, w, h, escala_dps):
    img = np.full((h, w, 3), 24, np.uint8)
    mitades = [("PAN", "h_pan", "g_pan", 0, h * 0.6), ("TILT", "h_tilt", "g_tilt", h * 0.6, h)]
    n = b - a
    for nombre, kh, kg, y0, y1 in mitades:
        y0, y1 = int(y0) + 4, int(y1) - 4
        cy = (y0 + y1) // 2
        esc = escala_dps if nombre == "PAN" else escala_dps / 2
        cv2.line(img, (60, cy), (w - 10, cy), (80, 80, 80), 1)
        cv2.putText(img, nombre, (6, y0 + 16), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (200, 200, 200), 1)
        cv2.putText(img, f"+{esc:.0f}", (6, y0 + 34), cv2.FONT_HERSHEY_SIMPLEX, 0.35, (150, 150, 150), 1)
        cv2.putText(img, f"-{esc:.0f}", (6, y1 - 4), cv2.FONT_HERSHEY_SIMPLEX, 0.35, (150, 150, 150), 1)
        for k, col in ((kh, C_HUM), (kg, C_GIM)):
            v = sen[k][a:b]
            pts = []
            for j, q in enumerate(v):
                if q is None:
                    continue
                x = 60 + (w - 70) * j / max(1, n - 1)
                yy = cy - (y1 - y0) / 2 * max(-1, min(1, q / esc))
                pts.append((int(x), int(yy)))
            if len(pts) > 1:
                cv2.polylines(img, [np.array(pts, np.int32)], False, col, 2, cv2.LINE_AA)
    x = int(60 + (w - 70) * (i_actual - a) / max(1, n - 1))
    cv2.line(img, (x, 0), (x, h), (255, 255, 255), 1)
    cv2.putText(img, "humano", (w - 210, 16), cv2.FONT_HERSHEY_SIMPLEX, 0.5, C_HUM, 2)
    cv2.putText(img, "gimbal (orden)", (w - 130, 16), cv2.FONT_HERSHEY_SIMPLEX, 0.45, C_GIM, 2)
    return img


def hacer_clip(ruta, video, meta, sen, mov, pel, balones, fila, etiqueta):
    W, H, fps = meta["ancho"], meta["alto"], meta["fps"]
    ini = meta["cuadro_inicio"]
    c0, c1 = fila["cuadro0"], fila["cuadro1"]
    t = np.array(sen["t"])
    a = int(np.searchsorted(t, fila["t0"]))
    b = int(np.searchsorted(t, fila["t1"])) + 1
    vals = [abs(v) for v in sen["h_pan"][a:b] + sen["g_pan"][a:b] if v is not None]
    escala = max(10.0, float(np.percentile(vals, 98)) if vals else 30.0)
    out = escritor(ruta, fps, CW, CH + PH)
    for j, fr in enumerate(leer_video(video, c0, c1 - c0 + 1, fps)):
        cuadro = c0 + j
        k = cuadro - ini
        m = mov[k]
        pose = (m[0], m[1], m[2])
        i = min(len(t) - 1, int(round((cuadro - ini) / fps / sen["dt"])))
        img = np.full((CH, CW, 3), 70, np.uint8)
        img[MY:MY + VH, MX:MX + VW] = fr
        cv2.rectangle(img, (MX - 1, MY - 1), (MX + VW, MY + VH), (200, 200, 200), 1)
        for x1, y1, x2, y2 in balones.get(cuadro, []):
            p1, p2 = lienzo((x1, y1), W), lienzo((x2, y2), W)
            cv2.rectangle(img, (p1[0] - 2, p1[1] - 2), (p2[0] + 2, p2[1] + 2), (60, 60, 255), 1)
        p = pel.get(cuadro)
        if p is not None:
            cv2.circle(img, lienzo(p, W), 9, (0, 255, 255), 2, cv2.LINE_AA)
        # recorte del gimbal: centro +- 1/zoom (anchos/altos a zoom normal)
        cx, cy, z = sen["cx"][i], sen["cy"][i], sen["zoom"][i] or 2
        fase = sen["fase"][i]
        col = (80, 220, 80) if fase in ("SIGUIENDO", "REENCONTRADA") else (0, 140, 255)
        esq = [a_video(pose, cx + sx / z, cy + sy / z, sen, W, H) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        if all(e is not None for e in esq):
            cv2.polylines(img, [np.array([lienzo(e, W) for e in esq], np.int32)], True, col, 2, cv2.LINE_AA)
        else:
            cv2.putText(img, "recorte abierto (gran angular): mas ancho que el video", (8, 46), cv2.FONT_HERSHEY_SIMPLEX, 0.5, col, 1, cv2.LINE_AA)
        if sen.get("modo") == "suave":  # zona central (dentro no se corrige): mitad del ancho x 45 % del alto del recorte
            zx, zy = sen.get("zona", [0.5, 0.45])
            esq = [a_video(pose, cx + sx * zx / z, cy + sy * zy / z, sen, W, H) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            if all(e is not None for e in esq):
                cv2.polylines(img, [np.array([lienzo(e, W) for e in esq], np.int32)], True, (200, 200, 200), 1, cv2.LINE_AA)
        c = a_video(pose, cx, cy, sen, W, H)
        if c is not None:
            cv2.drawMarker(img, lienzo(c, W), col, cv2.MARKER_CROSS, 16, 2)
        cv2.drawMarker(img, (MX + VW // 2, MY + VH // 2), (255, 255, 255), cv2.MARKER_TILTED_CROSS, 12, 1)
        txt = f"{etiqueta}  t={cuadro / fps:7.1f}s  {fase} ({sen['tipo'][i]})  zoom {z:.1f}"
        cv2.putText(img, txt, (8, 22), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (255, 255, 255), 1, cv2.LINE_AA)
        hp, gp = sen["h_pan"][i], sen["g_pan"][i]
        txt2 = f"pan humano {hp if hp is not None else float('nan'):+6.1f} gr/s  gimbal {gp if gp is not None else float('nan'):+6.1f} gr/s"
        cv2.putText(img, txt2, (8, CH - 12), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 1, cv2.LINE_AA)
        g = grafico(sen, a, b, i, CW, PH, escala)
        out.stdin.write(np.vstack([img, g]).tobytes())
    out.stdin.close()
    out.wait()


# ---------------- reporte ----------------
def svg_series(t, series, w=1100, h=220, titulo="", unidad="", rango=None):
    t = np.asarray(t, float)
    vals = np.concatenate([np.asarray([v for v in s if v is not None], float) for _, s, _ in series])
    lim = rango or max(1.0, float(np.percentile(np.abs(vals), 99)) if len(vals) else 1.0)
    x0, x1 = 50, w - 10
    def X(v):
        return x0 + (x1 - x0) * (v - t[0]) / max(1e-9, t[-1] - t[0])
    def Y(v):
        return h / 2 - (h / 2 - 14) * max(-1, min(1, v / lim))
    partes = [f'<svg viewBox="0 0 {w} {h}" width="100%" role="img" aria-label="{html.escape(titulo)}">',
              f'<line x1="{x0}" x2="{x1}" y1="{h / 2}" y2="{h / 2}" stroke="#555"/>',
              f'<text x="4" y="14" fill="#aaa" font-size="11">+{lim:.0f} {unidad}</text>',
              f'<text x="4" y="{h - 4}" fill="#aaa" font-size="11">-{lim:.0f}</text>']
    for nombre, s, color in series:
        pts = " ".join(f"{X(tt):.1f},{Y(v):.1f}" for tt, v in zip(t, s) if v is not None)
        partes.append(f'<polyline fill="none" stroke="{color}" stroke-width="1.3" points="{pts}"><title>{html.escape(nombre)}</title></polyline>')
    paso = 60 if t[-1] - t[0] > 300 else (10 if t[-1] - t[0] > 30 else 1)
    for m in np.arange(math.ceil(t[0] / paso) * paso, t[-1], paso):
        partes.append(f'<text x="{X(m):.0f}" y="{h - 2}" fill="#888" font-size="10" text-anchor="middle">{m / 60:.0f}:{m % 60:02.0f}</text>')
    partes.append("</svg>")
    return "".join(partes)


def promedio_bloques(v, n):
    out = []
    for i in range(0, len(v), n):
        b = [x for x in v[i:i + n] if x is not None]
        out.append(float(np.mean(b)) if b else None)
    return out


def pct(v):
    return "-" if v is None else f"{100 * v:.1f} %"


def num(v, d=2):
    return "-" if v is None else f"{v:.{d}f}"


def reporte(salida, meta, res, sen, filas, clips):
    g = res["global"]
    n1 = int(round(1 / sen["dt"]))
    t1 = sen["t"][::n1]
    bloques = lambda k: promedio_bloques(sen[k], n1)
    leyenda = '<p class="ley"><span style="color:#78dcff">&#9644; humano</span> &nbsp; <span style="color:#ffa028">&#9644; gimbal (orden)</span> &nbsp; <span style="color:#9be29b">&#9644; gimbal (movimiento simulado)</span></p>'
    graf_pan = svg_series(t1, [("humano", bloques("h_pan"), "#78dcff"), ("gimbal orden", bloques("g_pan"), "#ffa028")], titulo="pan", unidad="gr/s")
    graf_tilt = svg_series(t1, [("humano", bloques("h_tilt"), "#78dcff"), ("gimbal orden", bloques("g_tilt"), "#ffa028")], titulo="tilt", unidad="gr/s")
    # puntaje por ventana (barras)
    w, h = 1100, 140
    tmax = max(f["t1"] for f in filas)
    barras = [f'<svg viewBox="0 0 {w} {h}" width="100%" role="img" aria-label="error por ventana">']
    pmax = max([f["puntaje"] for f in filas if f["puntaje"] is not None] + [0.5])
    for f in filas:
        x = 50 + (w - 60) * f["t0"] / tmax
        bw = max(1, (w - 60) * (f["t1"] - f["t0"]) / tmax - 1)
        if f["puntaje"] is None or f["cobertura"] < 0.6:
            barras.append(f'<rect x="{x:.1f}" y="{h - 12}" width="{bw:.1f}" height="4" fill="#444"><title>sin pelota suficiente</title></rect>')
            continue
        bh = (h - 20) * min(1, f["puntaje"] / pmax)
        col = "#5cb85c" if f["puntaje"] < 0.15 else ("#e0a030" if f["puntaje"] < 0.35 else "#d9534f")
        barras.append(f'<rect x="{x:.1f}" y="{h - 10 - bh:.1f}" width="{bw:.1f}" height="{bh:.1f}" fill="{col}"><title>{f["t0"]:.0f}-{f["t1"]:.0f}s puntaje {f["puntaje"]:.2f}</title></rect>')
    barras.append("</svg>")
    filas_clip = []
    for c in clips:
        f = c["fila"]
        a = int(np.searchsorted(sen["t"], f["t0"]))
        b = int(np.searchsorted(sen["t"], f["t1"])) + 1
        mini = svg_series(sen["t"][a:b], [("humano", sen["h_pan"][a:b], "#78dcff"), ("gimbal orden", sen["g_pan"][a:b], "#ffa028"),
                                          ("gimbal mov", sen["g_pan_mov"][a:b], "#9be29b")], w=520, h=150, unidad="gr/s")
        video = f'<video src="clips/{html.escape(c["archivo"])}" controls preload="none" width="420"></video>' if c["existe"] else "(sin clip)"
        filas_clip.append(f"<tr><td>{c['tipo']}</td><td>{f['t0']:.0f}&ndash;{f['t1']:.0f} s<br><a href=\"clips/{html.escape(c['archivo'])}\">{html.escape(c['archivo'])}</a></td>"
                          f"<td>{pct(f['error_medio'])}</td><td>{pct(f['fuera'])}</td><td>{pct(f['sin_pelota'])}</td><td>{pct(f['error_humano'])}</td>"
                          f"<td>{num(f['corr_pan'])}</td><td>{num(f['retardo_s'])}</td><td>{num(f['rms_pan'], 1)}</td><td>{pct(f['mismo_sentido'])}</td>"
                          f"<td>{mini}</td><td>{video}</td></tr>")
    tabla = []
    for f in filas:
        tabla.append(f"<tr><td>{f['t0']:.0f}</td><td>{pct(f['cobertura'])}</td><td>{pct(f['error_medio'])}</td><td>{pct(f['fuera'])}</td><td>{pct(f['sin_pelota'])}</td>"
                     f"<td>{num(f['puntaje'])}</td><td>{pct(f['error_humano'])}</td><td>{num(f['corr_pan'])}</td><td>{num(f['retardo_s'])}</td><td>{num(f['rms_pan'], 1)}</td>"
                     f"<td>{pct(f['mismo_sentido'])}</td><td>{num(f['jerk_humano'], 0)}</td><td>{num(f['jerk_gimbal'], 0)}</td><td>{pct(f['en_tope'])}</td></tr>")
    def fila_global(nombre, c):
        return (f"<tr><td>{nombre}</td><td>{num(c['correlacion'])}</td><td>{num(c['retardo_s'])}</td><td>{num(c['correlacion_con_retardo'])}</td>"
                f"<td>{num(c['rms_dps'], 1)}</td><td>{pct(c['mismo_sentido'])}</td><td>{num(c['rapidez_humano'], 1)} / {num(c['rapidez_gimbal'], 1)}</td>"
                f"<td>{num(c['jerk_humano'], 0)} / {num(c['jerk_gimbal'], 0)}</td></tr>")
    s = g["seguimiento"]
    fases = ", ".join(f"{k} {100 * v:.1f} %" for k, v in sorted(g["fases"].items(), key=lambda kv: -kv[1]))
    doc = f"""<!DOCTYPE html><html lang="es"><meta charset="utf-8"><title>Prueba gimbal con video - {html.escape(res['partido'])}</title>
<style>body{{background:#16181b;color:#e8e6e1;font:14px/1.45 system-ui,Arial;margin:24px;max-width:1500px}}h1{{font-size:22px}}h2{{font-size:17px;margin-top:28px;border-bottom:1px solid #333}}
table{{border-collapse:collapse;font-size:12.5px}}td,th{{border:1px solid #333;padding:3px 6px;text-align:right;vertical-align:middle}}th{{background:#222}}td:first-child{{text-align:left}}
.ley{{font-size:12px;color:#bbb}}.kpi{{display:inline-block;background:#202328;border:1px solid #333;border-radius:8px;padding:8px 14px;margin:4px}}.kpi b{{display:block;font-size:20px}}
details{{margin-top:10px}}a{{color:#8cc8ff}}</style>
<h1>Prueba del gimbal automático con video pregrabado: {html.escape(res['partido'])} · modo {html.escape(str(res.get('modo', 'preciso')).upper())}</h1>
<p>{res['duracion_s']:.0f} s de video. Seguidor real de la app (<code>crearSeguidor(config.json)</code>) en lazo cerrado con un gimbal virtual en un mundo
estabilizado con el movimiento del camarógrafo. Campo de visión supuesto del video {res['fov_video']:.0f}°, recorte del gimbal {res['ventana']:.2f}× ese ancho
({res['campo_gimbal_grados']['h']:.0f}°), detector a {res['fps_detector']} det/s, motor con retraso {res['real']['latencia']} s.
Velocidad máxima del gimbal: pan {res['vel_max_gimbal_dps']['pan']:.0f} °/s, tilt {res['vel_max_gimbal_dps']['tilt']:.0f} °/s. Ver PRUEBA_VIDEO.md.</p>
<div class="kpi">correlación pan (orden vs humano)<b>{num(g['pan_orden']['correlacion'])}</b></div>
<div class="kpi">retardo gimbal-humano<b>{num(g['pan_orden']['retardo_s'])} s</b></div>
<div class="kpi">mismo sentido de pan<b>{pct(g['pan_orden']['mismo_sentido'])}</b></div>
<div class="kpi">rapidez media pan humano / gimbal<b>{num(g['pan_orden']['rapidez_humano'], 1)} / {num(g['pan_orden']['rapidez_gimbal'], 1)} °/s</b></div>
<div class="kpi">error pelota-centro gimbal / humano<b>{pct(s['error_medio'])} / {pct(g['humano']['error_medio'])}</b></div>
<div class="kpi">pelota fuera del recorte<b>{pct(s['fuera'])}</b></div>
<div class="kpi">pelota en la zona central (50 % x 45 %) gimbal / humano<b>{pct(s.get('dentro_zona'))} / {pct(g['humano'].get('dentro_zona'))}</b></div>
<div class="kpi">brusquedad (jerk pan) humano / gimbal<b>{num(g['pan_orden']['jerk_humano'], 0)} / {num(g['pan_orden']['jerk_gimbal'], 0)}</b></div>
<h2>Señales en el tiempo (promedio por segundo)</h2>{leyenda}
<h3>Pan (°/s, + = a la derecha)</h3>{graf_pan}<h3>Tilt (°/s, + = hacia abajo)</h3>{graf_tilt}
<h3>Puntaje de seguimiento por ventana de {filas[0]['t1'] - filas[0]['t0']:.0f} s (alto = peor; verde &lt; 0.15, rojo &gt; 0.35; gris = sin pelota del pipeline)</h3>{''.join(barras)}
<h2>Comparación global gimbal vs humano</h2>
<table><tr><th>señal</th><th>correlación</th><th>retardo (s)</th><th>corr. con retardo</th><th>RMS (°/s)</th><th>mismo sentido</th><th>rapidez media hum./gimbal (°/s)</th><th>jerk hum./gimbal (°/s³)</th></tr>
{fila_global('pan: orden', g['pan_orden'])}{fila_global('pan: movimiento simulado', g['pan_movimiento'])}{fila_global('pan: movimiento, sin topes', g['pan_movimiento_sin_tope'])}
{fila_global('tilt: orden', g['tilt_orden'])}{fila_global('tilt: movimiento simulado', g['tilt_movimiento'])}</table>
<p>Retardo &gt; 0: el gimbal va detrás del humano. Seguimiento: error medio {pct(s['error_medio'])} (p90 {pct(s['error_p90'])}) del ancho del recorte, fuera {pct(s['fuera'])},
sin pelota (fase ≠ SIGUIENDO) {pct(s['sin_pelota'])}, cobertura de la referencia {pct(s['cobertura'])}, recorte contra el borde del video {pct(s['en_tope'])}.
Humano: error medio {pct(g['humano']['error_medio'])} (p90 {pct(g['humano']['error_p90'])}) del ancho de su cuadro. Diferencia de hacia dónde apuntan (pan):
media {num(g['apuntado']['dif_pan_media_abs_grados'], 1)}°, p90 {num(g['apuntado']['dif_pan_p90_grados'], 1)}°. Fases: {fases}.
Zoom: humano cambia el zoom {pct(g['zoom']['humano_zoomeando'])} del tiempo, gimbal {pct(g['zoom']['gimbal_zoomeando'])}; correlación {num(g['zoom']['correlacion'])}.</p>
<h2>Tramos: mejores y peores</h2>{leyenda}
<table><tr><th>tipo</th><th>tramo</th><th>error</th><th>fuera</th><th>sin pelota</th><th>error humano</th><th>corr pan</th><th>retardo</th><th>RMS</th><th>mismo sentido</th><th>pan (°/s)</th><th>clip</th></tr>
{''.join(filas_clip)}</table>
<details><summary>Todas las ventanas ({len(filas)})</summary>
<table><tr><th>t0 (s)</th><th>cobertura</th><th>error</th><th>fuera</th><th>sin pelota</th><th>puntaje</th><th>error humano</th><th>corr pan</th><th>retardo</th><th>RMS</th><th>mismo sentido</th><th>jerk hum.</th><th>jerk gimbal</th><th>en tope</th></tr>
{''.join(tabla)}</table></details>
<p class="ley">Generado por apps/gimbal-director/live/prueba_video. Referencia de pelota = trayectoria refinada del pipeline (no anotación humana).</p></html>"""
    open(os.path.join(salida, "reporte.html"), "w", encoding="utf8").write(doc)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", required=True)
    ap.add_argument("--salida", required=True)
    ap.add_argument("--video")
    ap.add_argument("--sin-clips", action="store_true")
    ap.add_argument("--movimiento", help="carpeta con movimiento_humano.parquet (por defecto --salida)")
    a = ap.parse_args()
    meta = json.load(open(os.path.join(a.cache, "meta.json"), encoding="utf8"))
    video = a.video or meta["video"]
    sen = json.load(open(os.path.join(a.salida, "senales.json"), encoding="utf8"))
    res = json.load(open(os.path.join(a.salida, "metricas.json"), encoding="utf8"))
    filas = json.load(open(os.path.join(a.salida, "ventanas.json"), encoding="utf8"))
    clips = [{"tipo": "mejor", "n": j + 1, "fila": f} for j, f in enumerate(res["mejores"])] +         [{"tipo": "peor", "n": j + 1, "fila": f} for j, f in enumerate(res["peores"])]
    os.makedirs(os.path.join(a.salida, "clips"), exist_ok=True)
    if not a.sin_clips:
        for viejo in os.listdir(os.path.join(a.salida, "clips")):
            if viejo.endswith(".mp4"):
                os.remove(os.path.join(a.salida, "clips", viejo))
        mov = pd.read_parquet(os.path.join(a.movimiento or a.salida, "movimiento_humano.parquet"), columns=["pan_rad", "tilt_rad", "f_px"]).values
        p = pd.read_parquet(os.path.join(a.cache, "pelota.parquet"))
        p = p[(p.visible | p.interpolada) & p.x.notna()]
        pel = dict(zip(p.frame.astype(int), zip(p.x, p.y)))
        d = pd.read_parquet(os.path.join(a.cache, "detecciones.parquet"), columns=["frame", "x1", "y1", "x2", "y2", "conf", "clase"])
        d = d[(d.clase.str.lower().str.startswith("bal")) & (d.conf >= 0.3)]
        balones = {}
        for r in d.itertuples():
            balones.setdefault(int(r.frame), []).append((r.x1, r.y1, r.x2, r.y2))
    for c in clips:
        f = c["fila"]
        c["archivo"] = f"{c['tipo']}_{c['n']:02d}_{int(f['t0']):04d}s.mp4"
        ruta = os.path.join(a.salida, "clips", c["archivo"])
        if not a.sin_clips:
            hacer_clip(ruta, video, meta, sen, mov, pel, balones, f, f"{c['tipo'].upper()} {c['n']}")
            print("clip", ruta, flush=True)
        c["existe"] = os.path.exists(ruta)
    reporte(a.salida, meta, res, sen, filas, clips)
    print("reporte", os.path.join(a.salida, "reporte.html"))


if __name__ == "__main__":
    main()

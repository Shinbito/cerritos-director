"""Genera las 5 transiciones del highlight (06-11-2026): sobrias y suaves, sin alaraca.

Todas: 1,0 s a 30 c/s, 1920x1080, fondo oscuro de la marca (#0d1117) que entra y sale desde negro con curva suave
(smoothstep), el escudo de Cerritos al centro y UN solo gesto distinto por transición, en ámbar Cerritos (#F7B618) y con
poca opacidad:
  1 fundido     el escudo aparece con un leve acercamiento (0,96 -> 1) y se va
  2 linea       una línea fina se abre desde el centro bajo el escudo y se cierra
  3 subida      el escudo sube unos pocos píxeles mientras aparece (como un aliento)
  4 corchetes   dos trazos cortos se acercan desde los lados y se detienen junto al escudo
  5 halo        un halo cálido muy tenue crece detrás del escudo y se apaga
Salida: animaciones/transiciones/transicion_1.mp4 ... transicion_5.mp4 (con audio en silencio, para unir sin problemas).
Uso:  python apps/lanzador/animaciones/generar_transiciones.py [--duracion 1.0] [--vista carpeta]   (necesita ffmpeg, numpy, Pillow)
"""
import argparse, os, subprocess

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

AQUI = os.path.dirname(os.path.abspath(__file__))
LOGO = os.path.join(AQUI, "logo-liga-cerritos.png")   # el de Liga Cerritos, no el de Cerritos Pro
W, H, FPS = 1920, 1080, 30
FONDO = np.array([13, 17, 23], np.float32)           # #0d1117
AMBAR = np.array([247, 182, 24], np.float32)          # #F7B618
LADO_LOGO = 340


def suave(x):                                          # smoothstep 0..1
    x = min(1.0, max(0.0, x)); return x * x * (3 - 2 * x)


def envolvente(t, entra=0.28, sale=0.28):              # 0 -> 1 -> 0 con bordes suaves
    return min(suave(t / entra), suave((1 - t) / sale))


def cargar_logo():
    im = Image.open(LOGO).convert("RGBA")
    im.thumbnail((LADO_LOGO, LADO_LOGO), Image.LANCZOS)
    return im


def pegar(base, logo, cx, cy, escala=1.0, alfa=1.0):
    if alfa <= 0.003:
        return
    l = logo if abs(escala - 1) < 1e-3 else logo.resize((max(1, int(logo.width * escala)), max(1, int(logo.height * escala))), Image.LANCZOS)
    a = np.asarray(l, np.float32); rgb, m = a[..., :3], a[..., 3:4] / 255 * alfa
    x0, y0 = int(cx - l.width / 2), int(cy - l.height / 2)
    zona = base[y0:y0 + l.height, x0:x0 + l.width]
    zona[:] = zona * (1 - m) + rgb * m


def trazo(base, x0, x1, y, grosor, alfa):
    if alfa <= 0.003 or x1 <= x0:
        return
    x0, x1 = int(max(0, x0)), int(min(W, x1))
    zona = base[int(y - grosor / 2):int(y + grosor / 2) + 1, x0:x1]
    zona[:] = zona * (1 - alfa) + AMBAR * alfa


def halo(radio, alfa):
    yy, xx = np.ogrid[:H, :W]
    d = np.sqrt((xx - W / 2) ** 2 + (yy - H / 2) ** 2) / max(radio, 1)
    return (np.exp(-d * d) * alfa)[..., None]


def cuadro(n, t, logo):
    e = envolvente(t)
    base = np.tile(FONDO * e, (H, W, 1)).astype(np.float32)          # desde negro al fondo de la marca y de vuelta
    cx, cy = W / 2, H / 2 - 20
    if n == 1:
        pegar(base, logo, cx, cy, escala=0.96 + 0.04 * suave(t / 0.6), alfa=e)
    elif n == 2:
        pegar(base, logo, cx, cy, alfa=e)
        ancho = 520 * suave((t - 0.12) / 0.4) * suave((1 - t) / 0.35)
        trazo(base, cx - ancho / 2, cx + ancho / 2, cy + LADO_LOGO / 2 + 46, 3, 0.85 * e)
    elif n == 3:
        pegar(base, logo, cx, cy + 22 * (1 - suave(t / 0.55)) - 10 * suave((t - 0.7) / 0.3), alfa=e)
    elif n == 4:
        pegar(base, logo, cx, cy, alfa=e)
        avance = suave((t - 0.08) / 0.45)
        sep = LADO_LOGO / 2 + 40 + (W / 2 - LADO_LOGO / 2 - 40) * (1 - avance)
        for lado in (-1, 1):
            x = cx + lado * sep
            trazo(base, x - 70 if lado < 0 else x, x if lado < 0 else x + 70, cy, 3, 0.8 * e * avance)
    elif n == 5:
        r = 260 + 160 * suave(t / 0.7)
        base[:] = base * (1 - halo(r, 0.16 * e)) + AMBAR * halo(r, 0.16 * e)
        pegar(base, logo, cx, cy, alfa=e)
    return np.clip(base, 0, 255).astype(np.uint8)


def generar(n, salida, duracion, logo, vista=None):
    total = int(round(duracion * FPS))
    p = subprocess.Popen([os.environ.get("FFMPEG", "ffmpeg"), "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                          "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-t", f"{total / FPS:.3f}", "-map", "0:v", "-map", "1:a",
                          "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k",
                          "-movflags", "+faststart", salida], stdin=subprocess.PIPE)
    for i in range(total):
        f = cuadro(n, i / max(1, total - 1), logo)
        p.stdin.write(f.tobytes())
        if vista and i == total // 2:
            Image.fromarray(f).resize((640, 360), Image.LANCZOS).save(os.path.join(vista, f"transicion_{n}_medio.png"))
    p.stdin.close(); p.wait()
    if p.returncode:
        raise SystemExit(f"ffmpeg fallo en transicion_{n}")


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--duracion", type=float, default=1.0); ap.add_argument("--vista", default=None)
    a = ap.parse_args()
    dest = os.path.join(AQUI, "transiciones"); os.makedirs(dest, exist_ok=True)
    if a.vista:
        os.makedirs(a.vista, exist_ok=True)
    logo = cargar_logo()
    for n in range(1, 6):
        generar(n, os.path.join(dest, f"transicion_{n}.mp4"), a.duracion, logo, a.vista)
        print("listo", f"transicion_{n}.mp4")


if __name__ == "__main__":
    main()

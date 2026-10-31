"""Herramienta minima para anotar a mano un clip corto (ver GUIA_ANOTACION.md).

Modos:
  eventos  posesion por segundo, pases, remates y goles  -> anotaciones/<clip>_eventos.csv
  pelota   clic en la pelota cada N cuadros               -> anotaciones/<clip>_pelota.csv
  roles    clic en personas y tecla de rol                -> anotaciones/<clip>_roles.csv

Uso:
  python anotar.py whisky_vs_union_la_villa --inicio 600 --dur 60
  python anotar.py whisky_vs_union_la_villa --inicio 600 --dur 60 --modo pelota --cada 6
  python anotar.py D:\\ruta\\video.mp4 --inicio 0 --dur 41 --modo roles --cada 120

Todo se guarda solo despues de cada marca (no se pierde nada si se cierra).
"""
import argparse, csv, os, sys
import cv2

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from rutas import AQUI, nombre_corto, ruta_partido

ANOTACIONES = os.path.join(AQUI, "anotaciones")
ANCHO_VISTA = 1280

COLS_EVENTOS = ["t_s", "frame", "tipo", "equipo", "de", "a", "resultado", "x", "y", "nota"]
COLS_PELOTA = ["frame", "t_s", "visible", "x", "y"]
COLS_ROLES = ["frame", "t_s", "x", "y", "rol", "dorsal"]
ROLES = {"1": "equipo1", "2": "equipo2", "3": "arquero1", "4": "arquero2",
         "5": "arbitro", "6": "banca", "7": "espectador"}


# ------------------------------------------------------------ archivos (se prueban sin ventana)

def leer_csv(ruta):
    if not os.path.exists(ruta):
        return []
    with open(ruta, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def escribir_csv(ruta, filas, cols):
    os.makedirs(os.path.dirname(ruta), exist_ok=True)
    tmp = ruta + ".tmp"
    with open(tmp, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=cols)
        w.writeheader()
        for r in filas:
            w.writerow({c: r.get(c, "") for c in cols})
    os.replace(tmp, ruta)


def posesion_por_segundo(eventos, inicio, dur):
    """Convierte las marcas de cambio de posesion en una tabla segundo a segundo.
    Cada segundo toma el equipo que tenia la pelota en la mitad de ese segundo."""
    cambios = sorted((float(e["t_s"]), e["equipo"]) for e in eventos if e["tipo"] == "posesion")
    filas = []
    for k in range(int(dur)):
        t = inicio + k + 0.5
        eq = ""
        for tc, e in cambios:
            if tc <= t:
                eq = e
        filas.append({"segundo": int(inicio + k), "equipo": eq})
    return filas


# ------------------------------------------------------------ ventana

class Anotador:
    def __init__(self, ruta, inicio, dur, modo, cada, salida):
        self.cap = cv2.VideoCapture(ruta)
        self.fps = self.cap.get(cv2.CAP_PROP_FPS) or 24
        self.f0 = int(inicio * self.fps)
        self.f1 = int((inicio + dur) * self.fps)
        self.inicio, self.dur = inicio, dur
        self.modo, self.cada = modo, cada
        self.salida = salida
        self.cols = {"eventos": COLS_EVENTOS, "pelota": COLS_PELOTA, "roles": COLS_ROLES}[modo]
        self.filas = leer_csv(salida)
        self.f = self.f0
        self.cuadro = None
        self.escala = 1.0
        self.clic = None
        self.jugando = False
        self.equipo = ""  # posesion actual (modo eventos)
        self.msg = ""
        self.texto = None  # (pregunta, buffer, callback) para escribir dorsales

    # lectura de cuadros
    def ir(self, f):
        self.f = max(self.f0, min(self.f1 - 1, f))
        self.cap.set(cv2.CAP_PROP_POS_FRAMES, self.f)
        ok, im = self.cap.read()
        if ok:
            self.cuadro = im

    def siguiente(self):
        if self.f + 1 >= self.f1:
            self.jugando = False
            return
        ok, im = self.cap.read()
        if ok:
            self.f += 1
            self.cuadro = im

    def t(self):
        return round(self.f / self.fps, 2)

    def guardar(self):
        escribir_csv(self.salida, self.filas, self.cols)
        if self.modo == "eventos":
            pos = posesion_por_segundo(self.filas, self.inicio, self.dur)
            escribir_csv(self.salida.replace("_eventos.csv", "_posesion.csv"), pos, ["segundo", "equipo"])

    def agregar(self, fila):
        self.filas.append(fila)
        self.guardar()
        self.msg = "guardado: " + ", ".join(f"{k}={v}" for k, v in fila.items() if v not in ("", None))

    # mouse
    def mouse(self, ev, x, y, *_):
        if ev != cv2.EVENT_LBUTTONDOWN:
            return
        X, Y = int(x / self.escala), int(y / self.escala)
        self.clic = (X, Y)
        if self.modo == "pelota":
            self.agregar({"frame": self.f, "t_s": self.t(), "visible": 1, "x": X, "y": Y})
            self.ir(self.f + self.cada)

    # dibujo
    def dibujar(self):
        im = self.cuadro.copy()
        for r in self.filas:  # marcas del cuadro actual
            if str(r.get("frame")) == str(self.f) and r.get("x") not in ("", None):
                cv2.circle(im, (int(float(r["x"])), int(float(r["y"]))), 12, (0, 255, 255), 3)
                if self.modo == "roles":
                    cv2.putText(im, r["rol"], (int(float(r["x"])) + 14, int(float(r["y"]))), 0, 1, (0, 255, 255), 2)
        if self.clic:
            cv2.drawMarker(im, self.clic, (0, 0, 255), cv2.MARKER_CROSS, 30, 3)
        self.escala = ANCHO_VISTA / im.shape[1]
        im = cv2.resize(im, None, fx=self.escala, fy=self.escala)
        rel = (self.f - self.f0) / self.fps
        linea1 = f"{self.modo}  t={self.t():.2f}s  (clip {rel:.1f}/{self.dur:.0f}s)  cuadro {self.f}"
        if self.modo == "eventos":
            linea1 += f"  POSESION: {self.equipo or '-'}"
        linea1 += "  [PLAY]" if self.jugando else "  [pausa]"
        cv2.rectangle(im, (0, im.shape[0] - 60), (im.shape[1], im.shape[0]), (0, 0, 0), -1)
        cv2.putText(im, linea1, (10, im.shape[0] - 35), 0, 0.6, (255, 255, 255), 1)
        abajo = self.msg
        if self.texto:
            abajo = f"{self.texto[0]}: {self.texto[1]}_   (Enter acepta, vacio = no se)"
        cv2.putText(im, abajo, (10, im.shape[0] - 10), 0, 0.6, (0, 255, 255), 1)
        cv2.imshow("anotar", im)

    # escribir dorsales para pases
    def preguntar(self, preguntas, fila):
        """preguntas: lista de (texto, columna). Se llenan en orden y despues se guarda la fila."""
        if not preguntas:
            self.agregar(fila)
            return
        txt, col = preguntas[0]

        def listo(valor):
            fila[col] = valor
            self.preguntar(preguntas[1:], fila)
        self.texto = [txt, "", listo]

    def tecla_texto(self, k):
        if k in (13, 10):
            cb, val = self.texto[2], self.texto[1]
            self.texto = None
            cb(val)
        elif k == 8:
            self.texto[1] = self.texto[1][:-1]
        elif k == 27:
            self.texto = None
            self.msg = "cancelado"
        elif 32 <= k < 127:
            self.texto[1] += chr(k)

    def evento(self, tipo, resultado=""):
        x, y = self.clic if self.clic else ("", "")
        fila = {"t_s": self.t(), "frame": self.f, "tipo": tipo, "equipo": self.equipo,
                "resultado": resultado, "x": x, "y": y}
        self.clic = None
        if tipo == "pase":
            self.preguntar([("dorsal de quien PASA", "de"), ("dorsal de quien RECIBE (o rival que corta)", "a")], fila)
        elif tipo in ("remate", "gol"):
            self.preguntar([("dorsal de quien patea", "de")], fila)
        else:
            self.agregar(fila)

    def correr(self):
        cv2.namedWindow("anotar", cv2.WINDOW_AUTOSIZE)
        cv2.setMouseCallback("anotar", self.mouse)
        self.ir(self.f0)
        # si ya habia posesion anotada, retomar la ultima
        pos = [r for r in self.filas if r.get("tipo") == "posesion"]
        if pos:
            self.equipo = pos[-1]["equipo"]
        while True:
            self.dibujar()
            k = cv2.waitKeyEx(int(1000 / self.fps) if self.jugando else 30)
            if self.jugando:
                self.siguiente()
            if k == -1:
                continue
            if self.texto:
                self.tecla_texto(k & 0xFF)
                continue
            c = chr(k & 0xFF) if (k & 0xFF) < 128 else ""
            if c == "\x1b":  # Esc
                break
            elif c == " ":
                self.jugando = not self.jugando
                if not self.jugando:
                    self.ir(self.f)
            elif c == "d":
                self.ir(self.f + 1)
            elif c == "a":
                self.ir(self.f - 1)
            elif c == "e":
                self.ir(self.f + int(self.fps))
            elif c == "q":
                self.ir(self.f - int(self.fps))
            elif c == "z" and self.filas:
                self.filas.pop()
                self.guardar()
                self.msg = "deshecha la ultima marca"
            elif self.modo == "eventos":
                if c in "120":
                    self.equipo = {"1": "equipo1", "2": "equipo2", "0": "nadie"}[c]
                    self.evento("posesion")
                elif c == "p":
                    self.evento("pase", "completo")
                elif c == "f":
                    self.evento("pase", "fallido")
                elif c == "r":
                    self.evento("remate")
                elif c == "g":
                    self.evento("gol")
            elif self.modo == "pelota":
                if c == "n":  # pelota no visible en este cuadro
                    self.agregar({"frame": self.f, "t_s": self.t(), "visible": 0, "x": "", "y": ""})
                    self.ir(self.f + self.cada)
                elif c == "s":  # saltar sin anotar
                    self.ir(self.f + self.cada)
            elif self.modo == "roles":
                if c in ROLES and self.clic:
                    fila = {"frame": self.f, "t_s": self.t(), "x": self.clic[0], "y": self.clic[1], "rol": ROLES[c]}
                    self.clic = None
                    self.preguntar([("dorsal (opcional)", "dorsal")], fila)
                elif c == "s":
                    self.ir(self.f + self.cada)
        self.guardar()
        cv2.destroyAllWindows()
        print("guardado en", self.salida)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("video", help="nombre corto de partido o ruta de video")
    ap.add_argument("--inicio", type=float, default=600)
    ap.add_argument("--dur", type=float, default=60)
    ap.add_argument("--modo", choices=["eventos", "pelota", "roles"], default="eventos")
    ap.add_argument("--cada", type=int, default=6, help="cuadros que avanza tras cada marca (pelota/roles)")
    a = ap.parse_args()
    ruta = ruta_partido(a.video)
    clip = f"{nombre_corto(ruta)}_{int(a.inicio)}s-{int(a.inicio + a.dur)}s"
    salida = os.path.join(ANOTACIONES, f"{clip}_{a.modo}.csv")
    Anotador(ruta, a.inicio, a.dur, a.modo, a.cada, salida).correr()

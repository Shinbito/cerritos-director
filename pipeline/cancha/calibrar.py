"""Calcula la homografia imagen->cancha para cada cuadro de un video y la guarda en cache/<nombre>/cancha.parquet.

Como funciona (sin modelo entrenado):
  1. Cuadros de referencia: la homografia de algunos cuadros se da a mano (4+ puntos de la cancha clickeados con
     referencia.py, o puntos aproximados que despues se ajustan solos a las lineas). Se guardan en
     pipeline/cancha/referencias/<nombre>.json
  2. Seguimiento: de un cuadro al siguiente se mide el movimiento del piso (flujo optico sobre grietas y
     manchas del cemento) -> se predice la nueva homografia.
  3. Ajuste a las lineas: se detectan las lineas blancas y amarillas y se corrige la prediccion (ICP).
  4. Si se pierde (corte de edicion, paneo muy rapido, camara al cielo) se intenta re-ubicar probando
     homografias "buenas" ya vistas (biblioteca de vistas) y se queda con la que mejor calce.

Uso:
  python pipeline/cancha/calibrar.py IMG_1679.MOV
  python pipeline/cancha/calibrar.py "<ruta partido>.mp4" --inicio 600 --fin 720
  opciones: --paso 2 (calcula 1 de cada 2 cuadros), --debug (graba video con las lineas dibujadas)

Columnas de salida: frame, h0..h8 (H imagen->cancha en metros, pixeles del video original), calidad (0..1),
estado (ref | ajuste | prediccion | reubicado | perdido).
"""
import argparse, json, os, sys, time
import cv2
import numpy as np
import pandas as pd

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)
sys.path.insert(0, os.path.dirname(AQUI))
from comun import nombre_corto, carpeta, CACHE  # noqa: E402
from modelo import cargar, muestras  # noqa: E402
import ajuste  # noqa: E402

ESC = 0.5  # se trabaja a media resolucion (960x540)


def leer_referencias(nombre):
    ruta = os.path.join(AQUI, "referencias", f"{nombre}.json")
    if not os.path.exists(ruta):
        return {}
    with open(ruta, encoding="utf-8-sig") as f:
        data = json.load(f)
    pk = {p["nombre"]: (p["x"], p["y"]) for p in cargar()["puntos_clave"]}
    pk.update({str(p["id"]): (p["x"], p["y"]) for p in cargar()["puntos_clave"]})
    refs = {}
    for r in data["referencias"]:
        if "H" in r:  # mundo->imagen ya calculada
            refs[int(r["frame"])] = np.array(r["H"], float).reshape(3, 3)
            continue
        W, I = [], []
        for p in r["puntos"]:
            if len(p) == 3:  # [nombre_o_id, u, v]
                W.append(pk[str(p[0])]); I.append(p[1:])
            else:            # [x, y, u, v]
                W.append(p[:2]); I.append(p[2:])
        H, _ = cv2.findHomography(np.float32(W), np.float32(I))
        refs[int(r["frame"])] = ajuste.orientar(H, np.float32(W))
    return refs


def cajas_personas(nombre):
    """Cajas de personas por cuadro (de detecciones.parquet si existe) para no confundirlas con lineas."""
    ruta = os.path.join(CACHE, nombre, "detecciones.parquet")
    if not os.path.exists(ruta):
        return {}
    d = pd.read_parquet(ruta)
    d = d[(d["conf"] >= 0.3) & (d["clase"] != "balon")]
    return {f: g[["x1", "y1", "x2", "y2"]].to_numpy() * ESC for f, g in d.groupby("frame")}


def desplazamiento(Ha, Hb, P, w, h):
    """Diferencia media en pixeles entre dos homografias sobre los puntos del modelo visibles."""
    ua, oka = ajuste.proyectar(Ha, P)
    ub, okb = ajuste.proyectar(Hb, P)
    ok = oka & okb & (ua[:, 0] > 0) & (ua[:, 0] < w) & (ua[:, 1] > 0) & (ua[:, 1] < h)
    if ok.sum() < 10:
        return 1e9
    return float(np.median(np.linalg.norm(ua[ok] - ub[ok], axis=1)))


def calidad_de(info):
    if not info.get("ok"):
        return 0.0
    return float(np.clip(info["frac"] / 0.6, 0, 1) * np.clip(info["inliers"] / 120, 0, 1))


def cuadros_adelante(ruta, f0, f1, paso):
    """Entrega (frame, imagen media resolucion) en orden.
    No se usa cap.set(POS_FRAMES): en los mp4 editados el indice esta danado (ver CONTRATO). Se avanza con grab()."""
    cap = cv2.VideoCapture(ruta)
    for _ in range(f0):
        if not cap.grab():
            return
    for fr in range(f0, f1):
        if (fr - f0) % paso:
            if not cap.grab():
                break
            continue
        ok, img = cap.read()
        if not ok:
            break
        yield fr, cv2.resize(img, None, fx=ESC, fy=ESC, interpolation=cv2.INTER_AREA)
    cap.release()


class CuadrosEnMemoria:
    """Lee el tramo UNA vez y guarda los cuadros a media resolucion comprimidos en JPG (~60 KB c/u),
    para poder recorrerlo hacia adelante y hacia atras sin volver a leer el video."""

    def __init__(self, ruta, f0, f1, paso):
        self.datos = []
        for fr, peq in cuadros_adelante(ruta, f0, f1, paso):
            ok, buf = cv2.imencode(".jpg", peq, [cv2.IMWRITE_JPEG_QUALITY, 92])
            self.datos.append((fr, buf))

    def _dec(self, x):
        return x[0], cv2.imdecode(x[1], cv2.IMREAD_COLOR)

    def adelante(self):
        return (self._dec(x) for x in self.datos)

    def atras(self):
        return (self._dec(x) for x in reversed(self.datos))

def pasada(cuadros, refs, modelo, personas, fps, paso, biblioteca, log=""):
    """Una pasada de seguimiento. Devuelve dict frame -> (H mundo->media_res o None, calidad, estado)."""
    P, _ = muestras(modelo, paso=1.0)
    out = {}
    H = None; q = 0.0; gris_prev = piso_prev = None; perdidos = 0
    t0 = time.time(); n = 0
    for fr, peq in cuadros:
        h, w = peq.shape[:2]
        gris = cv2.cvtColor(peq, cv2.COLOR_BGR2GRAY)
        blanco, amarillo, cancha = ajuste.mascaras(peq, personas.get(fr))
        dt = cv2.distanceTransform((blanco == 0).astype(np.uint8), cv2.DIST_L2, 3)
        piso = np.full(gris.shape, 255, np.uint8)
        piso[: int(h * 0.06)] = 0  # marcador / borde de arriba
        for x1, y1, x2, y2 in personas.get(fr, []):
            piso[int(y1):int(y2), int(x1):int(x2)] = 0
        estado = "perdido"

        if fr in refs:
            Hr, info = ajuste.refinar(refs[fr], blanco, modelo, amarillo=amarillo)
            H = Hr if info["ok"] and ajuste.calce(Hr, dt, modelo)[0] >= ajuste.calce(refs[fr], dt, modelo)[0] else refs[fr]
            q = max(ajuste.calce(H, dt, modelo)[0], 0.8); estado = "ref"
        elif H is not None:
            G, nin = ajuste.movimiento(gris_prev, gris, piso_prev) if gris_prev is not None else (None, 0)
            if G is None or nin < 25:
                H = None  # corte de edicion o imagen sin textura
            else:
                Hp = G @ H; Hp /= np.linalg.norm(Hp)
                if not ajuste.sano(Hp, w, h):
                    Hp = H
                s0, nv = ajuste.calce(Hp, dt, modelo)
                Hr, info = ajuste.refinar(Hp, blanco, modelo, iters=5, tau0=20, tau1=3, amarillo=amarillo)
                s1, _ = ajuste.calce(Hr, dt, modelo)
                if not (info["ok"] and s1 >= s0) and s0 < 0.6:
                    Hr, info = ajuste.refinar(Hp, blanco, modelo, iters=10, tau0=45, tau1=3, amarillo=amarillo)
                    s1, _ = ajuste.calce(Hr, dt, modelo)
                    if s1 < s0 + 0.08:
                        info["ok"] = False
                if info["ok"] and s1 >= s0 and ajuste.sano(Hr, w, h) and desplazamiento(Hp, Hr, P, w, h) < 40:
                    H = Hr; estado = "ajuste"
                    q = 0.5 * q + 0.5 * s1 if q > 0 else s1
                else:
                    H = Hp; estado = "prediccion"
                    q *= 0.75 ** (paso / fps)  # sin correccion pierde ~25% de confianza por segundo
                if q < 0.08:
                    H = None
        if H is None:
            estado = "perdido"; q = 0.0; perdidos += 1
            if biblioteca and perdidos % 4 == 1:
                # re-ubicarse probando vistas conocidas (las ultimas buenas primero)
                mejor = (0.0, None)
                for Hb in biblioteca[::-1][:20]:
                    Hr, info = ajuste.refinar(Hb, blanco, modelo, iters=8, tau0=45, tau1=3, amarillo=amarillo)
                    s, nv = ajuste.calce(Hr, dt, modelo)
                    if info["ok"] and ajuste.sano(Hr, w, h) and nv >= 80 and s > mejor[0]:
                        mejor = (s, Hr)
                if mejor[0] >= 0.6:
                    q, H = mejor; estado = "reubicado"; perdidos = 0
        else:
            perdidos = 0
            if estado in ("ajuste", "ref") and q > 0.7 and n % 24 == 0:
                biblioteca.append(H.copy()); del biblioteca[:-60]
        out[fr] = (None if H is None else H.copy(), q, estado)
        gris_prev, piso_prev = gris, piso
        n += 1
        if n % 300 == 0:
            print(f"  {log} cuadro {fr}  {estado}  q={q:.2f}  {time.time() - t0:.0f}s", flush=True)
    return out


def procesar(ruta, inicio=0.0, fin=None, paso=1, debug=False, auto=False):
    nombre = nombre_corto(ruta, inicio, fin)
    salida = carpeta(nombre)
    modelo = cargar()
    cap = cv2.VideoCapture(ruta)
    fps = cap.get(cv2.CAP_PROP_FPS)
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    cap.release()
    f0 = int(round(inicio * fps)); f1 = min(int(round(fin * fps)) if fin else total, total)
    S = np.diag([ESC, ESC, 1.0]); Si = np.linalg.inv(S)
    refs = {f: S @ H for f, H in leer_referencias(nombre).items() if f0 <= f < f1}
    # una referencia que no cae justo en un cuadro procesado se corre al cuadro procesado mas cercano
    refs = {f0 + int(round((f - f0) / paso)) * paso: H for f, H in refs.items()}
    personas = cajas_personas(nombre)
    print(f"{nombre}: cuadros {f0}..{f1} a {fps:.1f} fps, {len(refs)} referencias, personas en {len(personas)} cuadros")
    biblioteca = list(refs.values())
    vistas = os.path.join(AQUI, "referencias", "vistas.json")
    if os.path.exists(vistas):  # vistas tipicas de otros videos, solo para re-ubicarse
        with open(vistas, encoding="utf-8-sig") as f:
            biblioteca = [S @ np.array(v["H"]).reshape(3, 3) for v in json.load(f)["vistas"]] + biblioteca
    t_leer = time.time()
    mem = CuadrosEnMemoria(ruta, f0, f1, paso)
    print(f"  {len(mem.datos)} cuadros leidos en {time.time() - t_leer:.0f}s "
          f"({sum(len(b) for _, b in mem.datos) / 1e6:.0f} MB en memoria)")
    if auto and not refs:
        peq = next(mem.adelante())[1]
        Hc, sc, _ = ajuste.busqueda_inicial(ajuste.Escena(peq, escala=0.5), modelo)
        refs[f0] = Hc
        print("  sin referencias: busqueda automatica en el primer cuadro (experimental, revisar el video debug)")
    t0 = time.time()
    ida = pasada(mem.adelante(), refs, modelo, personas, fps, paso, biblioteca, "ida")
    vuelta = pasada(mem.atras(), refs, modelo, personas, fps, paso, biblioteca, "vuelta")
    filas = []
    for fr in sorted(ida):
        a = ida[fr]; b = vuelta.get(fr, (None, 0.0, "perdido"))
        H, q, estado = a if a[1] >= b[1] else b  # quedarse con la pasada mas confiable
        fila = {"frame": fr, "calidad": round(float(q), 3), "estado": estado}
        if H is not None:
            # H va de mundo a pixeles de media resolucion; Si @ H va de mundo a pixeles originales.
            Hi = np.linalg.inv(Si @ H)  # invertida: pixeles originales -> metros
            Hi /= np.linalg.norm(Hi)
            fila.update({f"h{i}": float(v) for i, v in enumerate(Hi.ravel())})
        else:
            fila.update({f"h{i}": np.nan for i in range(9)})
        filas.append(fila)
    df = pd.DataFrame(filas)
    if paso > 1:  # el contrato pide una fila por cuadro: copiar el cuadro calculado anterior
        todos = pd.DataFrame({"frame": np.arange(f0, f0 + len(df) * paso)})
        todos = todos[todos["frame"] < f1]
        df = pd.merge_asof(todos, df, on="frame", direction="backward")
    # segundos al cuadro de referencia mas cercano: hoy es el mejor indicador de confianza (ver NOTAS)
    rf = np.array(sorted(refs)) if refs else np.array([np.inf])
    df["dist_ref_s"] = (np.abs(df["frame"].to_numpy()[:, None] - rf[None]).min(1) / fps).round(2)
    df.to_parquet(os.path.join(salida, "cancha.parquet"), index=False)
    res = df["estado"].value_counts().to_dict()
    print(f"listo {len(df)} cuadros en {time.time() - t0:.0f}s -> {salida}\\cancha.parquet  {res}  "
          f"calidad media {df['calidad'].mean():.2f}, con H: {df['h0'].notna().mean():.0%}")
    if debug:
        video_debug(mem, df, paso, fps, os.path.join(salida, "cancha_debug.mp4"), modelo)
    return df


def video_debug(mem, df, paso, fps, destino, modelo):
    """Video a media resolucion con las lineas del modelo dibujadas segun cancha.parquet."""
    S = np.diag([ESC, ESC, 1.0])
    filas = df.set_index("frame")
    esc = None
    for fr, peq in mem.adelante():
        if esc is None:
            esc = cv2.VideoWriter(destino, cv2.VideoWriter_fourcc(*"mp4v"), fps / paso, (peq.shape[1], peq.shape[0]))
        r = filas.loc[fr]
        H = None
        if not np.isnan(r["h0"]):
            H = S @ np.linalg.inv(r[[f"h{i}" for i in range(9)]].to_numpy(float).reshape(3, 3))
        esc.write(dibujar(peq, H, modelo, f"{fr} {r['estado']} q={r['calidad']:.2f}"))
    if esc is not None:
        esc.release()

def dibujar(img, H, modelo, texto=""):
    """Dibuja las lineas del modelo proyectadas (H mundo->imagen de esta imagen)."""
    vis = img.copy()
    if H is not None:
        for l in modelo["lineas"].values():
            Pp = np.array(l["pts"])
            Q = np.vstack([a + t * (b - a) for a, b in zip(Pp[:-1], Pp[1:]) for t in np.linspace(0, 1, 15)])
            uv, ok = ajuste.proyectar(H, Q)
            c = (255, 0, 255) if l["color"] == "blanco" else (0, 200, 255)
            for i in range(len(Q) - 1):
                if ok[i] and ok[i + 1] and np.all(np.abs(uv[i:i + 2]) < 5000):
                    cv2.line(vis, tuple(int(v) for v in uv[i]), tuple(int(v) for v in uv[i + 1]), c, 1, cv2.LINE_AA)
    cv2.putText(vis, texto, (10, vis.shape[0] - 12), 0, 0.6, (0, 255, 255), 2)
    return vis


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("video")
    ap.add_argument("--inicio", type=float, default=0)
    ap.add_argument("--fin", type=float, default=None)
    ap.add_argument("--paso", type=int, default=1)
    ap.add_argument("--debug", action="store_true")
    ap.add_argument("--auto", action="store_true", help="probar busqueda automatica si no hay referencia (experimental)")
    a = ap.parse_args()
    procesar(a.video, a.inicio, a.fin, a.paso, a.debug, a.auto)

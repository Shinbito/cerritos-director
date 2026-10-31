"""Paso 3: sigue la camara por todo el partido desde las semillas (y se re-ubica sola tras los cortes).

Copia adaptada de anotar_auto/propagar.py (C2). Por cuadro chico (cada --paso cuadros chicos, 3 por segundo):
  1. prediccion con flujo optico del piso (ajuste.movimiento) -> camara predicha
  2. ajuste de giro/inclinacion/roll/foco (la posicion del que graba queda fija) contra las lineas blancas
  3. chequeo: cobertura de lineas, lineas en 2 direcciones (o curva), cancha proyectada = zona de cancha,
     y que el ajuste no salte lejos de la prediccion
Si se pierde (corte de edicion, camara al publico):
  - (noche, nuevo) BANCO de camaras: las semillas y las camaras buenas ya seguidas (una por cada ~6 grados de giro).
    Se puntuan todas contra el cuadro (rapido), se afinan las 3 mejores y se acepta si calza bien. El que graba
    vuelve una y otra vez a las mismas vistas, asi que esto re-engancha mucho mas que la busqueda en grilla.
  - cada --rebusca segundos, ademas, la busqueda en grilla de C2 (buscar.buscar), mas lenta.

Uso: python propagar.py NOMBRE [--paso 2] [--rebusca 60] [--tramos "0-900,1700-2600"] [--anexar]
Escribe _trabajo/NOMBRE/pista.json: {cuadro: {q, cob, err, lineas, zona, estado}}.
"""
import argparse, os, time
import cv2
import numpy as np

import base
from base import (lineas, leer_chico, cuadros_chicos, info_trabajo, carpeta_trabajo, camara, camara_de_H,
                  ajustar_camara, evaluar, desplazamiento, leer_json, guardar_json, escalar, ajuste, puntaje_suave)
import buscar

COB_MIN = float(os.environ.get("COB_MIN", 0.33))


def bueno(e, zona):
    return (e["cob"] >= COB_MIN and e["lineas"] >= 3 and ("c" in e["dirs"] or set("xy") <= set(e["dirs"]))
            and zona >= 0.6)


def mascara_piso(img, L):
    h, w = img.shape[:2]
    m = (L["cancha"] > 0).astype(np.uint8) * 255
    m[: int(0.16 * h), : int(0.4 * w)] = 0  # marcador
    return m


class Banco:
    """Camaras buenas conocidas (semillas + seguidas), una por celda de giro/inclinacion/foco."""

    def __init__(self):
        self.q = {}

    def agregar(self, q, cob):
        k = (int(round(q[3] / 6)), int(round(q[4] / 4)), int(round(np.log(q[6]) / 0.15)))
        if k not in self.q or cob > self.q[k][1]:
            self.q[k] = (np.array(q, float), cob)

    def reubicar(self, L, marcador, n=2):
        if not self.q:
            return None
        qs = [v[0] for v in self.q.values()]
        sc = [puntaje_suave(camara(q, L["w"], L["h"]), L, 10) for q in qs]
        mejor = None
        for j in np.argsort(sc)[::-1][:n]:
            if sc[j] < 0.2:
                break
            q = ajustar_camara(qs[j], L, sigmas=(10, 5), libres=[3, 4, 5, 6], maxfev=150)
            if evaluar(camara(q, L["w"], L["h"]), L, marcador)["cob"] < COB_MIN - 0.08:
                continue  # no vale la pena afinar
            q = ajustar_camara(q, L, sigmas=(2.5,), libres=[3, 4, 5, 6], maxfev=150)
            q = ajustar_camara(q, L, sigmas=(4, 2.5), maxfev=300, radio=np.array([1.0, 0.7, 0.3]))
            H = camara(q, L["w"], L["h"])
            e = evaluar(H, L, marcador)
            zona = float(buscar.calce_zona(H[None], L)[0])
            if e["cob"] >= COB_MIN + 0.07 and bueno(e, zona) and (mejor is None or e["cob"] > mejor[1]["cob"]):
                mejor = (q, e, zona)
        return mejor


def main(nombre, paso=2, rebusca=60.0, desde=0, hasta=None, tramos=None, anexar=False, solo_nuevos=False):
    """solo_nuevos (con anexar): no rehace los cuadros que ya quedaron buenos; sirve para pasar de nuevo
    despues de agregar semillas (ej. del arco derecho) sin repetir todo el trabajo."""
    info = info_trabajo(nombre)
    fps_ch = info["fps"] / info["paso_chico"]
    frs = cuadros_chicos(nombre)[::paso]
    frs = [f for f in frs if f >= desde and (hasta is None or f < hasta)]
    if tramos:  # ej. "0-900,1800-2700" en segundos: no hace falta seguir el partido entero
        tt = [tuple(float(x) for x in t.split("-")) for t in tramos.split(",")]
        frs = [f for f in frs if any(a <= f / info["fps"] < b for a, b in tt)]
    sem = leer_json(os.path.join(carpeta_trabajo(nombre), "semillas_H.json"), {})
    semillas = {}
    banco = Banco()
    for k, v in sem.items():
        q, _ = camara_de_H(escalar(np.array(v["H"]).reshape(3, 3), 0.5), 960, 540)
        semillas[int(k)] = q
        banco.agregar(q, 1.0)
    # posicion del que graba: promedio de las semillas (o la tipica)
    centro = np.mean([q[:3] for q in semillas.values()], 0) if semillas else base.CAM_CENTRO
    pos = leer_json(os.path.join(carpeta_trabajo(nombre), "posicion.json"))
    if pos and not semillas:  # posicion estimada con posicion.py
        centro = np.array(pos["centro"])
    print(f"{nombre}: {len(frs)} cuadros, {len(semillas)} semillas, camara en {np.round(centro, 2)}", flush=True)
    ruta = os.path.join(carpeta_trabajo(nombre), "pista.json")
    pista = leer_json(ruta, {}) if anexar else {}  # anexar: sumar tramos
    for v in pista.values():
        if v.get("ok"):
            banco.agregar(v["q"], v["cob"])
    q = None; perdidos = 0; ultimo_busca = -1e9; ultimo_banco = -1e9
    gris_prev = piso_prev = None
    t0 = time.time()
    sem_frs = sorted(semillas)
    cuenta = {}
    for n, fr in enumerate(frs):
        img = leer_chico(nombre, fr)
        if img is None:
            continue
        previo = pista.get(str(fr))
        if solo_nuevos and previo and previo.get("ok") and fr not in semillas:
            # ya seguido y bueno en una corrida anterior: se reutiliza (solo se prepara el flujo optico)
            q = np.array(previo["q"]); perdidos = 0
            gris_prev = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
            piso_prev = mascara_piso(img, dict(cancha=base.zona_cancha(img)))
            continue
        L = lineas(img, info["marcador"])
        gris = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        piso = mascara_piso(img, L)
        estado = None
        # una semilla cercana (dentro de este paso) manda
        cerca = [s for s in sem_frs if abs(s - fr) < paso * info["paso_chico"]]
        if cerca:
            q = ajustar_camara(semillas[cerca[0]], L, sigmas=(4, 2.5), libres=[3, 4, 5, 6], maxfev=300)
            estado = "semilla"
        elif q is not None:
            G, nin = ajuste.movimiento(gris_prev, gris, piso_prev) if gris_prev is not None else (None, 0)
            if G is None or nin < 25:
                # (noche) el cemento de noche tiene poca textura y el flujo optico falla seguido: en vez de soltar
                # la camara (C2) se parte de la anterior con un ajuste mas amplio; si no calza, el chequeo la suelta
                qp = q.copy()
                qa = ajustar_camara(qp, L, sigmas=(16, 8, 4, 2.5), libres=[3, 4, 5, 6], maxfev=300)
                salto = 0.0
                q, estado = qa, "sin_flujo"
            else:
                Hp = G @ camara(q, L["w"], L["h"])
                qp, ep = camara_de_H(Hp, L["w"], L["h"], q0=q)
                if qp is None or ep > 6:
                    qp = q
                qp[:3] = q[:3]
                qa = ajustar_camara(qp, L, sigmas=(8, 4, 2.5), libres=[3, 4, 5, 6], maxfev=250)
                if n % 6 == 0:  # cada ~2 s se deja mover tambien la posicion (el que graba camina)
                    qa = ajustar_camara(qa, L, sigmas=(4, 2.5), maxfev=300, radio=np.array([1.0, 0.7, 0.3]))
                salto = desplazamiento(camara(qp, L["w"], L["h"]), camara(qa, L["w"], L["h"]), L["w"], L["h"])
                q = qa if salto < 25 else qp
                estado = "ajuste" if salto < 25 else "prediccion"
        if q is not None:
            H = camara(q, L["w"], L["h"])
            e = evaluar(H, L, info["marcador"])
            zona = float(buscar.calce_zona(H[None], L)[0])
            if bueno(e, zona):
                perdidos = 0
                if e["cob"] >= COB_MIN + 0.07:
                    banco.agregar(q, e["cob"])
            else:
                perdidos += 1
                estado = "dudoso"
                if perdidos > 3 * fps_ch / paso:  # ~3 s sin calzar: se suelta
                    q = None
        # perdido: primero el banco (rapido, cada ~2 s), despues la grilla (lenta, cada `rebusca` s)
        if q is None and (fr - ultimo_banco) / info["fps"] >= 2.0:
            ultimo_banco = fr
            res = banco.reubicar(L, info["marcador"])
            if res:
                q, e, zona = res
                estado = "banco"; perdidos = 0
        if q is None and (fr - ultimo_busca) / info["fps"] >= rebusca:
            ultimo_busca = fr
            res = buscar.buscar(L, centro, afinar=4)
            if res:
                qb = res[0][1]
                H = camara(qb, L["w"], L["h"])
                e = evaluar(H, L, info["marcador"])
                zona = float(buscar.calce_zona(H[None], L)[0])
                if e["cob"] >= 0.45 and zona >= 0.7 and bueno(e, zona):
                    q = qb; estado = "reubicado"; perdidos = 0
        if q is not None:
            pista[str(fr)] = dict(q=[round(float(v), 4) for v in q], cob=round(e["cob"], 3), err=round(e["err"], 2),
                                  lineas=e["lineas"], dirs=e["dirs"], zona=round(zona, 3), estado=estado,
                                  ok=bool(bueno(e, zona)))
            cuenta[estado] = cuenta.get(estado, 0) + 1
        gris_prev, piso_prev = gris, piso
        if n % 300 == 0:
            ok = sum(v["ok"] for v in pista.values())
            print(f"  {fr / info['fps']:.0f} s: {len(pista)} con camara, {ok} buenos, banco {len(banco.q)}, "
                  f"{cuenta} ({time.time() - t0:.0f} s)", flush=True)
            guardar_json(ruta, pista)
    guardar_json(ruta, pista)
    ok = sum(v["ok"] for v in pista.values())
    print(f"listo {nombre}: {len(pista)} con camara, {ok} buenos de {len(frs)}; {cuenta} ({time.time() - t0:.0f} s)",
          flush=True)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("nombre")
    ap.add_argument("--paso", type=int, default=2)
    ap.add_argument("--rebusca", type=float, default=60)
    ap.add_argument("--desde", type=int, default=0)
    ap.add_argument("--hasta", type=int, default=None)
    ap.add_argument("--tramos", default=None)
    ap.add_argument("--anexar", action="store_true")
    ap.add_argument("--solo_nuevos", action="store_true", help="con --anexar: no rehacer los cuadros ya buenos")
    a = ap.parse_args()
    main(a.nombre, a.paso, a.rebusca, a.desde, a.hasta, a.tramos, a.anexar or a.solo_nuevos, a.solo_nuevos)

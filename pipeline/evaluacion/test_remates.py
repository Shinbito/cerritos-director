"""Casos sinteticos de remates y recepciones, sin cache, video ni GPU.

Uso: python pipeline/evaluacion/test_remates.py
"""
from pathlib import Path
import sys
import unittest

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "eventos"))
import con_cancha as CC
import eventos as E

LADOS = {"equipo1": "izq", "equipo2": "der"}
FPS = 24


def tiro(inicio=100):
    return {inicio + i: np.array([x, 7.5]) for i, x in enumerate(np.linspace(23, 27, 7))}


class Remates(unittest.TestCase):
    def test_tiro_breve_y_rebote_se_cuentan_una_vez(self):
        pelota = tiro()
        pelota.update({107 + i: np.array([26.5 - i * 0.5, 7.5]) for i in range(6)})
        remates = CC.remates_trayectoria(pelota, LADOS, FPS)
        self.assertEqual(len(remates), 1)
        self.assertEqual(remates[0]["ataca"], "equipo1")
        self.assertNotEqual(remates[0]["resultado"], "gol")

    def test_dos_llegadas_separadas(self):
        self.assertEqual(len(CC.remates_trayectoria(tiro(0) | tiro(100), LADOS, FPS)), 2)

    def test_pase_que_no_llega_al_arco(self):
        pelota = {i: np.array([x, 7.5]) for i, x in enumerate(np.linspace(13, 17, 7))}
        self.assertEqual(CC.remates_trayectoria(pelota, LADOS, FPS), [])

    def test_saltos_de_proyeccion_no_son_tiros(self):
        pelota = {i: np.array([21 if i % 2 else 30, 7.5]) for i in range(12)}
        self.assertEqual(CC.remates_trayectoria(pelota, LADOS, FPS), [])

    def test_no_unir_muestras_por_un_hueco_largo(self):
        pelota = {0: np.array([23, 7.5]), 1: np.array([23.1, 7.5]),
                  13: np.array([27, 7.5]), 14: np.array([27.1, 7.5])}
        self.assertEqual(CC.remates_trayectoria(pelota, LADOS, FPS), [])

    def test_reaparicion_persistente_sin_inventar_zona_ni_gol(self):
        pelota = {0: np.array([24, 7.5])}
        pelota.update({24 + i: np.array([29, 7.5]) for i in range(6)})
        pelota.update({60 + i: np.array([29, 7.5]) for i in range(6)})
        remates = CC.remates_trayectoria(pelota, LADOS, FPS)
        self.assertEqual(len(remates), 1)
        self.assertIsNone(remates[0]["zona"])
        self.assertNotEqual(remates[0]["resultado"], "gol")

    def test_una_muestra_detras_del_arco_no_basta(self):
        pelota = {0: np.array([24, 7.5]), 24: np.array([29, 7.5]),
                  25: np.array([26, 12]), 26: np.array([25, 13])}
        self.assertEqual(CC.remates_trayectoria(pelota, LADOS, FPS), [])

    def test_no_inferir_arco_sin_dos_lados_validos(self):
        for lados in ({}, {"equipo1": "izq", "equipo2": "izq"}, LADOS | {"otro": "izq"}):
            self.assertEqual(CC.remates_trayectoria(tiro(), lados, FPS), [])

    def test_control_del_defensor_y_atajada_reciente(self):
        pel_m = tiro()
        pelota = pd.DataFrame([dict(frame=f, x=p[0], y=p[1], visible=True) for f, p in pel_m.items()])
        for inicio, arquero, esperado in ((80, False, 0), (80, True, 0), (99, True, 1)):
            n = 121 - inicio
            tramos = [dict(inicio=inicio, fin=120, equipo="equipo2", quien="defensor", n=n,
                           n_mano=0, n_arq=n if arquero else 0)]
            with self.subTest(inicio=inicio, arquero=arquero):
                ev = E.detectar_eventos(tramos, pelota, FPS, geo=dict(pel_m=pel_m, lados=LADOS))
                self.assertEqual(int((ev.tipo == "remate").sum()), esperado)


if __name__ == "__main__":
    unittest.main()

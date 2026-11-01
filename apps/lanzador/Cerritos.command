#!/bin/bash
# Mac: doble clic. Abre la ventana unica de Cerritos (gimbal + director + grabacion, Dia/Noche).
# Requisitos (una vez): Node 22+, python3 y 'npm install' en ../gimbal-director/live. El gimbal se mueve con la app TOKQI.
cd "$(dirname "$0")" && node cerritos.mjs --abrir

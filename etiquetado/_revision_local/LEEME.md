# Revision local de etiquetas (sin Roboflow)

Label Studio instalado en `D:\futbol-bot\venv_etiquetar` (aparte del venv del bot, para no mezclar librerias).
Datos de Label Studio (cuenta, proyectos, etiquetas): `%LOCALAPPDATA%\label-studio\label-studio\`.

## Abrir
`iniciar_ls.ps1` (habilita servir imagenes desde `D:\futbol-bot\etiquetado`) y entrar a http://localhost:8080.

## Proyecto "Revisar lote_02_noche" (proyecto 2)
367 imagenes de noche que nadie reviso a mano (las 70 "(revisada)" y 3 malas quedaron fuera).
Las cajas del modelo vienen precargadas. Arriba: que color es a/b en ese partido y notas (reglas
automaticas de `revisar_reglas.py`, notas de Claude en `notas_claude.json`, dudas del modelo).

## Scripts
- `revisar_reglas.py LOTE`: notas automaticas (cajas gigantes, balones de mas, demasiados jugadores...).
- `preparar_ls.py LOTE --solo_sin_revisar`: crea el proyecto e importa (usa el token de la cuenta local;
  se activaron los "legacy tokens" de la organizacion en la base de Label Studio para que la API funcione).
- Falta: exportar de Label Studio a COCO y juntar con dataset/ + lote_01 para entrenar el detector en local.

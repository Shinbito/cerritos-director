# Avance Cámara pro en el Director

11-11-2026, rama `camara-pro`, sin commits ni servicios externos. Detalle del traspaso: `D:/cerritos-camara-pro/AVANCE_CODEX.md`; contrato: `D:/cerritos-camara-pro/docs/CAMARA_PRO_PROTOCOLO.md`.

Se integraron clips prioritarios del iPhone por el canal de archivos existente, puente Python real al 2346, SHA/ACK, importación durable antes del acuse, reclasificación versionada y botón “Repetir al aire” con 0,5× y retorno mediante la cola/OBS existentes. Se corrigió el contexto pasivo sin sesión/fixture y su renovación/reconexión. El VAR recibido no se incluye en highlights.

`node --test --experimental-test-isolation=none apps/lanzador/*.test.mjs`: **262 pruebas, 255 correctas, seis fallidas por `spawnSync ffmpeg EPERM` y una omitida**. Las seis son las mismas que antes de los cambios (base: 247/240/6/1). Quince pruebas nuevas correctas; puente Python cinco correctas. `QA_CAMARA_PRO/resultado.json` y los logs locales documentan el resultado; la suite completa devuelve 1.

Falta correr FFmpeg en un entorno autorizado, medir latencia/temperatura con iPhone, validar fuentes OBS reales y retorno, y compilar la app iOS. No se probaron credenciales reales, planilla real ni emisiones. Los archivos de grafo existentes no se actualizaron.

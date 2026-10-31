# Abre Label Studio local con permiso para mostrar las imagenes de D:\futbol-bot (etiquetado\ y dataset\)
# Uso: clic derecho -> Ejecutar con PowerShell (o: powershell -File iniciar_ls.ps1). Despues: http://localhost:8080
$env:LOCAL_FILES_SERVING_ENABLED = "true"
$env:LOCAL_FILES_DOCUMENT_ROOT = "D:\futbol-bot"
$env:LABEL_STUDIO_LOCAL_FILES_SERVING_ENABLED = "true"
$env:LABEL_STUDIO_LOCAL_FILES_DOCUMENT_ROOT = "D:\futbol-bot"
& "D:\futbol-bot\venv_etiquetar\Scripts\label-studio.exe" start --port 8080

Set-Location D:\futbol-bot
"detector v3" | Set-Content gpu.lock
$env:PYTORCH_CUDA_ALLOC_CONF = "expandable_segments:True"
$env:PYTORCH_HIP_ALLOC_CONF = "expandable_segments:True"
"$(Get-Date -Format HH:mm:ss) reintento detector v3" | Add-Content -Encoding utf8 cache\cadena_v3.log
.\venv\Scripts\python.exe -u pipeline\entrenar_detector.py --datos dataset_v3 --salida resultados_v3 --desde resultados_v2\checkpoint_best_total.pth *> cache\entrenar_v3.log
"$(Get-Date -Format HH:mm:ss) detector v3 terminado (codigo $LASTEXITCODE)" | Add-Content -Encoding utf8 cache\cadena_v3.log
Remove-Item gpu.lock -ErrorAction SilentlyContinue

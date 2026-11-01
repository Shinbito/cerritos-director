# Cadena del detector v4 (01-11-2026): espera que GPT termine la estandarizacion del dataset (tandas.log "TODO LISTO"),
# aplica las correcciones, arma dataset_v4 (etiquetas estandar + clases jugador/arquero sin equipo), entrena y mide.
# Registro: cache\cadena_v4.log. Se puede correr a mano con -SinEsperar si se quiere entrenar con lo que haya.
param([switch]$SinEsperar)
$ErrorActionPreference = "Continue"
Set-Location D:\futbol-bot
$log = "cache\cadena_v4.log"
function Anotar($t) { "$(Get-Date -Format 'dd-MM HH:mm:ss') $t" | Add-Content -Encoding utf8 $log }
$tandas = "D:\futbol-bot-gpt\etiquetado\estandar\tandas.log"
if (-not $SinEsperar) {
    Anotar "esperando que GPT termine el etiquetado"
    while (-not (Select-String -Path $tandas -Pattern 'TODO LISTO' -Quiet -ErrorAction SilentlyContinue)) { Start-Sleep 300 }
}
Anotar "aplicando correcciones"
$dst = "etiquetado\_revision_local\_estandar"
foreach ($lote in 'lote_01','lote_02_noche','lote_03_dia','dataset_train','dataset_valid','dataset_test') {
    $src = "D:\futbol-bot-gpt\etiquetado\estandar\correcciones_$lote.json"
    if (Test-Path $src) { Copy-Item $src "$dst\correcciones_$lote.json" -Force }
    if (Test-Path "$dst\correcciones_$lote.json") {
        Push-Location etiquetado\_revision_local
        ..\..\venv\Scripts\python.exe estandar.py aplicar $lote 2>&1 | Add-Content -Encoding utf8 "..\..\$log"
        Pop-Location
    } else { Anotar "  $lote sin correcciones: se usa la revision anterior" }
}
Anotar "armando dataset_v4"
Push-Location etiquetado\_revision_local
..\..\venv\Scripts\python.exe armar_dataset.py --estandar --juntar_equipos --salida D:/futbol-bot/dataset_v4 2>&1 | Add-Content -Encoding utf8 "..\..\$log"
Pop-Location
$env:PYTHONPATH = "pipeline"
.\venv\Scripts\python.exe pipeline\evaluacion\subconjuntos_eval.py --datos dataset_v4 --salida dataset_eval_v4 2>&1 | Add-Content -Encoding utf8 $log
"detector v4" | Set-Content gpu.lock
$env:PYTORCH_ALLOC_CONF = "expandable_segments:True"; $env:PYTHONIOENCODING = "utf-8"; $env:PYTHONUTF8 = "1"
Anotar "entrenando detector v4 (desde v3, 6 clases)"
.\venv\Scripts\python.exe -u pipeline\entrenar_detector.py --datos dataset_v4 --salida resultados_v4 --desde resultados_v3\checkpoint_best_total.pth *> cache\entrenar_v4.log
Anotar "entrenamiento terminado (codigo $LASTEXITCODE)"
if (Test-Path resultados_v4\checkpoint_best_total.pth) {
    Anotar "midiendo v4 de dia y de noche (etiquetas estandar)"
    .\venv\Scripts\python.exe -u pipeline\evaluacion\medir_detector.py --split test --datos dataset_eval_v4/dia,dataset_eval_v4/noche,dataset_eval_v4/roboflow resultados_v4\checkpoint_best_total.pth *> cache\medir_v4.log
    Anotar "medicion terminada (codigo $LASTEXITCODE): evaluacion\detector_test_grupos.json"
}
Remove-Item gpu.lock -ErrorAction SilentlyContinue
Anotar "cadena v4 completa"

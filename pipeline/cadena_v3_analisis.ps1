# Cadena GPU (31-10-2026, despues de reiniciar): entrenar detector v3 -> medir v2 vs v3 -> analisis con v3.
# Un solo proceso de GPU a la vez. Registro: cache\cadena_v3.log
$ErrorActionPreference = "Continue"
Set-Location D:\futbol-bot
$log = "cache\cadena_v3.log"
function Anotar($t) { "$(Get-Date -Format 'dd-MM HH:mm:ss') $t" | Add-Content -Encoding utf8 $log }
"cadena v3" | Set-Content gpu.lock
$env:PYTORCH_ALLOC_CONF = "expandable_segments:True"
$v3 = "resultados_v3\checkpoint_best_total.pth"

if (-not (Test-Path $v3)) {
    Anotar "entrenando detector v3 (dataset_v3 dia+noche, desde resultados_v2)"
    .\venv\Scripts\python.exe -u pipeline\entrenar_detector.py --datos dataset_v3 --salida resultados_v3 --desde resultados_v2\checkpoint_best_total.pth *> cache\entrenar_v3.log
    Anotar "detector v3 terminado (codigo $LASTEXITCODE)"
}
if (-not (Test-Path $v3)) { Anotar "NO hay pesos v3: corto la cadena"; Remove-Item gpu.lock; exit 1 }

Anotar "midiendo v2 vs v3 en dataset_v3/test"
.\venv\Scripts\python.exe -u pipeline\evaluacion\medir_detector.py --datos dataset_v3 --split test resultados_v2\checkpoint_best_total.pth $v3 *> cache\medir_v3.log
Anotar "medicion terminada (codigo $LASTEXITCODE): evaluacion\detector_test.json"

$carpeta = (Get-ChildItem 'D:\User\Shinbo' -Recurse -Filter *.mp4 -Depth 5 -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -eq 'Cuervos vs 3 Leches.mp4' } | Select -First 1).FullName
$noche = (Get-ChildItem 'D:\User\Shinbo' -Recurse -Filter *.mp4 -Depth 5 -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -eq 'Paltas vs Pulmone.mp4' } | Select -First 1).FullName
$trabajos = @(
    @($carpeta, "v3", @()),               # Cuervos vs 3 Leches 1er tiempo, normal
    @($carpeta, "v3_rapido", @("--rapido")),
    @($noche, "v3", @()),                 # noche (partido que el detector nunca vio), 1er tiempo
    @($noche, "v3_rapido", @("--rapido"))
)
foreach ($t in $trabajos) {
    $nombre = [IO.Path]::GetFileNameWithoutExtension($t[0])
    Anotar "analizando $nombre 1er tiempo, variante $($t[1])"
    .\venv\Scripts\python.exe -u pipeline\analizar.py $t[0] --inicio 0 --fin 1315 --variante $t[1] --detector $v3 @($t[2]) *> "cache\analizar_${nombre}_$($t[1]).log"
    Anotar "terminado $nombre $($t[1]) (codigo $LASTEXITCODE)"
}
Remove-Item gpu.lock -ErrorAction SilentlyContinue
Anotar "cadena completa"

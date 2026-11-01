# Espera que termine el entrenamiento de la cancha (PID dado), mide la cancha y entrena el detector v3.
# Si la cancha queda colgada al salir (ROCm), se corta cuando mejor.pth lleva 90 min sin cambiar y el proceso no usa CPU.
param([int]$CanchaPid)
$ErrorActionPreference = "Continue"
Set-Location D:\futbol-bot
$log = "cache\cadena_v3.log"
function Anotar($t) { "$(Get-Date -Format 'HH:mm:ss') $t" | Add-Content -Encoding utf8 $log }
$pesos = "pipeline\cancha\puntos\pesos\mejor.pth"
Anotar "esperando cancha (PID $CanchaPid)"
while ($p = Get-Process -Id $CanchaPid -ErrorAction SilentlyContinue) {
    $cpu1 = $p.CPU; Start-Sleep 300
    $p = Get-Process -Id $CanchaPid -ErrorAction SilentlyContinue
    if (-not $p) { break }
    $quieto = ((Get-Date) - (Get-Item $pesos).LastWriteTime).TotalMinutes -gt 90
    if ($quieto -and ($p.CPU - $cpu1) -lt 5) { Anotar "cancha colgada al salir: la corto"; Stop-Process -Id $CanchaPid -Force; break }
}
Get-CimInstance Win32_Process -Filter "Name='python.exe'" | Where-Object { $_.CommandLine -like '*cancha\puntos\entrenar.py*' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Anotar "cancha terminada; midiendo"
.\venv\Scripts\python.exe pipeline\cancha\puntos\error_metros.py --datos etiquetado\cancha_01 --split test 2>$null | Where-Object { $_ -notmatch '\.jpg' } | Add-Content -Encoding utf8 $log
.\venv\Scripts\python.exe pipeline\cancha\puntos\error_metros.py --datos etiquetado\cancha_02_noche --split valid 2>$null | Where-Object { $_ -notmatch '\.jpg' } | Add-Content -Encoding utf8 $log
"detector v3" | Set-Content gpu.lock
Anotar "entrenando detector v3 (dataset_v3, desde resultados_v2)"
.\venv\Scripts\python.exe -u pipeline\entrenar_detector.py --datos dataset_v3 --salida resultados_v3 --desde resultados_v2\checkpoint_best_total.pth *> cache\entrenar_v3.log
Anotar "detector v3 terminado (codigo $LASTEXITCODE)"
Remove-Item gpu.lock -ErrorAction SilentlyContinue

# Lanzador de Cerritos Transmision (lo llaman "Cerritos Gimbal.exe" y "Cerritos Director.exe").
#   -Modo gimbal   : receptores de los iPhones + panel del gimbal con botones de grabacion (http://127.0.0.1:8095/)
#   -Modo director : receptores + director de camaras de OBS (http://127.0.0.1:8096/)
# Cerrar esta ventana (o Enter) apaga todo lo que se abrio aqui.
param([ValidateSet('gimbal','director')][string]$Modo = 'gimbal', [ValidateSet('v2','v3')][string]$Modelo = 'v3')  # v3 dia, v2 noche
$ErrorActionPreference = 'Stop'
$raiz = 'D:\futbol-bot'
$py = "$raiz\venv\Scripts\python.exe"
$receptor = "$raiz\apps\iphone-obs\windows-python\recibir_iphone.py"
$live = "$raiz\apps\gimbal-director\live"
$logs = "$env:TEMP\cerritos"
New-Item -ItemType Directory -Force $logs | Out-Null
$Host.UI.RawUI.WindowTitle = "Cerritos $Modo (cerrar esta ventana apaga todo)"
$procesos = @()
function Libre($puerto) { -not (Get-NetTCPConnection -LocalPort $puerto -State Listen -ErrorAction SilentlyContinue) }

Write-Host "== Cerritos $Modo (modelo ${Modelo}: $(if ($Modelo -eq 'v2') {'noche'} else {'dia'})) ==" -ForegroundColor Yellow
# 1) iPhones conectados por USB
$lista = & $py $receptor --listar 2>&1
$udids = @($lista | Select-String '^([0-9A-Fa-f-]{20,})' | ForEach-Object { $_.Matches[0].Groups[1].Value })
if (-not $udids) { Write-Host "No hay iPhones por USB. Conectalos, desbloquealos y abre Cerritos Camera." -ForegroundColor Red; Read-Host 'Enter para salir'; exit 1 }
$puertos = @()
for ($i = 0; $i -lt $udids.Count; $i++) {
    $p = 8090 + $i; $puertos += $p
    if (Libre $p) {
        $procesos += Start-Process $py -ArgumentList '-u', $receptor, '--udid', $udids[$i], '--puerto', $p -WindowStyle Hidden -PassThru `
            -RedirectStandardOutput "$logs\iphone$($i+1).log" -RedirectStandardError "$logs\iphone$($i+1).err"
        Write-Host "iPhone $($i+1) ($($udids[$i])) -> http://127.0.0.1:$p/"
    } else { Write-Host "iPhone $($i+1): ya habia un receptor en el puerto $p (se reutiliza)" }
}
Start-Sleep 3

# 2) panel del gimbal (con control del gimbal por Bluetooth) o director
if ($Modo -eq 'gimbal') {
    if (Libre 8766) {
        $procesos += Start-Process $py -ArgumentList '-u', "$raiz\apps\gimbal-director\windows\gimbal_ble.py" -WindowStyle Hidden -PassThru `
            -RedirectStandardOutput "$logs\gimbal_ble.log" -RedirectStandardError "$logs\gimbal_ble.err"
    }
    if (Libre 8095) {
        $procesos += Start-Process node -ArgumentList 'prueba_gimbal.mjs', '--modelo', $Modelo, '--fuente', "http://127.0.0.1:$($puertos[0])", '--camaras', ($puertos -join ','), '--puerto', 8095 `
            -WorkingDirectory $live -WindowStyle Hidden -PassThru -RedirectStandardOutput "$logs\gimbal.log" -RedirectStandardError "$logs\gimbal.err"
    }
    $url = 'http://127.0.0.1:8095/'
} else {
    if (-not [Environment]::GetEnvironmentVariable('OBS_PASSWORD', 'User')) { Write-Host 'Falta la contrasena de OBS: setx OBS_PASSWORD "..."' -ForegroundColor Red }
    $env:OBS_PASSWORD = [Environment]::GetEnvironmentVariable('OBS_PASSWORD', 'User')
    if (-not (Test-NetConnection 127.0.0.1 -Port 4455 -WarningAction SilentlyContinue).TcpTestSucceeded) {
        Write-Host 'OBS no responde: abre OBS y activa Herramientas > Configuracion del servidor WebSocket.' -ForegroundColor Red; Read-Host 'Enter para salir'
        $procesos | ForEach-Object { Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue }; exit 1 }
    if (Libre 8096) {
        $procesos += Start-Process node -ArgumentList 'main.mjs', '--modelo', $Modelo, '--config', 'config.dos.json' -WorkingDirectory $live -WindowStyle Hidden -PassThru `
            -RedirectStandardOutput "$logs\director.log" -RedirectStandardError "$logs\director.err"
    }
    $url = 'http://127.0.0.1:8096/'
}
Start-Sleep 5
# ventana propia (sin barra del navegador), como una aplicacion de Windows
$edge = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
$perfil = "$env:LOCALAPPDATA\CerritosPanel\$Modo"
if (Test-Path $edge) { $procesos += Start-Process $edge -ArgumentList "--app=$url", "--user-data-dir=$perfil", '--window-size=1400,950', '--no-first-run' -PassThru }
else { Start-Process $url }
Write-Host "`nListo: se abrio la ventana de Cerritos $Modo ($url)." -ForegroundColor Green
Write-Host "Registros en $logs"
Read-Host "`nEnter (o cerrar esta ventana) para APAGAR todo"
$procesos | ForEach-Object { Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue }

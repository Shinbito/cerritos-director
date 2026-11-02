# Comprueba ffmpeg real en CPU. No inicia receptores, OBS ni detectores.
param([string]$Carpeta = (Join-Path $PSScriptRoot '.prueba-media-director2'))
$ErrorActionPreference = 'Stop'
$destinoPrueba = [IO.Path]::GetFullPath($Carpeta)
New-Item -ItemType Directory -Force -Path $destinoPrueba | Out-Null
& ffmpeg -hide_banner -loglevel error -y -f lavfi -i 'testsrc2=s=320x180:r=60:d=1' -c:v libx264 -preset ultrafast -threads 2 -pix_fmt yuv420p (Join-Path $destinoPrueba 'fuente.mp4')
if ($LASTEXITCODE -ne 0) { throw 'Falló el video sintético.' }
& node (Join-Path $PSScriptRoot 'probar-media.mjs') plan $destinoPrueba
if ($LASTEXITCODE -ne 0) { throw 'Falló el plan de exportación.' }
$planPrueba = Get-Content -Raw -LiteralPath (Join-Path $destinoPrueba 'plan.json') | ConvertFrom-Json
foreach ($pasoPrueba in $planPrueba) {
 Push-Location $pasoPrueba.cwd
 try { & ffmpeg -hide_banner -loglevel error -y @($pasoPrueba.args)
  if ($LASTEXITCODE -ne 0) { throw ('Falló ffmpeg: ' + $pasoPrueba.args[-1]) }
 } finally { Pop-Location }
}
$resultadoPrueba = Get-Content -Raw -Encoding utf8 -LiteralPath (Join-Path $destinoPrueba 'salida.txt')
& ffprobe -v error -select_streams v:0 -show_entries 'stream=width,height,avg_frame_rate:format=duration' -of json $resultadoPrueba | Set-Content -Encoding utf8 -LiteralPath (Join-Path $destinoPrueba 'resultado.json')
if ($LASTEXITCODE -ne 0) { throw 'No se pudo leer el highlight.' }
& node (Join-Path $PSScriptRoot 'probar-media.mjs') verificar $destinoPrueba
if ($LASTEXITCODE -ne 0) { throw 'El highlight no cumple las medidas o duración.' }

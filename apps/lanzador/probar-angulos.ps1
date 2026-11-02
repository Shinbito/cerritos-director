param([string]$Carpeta = (Join-Path $PSScriptRoot '.prueba-director5/angulos'))
$ErrorActionPreference = 'Stop'
$destinoAngulos = [IO.Path]::GetFullPath($Carpeta)
New-Item -ItemType Directory -Force -Path $destinoAngulos | Out-Null
foreach ($fuenteAngulos in @(@('uno.mp4',25),@('dos.mp4',60))) {
 & ffmpeg -hide_banner -loglevel error -y -f lavfi -i ('testsrc2=s=320x180:r='+$fuenteAngulos[1]+':d=3') -c:v libx264 -preset ultrafast -threads 2 -pix_fmt yuv420p (Join-Path $destinoAngulos $fuenteAngulos[0])
 if ($LASTEXITCODE -ne 0) {throw 'Falló la fuente de cámara.'}
}
& node (Join-Path $PSScriptRoot 'probar-angulos.mjs') plan $destinoAngulos
if ($LASTEXITCODE -ne 0) {throw 'Falló el plan de ambas cámaras.'}
$planAngulos = Get-Content -Raw -Encoding utf8 -LiteralPath (Join-Path $destinoAngulos 'plan.json') | ConvertFrom-Json
foreach ($pasoAngulos in $planAngulos) {
 if ($pasoAngulos.concat) {[IO.File]::WriteAllText($pasoAngulos.concat,$pasoAngulos.contenido,(New-Object Text.UTF8Encoding($false)))}
 & ffmpeg -hide_banner -loglevel error -y @($pasoAngulos.args)
 if ($LASTEXITCODE -ne 0) {throw 'Falló el video de ambas cámaras.'}
}
& ffprobe -v error -select_streams v:0 -show_entries 'stream=width,height,avg_frame_rate:format=duration' -of json (Join-Path $destinoAngulos 'ambas.mp4') | Set-Content -Encoding utf8 -LiteralPath (Join-Path $destinoAngulos 'resultado.json')
if ($LASTEXITCODE -ne 0) {throw 'Falló ffprobe.'}
& node (Join-Path $PSScriptRoot 'probar-angulos.mjs') verificar $destinoAngulos
if ($LASTEXITCODE -ne 0) {throw 'La salida no cumple las medidas.'}

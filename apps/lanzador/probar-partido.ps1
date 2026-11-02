# No usa GPU. Trabaja sólo en la carpeta propia del lanzador.
$ErrorActionPreference='Stop'
$carpetaPrueba=Join-Path $PSScriptRoot '.prueba-director6'
New-Item -ItemType Directory -Force -Path $carpetaPrueba | Out-Null
foreach($nombrePrueba in @('uno','dos','distinto')) {
 $tamanoPrueba=if($nombrePrueba -eq 'distinto'){'640x360'}else{'320x180'}
 & ffmpeg -hide_banner -loglevel error -y -f lavfi -i "testsrc2=s=${tamanoPrueba}:r=30:d=1" -f lavfi -i 'sine=frequency=440:duration=1' -c:v libx264 -preset ultrafast -threads 2 -pix_fmt yuv420p -c:a aac -ar 48000 -ac 2 -shortest (Join-Path $carpetaPrueba ($nombrePrueba+'.mp4'))
 if($LASTEXITCODE -ne 0){throw 'Falló la fuente sintética.'}
}
$sondeosPrueba=@{}
foreach($nombrePrueba in @('uno','distinto')) {
 $sondeosPrueba[$nombrePrueba]=(& ffprobe -v error -show_streams -show_format -of json (Join-Path $carpetaPrueba ($nombrePrueba+'.mp4')) | ConvertFrom-Json)
}
$sondeosPrueba['salida']=$sondeosPrueba['uno']
$sondeosPrueba | ConvertTo-Json -Depth 16 | Set-Content -Encoding utf8 (Join-Path $carpetaPrueba 'sondeos.json')
& node (Join-Path $PSScriptRoot 'probar-partido.mjs') plan $carpetaPrueba
if($LASTEXITCODE -ne 0){throw 'Falló el plan de unión.'}
$pasosPrueba=Get-Content -Raw -Encoding utf8 (Join-Path $carpetaPrueba 'plan.json') | ConvertFrom-Json
foreach($pasoPrueba in $pasosPrueba){
 if($pasoPrueba.lista){[IO.File]::WriteAllText($pasoPrueba.lista,$pasoPrueba.contenido,[Text.UTF8Encoding]::new($false))}
 & ffmpeg -hide_banner -loglevel error -y @($pasoPrueba.args)
 if($LASTEXITCODE -ne 0){throw 'Falló ffmpeg al unir el partido.'}
}
foreach($nombrePrueba in @('copia','normalizado')) {
 & ffprobe -v error -show_streams -show_format -of json (Join-Path $carpetaPrueba ($nombrePrueba+'.mp4.parcial.mp4')) | Set-Content -Encoding utf8 (Join-Path $carpetaPrueba ($nombrePrueba+'.json'))
 if($LASTEXITCODE -ne 0){throw 'Falló el sondeo de la salida.'}
}
& node (Join-Path $PSScriptRoot 'probar-partido.mjs') verificar $carpetaPrueba
if($LASTEXITCODE -ne 0){throw 'Falló la validación del partido.'}

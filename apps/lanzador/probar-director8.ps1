param([switch]$SinIphone)
# Ejecuta FFmpeg desde PowerShell si Node tiene spawn bloqueado. Sólo CPU.
$ErrorActionPreference='Stop'
$raizPrueba=(Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$colaPrueba=Join-Path $raizPrueba ('.cache/puente8-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $colaPrueba | Out-Null
$entradasPrueba=@()
if(!$SinIphone){
 $escritorioPrueba=Get-ChildItem -LiteralPath D:/User/Shinbo -Directory | ForEach-Object { Get-ChildItem -LiteralPath $_.FullName -Directory -ErrorAction SilentlyContinue | Where-Object Name -eq 'escritorio nuevo' }
 $videosPrueba=Join-Path $escritorioPrueba.FullName 'cerritosleague/edicion 9/fecha 3'
 $entradasPrueba=@('IMG_1721.MOV','IMG_1722.MOV') | ForEach-Object { (Get-Item -LiteralPath (Join-Path $videosPrueba $_)).FullName }
}
[IO.File]::WriteAllText((Join-Path $colaPrueba 'entradas.json'),(ConvertTo-Json -InputObject @($entradasPrueba)),[Text.UTF8Encoding]::new($false))
$scriptPrueba=Join-Path $PSScriptRoot 'probar-director8.mjs'
$procesoPrueba=Start-Process node -ArgumentList @('"'+$scriptPrueba+'"','"'+$colaPrueba+'"') -WorkingDirectory $raizPrueba -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $colaPrueba 'node.out') -RedirectStandardError (Join-Path $colaPrueba 'node.err')
$pasoPrueba=1
try {
 while(!$procesoPrueba.HasExited){
  $solicitudPrueba=Join-Path $colaPrueba ('solicitud-'+$pasoPrueba+'.json')
  if(Test-Path -LiteralPath $solicitudPrueba){
   $trabajoPrueba=Get-Content -Raw -LiteralPath $solicitudPrueba | ConvertFrom-Json
   if($trabajoPrueba.exe -notin @('ffmpeg','ffprobe')){throw 'Ejecutable inesperado.'}
   $errPrueba=Join-Path $colaPrueba 'ffmpeg.err'
   if($trabajoPrueba.cwd){Push-Location -LiteralPath $trabajoPrueba.cwd}
   try {$ErrorActionPreference='Continue';$salidaPrueba=& $trabajoPrueba.exe @($trabajoPrueba.args) 2>$errPrueba;$codigoPrueba=$LASTEXITCODE}
   finally {$ErrorActionPreference='Stop';if($trabajoPrueba.cwd){Pop-Location}}
   $respuestaPrueba=@{codigo=$codigoPrueba;stdout=($salidaPrueba -join "`n");error=[string](Get-Content -Raw $errPrueba -ErrorAction SilentlyContinue)}
   $archivoRespuesta=Join-Path $colaPrueba ('respuesta-'+$pasoPrueba+'.json')
   [IO.File]::WriteAllText($archivoRespuesta+'.tmp',($respuestaPrueba | ConvertTo-Json -Depth 5),[Text.UTF8Encoding]::new($false))
   Move-Item -LiteralPath ($archivoRespuesta+'.tmp') -Destination $archivoRespuesta
   $pasoPrueba++
  } else {Start-Sleep -Milliseconds 50}
  $procesoPrueba.Refresh()
 }
 $procesoPrueba.WaitForExit()
 Get-Content (Join-Path $colaPrueba 'node.out')
 $finPrueba=Get-Content -Raw (Join-Path $colaPrueba 'terminado.json') | ConvertFrom-Json
 if($finPrueba.codigo -ne 0){Get-Content (Join-Path $colaPrueba 'node.err');throw 'Falló la prueba real.'}
} finally {if(!$procesoPrueba.HasExited){Stop-Process -Id $procesoPrueba.Id}}

# Prueba real de FFmpeg en CPU. No accede a camaras, OBS ni deteccion.
param([string]$Carpeta = (Join-Path $PSScriptRoot '.prueba-director4'), [int]$Puerto = 18293)
$ErrorActionPreference = 'Stop'
$destinoBuffer = [IO.Path]::GetFullPath($Carpeta)
New-Item -ItemType Directory -Force -Path $destinoBuffer | Out-Null
& ffmpeg -hide_banner -loglevel error -y -f lavfi -i 'testsrc2=s=320x180:r=60' -frames:v 1 (Join-Path $destinoBuffer 'frame.jpg')
if ($LASTEXITCODE -ne 0) { throw 'No se pudo crear el cuadro sintetico.' }
$resultadosBuffer = @()
foreach ($tasaBuffer in @(25, 60)) {
 $loteBuffer = Join-Path $destinoBuffer ('fps-' + $tasaBuffer)
 New-Item -ItemType Directory -Force -Path $loteBuffer | Out-Null
 Copy-Item -LiteralPath (Join-Path $destinoBuffer 'frame.jpg') -Destination $loteBuffer
 $fuenteBuffer = Start-Process -FilePath (Get-Command node).Source -ArgumentList @(('"' + (Join-Path $PSScriptRoot 'probar-buffer.mjs') + '"'), ('"' + $loteBuffer + '"'), $Puerto, $tasaBuffer) -WindowStyle Hidden -PassThru
 try {
  $planBuffer = Join-Path $loteBuffer 'buffer-args.json'
  for ($esperaBuffer=0; $esperaBuffer -lt 50 -and !(Test-Path -LiteralPath $planBuffer); $esperaBuffer++) { Start-Sleep -Milliseconds 100 }
  if (!(Test-Path -LiteralPath $planBuffer)) { throw 'La fuente MJPEG no arranco.' }
  $argsBuffer = Get-Content -Raw -LiteralPath $planBuffer | ConvertFrom-Json
  $argsBuffer = @($argsBuffer[0..($argsBuffer.Length-2)]) + @('-t', '5', $argsBuffer[-1])
  & ffmpeg @argsBuffer
  if ($LASTEXITCODE -ne 0) { throw 'Fallo el buffer.' }
  $clipBuffer = Join-Path $loteBuffer 'clip.mp4'
  $tramoBuffer = Join-Path $loteBuffer 'buffer/seg000.ts'
  $infoTramo = (& ffprobe -v error -show_entries format=duration -of json $tramoBuffer) | ConvertFrom-Json
  $largoTramo = [double]::Parse([string]$infoTramo.format.duration, [Globalization.CultureInfo]::InvariantCulture)
  $inicioRecorte = ([Math]::Max(0, $largoTramo-2)).ToString([Globalization.CultureInfo]::InvariantCulture)
  & ffmpeg -hide_banner -loglevel error -y -i $tramoBuffer -ss $inicioRecorte -t 2 -an -fps_mode passthrough -c:v libx264 -preset ultrafast -threads 2 -crf 22 -pix_fmt yuv420p -video_track_timescale 60000 -movflags +faststart $clipBuffer
  if ($LASTEXITCODE -ne 0) { throw 'Fallo el recorte.' }
  $medidaBuffer = (& ffprobe -v error -count_frames -select_streams v:0 -show_entries 'stream=avg_frame_rate,nb_read_frames:format=duration' -of json $clipBuffer) | ConvertFrom-Json
  $duracionBuffer = [double]::Parse([string]$medidaBuffer.format.duration, [Globalization.CultureInfo]::InvariantCulture)
  $cuadrosBuffer = [int]$medidaBuffer.streams[0].nb_read_frames
  if ([Math]::Abs($duracionBuffer-2) -gt .12 -or [Math]::Abs($cuadrosBuffer-2*$tasaBuffer) -gt 4) { throw 'El recorte no conservo duracion/cuadros.' }
  $resultadosBuffer += @{origen_fps=$tasaBuffer;duracion_s=$duracionBuffer;cuadros=$cuadrosBuffer;fps_medido=$medidaBuffer.streams[0].avg_frame_rate}
 } finally { if (!$fuenteBuffer.HasExited) { Stop-Process -Id $fuenteBuffer.Id } }
}
$resultadosBuffer | ConvertTo-Json | Set-Content -Encoding utf8 -LiteralPath (Join-Path $destinoBuffer 'validacion-buffer.json')
Write-Output ($resultadosBuffer | ConvertTo-Json -Compress)

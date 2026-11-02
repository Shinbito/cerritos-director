# Ejecutar fuera del entorno restringido de Codex. No hace commit, push ni dispara GitHub Actions.
param([string]$Destino = 'D:/cerritos-camera-ios')
$ErrorActionPreference = 'Stop'
$origen = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$final = [IO.Path]::GetFullPath($Destino)
if ($origen -eq $final) { throw 'Origen y destino son iguales' }
if (!(Test-Path -LiteralPath (Join-Path $final '.git'))) { throw 'El destino no parece el repo de iOS' }
$archivos = @(
    'CerritosCamera/CameraService.swift',
    'CerritosCamera/CameraWire.swift',
    'CerritosCamera/CerritosCameraApp.swift',
    'CerritosCamera/LocalRecorder.swift',
    'CerritosCamera/RecordingProfile.swift',
    'CerritosCamera/USBVideoEncoder.swift',
    'CerritosCamera.xcodeproj/project.pbxproj',
    'Scripts/crear_ipa.sh',
    'Scripts/pruebas_grabacion.swift',
    'Scripts/pruebas_usb.swift'
)
foreach ($relativa in $archivos) {
    if (!(Test-Path -LiteralPath (Join-Path $origen $relativa) -PathType Leaf)) { throw "Falta $relativa" }
}
foreach ($relativa in $archivos) {
    $fuente = Join-Path $origen $relativa
    $salida = Join-Path $final $relativa
    New-Item -ItemType Directory -Force -Path (Split-Path $salida -Parent) | Out-Null
    Copy-Item -LiteralPath $fuente -Destination $salida -Force
    if ((Get-FileHash -LiteralPath $fuente).Hash -ne (Get-FileHash -LiteralPath $salida).Hash) { throw "No coincide $salida" }
    Write-Output "VERIFICADO: $salida"
}

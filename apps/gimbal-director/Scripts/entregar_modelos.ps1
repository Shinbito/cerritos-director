# Copia revisable de los modelos finales al repo madre. Ejecutar fuera del entorno restringido de Codex.
param([string]$Destino = 'D:/futbol-bot/apps/gimbal-director/models')
$ErrorActionPreference = 'Stop'
$origen = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../models'))
$destinoAbsoluto = [IO.Path]::GetFullPath($Destino)
if ($origen -eq $destinoAbsoluto) { throw 'Origen y destino son iguales' }
foreach ($variante in @('small', 'nano')) {
    $version = "v4_$variante"
    $carpeta = Join-Path $destinoAbsoluto $version
    $archivos = @('clases.json')
    foreach ($res in @(384,448,512)) {
        $archivos += "rfdetr-$variante-$res.onnx"
        $archivos += "rfdetr-$variante-$res-fp16.onnx"
    }
    foreach ($archivo in $archivos) {
        $fuente = Join-Path (Join-Path $origen $version) $archivo
        if (!(Test-Path -LiteralPath $fuente -PathType Leaf)) { throw "Falta $fuente" }
    }
    New-Item -ItemType Directory -Force -Path $carpeta | Out-Null
    foreach ($archivo in $archivos) {
        $fuente = Join-Path (Join-Path $origen $version) $archivo
        $final = Join-Path $carpeta $archivo
        Copy-Item -LiteralPath $fuente -Destination $final -Force
        if ((Get-FileHash -LiteralPath $fuente).Hash -ne (Get-FileHash -LiteralPath $final).Hash) {
            throw "No coincide SHA256 de $final"
        }
        Write-Output "VERIFICADO: $final"
    }
}

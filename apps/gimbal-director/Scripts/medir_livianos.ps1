# Exporta y mide solo en CPU. Omite pesos que todavia no existen; nunca inicia entrenamiento.
param([switch]$SoloEstado, [switch]$SinExportar, [ValidateRange(1,1000)][int]$Repeticiones = 20)
$ErrorActionPreference = 'Stop'
function Ejecutar-Nativo {
    param([string]$Programa, [string[]]$Argumentos)
    # Windows PowerShell convierte avisos de stderr (ORT/torch) en NativeCommandError.
    # El resultado del programa lo decide su codigo de salida, no un aviso.
    $anterior = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        & $Programa @Argumentos
        $codigo = $LASTEXITCODE
    } finally { $ErrorActionPreference = $anterior }
    if ($codigo -ne 0) { throw "Fallo $Programa (codigo $codigo)" }
}
$directorio = Split-Path $PSScriptRoot -Parent
$raizModelos = if ($env:CERRITOS_MODELOS) { $env:CERRITOS_MODELOS } else { Join-Path $directorio 'models' }
$python = 'D:/futbol-bot/venv/Scripts/python.exe'
$versiones = @('v4_small', 'v4_nano')
foreach ($version in $versiones) {
    $pesos = "D:/futbol-bot/resultados_$version/checkpoint_best_total.pth"
    if (!(Test-Path -LiteralPath $pesos)) {
        Write-Output "PENDIENTE: $pesos"
        continue
    }
    Write-Output "DISPONIBLE: $pesos"
    if ($SoloEstado -or $SinExportar) { continue }
    Ejecutar-Nativo $python @((Join-Path $PSScriptRoot 'exportar_onnx.py'), $version, '384', '448', '512')
}
if ($SoloEstado) { return }
Push-Location (Join-Path $directorio 'live')
try {
    # Un proceso por medida: RSS no incluye sesiones anteriores.
    foreach ($version in @('v3', 'v4_small', 'v4_nano')) {
        $variante = if ($version -eq 'v3') { 'medium' } elseif ($version -eq 'v4_small') { 'small' } else { 'nano' }
        $resoluciones = if ($version -eq 'v3') { @(448) } else { @(384,448,512) }
        foreach ($resolucion in $resoluciones) {
            foreach ($fp16 in @($false,$true)) {
                $sufijo = if ($fp16) { '-fp16' } else { '' }
                $modelo = Join-Path $raizModelos "$version/rfdetr-$variante-$resolucion$sufijo.onnx"
                if (!(Test-Path -LiteralPath $modelo)) { throw "Falta $modelo; no se puede completar la comparacion" }
                foreach ($luz in @('dia','noche')) {
                    $argumentos = @('bench.mjs','--modelo',$modelo,'--proveedor','cpu','--hilos','2','--rep','20',
                        '--imagenes',"D:/futbol-bot/dataset_eval_v4/$luz/test",'--json',"bench-resultados/liviano-$version-$resolucion$sufijo-$luz.json")
                    $argumentos[$argumentos.IndexOf('--rep') + 1] = "$Repeticiones"
                    Ejecutar-Nativo 'node' $argumentos
                }
            }
        }
    }
} finally { Pop-Location }

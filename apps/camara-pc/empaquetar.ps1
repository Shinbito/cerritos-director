# Cerritos Camara (PC): compila la app de escritorio y deja el acceso directo en el Escritorio.
#   powershell -ExecutionPolicy Bypass -File apps\camara-pc\empaquetar.ps1            (todo)
#   powershell -ExecutionPolicy Bypass -File apps\camara-pc\empaquetar.ps1 -SoloAcceso  (solo el acceso directo)
# Resultado: dist\camara\Cerritos Camara.exe (portable, un solo archivo: tarda ~20 s en abrir porque se descomprime)
#            dist\camara\win-unpacked\Cerritos Camara.exe (abre al tiro; el acceso directo apunta a este)
# El acceso directo "Cerritos Camara.lnk" reemplaza al antiguo "Cerritos Camara (PC).lnk" (que abria recibir_iphone.py en una consola).
param([switch]$SoloAcceso)
$ErrorActionPreference = 'Stop'
$aqui = Split-Path -Parent $MyInvocation.MyCommand.Path
$raiz = Resolve-Path (Join-Path $aqui '..\..')
$live = Join-Path $raiz 'apps\gimbal-director\live'
$dist = Join-Path $raiz 'dist\camara'

if (-not $SoloAcceso) {
    Write-Host "1/3 Dependencias del motor (sharp, onnxruntime-node) en $live"
    Push-Location $live; try { npm ci --no-audit --no-fund; if ($LASTEXITCODE) { throw 'npm ci (live) fallo' } } finally { Pop-Location }
    Write-Host "2/3 Electron y electron-builder en $aqui"
    Push-Location $aqui
    try {
        if (Test-Path package-lock.json) { npm ci --no-audit --no-fund } else { npm install --no-audit --no-fund }
        if ($LASTEXITCODE) { throw 'npm (camara-pc) fallo' }
        node tests.mjs; if ($LASTEXITCODE) { throw 'pruebas de control fallaron' }
        npx electron-builder --win --x64; if ($LASTEXITCODE) { throw 'electron-builder fallo' }
    } finally { Pop-Location }
}

Write-Host "3/3 Acceso directo en el Escritorio"
$exe = Join-Path $dist 'win-unpacked\Cerritos Camara.exe'
if (-not (Test-Path $exe)) { throw "No existe $exe (compila primero, sin -SoloAcceso)" }
$escritorio = [Environment]::GetFolderPath('Desktop')
$viejo = Join-Path $escritorio 'Cerritos Camara (PC).lnk'
$nuevo = Join-Path $escritorio 'Cerritos Camara.lnk'
$sh = New-Object -ComObject WScript.Shell
$l = $sh.CreateShortcut($nuevo)
$l.TargetPath = $exe
$l.WorkingDirectory = Split-Path -Parent $exe
$l.IconLocation = "$exe,0"
$l.Description = 'Cerritos Camara: imagen del iPhone por USB y seguimiento del gimbal TOKQI'
$l.Save()
if (Test-Path $viejo) { Remove-Item $viejo -Force; Write-Host "Borrado el acceso antiguo: $viejo" }
Write-Host "Listo: $nuevo -> $exe"
Write-Host "Portable: $(Join-Path $dist 'Cerritos Camara.exe')"

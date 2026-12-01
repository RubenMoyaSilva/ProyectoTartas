# Instala lo que falte (Node portable, dependencias, navegador de render) y abre el panel.
# Sin acentos a proposito: Windows PowerShell 5.1 lee este fichero como ANSI.
param([switch]$SinActualizar)
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
$Runtime = Join-Path $Root ".runtime"
New-Item -ItemType Directory -Force $Runtime | Out-Null

function Get-NodeMajor($exe) {
  try { return [int]((& $exe --version).TrimStart("v").Split(".")[0]) } catch { return 0 }
}

function Find-Node {
  $portable = Join-Path $Runtime "node\node.exe"
  if ((Test-Path $portable) -and (Get-NodeMajor $portable) -ge 22) { return $portable }
  $cmd = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($cmd -and (Get-NodeMajor $cmd.Source) -ge 22 -and (Test-Path (Join-Path (Split-Path $cmd.Source) "npm.cmd"))) { return $cmd.Source }
  return $null
}

function Install-Node {
  Write-Host "Descargando Node.js (solo la primera vez, ~35 MB)..." -ForegroundColor Cyan
  $arch = "x64"
  if ($env:PROCESSOR_ARCHITECTURE -eq "ARM64") { $arch = "arm64" }
  $base = "https://nodejs.org/dist/latest-v24.x"
  $sums = (Invoke-WebRequest -UseBasicParsing "$base/SHASUMS256.txt").Content
  $line = ($sums -split "`n") | Where-Object { $_ -match "node-v[\d\.]+-win-$arch\.zip" } | Select-Object -First 1
  if (-not $line) { throw "No se encuentra la descarga de Node para $arch" }
  $hash, $file = ($line.Trim() -split "\s+")
  $zip = Join-Path $Runtime $file
  Invoke-WebRequest -UseBasicParsing "$base/$file" -OutFile $zip
  if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $hash.ToUpper()) { Remove-Item $zip; throw "La descarga de Node esta corrupta. Vuelve a intentarlo." }
  Expand-Archive $zip -DestinationPath $Runtime -Force
  $dest = Join-Path $Runtime "node"
  if (Test-Path $dest) { Remove-Item $dest -Recurse -Force }
  Rename-Item (Join-Path $Runtime ($file -replace "\.zip$", "")) "node"
  Remove-Item $zip
}

# Descarga la ultima version de GitHub. Si no se puede (sin internet, sin acceso...), se abre la que hay.
function Update-App {
  if (-not (Test-Path (Join-Path $Root ".git")) -or -not (Get-Command git.exe -ErrorAction SilentlyContinue)) {
    Write-Host "Actualizacion automatica no disponible (hace falta instalarlo con 'git clone'; ver README)." -ForegroundColor DarkGray
    return $false
  }
  Write-Host "Buscando actualizaciones..." -ForegroundColor Cyan
  $env:GIT_TERMINAL_PROMPT = "0"
  $antes = git rev-parse HEAD
  git pull --ff-only --quiet | Out-Host
  if ($LASTEXITCODE -ne 0) {
    Write-Host "No se ha podido actualizar: se abre la version que hay." -ForegroundColor Yellow
    return $false
  }
  return ((git rev-parse HEAD) -ne $antes)
}

try {
  if (-not $SinActualizar -and (Update-App)) {
    Write-Host "Hay una version nueva: reiniciando..." -ForegroundColor Green
    # Se vuelve a lanzar para usar ya el arranque nuevo.
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $PSCommandPath -SinActualizar
    exit $LASTEXITCODE
  }

  $node = Find-Node
  if (-not $node) { Install-Node; $node = Find-Node }
  if (-not $node) { throw "No se ha podido instalar Node.js" }
  $nodeDir = Split-Path $node
  $env:PATH = "$nodeDir;$env:PATH"

  # Dependencias: solo si faltan o han cambiado.
  $stamp = Join-Path $Runtime "instalado.txt"
  $wanted = (Get-FileHash (Join-Path $Root "package-lock.json") -Algorithm SHA256).Hash
  $have = ""
  if (Test-Path $stamp) { $have = (Get-Content $stamp -Raw).Trim() }
  if ($have -ne $wanted -or -not (Test-Path (Join-Path $Root "node_modules"))) {
    Write-Host "Instalando dependencias (la primera vez tarda unos minutos)..." -ForegroundColor Cyan
    & (Join-Path $nodeDir "npm.cmd") ci --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw "Ha fallado la instalacion de dependencias (revisa la conexion a internet)" }
  }

  & $node "scripts\preparar.mjs"
  if ($LASTEXITCODE -ne 0) { throw "Ha fallado la preparacion" }
  Set-Content $stamp $wanted -Encoding ascii

  Write-Host "`nAbriendo Dulce Studio. Deja esta ventana abierta mientras lo usas." -ForegroundColor Green
  & $node "src\server.mjs"
  if ($LASTEXITCODE -ne 0) { throw "El panel se ha cerrado con un error" }
} catch {
  Write-Host "`nERROR: $($_.Exception.Message)" -ForegroundColor Red
  exit 1
}

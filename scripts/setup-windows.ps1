param([string]$Python = 'python')
$ErrorActionPreference = 'Stop'
$env:PYTHONUTF8 = '1'
Set-Location (Split-Path $PSScriptRoot -Parent)
foreach ($name in 'node','npm.cmd','ffmpeg','ffprobe') {
    $tool = Get-Command $name -ErrorAction Stop
    Write-Host "$name  $($tool.Source)"
}
if (!(Test-Path '.venv/Scripts/python.exe')) {
    & $Python -m venv .venv
    if ($LASTEXITCODE) { throw "Kreiranje virtualnog okruženja nije uspjelo." }
}
$py = '.\.venv\Scripts\python.exe'
& $py -m pip install -r apps/api/requirements.txt
if ($LASTEXITCODE) { throw 'Instalacija Python paketa nije uspjela.' }
npm.cmd ci --prefix apps/web
if ($LASTEXITCODE) { throw 'Instalacija frontend paketa nije uspjela.' }
npm.cmd run build --prefix apps/web
if ($LASTEXITCODE) { throw 'Frontend build nije uspio.' }
$env:PYTHONPATH = (Resolve-Path apps/api)
& $py -c 'from studio.db import init; init()'
if ($LASTEXITCODE) { throw 'Inicijalizacija baze nije uspjela.' }


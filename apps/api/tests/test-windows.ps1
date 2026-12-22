$ErrorActionPreference = 'Stop'
$env:PYTHONUTF8 = '1'
Set-Location (Resolve-Path "$PSScriptRoot/../../..")
$env:PYTHONPATH = (Resolve-Path apps/api)
& ./.venv/Scripts/python.exe -m pytest apps/api/tests -q -ra
exit $LASTEXITCODE


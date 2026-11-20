param([Parameter(Mandatory)][ValidateSet('faster','original','whisperx')][string]$Engine,[string]$Python='python')
$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
$packages=@{faster='faster-whisper==1.2.1';original='openai-whisper==20250625';whisperx='whisperx==3.8.6'}
& $Python -m venv ".workers/$Engine"
if ($LASTEXITCODE) { throw 'Provjerite verziju Pythona za odabrani engine.' }
$py=".workers/$Engine/Scripts/python.exe"
& $py -m pip install --upgrade pip
if ($LASTEXITCODE) { throw 'Ažuriranje instalatera nije uspjelo.' }
& $py -m pip install $packages[$Engine] huggingface_hub
if ($LASTEXITCODE) { throw 'Instalacija enginea nije uspjela.' }


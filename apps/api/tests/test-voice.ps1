# Local speech fixture for API and Electron tests.
param(
    [Parameter(Mandatory)][string]$Output,
    [ValidateSet('original','review','preview','captions')][string]$Line = 'original'
)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Speech
$synth=New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
    $voice=$synth.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.Name -like 'en-*' } | Select-Object -First 1
    if (!$voice) { throw 'Za govor testa potreban je lokalni engleski Windows glas.' }
    $synth.SelectVoice($voice.VoiceInfo.Name)
    $synth.SetOutputToWaveFile($Output)
    $lines = @{
        original = 'Keep the original video. Create a new project, add subtitles and check the sound before you export.'
        review = 'How do you check the edit before publishing?'
        preview = 'First render a short preview and listen to the sound.'
        captions = 'Then check the subtitles are readable and save the final video.'
    }
    $synth.Speak($lines[$Line])
} finally { $synth.Dispose() }

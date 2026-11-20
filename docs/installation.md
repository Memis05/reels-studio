# Instalacija na Windows 11

## Osnovni studio

Instalirajte 64-bitni Python, Node.js sa npm-om i FFmpeg sa FFprobe, H.264 i AAC podrškom. Provjerena konfiguracija koristi Python 3.10, Node.js 24 i Windows 11 build 26300. Za nova ML okruženja koristite održavanu 64-bitnu verziju Pythona kompatibilnu s izabranim ML paketom. Projekat može koristiti poseban interpreter za svaki engine.

Iz korijena repozitorija pokrenite:

```powershell
.\scripts\check-dependencies.ps1
.\scripts\setup-windows.ps1 -Python 'C:\putanja\do\python.exe'
.\scripts\start-windows.ps1
```

Setup instalira pakete u lokalni `.venv`, priprema bazu i gradi frontend. Početno preuzimanje paketa traži internet. Uobičajeni rad sa medijima, titlovima i exportima je lokalni. Za port ili lokaciju baze i medija koristite:

```powershell
.\scripts\start-windows.ps1 -Port 8766 -Storage 'D:\ReelsStudio'
```

Storage ostaje isti između sesija kada pokrećete aplikaciju s istim argumentom. Za stalnu lokaciju možete postaviti korisničku varijablu `REELS_STORAGE`. Zadana je `%LOCALAPPDATA%\ReelsStudioAI`. Za prijenos zatvorite studio pa kopirajte cijeli storage zajedno sa bazom, projektima i resursima. Promjena storagea bira drugu biblioteku.

## Lokalni Whisper modeli

Engine i težine modela instaliraju se odvojeno. Izvršite odgovarajuću naredbu za engine koji želite koristiti:

```powershell
.\scripts\install-engine.ps1 -Engine faster -Python 'C:\putanja\do\python.exe'
.\scripts\install-engine.ps1 -Engine whisperx -Python 'C:\putanja\do\python.exe'
.\scripts\install-engine.ps1 -Engine original -Python 'C:\putanja\do\python.exe'
```

Faster pokreće Medium i Large-v3 preko CTranslate2. WhisperX koristi vlastito okruženje sa PyTorchom, segmentacijom i opcionalnim poravnanjem. Original koristi lokalni paket openai-whisper. Putanje do drugih engine interpretera možete postaviti u `REELS_PYTHON_FASTER`, `REELS_PYTHON_WHISPERX` ili `REELS_PYTHON_ORIGINAL`.

Otvorite **Postavke** i kliknite **Preuzmi model** uz odgovarajući profil. Studio prikazuje procjenu prostora i traži potvrdu. Veličina preuzimanja i slobodan prostor potreban za privremene datoteke mogu se razlikovati. Studio prepoznaje i lokalne Hugging Face snapshotove za Systran/faster-whisper te originalni large-v3.pt iz Whisper cachea. Uklanjanje kroz studio dostupno je za težine kojima studio upravlja.

Za CUDA je potrebna kombinacija NVIDIA drajvera, biblioteka i enginea kompatibilna sa instaliranom verzijom. Ako odabrani GPU nije dostupan, izaberite CPU ili Automatski. Procjena memorije u poređenju mjeri vršni zbir RSS-a inference procesa i njegovih potomaka, uključujući interpreter koji Windows virtualno okruženje pokrene kao podproces. Za WER/CER unesite ili učitajte referentni tekst.

Za WhisperX poravnanje možete postaviti lokalni transformers aligner odgovarajućeg jezika u `models/alignment/bs` ili drugi ISO jezički direktorij unutar storagea. Instalirani podrazumijevani aligneri za podržane jezike mogu se koristiti iz lokalnog cachea. Bez dostupnog alignera transkript zadržava osnovna vremena. Za opcionalno razlikovanje govornika postavite lokalni pyannote pipeline i njegove resurse u `models/diarization`, sa `config.yaml`. Postavke moraju upućivati na lokalne težine. Uključite opciju govornika na WhisperX profilu. U zaključanom lokalnom inferenceu dodatni mrežni resursi neće biti preuzeti.

## Codex CLI

Instalirajte službeni Codex CLI koji podržava `exec --ignore-user-config --ephemeral --output-schema`. Pokrenite `codex login` i odaberite ChatGPT prijavu. Provjerite je s `codex login status`. U **AI prijedlozi** odaberite raspon trajanja, pročitajte obavijest, označite pristanak i pokrenite analizu. OpenAI dobija tekst, oznake segmenata i vremena. Studio koristi odgovor CLI-ja za stanje prijave i greške. Na Windowsu prednost ima codex.exe sa PATH-a. Ako servis odbije podrazumijevani model, ažurirajte CLI ili prije pokretanja studija postavite REELS_CODEX_MODEL na model dostupan vašoj prijavi. Završni test prošao je s CLI-jem 0.169.1 i njegovim podrazumijevanim modelom.

## Rad nakon prekida

Ponovo pokrenite studio sa istim storageom. Na stranici s poslovima otvorite prekinuti posao i izaberite **Pokušaj ponovo**. Za novu Codex analizu ponovo potvrdite slanje. Originalni medij i završene montaže ostaju dostupni. Za originalne formate koje browser ne može dekodirati studio priprema lokalnu kompatibilnu kopiju za reprodukciju.

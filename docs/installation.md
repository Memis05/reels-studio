# Instalacija na Windows 11

## Osnovni studio

Instalirajte 64-bitni Python, Node.js sa npm-om i FFmpeg sa FFprobe, H.264 i AAC podrškom. Provjerena konfiguracija koristi Python 3.10, Node.js 24 i Windows 11 build 26300. Za nova ML okruženja koristite održavanu 64-bitnu verziju Pythona kompatibilnu s izabranim ML paketom. Projekat može koristiti poseban interpreter za svaki engine.

Prvo provjerite da su `node`, `npm.cmd`, `ffmpeg` i `ffprobe` na PATH-u. U PowerShellu iz korijena repozitorija pokrenite

```powershell
.\scripts\setup-windows.ps1
npm.cmd run desktop --prefix apps/web
```

Za drugi Python navedite `-Python 'C:\putanja\do\python.exe'` pri pokretanju setupa. Setup instalira Python pakete u lokalni `.venv`, preuzima npm zavisnosti, gradi frontend i priprema bazu. Prva instalacija traži internet. Electron sam pokreće i zatvara lokalni servis. Za korisnike instaliranog izdanja ove razvojne komande nisu potrebne.

Za stalnu lokaciju možete postaviti korisničku varijablu `REELS_STORAGE`. Zadana je `%LOCALAPPDATA%\ReelsStudioAI`. Za prijenos zatvorite studio pa kopirajte cijeli storage zajedno sa bazom, projektima i resursima. Promjena storagea bira drugu biblioteku.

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

Instalirajte službeni Codex CLI koji podržava `exec --ignore-user-config --ephemeral --output-schema`. Pokrenite `codex login` i odaberite ChatGPT prijavu. Provjerite je s `codex login status`. U **AI prijedlozi** odaberite raspon trajanja, pročitajte obavijest, označite pristanak i pokrenite analizu. OpenAI dobija tekst, oznake segmenata i vremena. Studio koristi odgovor CLI-ja za stanje prijave i greške. Na Windowsu prednost ima codex.exe sa PATH-a. Model i nivo obrade izaberite u postavkama ili na pojedinačnom projektu.

## Windows instaler

Za lokalni build pokrenite setup iznad, a zatim instalirajte Faster Whisper istom verzijom Pythona kao za `.venv`. Ranije instaliran engine ne morate ponovo preuzimati.

```powershell
.\scripts\install-engine.ps1 -Engine faster
npm.cmd run package --prefix apps/web
Get-FileHash output/distribution/Reels-Studio-AI-0.1.19-win-x64.exe
```

Za raspakovanu aplikaciju koristite `npm.cmd run unpacked --prefix apps/web`. Pakovanje koristi lokalni Python, `.workers/faster`, FFmpeg i FFprobe. U `output/distribution` nastaju instaler i njegova SHA-256 datoteka. Težine modela i korisnički projekti ostaju izvan paketa. Prije dijeljenja instalera provjerite porijeklo i licence uključenih binarnih datoteka, raspoloživost odgovarajućeg izvornog koda i potpisivanje.

Za instalaciju pokrenite lokalno izrađeni `output/distribution/Reels-Studio-AI-0.1.19-win-x64.exe`, izaberite folder i otvorite Reels Studio AI iz Start menija. Lokalni instaler je nepotpisan. Ne zaobilazite sistemska upozorenja. Za macOS još nema provjerenog instalera.

## Rad nakon prekida

Ponovo pokrenite studio sa istim storageom. Na stranici s poslovima otvorite prekinuti posao i izaberite **Pokušaj ponovo**. Za novu Codex analizu ponovo potvrdite slanje. Originalni medij i završene montaže ostaju dostupni. Za originalne formate koje browser ne može dekodirati studio priprema lokalnu kompatibilnu kopiju za reprodukciju.

## Resursi i licence

Za dijeljenje vlastitih verzija uključite [licencu projekta](../LICENSE), navedite izmjene i poštujte ograničenja sadržaja i zabranu naplate softvera. Skripta za pakovanje kopira licencu u `resources/runtime/Reels-Studio-AI-LICENSE.txt`. Nakon promjene licence napravite novi paket prije distribucije.

- [Ugrađeni resursi](../apps/api/studio/resources) uključuju logo, gradijent, odjavu „Hvala na gledanju“ i Blinker Bold iz [Google Fonts](https://github.com/google/fonts/tree/9b40cf541f4cba214610dbd81b99738ce4749edd/ofl/blinker) uz [SIL Open Font License 1.1](../apps/api/studio/resources/fonts/OFL.txt).
- Interfejs koristi lokalni Outfit preko paketa `@fontsource/outfit`. Desktop build kopira njegovu licencu uz aplikaciju.
- Windows paket koristi lokalne FFmpeg i FFprobe izvršne datoteke. Prije distribucije provjerite [uslove za konkretnu verziju FFmpeg-a](https://ffmpeg.org/legal.html) i ostale uključene zavisnosti. Popis iz builda nalazi se u `resources/runtime/dependencies.json`.

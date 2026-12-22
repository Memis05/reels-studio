# Reels Studio AI

Lokalni video studio za Windows 11 sa interfejsom na bosanskom. Učitajte snimak, uredite ili uvezite SRT, napravite vertikalne isječke i izvezite H.264/AAC MP4. Aplikacija čuva projekte na računaru.

## Desktop izdanje 0.1.19 za lokalno testiranje

Početni izbor **Automatski** provjerava AMD AMF na probnim kadrovima. Ako provjera uspije, novi izvozi koriste **GPU · AMD AMF** i **Optimizovano** (H.264 VBR, cilj 5,586 Mb/s, AAC 256 kb/s). U suprotnom koristi se **CPU · x264**. Ako automatsko AMF kodiranje zakaže tokom izvoza, aplikacija jednom ponavlja kodiranje na CPU-u. Za profil Optimizovano tada se koristi CPU Visoki.

U **Postavke → Sistem → Video enkoder** ili u završnom koraku generisanja reelsa možete izabrati Automatski, CPU ili GPU. Ranije spremljen izbor ostaje na snazi nakon nadogradnje. Za maksimalni kvalitet pri izvozu odaberite **Visoki**. Direktno dugme **Generiši reels** koristi zadani profil. Veličina zavisi od snimka. [Poređenje na RX 5700 XT](docs/qa/AMD_AMF.md).

Za CPU je početni kvalitet pri generisanju reelsa Visoki. [Kvalitet snimka i veličina fajla](docs/qa/REELS_QUALITY.md). U Postavke → Sistem možete vidjeti provjeru GPU-a i podatke o tome šta se koristi za izvoz i transkripciju.


Na Windowsu x64 pokrenite nepotpisani `output/distribution/Reels-Studio-AI-0.1.19-win-x64.exe` iz provjerenog lokalnog builda. Izaberite folder i otvorite Reels Studio AI iz Start menija. Ne zaobilazite sistemska upozorenja. Za macOS još nema provjerenog instalera.

Ugrađeni logo, gradijent, odjava „Hvala na gledanju“ i Blinker Bold nalaze se u [resursima aplikacije](apps/api/studio/resources). Grafike i odjava mogu se ponovo generisati pomoću `.venv/Scripts/python.exe scripts/build-library.py`. Za redovan rad i pakovanje ovaj korak nije potreban.

Projekti koji već imaju kopiju ranije grafike ili odjave nastavljaju koristiti tu kopiju. Ako je stariji isječak referencirao samo `builtin:outro`, sada se koristi nova odjava. Za zadržavanje starog izgleda uvezite sačuvani MP4 u Biblioteku i odaberite ga za taj isječak.

Ctrl+O bira snimak. Kreirajte projekat, uvezite SRT ili u postavkama modela odaberite Faster Whisper i pokrenite preuzimanje tek nakon provjere potrebnog prostora i licence. Preuzimanje se povezuje s Hugging Faceom. Težine nisu uključene u instalaciju. Ako ubrzanje nije dostupno, odaberite CPU. Lokalno uređivanje, postojeći modeli i izvoz ne zahtijevaju prijavu. Bez mreže nema novih modela, mrežne analize ni provjere izdanja.

Opcionalni Codex koristi zasebno instaliran službeni CLI i vlastitu prijavu. Prije odobrenja provjerite vremenski označen tekst koji šaljete vanjskom servisu i moguće troškove prema planu. Video i zvuk ostaju lokalno. Ne upisujte ključeve u repozitorij.

Ctrl+S sprema, Ctrl+Shift+S pravi kopiju. Prije nadogradnje zatvorite aplikaciju i sačuvajte cijeli `%LOCALAPPDATA%\ReelsStudioAI` ili `~/ReelsStudioAI` ako LOCALAPPDATA nije postavljen. Kod problema s izvozom provjerite slobodan prostor, dozvole i izvorni snimak. Privremene datoteke možete očistiti u Postavke → Sistem. Poslije prekida pregledajte ponuđene izmjene prije vraćanja ili odbacivanja.

Za razvoj pratite [upute za build, arhitekturu i povratak verzije](docs/DESKTOP_RELEASE.md), zatim pokrenite `npm.cmd run desktop --prefix apps/web`. Doprinos pripremite na zasebnoj grani s regresijskim testom i ažuriranom [QA matricom](docs/qa/QA_REPORT.md). U Git ne dodajte modele, medije, baze ili tajne. Prije distribucije riješiti [licence i atribucije](docs/THIRD_PARTY_NOTICES.md).

## Pokretanje

U PowerShellu, iz korijena repozitorija:

```powershell
.\scripts\setup-windows.ps1
.\scripts\start-windows.ps1
```

Poslije instalacije aplikaciju možete otvoriti i dvoklikom na **Reels Studio AI.cmd**. Studio otvara browser na `http://127.0.0.1:8765`. Zatvorite serverski terminal ili pritisnite Ctrl+C za gašenje.

## Prvi isječak

1. Otvorite **Projekti → Novi projekat**, unesite naziv i učitajte audio ili video.
2. U **Transkripcija** uvezite postojeći SRT ili pokrenite prethodno instalirani lokalni Whisper profil. U istom prikazu možete urediti i preuzeti titlove.
3. U **Video editor** napravite ručni isječak ili ga prethodno izaberite u **AI prijedlozi**. Codex analiza traži ChatGPT prijavu i pristanak na slanje teksta za svaku analizu.
4. Podesite granice, kadar, titlove i layere. **Sačuvaj montažu** trajno sprema postavke. **Renderuj testni preview** pravi do pet sekundi istim pipelineom kojim **Generiši Reels** pravi finalni MP4.
5. U **Exporti** reprodukujte ili preuzmite rezultat i pripadajući SRT. Za više videa označite isječke, primijenite predložak i potvrdite render.

[Windows instalacija i modeli](docs/installation.md) · [Verifikacija i ograničenja](docs/acceptance-matrix.md) · [Testovi](docs/testing.md) · [Stanje projekta](docs/progress.md)

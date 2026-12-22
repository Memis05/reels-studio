# Reels Studio AI

Lokalni video studio za Windows 11 sa interfejsom na bosanskom. Učitajte snimak, uredite ili uvezite SRT, napravite vertikalne isječke i izvezite H.264/AAC MP4. Aplikacija čuva projekte na računaru.

## Desktop izdanje 0.1.17 za lokalno testiranje

Za AMD grafičku karticu otvorite **Postavke → Sistem → Video enkoder** ili završni korak generisanja reelsa. Odaberite **GPU · AMD AMF**. Novi GPU izvozi počinju s profilom **Optimizovano** (H.264 VBR, cilj 5,586 Mb/s, AAC 256 kb/s). Za maksimalni kvalitet u završnom koraku ili u dijalogu za izvoz cijelog videa izaberite **Visoki (maksimalni kvalitet)**. Veličina zavisi od snimka. Direktno dugme **Generiši reels** koristi zadani profil. Izbor enkodera ostaje spremljen za naredne izvoze i preglede u svim projektima. Prije izbora aplikacija kodira probne kadrove. Ako AMD AMF nije dostupan, koristite **CPU · x264**, koji je početni izbor. Nakon greške AMF-a promijenite enkoder i pokrenite novi izvoz. Ponavljanje starog posla koristi njegove prvobitne postavke. [Poređenje na RX 5700 XT](docs/qa/AMD_AMF.md).

Generiši reels i završni korak za grupni izvoz sada podrazumijevaju Visoki kvalitet. Za manji MP4 u završnom koraku izaberite Standardni. [Kvalitet snimka i veličina fajla](docs/qa/REELS_QUALITY.md). U Postavke → Sistem možete vidjeti provjeru GPU-a i podatke o tome šta se koristi za izvoz i transkripciju.


Na Windowsu x64 pokrenite nepotpisani `output/distribution/Reels-Studio-AI-0.1.17-win-x64.exe` iz provjerenog lokalnog builda. Izaberite folder i otvorite Reels Studio AI iz Start menija. Ne zaobilazite sistemska upozorenja. Za macOS još nema provjerenog instalera.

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

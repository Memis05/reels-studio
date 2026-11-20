# Reels Studio AI

Lokalni video studio za Windows 11 sa interfejsom na bosanskom. Učitajte snimak, uredite ili uvezite SRT, napravite vertikalne isječke i izvezite H.264/AAC MP4. Aplikacija čuva projekte na računaru.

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

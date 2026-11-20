# Provjera
## Ponovljive provjere

Pokrenite naredbe iz korijena repozitorija nakon Windows instalacije. Backend testovi koriste privremeni direktorij i migriraju praznu bazu. Browser test koristi poseban server, slobodan loopback port i vlastitu testnu biblioteku.

```powershell
.\scripts\test-windows.ps1
npm.cmd run build --prefix apps/web
node apps/web/tests/windows-smoke.mjs
.\.venv\Scripts\python.exe scripts/large-import-test.py
```

Za browser test potreban je lokalni Chrome ili Edge. Možete postaviti `REELS_BROWSER` na putanju do odgovarajućeg Chromium browsera. Snimak editora pohranjuje se u ignorisani `output/playwright/editor-windows.png`. Test velikog prijenosa treba više od 2 GiB slobodnog prostora i koristi stvarni loopback HTTP.

## Šta testovi provjeravaju

| Provjera | Dokaz |
|---|---|
| Foundation i formati | Sedam ulaznih formata, FFprobe, thumbnail, Range, originalni SHA-256, brisanje i zabrana zahtjeva sa pogrešnim originom/tokenom. |
| Veliki upload | Jednosatni kodirani video proširen standardnim MP4 free blokom. Stvarni prijenos od 2.147.536.475 bajtova, ponovno čitanje i provjera SHA-256. Izmjeren porast vršne serverske RSS memorije od 20,1 MiB. |
| Titlovi i ASR postavke | Unicode, SRT/VTT, milisekunde, izmjena, segmenti i riječi, lokalni fajlovi, relativna vremena, jezik i sva četiri izbora profila. |
| Codex | Odbijanje slanja bez pristanka. JSON Schema, preklapanje cjelina, zahtjev za izvornim citatom, uzastopni segmenti, odbijanje neispravnih granica i uklanjanje duplikata. |
| Radnici | Greška, prekid poslova u redu i u radu, retry i oporavak zatečenog posla nakon ponovnog pokretanja servisa. |
| Renderer | Isti izvor za editor, preview i finalni MP4. Provjeravaju se kodeci, pixel format, rezolucija, trajanje i pikseli logotipa, teksta i titlova. Pokriveni su vremenski ograničen layer, realne oznake riječi, audio projekat, kompatibilna kopija, batch, boja i zamućenje. |
| Windows browser | UI pokriva kreiranje, upload, SRT uvoz/ispravku/download, pretragu i reprodukciju prijedloga, izbor dva isječka, drag, playback, ručni kadar, 1080×1920 preview/final i ponovno učitavanje. Prijedlozi za ovu provjeru su fixture u testnoj bazi. Test provjerava lijevi i desni kadar preko canvas piksela i potvrđuje boju završnog kadra direktnim dekodiranjem MP4. |

## Evidencija zadnjeg izvršenja

Na Windowsu 11 26H2 konačni pytest paket završio je sa **26 prolaza, 0 preskakanja i jednim upozorenjem** za Starlette testni klijent (125,84 s). Produkcijski frontend build, Ruff i Chrome provjera editora na dvije rezolucije također su prošli. Ranije su provjereni instalacijska skripta, veliki loopback prijenos i `pip check` u sva četiri Python okruženja.

U zasebnom mjerenju istog paketa Faster-Whisper Medium na CPU-u obradio je govorni uzorak za 9,7 s uz procijenjeni vršni RSS od 1.510,5 MiB za stablo procesa. SRT iz ove provjere sadrži dva segmenta od 0,000 do 6,640 s. Posebni test pune montaže koristio je tri izgovorene rečenice, uredio njihov SRT u odobreni bosanski prijevod i renderovao stvarni prijedlog iz Codexa. FFprobe je očitao H.264, yuv420p, AAC, 1080×1920 i 7,000 s. Ova dva testna uzorka služe različitim provjerama.

Lokalni izlazi ovog izvršenja nalaze se u `output/verification`. U direktoriju su finalni `testni-reels.mp4` (1.944.128 bajtova), prevedeni `testni-reels.srt`, originalni transkript `whisper-medium.srt` i zapis regresije `pytest-windows.txt`. SHA-256 sačuvanog videa je `4e77aa4f13c405c9a30339bf3ad33a5811c0e315481ebfea8a8ea8ba474620dd`. Naslov prijedloga može se razlikovati između stvarnih Codex poziva.

## Stvarni AI testovi

**test_real_installed_models** otkriva profile sa lokalnim težinama i funkcionalnim interpreterom. Na Windowsu generiše engleski govorni uzorak pomoću System.Speech, pokreće poređenje svih dostupnih profila i kompletnu transkripciju jednim profilom. Traži prepoznatljiv sadržaj u preuzetom SRT-u. Test koristi modele iz korisničkog storagea ili cachea; može se zadati dodatna biblioteka kroz `REELS_MODEL_LIBRARY`.

**test_live_codex** šalje sadržaj iz `apps/api/tests/fixtures/editing-example.srt` kada korisnik izričito odobri taj tekst i postoji ChatGPT prijava. Uspjeh zahtijeva barem jedan stvaran prijedlog sa naslovom, doslovnim citatom, odgovarajućim vremenima i izvornim segmentima.

**test_full_workflow** kreira izdvojen projekat i lokalnim ASR-om transkribuje zvuk kratkog videa. U režimu odobrenog fiksnog SRT-a test uređuje tri transkribovane rečenice u pregledani bosanski prijevod. Prije poziva Codexa poredi sadržaj SRT-a iz aplikacije sa odobrenim tekstom. Potom bira stvarni prijedlog, dodaje logo, naslov i titlove te provjerava tokove i trajanje pregleda i finalnog MP4-a. Opcionalni režim za slanje neposredno transkribovanog testnog glasa traži zasebno odobrenje kroz `REELS_TEST_FULL_CONSENT=send-transcribed-test-voice`.

Za ponavljanje cijele provjere sa dostupnim lokalnim modelom i odobrenjem za fiksni primjer pokrenite:

```powershell
$env:PYTHONPATH = (Resolve-Path apps/api)
$env:PYTHONUTF8 = '1'
$env:REELS_TEST_CODEX_CONSENT = 'send-fixed-editing-example'
try {
    .\.venv\Scripts\python.exe -m pytest apps/api/tests -q -s -ra
} finally { Remove-Item Env:REELS_TEST_CODEX_CONSENT }
```

Testovi rade u privremenoj biblioteci. Kada nedostaje model, pristanak ili prijava, odgovarajući test prikazuje razlog preskakanja. Dokazi po pojedinačnim kriterijima nalaze se u [matrici prihvatanja](acceptance-matrix.md).

### Caption Studio

`node apps/web/tests/studio-smoke.mjs` pokreće studio u privremenoj bazi sa sintetičkim videom i provjerava listu titlova, karaoke preview, izmjenu riječi s automatskim spremanjem, split i undo, predložak stila, format 9:16 i finalni MP4. Varijabla `STUDIO_SHOTS` čuva screenshotove u zadanom folderu.

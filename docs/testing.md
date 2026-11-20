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

Na Windowsu 11 26H2 prošli su instalacijska skripta, produkcijski build, 23 pytest testa, dvije rezolucije u Chrome smoke provjeri i veliki HTTP prijenos. Tri uvjetna AI testa su preskočena. Sva četiri Python okruženja prolaze `pip check`. Jedino preostalo upozorenje u pytest izlazu odnosi se na buduću izmjenu Starlette testnog klijenta. Ponovno pokretanje launchera je prepoznalo aktivnu instancu.

## Stvarni AI testovi

**test_real_installed_models** otkriva profile sa lokalnim težinama i funkcionalnim interpreterom. Na Windowsu generiše engleski govorni uzorak pomoću System.Speech, pokreće poređenje svih dostupnih profila i kompletnu transkripciju jednim profilom. Traži prepoznatljiv sadržaj u preuzetom SRT-u. Test koristi modele iz korisničkog storagea ili cachea; može se zadati dodatna biblioteka kroz `REELS_MODEL_LIBRARY`.

**test_live_codex** ima vlastiti neprivatni, unaprijed poznati bosanski testni tekst o montaži. Za njegovo slanje potrebni su izričito odobrenje i službena ChatGPT prijava. Nakon odobrenja pokrenite samo taj test s varijablom ograničenom na trenutni proces. Test zahtijeva barem jedan stvaran, validan prijedlog.

```powershell
$env:PYTHONPATH = (Resolve-Path apps/api)
$env:REELS_TEST_CODEX_CONSENT = 'send-fixed-editing-example'
try {
    .\.venv\Scripts\python.exe -m pytest apps/api/tests/test_live_codex.py -v -ra
} finally { Remove-Item Env:REELS_TEST_CODEX_CONSENT }
```

**test_full_workflow** obuhvata jedan kontinualan prolaz od lokalno generisanog testnog govora kroz stvarni ASR, uređivanje stvarnog SRT-a, Codex, validaciju i odabir prijedloga te dodavanje loga i teksta, preview i finalni MP4. Za ovaj test korisnik mora posebno odobriti slanje transkribovanog testnog glasa postavljanjem `REELS_TEST_FULL_CONSENT=send-transcribed-test-voice` za taj poziv. Nijedan od ovih testova ne bira privatni projekat. Kada nedostaje preduslov, pytest prijavljuje SKIPPED.

Izvršeni rezultati i preostali kriteriji navedeni su u [matrici prihvatanja](acceptance-matrix.md) i [dnevniku faza](progress.md).

# Napredak

**20. novembar 2026. · Faza 6 · 19/21 (90,5%) potvrđeno.** Medium je dostupan kroz lokalni studio. U toku je završna provjera fiksnog odobrenog SRT-a kroz Codex i FFmpeg.

### Početno stanje

Početno stanje ed59e8a. Postoje dva zasebna komandna alata i korisni font, logo i pomoćni mediji. Web aplikacija, baza i editor još ne postoje. Početna verifikacija 0/21 (0%). Prvi zadatak je provjeriti import, trajnost i Windows pokretanje.

## Faza 1 · Osnova
3/21 (14,3%). Projekti, streaming import, thumbnail, reprodukcija i Range, SQLite migracija i Windows launcher. TypeScript i Vite build uspješni, tri pytest testa prošla, loopback server odgovorio 200. Izvorni SHA-256 sačuvan. Test od 3600 sekundi koristi mali kodirani fajl. Posljednji prethodni commit ed59e8a. Slijede radnici, modeli i editor titlova.

## Faza 2 · Transkripcija i titlovi
6/21 (28,6%). Operativni red poslova, cancellation, retry, SSE, četiri profila i tri odvojena engine adaptera; segment test, WER/CER, odvojene AI i uređene verzije i subtitle editor. Build prošao. API 6 prošlo, 1 preskočen zbog modela. Posljednji prethodni commit b852be4. Lokalni inference i kvalitet govora ostaju neprovjereni. Slijedi Codex integracija.

## Faza 3 · Codex i prijedlozi
7/21 (33,3%). Provjera prijave, obavezni pristanak, vremenske cjeline sa preklapanjem, JSON Schema, provjera citata i granica, dodatno semantičko provjeravanje, rangiranje i izbor više prijedloga. Testovi 9 prošlo, 1 preskočen, frontend build prošao. Posljednji prethodni commit 5c7c08e. Bez eksplicitnog pristanka za stvarno slanje testnog teksta. Slijedi editor i povezivanje previewa sa rendererom.

## Faza 4 · Editor
9/21 (42,9%). Montažni JSON, rezanje i vremenska osa, tri načina kadriranja, drag, redoslijed i vrijeme layera, biblioteka slike/fontova, titlovi i predlošci. Testirano spremanje/učitavanje, geometrija, vidljivost overlay piksela i odbijanje neispravnih granica. Build prošao; 10 testova prošlo, jedan preskočen. Prethodni commit cf202ec. Slijedi testni i finalni FFmpeg render i browser provjera.

## Faza 5 · Renderovanje
14/21 (66,7%). Isti renderer za preview i MP4; red sa ograničenjem na jedan posao, izvoz relativnog SRT-a, pohranjeni snapshot montaže, batch predlošci i ponovni export. 12 backend testova prošlo, jedan preskočen; build prošao. FFprobe i pikseli dekodiranog MP4 potvrdili su format, trajanje, logo, tekst i titlove. Oba fit načina i batch od dva videa prošla. Prethodni commit 9a0ac49. Slijede browser smoke, puna rezolucija i regresijska provjera.

## Faza 6 · Windows browser smoke
17/21 (81,0%). Stvarni Chrome na 1366×768 i provjera na 1920×1080: kreiranje projekta, uvoz, profil, ispravka i download SRT-a, pregled i višestruki izbor testnih prijedloga, dva ručna kadra, drag layera, reprodukcija, preview i finalni H.264/AAC od 1080×1920. Dekodirani crveni kadar odgovara previewu. Stanje ponovo učitano. Prethodni commit 1c504cb. Nije poslan transkript. Faster-Whisper 1.2.1 se uspješno uvozi, dostupnih CUDA uređaja 0. Slijede oporavak, veliki fajl i dokumentacija.

## Faza 6 · Stabilizacija i stvarni preduslovi
17/21 (81,0%). Provjeren kompletan Windows setup i pokretanje. Sedam formata, kompatibilna kopija za browser, audio-only render, obnavljanje i prekid poslova, automatski fajlovi titlova, word-level grafika i čuvanje odvojenih verzija. Instalirana su tri izolovana enginea. Sva četiri Python okruženja prolaze pip check. Učitavanje stvarnih ML biblioteka prolazi. CTranslate2 je prijavio 0 CUDA uređaja. WhisperX na ovom sistemu upozorava na nedostajuće TorchCodec DLL-ove za vlastiti dekoder; adapter prosljeđuje lokalno dekodiran audio niz. Bootstrap kontrola pregleda i završnog rendera prošla u Chromeu. Lokalna prijava je potvrđena. Backend 23 prošla, 3 preskočena, jedno upozorenje o zastarijevanju Starlette testnog transporta. Build i Ruff provjera prošli. Posljednji prethodni commit d03ee4d.

## Faza 6 · Stvarni govor i Medium

Nakon korisničkog odobrenja posao `ca361305-14ba-4250-b652-230b53e35d98` preuzeo je Faster-Whisper Medium. Test `test_real_installed_models` prošao je poređenje i kompletnu transkripciju na CPU-u. Preuzeti SRT sadržavao je „Keep the original video” (0,000–1,720 s) i sljedeću rečenicu o projektu, titlovima i provjeri zvuka (1,720–6,640 s). Kriteriji 5 i 7 su potvrđeni. Korisnik je odobrio samo fiksni testni SRT o montaži. Prethodni commit 00bbdc1.

## HANDOFF ZA NAREDNU SESIJU (prethodna sesija)

Posljednji provjereni implementacijski commit je **03ba5b2**. Slijedi dokumentacijski commit koji zaključuje ovu evidenciju. Za tačan trenutni HEAD pokreni `git log -1 --oneline`. Implementacija po fazama:

| Faza | Commit | Rezultat |
|---|---|---|
| 1 | b852be4 | Lokalni studio, streaming import i projekti |
| 2 | 5c7c08e | Whisper adapteri, usporedba, uređivanje titlova i poslovi |
| 3 | cf202ec | SRT analiza u Codexu i odabir isječaka |
| 4 | 9a0ac49 | Vizuelna montaža i zajednički rasterizator |
| 5 | 1c504cb | FFmpeg, batch, preview i finalni MP4 |
| 6 | d03ee4d, 03ba5b2 | Windows browser workflow, veliki import, oporavak i instalacija |

**Otvoreni kriteriji i konkretni zadaci**

1. **5 i 7.** Sva tri enginea su instalirana u `.workers`, a sva četiri profila su bez Whisper težina. Nije pokrenuto preuzimanje velikog modela. Kada korisnik inicira preuzimanje, u Postavkama odabrati Faster-Whisper Medium, pričekati završetak i provjeriti dostupnost. Izvršiti `test_real_installed_models` iz `apps/api/tests/test_speech.py`. Potrebni su stvarni segmenti iz govornog uzorka, rezultat poređenja i preuzet, neprazan SRT sa prepoznatljivim sadržajem. Ako drugi profili postanu dostupni, uključiti ih u poređenje.
2. **9 i 10.** Codex CLI 0.142.5 je prijavljen putem ChatGPT-a. Pristanak za slanje fiksnog testnog SRT-a nije zaprimljen tokom ove sesije. Nakon izričitog odobrenja pokrenuti samo odgovarajući live test iz `docs/testing.md`. Provjeriti završni status, izvornu cjeline, naslov, vremenske granice i doslovni citat svakog prijedloga. Ako servis prijavi limit ili praznu listu, evidentirati stvarni ishod.
3. **Puni smoke iz poglavlja 24.** Kada postoje model i dozvola za slanje transkribovanog fiksnog testnog glasa, pokrenuti `test_full_workflow.py` prema `docs/testing.md`. Ovaj test povezuje stvarni ASR, ispravku teksta, stvarni Codex i FFmpeg u istom projektu. Dosadašnji browser smoke koristi stvaran video render, uvezeni SRT i lokalne fixture prijedloge.
4. Ažurirati matricu samo na osnovu novih rezultata i napraviti lokalni commit. Posljednji puni backend run imao je 23 prolaza i tri eksplicitna preskakanja. Produkcijski build, Chrome smoke, sedam formata i veliki loopback prijenos su prošli.

Za pokretanje koristiti `Reels Studio AI.cmd` ili `scripts/start-windows.ps1`. Aplikacija prepoznaje već aktivnu instancu. Za ponovno testiranje nije potrebno kreirati korisničke projekte ili preuzimati modele koji su već instalirani.

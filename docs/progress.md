# Napredak

**20. novembar 2026. · Faza 6 završena · 21/21 (100%) potvrđeno.** Lokalna Windows aplikacija je pokrenuta. Svaki kriterij ima dokaz u [matrici prihvatanja](acceptance-matrix.md).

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

## Faza 6 · Završna analiza i izvoz

Faster-Whisper Medium prepoznao je stvarni zvuk lokalno generisanog engleskog govora. U istom testnom projektu titlovi su uređeni u unaprijed odobreni bosanski prijevod. Test poredi sadržaj prije slanja. Codex CLI 0.169.1 preko postojeće ChatGPT prijave vratio je prijedlog „Kako provjeriti montažu prije objave”, od 0,000 do 7,000 s. Izabrani isječak sa logom, naslovom i titlovima proizveo je pregled od 5 s i finalni MP4 od 7 s. FFprobe je potvrdio 1080×1920, H.264, yuv420p i AAC.

Ažurirani su `analysis.py` (odabir instaliranog CLI-ja, poruka o nedostupnom modelu i provjera citata preko više titlova) i `speech.py` (mjerenje memorije procesa i potomaka). Kod i testovi su u commitu **2fafc51**. Ponovljeni paket imao je **26 prolaza, 0 preskakanja**, uz jedno upozorenje Starlette testnog klijenta. Chrome provjera, frontend build i Ruff su prošli. Poslije restarta aktivni studio vratio je HTTP 200, prepoznao model od 1.530.576.930 bajtova i potvrdio prijavu. Broj postojećih projekata prije i poslije restarta bio je isti.

Svi zadaci za prihvatanje MVP-a su zatvoreni. Dostupnost težina odredila je obim provjere modela. Stvarni inference provjeren je za Medium na CPU-u. Tri Large-v3 profila zahtijevaju dodatne težine, a CUDA provjera zahtijeva podržani uređaj. Kvalitet prepoznavanja bosanskog govora na autentičnom predavanju ostaje neizmjeren. Ponovljive provjere i lokacija finalnog isječka navedene su u [dokumentaciji testiranja](testing.md).

## Commitovi po fazama

| Faza | Commit | Rezultat |
|---|---|---|
| 1 | b852be4 | Lokalni studio, streaming import i projekti |
| 2 | 5c7c08e | Whisper adapteri, usporedba, uređivanje titlova i poslovi |
| 3 | cf202ec | SRT analiza u Codexu i odabir isječaka |
| 4 | 9a0ac49 | Vizuelna montaža i zajednički rasterizator |
| 5 | 1c504cb | FFmpeg, batch, preview i finalni MP4 |
| 6 | d03ee4d, 03ba5b2 | Windows browser workflow, veliki import, oporavak i instalacija |
| 6 | 00bbdc1, af2ddb0 | Evidencija tada otvorenih AI testova, potom potvrđena lokalna transkripcija i preuzimanje SRT-a |
| 6 | 2fafc51 | Stvarna Codex analiza, provjereni citati i kompletan izvoz uz ograničeni pristanak |

Za ponovno pokretanje koristite `Reels Studio AI.cmd` ili `scripts/start-windows.ps1`. Aplikacija prepoznaje aktivnu instancu i ponovo otvara postojeću biblioteku.

## Caption Studio · redizajn editora titlova

Novi modul **Caption Studio** (`apps/web/src/studio.tsx`, `studio.css`) objedinjuje titlovanje u jedan ekran po uzoru na Speakzy/CaptivAI: lista titlova s riječima kao čipovima (dvoklik mijenja riječ uz zadržano vrijeme), video preview sa živim karaoke titlom koji se može povući mišem, „Tačan render“ preko istog rasterizatora kao MP4, timeline s rulerom, playheadom, blokovima titlova (pomjeranje i promjena trajanja), filmstripom i waveformom, te Split/Spoji/Dodaj/Obriši, undo/redo, zoom i prečice (Space, S, Delete, strelice, Ctrl+Z). Panel **Stil** nudi pet predložaka (CaptionForge karaoke s Blinker fontom i highlightom #128c7d iz `captionForge.py`), font, boje, obrub, sjenu, poziciju, format (Original, 9:16, 1:1, 4:5, 16:9) i način popune. Panel **Whisper** pokreće lokalnu transkripciju i preformatira titlove na N riječi; panel **Render** pravi finalni MP4 i SRT. Izmjene se automatski spremaju.

Backend `studio/timeline.py` dodaje keširani waveform, filmstrip i posluživanje Blinker fonta. Provjere: backend 28 testova (26 prošlo, 2 preskočena zbog pristanka), frontend build, `windows-smoke.mjs` i novi `studio-smoke.mjs` (izmjena riječi i spremanje, split/undo, predložak, 9:16 MP4 1080×1920 od 8 s) prošli u Chromeu.

## Početna i bočna navigacija · redizajn biblioteke

Početna (`apps/web/src/home.tsx`, `home.css`) i bočna traka (`sidebar.tsx`) prate priložene reference: grafitne površine, glavni sadržaj kao zaobljena kartica, plavo-bakarni hero gradijent, centralni composer (Dodaj snimak, naziv projekta, spajalica, izbor foldera, „Kreiraj projekat“) koji se pri skrolanju lijepi uz vrh i sažima, izbor početnog modula (Caption Studio / Transkripcija / Pregled), pretraga projekata s filterima i mreža 9:16 kartica. Bočna traka: Početna, Pretraga (Ctrl+K), Postavke, moduli otvorenog projekta, Novi folder, folderi koji se šire, nedavno otvoreni projekti s menijem „…“ (Preimenuj, Dupliciraj, Premjesti u folder › podmeni, Obriši) i prekidač za sakrivanje (Ctrl+B, pamti se lokalno). Meniji imaju tastaturnu navigaciju, potvrde idu kroz modalni dijalog, obavijesti su plutajući toast.

Backend `studio/library.py` i migracija `0002_library` dodaju foldere (kreiranje, preimenovanje, brisanje bez brisanja projekata), `PATCH /api/projects/{id}` (naziv, folder), `POST …/opened` (nedavno otvoreni) i `POST …/duplicate` (kopira folder projekta osim exporta i sve stavke osim exporta; aktivni poslovi blokiraju dupliciranje). Provjere: `test_library.py`, backend 29 testova (27 prošlo, 2 preskočena zbog pristanka), frontend build, `windows-smoke.mjs` i `studio-smoke.mjs` prošli u Chromeu s novim tokom kreiranja.

## Tok u 5 koraka · font Outfit, animirani sidebar i postavke

Detalji su u [workflow.md](workflow.md).

- **UI:** font Outfit 300/400, animirano sakrivanje sidebara i nove postavke s podnavigacijom.
- **Tok projekta:** projekat prolazi kroz pet koraka:
  1. titlovi;
  2. revizija (ručna ili Codex, s diffom i prihvatanjem pojedinačno ili sve odjednom);
  3. .docx transkript i prijedlozi dijelova za Reels ili duži video;
  4. Reels editor s gradijentom, introm i outrom;
  5. export i priprema objave.

Provjere:

- backend: 31 prošlo, 2 preskočena zbog pristanka;
- frontend build;
- `windows-smoke.mjs` i `studio-smoke.mjs` prošli.

Otvoreno: direktna objava na mreže (developerski pristupi) i stvarni Codex poziv revizije (pristanak).

## Izbor modela i verzije transkripta

- Codex model i reasoning effort biraju se u Postavkama (globalno) i na svakom projektu. Lista dolazi iz `codex debug models`.
- Svaka transkripcija i svako AI poboljšanje je zasebna verzija sa oznakom modela.
- Verzije se mogu porediti i odabrati za nastavak.

Provjere: 33 prošlo i 2 preskočena, build, oba smoke testa. Detalji su u [workflow.md](workflow.md).

## Novi editor projekta (22. 11. 2026)

Otvoren projekat je sada jedan editor preko cijelog ekrana, prema referentnom dizajnu. Stari pregled projekta, numerisana podnavigacija u sidebaru i zasebne stranice (`speech.tsx`, `review.tsx`, `analysis.tsx`, `exports.tsx`, `workspace.tsx`) su uklonjeni.

Raspored editora:

- **Gornja traka:** nazad, naziv, status spremanja, undo/redo, cijeli ekran, Download (cijeli video s titlovima) i tačan preview.
- **Lijevo:** plutajući meni s ikonama za korake 1–5 i ⚙ stil titlova. Tooltip se pojavljuje desno od ikone.
- **Sredina:** video sa živim titlom.
- **Desno:** off-canvas panel odabranog koraka.
- **Dole:** timeline s pilulom vremena, ljubičastim titlovima, filmstripom i talasnim oblikom zvuka.

Koraci:

1. **Generisanje titlova:** izbor modela, jezik i cijeli video ili raspon. Raspon se povlači na timeline-u, a titlovi van raspona ostaju. Obrada se prikazuje uživo.
2. **Titlovi:** hronološka lista. Tekst i vrijeme se uređuju ručno, a AI poboljšanja se rješavaju direktno na kartici.
3. **AI dorada:** model i effort, a opseg je sve, raspon ili odabrani titl. Prikaz razmišljanja dolazi iz `codex exec --json`. Poboljšanja se prihvataju pojedinačno ili sva odjednom.
4. **Highlights:** AI prijedlozi isječaka i pregled na timeline-u. „Napravi reel” otvara reels editor (layeri, gradijent, intro i outro).
5. **Objava:** svi reelsi projekta, generisanje i tekstovi i linkovi za Instagram, Facebook, TikTok i YouTube.

Promptovi su dokumentovani u [ai-prompts.md](ai-prompts.md). `scripts/codex-prompt.py` zapisuje tačan prompt i shemu za ručno testiranje.

Provjere:

- `scripts/test-windows.ps1` (backend): 35 prošlo, 2 preskočena zbog pristanka;
- 2 nova testa u `test_workflow_steps.py`;
- `npm run build`;
- `windows-smoke.mjs` i `studio-smoke.mjs` su prilagođeni novom editoru i prolaze.

### Dorada editora (22. 11. 2026)

- **Uređivanje titla:** kartica odabranog titla više nema preklapanja. Riječi se prelamaju u koloni teksta, a početak i kraj su u dvije uredne kolone.
- **AI dorada → „Odabrani titlovi”:** lista titlova s checkboxovima, pretragom, „Sve” i „Očisti”. Shift+klik označava niz.
- **Timeline:** playhead je uvijek u centru, a sadržaj klizi ispod njega. Filmstrip ima 240 malih sličica (`timeline.FRAMES`) koje se slažu jedna do druge. Iscrtavaju se samo vidljive.

Provjere: backend 35 prošlo i 2 preskočena, build, `windows-smoke.mjs` i `studio-smoke.mjs` prolaze.

## Highlights galerija i reels editor (17. 12. 2026)

- **Korak 4:** umjesto stagea prikazuje se galerija svih prijedloga. Svaka kartica ima prvi kadar, vrijeme od–do, naslov, opis i ocjenu. Galerija ima filtere dužine s brojačima, pretragu, status i sortiranje. Karticu možete pregledati („Pogledaj”: modal pušta samo taj isječak), od nje napraviti reels ili je ukloniti. Isto važi za više odabranih kartica. Bočni panel ima samo kontrole za generisanje i ručni raspon.
- **Prijedlozi se akumuliraju:** nova generacija ih dodaje postojećim. Izmjene titlova, AI dorada i promjena verzije više ih ne brišu.
- **Reels editor:** koristi isti shell kao ostali koraci. Meni s koracima vodi nazad, a zasebna grupa sadrži Isječak, Titlove, Biblioteku i Layere. Timeline je isti `.cs-timeline`, s trakama za intro, reel, outro, svaki layer, titlove, prijedloge i filmstrip. Blokovi se povlače i trimaju. Reels se produžava (+5 s prije/poslije ili trim), a undo/redo i autosave rade.
- **Biblioteka** (`catalog.py`, tabela `catalog`): intro, outro, overlay slike i fontovi su zajednički za sve projekte. Ugrađeni su outro iz ReelsPipelinea, logo i gradijent.
- **Titlovi:** stilovi Žuta i Zelena pilula, Pop riječ, Podvučeno, Neon, Klasični box i drugi. Dostupne su postavke za velika slova te boje obruba i sjene. Preview i FFmpeg koriste isti PIL rasterizer.
- `editor.tsx` i `editor.css` su uklonjeni. Kod je sada u `reel.tsx`, `gallery.tsx`, `captions.tsx` i `reels.css`.
- **Video overlay** (pokretni video kao layer) još nije podržan. Layeri su slika, tekst i oblik.

Provjere:

- `scripts/test-windows.ps1`: 38 prošlo, 2 preskočena zbog pristanka. Novi su `test_reels.py` (akumulacija i uklanjanje prijedloga, produženje, biblioteka, obrasci titlova);
- `npm run build`;
- `windows-smoke.mjs` i `studio-smoke.mjs` prolaze. Smoke test sada gasi cijelo stablo procesa servera i ponavlja brisanje privremenog direktorija dok ga Windows ne oslobodi.

### Dorada stila titlova, reels panela i riječ-po-riječ (17. 12. 2026)

- **Riječ po riječ nakon AI dorade:** ranije je promjena broja riječi brisala vremena riječi (`words: []`), pa se titl prikazivao cijeli bez isticanja. Sada `subtitles.retime` (i ista logika u `captions.tsx`) poravnava novi tekst sa starim riječima. Titlovi bez vremena riječi dobijaju procjenu po dužini riječi u previewu i u renderu. Kroz pauze između riječi ostaje istaknuta zadnja izgovorena riječ, umjesto da titl nestane.
- **Stil titlova:** gotovi stilovi su kompaktne pločice, a postavke su razdvojene u kartice Animacija, Tekst, Boje i Pozicija. U glavnom editoru postoje još kartice Video i SRT. Uzrok „odsječenih” kontrola bio je ugniježđeni `.cs-style` s vlastitim scrollom. Novi raspored nema prekoračenja na 1280 i 1440 px.
- **Reels paneli:** sve je u istim karticama.
  - *Isječak:* trajanje s ← 5 s / 5 s → i postavljanjem na playhead.
  - *Biblioteka:* slotovi za intro i outro s pregledom; overlay dolazi na vrh i otvara Layere.
  - *Layeri:* lista redoslijeda (Titlovi uvijek ispred, Video uvijek pozadina) s povlačenjem, strelicama i sakrivanjem. Inspektor ima grupe Vrijeme (Cijeli reels / Od / Do playheada), Pozicija (X, Y, širina, visina u %, Cijeli kadar, Centriraj), Izgled i Tekst.
- **Layeri su vidljivi:** novi layer traje cijeli reels i ne počinje više od playheada, pa se gradijent i logo dodani u različitim trenucima vide zajedno. Okviri layera na videu vide se samo na hoveru i za odabrani layer. Dugme „Prikaz kao u renderu” (tipka C) skriva sve oznake.

Provjere:

- `scripts/test-windows.ps1`: 40 prošlo, 2 preskočena zbog pristanka. Novi su `test_ai_edited_captions_keep_word_by_word_timing` i `test_layer_order_decides_what_is_in_front`;
- `npm run build`;
- `studio-smoke.mjs` i `windows-smoke.mjs` prolaze (redoslijed layera, sakrivanje, prikaz kao u renderu).

## Electron · lokalna grana
Evidencija migracije, rezultata i nastavka je u [MIGRATION_PROGRESS.md](../MIGRATION_PROGRESS.md). Web i Electron dev koriste isti Vite build. Nema objave.

Windows 0.1.2 NSIS je lokalno instaliran nakon provjere nadogradnje 0.1.0 → 0.1.1. Izolovani editor, render, oporavak, sistemski dijalozi, biblioteka i CPU ASR imaju ponovljive testove. [Mjerenja](qa/PERFORMANCE.md) i [vizuelne razlike](qa/VISUAL_COMPARISON.md). Nema potvrde svih kontrola ili javne distribucije.

Windows 0.1.4 popravlja preciznost galerije i otkazivanje pregleda. Ponovljeni frontend build, web, Electron dev i instalirani windows-smoke PASS. Nadogradnja zadržava original. Novi pojedinačni testovi i logovi opisani su u MIGRATION_PROGRESS.md.

Windows x64 0.1.10 je lokalni nepotpisani testni paket. Nadogradnja i deinstalacija sačuvale su probni projekat. [QA izvještaj](qa/QA_REPORT.md) bilježi 443/463 potvrđenih radnji nakon pojedinačnih ponavljanja, 15 blokiranih i pet neizvršenih. Ograničenja za fizičke uređaje, račune, macOS i javnu distribuciju ostaju otvorena. [Nastavak](../MIGRATION_PROGRESS.md).

Dodatni lokalni QA 0.1.10 uključuje deset izvoza, prekid zasebnog radnika i lokalni simulirani izvor modela. Puni lokalni pytest sa tri nova testa završio je sa 46 PASS i 2 SKIP. Detalji i ograničenja su u [QA izvještaju](qa/QA_REPORT.md).

0.1.11 ispravlja zastarjeli status nakon brze prijave i čisti otkazane ili odgođene instalere. Windows 11 x64, 15 grupa u jednom prolazu, 456/463 scenarija uključujući 16 sa simuliranim servisima. Dva blokirana i pet izvan aktivnog interfejsa. Detalji su u [QA izvještaju](qa/QA_REPORT.md). Deinstalacija probne kopije sačuvala je raniji projekat. Nema objave.

### Windows 0.1.12 · provjera izvoza

- [Mjerenja kvaliteta i memorije](qa/REELS_QUALITY.md). Testna slika sa slojevima i dva dodatna snimka u profilu Visoki, na istom području bez grafike SSIM 0,934122 → 0,989384. Vrh radnika 822,6 → 432,8 MiB. Veličina 4,66 → 37,95 MB na sintetičkom šumu. Instalirani Python i FFmpeg u output/quality-installed.log. CPU x264, bez tvrdnje o ubrzanju izvoza preko GPU.
- 47 API testova prošlo uz 2 preskočena mrežna testa i upozorenje Starlette za testni klijent. Produkcijski frontend, web editor i testovi nadogradnji prošli. Instalacija 0.1.11 pa nadogradnja 0.1.12 vratile 0. Potvrđena ranija datoteka i njenih 120593 B u testnom projektu. Poređenje svih 7030 datoteka sa win-unpacked prošlo. U toku je preostali QA instalirane aplikacije.

### Windows 0.1.15 · instalacija i slika

- Nadogradnja sa 0.1.12 završila kodom 0. output/0115-retained.log i output/0115-files.log potvrđuju raniji projekat i originalni sadržaj te 7030 datoteka u instalaciji. SHA-256 0316538c0906976925160ff327940e7b20ba9b7fe600de96a1924c933c2b816a. API 48 prošlo, 2 vanjska testa preskočena. Produkcijski build, web i instalirani windows-smoke prošli. CPU x264, AMF i D3D11VA provjereni odvojeno. Sva tri statusa prikaza enabled. Poređenje iz output/0115-visual.log identično RGB sa 0.1.11 i 0.1.12 na 9 veličina. Šumoviti spojeni Visoki SSIM 0,989384, 432,7 MiB. Bez dodatnog šuma 0,999887, 428,9 MiB. Vidi output/quality-0115.log i output/quality-0115-clean.log. Preostale instalacijske grupe i konačni inventar u toku.

### 0.1.15 · završni Windows QA

- Izvor aplikacije a5f85c7 uz e372ffc. Svih 15 instaliranih grupa završilo je kodom 0. Provjereno 456/463 (98,49%) od čega 16 simulirano, 0 FAIL, 2 BLOCKED, 5 NOT RUN. UI_CONTROLS.csv generisan iz output/0115-*.log. Inventar 411 lokacija, bez zastarjelih veza. Dodatni testovi skaliranja i 104/104 geometrije elemenata prošli. Opis ograničenja i ponavljanja u docs/qa/QA_REPORT.md, PERFORMANCE.md, REELS_QUALITY.md, VISUAL_COMPARISON.md i MISSING_IDS.md.
- Dva testa od 120 brzih otvaranja završila su bez greške i zaostalih procesa. Izolovano GPU proces 271 → 470 → 325,3 MiB nakon 120 s mirovanja. Ranija razvojna greška mrežnog bafera nije se ponovila, uzrok otvoren. Potrebna višesatna provjera, drugi fizički monitor, čista Windows mašina i drugi GPU. Ostaju 5 radnji nemontirane Versions i stvarni potpisani update. Nema novih vanjskih slanja, objave ili rada na drugim OS-ovima.
- Deinstalacija probne verzije vratila 0, uklonjeni su EXE i Start prečica. Ponovo provjereni raniji ID, 120593 B i SHA-256 testnog izvora. Instaler i .sha256 ostaju u output/distribution. Za nastavak koristiti 0.1.15, kontrolni zbir u QA_REPORT.md i sačuvani odvojeni output/upgrade-qa. Korisnički podaci nisu testna baza.

### 0.1.16 · AMD AMF, kvalitet i brzina

- Testna instalacija Windows x64 na Ryzen 7 5800X i Radeon RX 5700 XT. 7030 datoteka prošlo poređenje sa win-unpacked. Izbor enkodera u sistemskim postavkama i završnom panelu, testni pregled i pojedinačni izvoz provjereni u output/0116-windows-smoke.log. Izolovani NV12 test output/0116-nv12.log 25/25 kadrova, najniži PSNR 59,91 dB. Dev i instalirani izlazi H.264, AAC.
- 18 izvoza, triput po enkoderu za svaki od tri izvora. Vidjeti docs/qa/AMD_AMF.md i output/quality-0116-*.log. Sa titlovima, logotipom, gradijentom, uvodom i odjavom u 12 s videu CPU Visoki 15,80 s, AMF Visoki 6,36 s. SSIM prema cijeloj referenci 0,994568 i 0,992897. Na šumovitom primjeru AMF je imao viši SSIM, na čistom je kvalitet sličan. CPU ostaje početni izbor. Završna provjera ostalih grupa i ažuriranje matrice u toku.

### 0.1.16 · završna provjera

- Aplikacija 7b5ceef. Svih 15 instaliranih Windows grupa prošlo u istom pokretanju. 459/466 PASS, 16 simulacija među prolazima, dva blokirana i pet neizvršenih kao u 0.1.15. 414 lokacija, bez zastarjelih veza. output/0116-publish.log potvrđuje izbor AMF-a, trajnost nakon ponovnog učitavanja, direktni i grupni izvoz. Dodatni output/0116-amf-sync.log potvrđuje sva tri profila na AMD, prekid i ponavljanje, A/V +3, +19, +11 ms, gašenje procesa. 9/9 snimaka osnovnog editora piksel po piksel jednako 0.1.15.
- Probna instalacija uklonjena s kodom 0. Izvor i raniji ID potvrđeni ponovo iz baze samo za čitanje. Instaler ostaje u output/distribution. Dokumentacija i ponavljanje u docs/qa/AMD_AMF.md i docs/qa/QA_REPORT.md. Bez objave ili novih vanjskih slanja.

### 0.1.17 · potvrda GPU profila

- AMD AMF sada nudi Optimizovano kao zadani izvoz s VBR ciljem 5586 kbit/s i AAC 256 kbit/s. Visoki ostaje dostupan s CQP 10/12. CPU je i dalje početni enkoder. Izbor se provjerava pri učitavanju i promjeni enkodera.
- output/0117-publish.log potvrđuje ručni Visoki i tri optimizovana izvoza kroz direktni i grupni tok. output/0117-amf-sync.log potvrđuje sva četiri profila, ponavljanje prekinutog posla i A/V odstupanje do 19 ms. API 50 prošlo, 2 mrežna preskočena. Produkcijski build, web editor, 15 instaliranih grupa i dodatni AMF test prošli. Windows 461/468, pet kontrola verzija titlova neizvršeno, monitor i potpisana nadogradnja blokirani.
- NSIS 0.1.17 u output/distribution. Probna instalacija uklonjena, testni izvor očuvan. Nema objave. Ponavljanje i ograničenja u docs/qa/QA_REPORT.md.

### 0.1.18 · potvrda automatskog izbora

- Novi korisnički profil na RX 5700 XT automatski koristi AMD AMF i Optimizovano. Ručni izbor CPU-a ostaje sačuvan. output/0118-publish.log potvrđuje direktni i grupni izvoz, 0118-amf-sync.log sva četiri AMF profila, 0118-render-recovery.log tri CPU izvoza. Simulirani nedostupan uređaj i drajver te stvarno ponavljanje kodiranja na x264 nakon namjerno izazvane greške potvrđeni u apps/api/tests/test_render.py.
- API 52 prošlo, dva mrežna testa preskočena. Build, web i svih 15 instaliranih Windows grupa prošli. Matrica 462/469 s ranijih sedam otvorenih stavki. Uklonjena probna instalacija, potvrđen testni izvor. Lokalni nepotpisani instalacijski paket ostaje u output/distribution. Detalji u docs/qa/QA_REPORT.md.

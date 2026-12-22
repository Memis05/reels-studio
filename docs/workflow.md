# Tok rada u 5 koraka · font, sidebar i postavke

Datum: 21. novembar 2026.

## 1. Font Outfit (300 / 400)

- `apps/web/index.html` učitava Google font **Outfit** samo u težinama 300 i 400 (`display=swap`).
- `apps/web/src/style.css`: `:root` koristi `300 15px/1.5 'Outfit'`. Dodane su varijable `--weight-regular: 300` i `--weight-bold: 400`. `b`, `strong`, `th` i naslovi koriste `--weight-bold`.
- Sve ranije težine u CSS-u (500, 550, 600, 650, 700) zamijenjene su sa 400. Tailwind klasa `font-medium` u `components/ui` zamijenjena je sa `font-normal`.
- Izuzetak: titlovi koji se iscrtavaju u videu i dalje koriste fontove za render (Arial, Georgia, Blinker i vlastite fontove). To je sadržaj videa, a ne UI.

## 2. Animacija sidebara

- Sidebar više ne nestaje iz DOM-a. `main.tsx` ga uvijek renderuje, a `hidden` postavlja `inert`.
- `home.css` (sekcija *Animated sidebar collapse*) animira:
  - `grid-template-columns` od 228px do 0;
  - unutrašnji `.sb-inner` (opacity i translateX);
  - `margin-left` glavne kartice;
  - dugme „Prikaži bočnu traku” (fade).
- Krivulja je `cubic-bezier(0.32, 0.72, 0, 1)` i traje 320 ms. Na mobilnoj širini sidebar klizi kao overlay (`translateX(-100%)`). `prefers-reduced-motion` gasi animacije.

## 3. Postavke

- Nova stranica `apps/web/src/settings.tsx` prati priloženu referencu: centrirana kolona širine 620 px, grupisane kartice i redovi s oznakom lijevo i vrijednošću ili kontrolom desno.
- Kada se otvore Postavke, sidebar prelazi u **podnavigaciju** (`sidebar.tsx`, `settingsSections`). Ima strelicu „Nazad na početnu”, naslov „Postavke”, sekcije Profil, AI nalog, Modeli, Sistem i Poslovi, te dugme „Nazad na početnu” na dnu.
- **Profil:** ime prikaza, izgled i zadani jezik transkripcije. Jezik se pamti lokalno i koristi kao zadani u koraku 1. Prikazuje se i lokalna pohrana.
- **AI nalog:** status Codex CLI-ja i ChatGPT prijave, ponovna provjera i objašnjenje kako se troši limit pretplate.
- **Modeli:** preuzimanje i uklanjanje Whisper modela. Zamjenjuje staru stranicu postavki iz `speech.tsx`.
- **Sistem:** CPU, RAM, GPU, FFmpeg, alignere i diarizaciju. **Poslovi:** globalni red poslova.

## 4. Tok od projekta do objave

> **Ažurirano 22. 11. 2026:** projekat se sada otvara u editoru preko cijelog ekrana s plutajućim menijem koraka 1–5 (vidi progress.md, „Novi editor projekta”). Tabela ispod opisuje backend svakog koraka. Stare stranice `speech.tsx`, `review.tsx`, `analysis.tsx` i `exports.tsx` zamijenjene su panelima u `steps.tsx`. Promptovi su u [ai-prompts.md](ai-prompts.md).

| Korak | Stranica | Šta korisnik radi | Implementacija |
|---|---|---|---|
| 1 · Titlovi | `speech.tsx` | Pokreće lokalnu transkripciju cijelog snimka. Zadani jezik je bosanski, a za snimke od 45–60 min preporučen je Large-v3. Gleda preview: video sa živim titlom i klikabilnu listu segmenata. | Postojeći `speech.py` (Faster-Whisper ili WhisperX) i nova komponenta `TranscriptPreview` |
| 2 · Revizija titlova | `review.tsx` | Brzo ručno uređuje titlove (podjela, spajanje, vrijeme, SRT uvoz) **ili** ih šalje na AI reviziju. Prijedloge vidi kao diff po riječima (crveno obrisano, zeleno dodano) s razlogom i vremenom. Može prihvatiti ili odbaciti pojedinačnu izmjenu, „Prihvati sve” ili „Odbaci sve”. | `api/studio/review.py`: posao `review` kroz Codex CLI s JSON shemom i serijama od 120 segmenata. Prijedlog se čuva samo ako navodi postojeći segment s tačnim originalnim tekstom. Prijedlozi su stavke `revision`. `POST /review/apply` primjenjuje samo prijedloge čiji se original još podudara. Vremena riječi ostaju ako se broj riječi ne promijeni. |
| 3 · Transkript i prijedlozi | `analysis.tsx` | Preuzima kompletan transkript kao **.docx**, .txt ili .srt, s pasusima od oko 60 s i vremenskim oznakama. Šalje titlove Codexu da predloži najbolje dijelove i naslove: Reels 15–90 s ili duži video 3–10 i 5–15 min za YouTube i Facebook. | `GET /api/projects/{id}/transcript.docx\|txt` pravi minimalni OOXML bez nove zavisnosti. Postojeća analiza (`analysis.py`) radi s novim rasponima. |
| 4 · Reels editor | `editor.tsx` | Dodaje prijedloge u montažu i podešava granice, crop ili kadar 9:16, layere (tekst, naslov, donja traka, logo, pravougaonik i novi **gradijent**), **intro** i **outro**. Titlovi se iscrtavaju povrh svega. | `editor.py`: layer `gradient`, polja `intro` i `outro` u isječku i upload video resursa do 400 MB uz ffprobe provjeru. `graphics.py` iscrtava gradijent u previewu i renderu. `render.py` (`attach_bumpers`) spaja intro, reel i outro, normalizuje veličinu, fps i audio te pomjera SRT za trajanje intra. Ugrađena odjava „Hvala na gledanju“ koristi `apps/api/studio/resources/outro.mp4`. |
| 5 · Export i objava | `exports.tsx` | Renderuje finalni MP4 i SRT. Za svaki finalni export ima panel „Objava na mrežama” za Instagram, Facebook, YouTube Shorts i TikTok: pripremljeni naslov, opis i hashtagovi, „Kopiraj tekst” i „Otvori objavu”. | Tekst dolazi iz Codex prijedloga (`social`). |

### Potrošnja limita

Revizija i prijedlozi koriste `codex exec` s korisnikovom **ChatGPT prijavom**. To troši limit pretplate, a ne API kredit. `OPENAI_API_KEY` i `CODEX_API_KEY` se namjerno uklanjaju iz okruženja procesa. Šalje se samo tekst titlova, uz izričit pristanak (checkbox) za svako slanje. Ponovni pokušaj iz reda poslova traži novu potvrdu.

## Provjere

- `scripts/test-windows.ps1`: 31 prošlo i 2 preskočena. Preskočena su ista dva testa kao ranije, koji čekaju pristanak za stvarno slanje Codexu.
- Novi `apps/api/tests/test_workflow_steps.py` provjerava:
  - čišćenje AI prijedloga (pogrešan original, nepostojeći segment i izmjena bez razlike se odbacuju) i primjenu;
  - zadržavanje vremena riječi;
  - .docx i .txt transkript;
  - render s gradijentom, introm i ugrađenim outrom. Dužina mora biti veća od 9,5 s, a SRT mora biti pomjeren za 7 s.
- `npm run build` je uspješan.
- `windows-smoke.mjs` prolazi sa novim koracima i provjerava podnavigaciju postavki, diff revizije i „Prihvati sve”.
- `studio-smoke.mjs` prolazi.

## Blokeri i otvorena pitanja

1. **Direktna objava na mreže.** Automatska objava na Facebook i Instagram (Meta Graph API, Business ili Creator nalog i App Review), YouTube (Data API v3, OAuth i Google verifikacija za `youtube.upload`) i TikTok (Content Posting API i audit aplikacije) traži registrovane developerske aplikacije i OAuth tokene vlasnika naloga. Zato korak 5 zasad priprema tekst i otvara službenu stranicu za upload. Za direktnu objavu trebaju pristupi tim developerskim portalima.
2. **Stvarna AI revizija nije pokrenuta nad pravim govorom.** Shema, validacija i primjena su testirane lažnim Codex odgovorom. Stvarni poziv traži pristanak za slanje teksta, prema AGENTS.md. Prijedlog: pokrenuti reviziju na `apps/api/tests/fixtures/editing-example.srt` uz izričito odobrenje.
3. **Font sa Google Fonts CDN-a.** Aplikacija je lokalna. Bez interneta UI prelazi na Segoe UI. Ako treba potpuno offline rad, Outfit 300 i 400 (`.woff2`) mogu se spakovati u `apps/web/public`. Licenca je OFL.
4. **Svijetla tema.** Referenca ima Light, Dark i System, ali je cijeli UI pisan za tamnu paletu sa dosta fiksnih boja. Postavke zato zasad nude samo tamnu temu. Svijetla tema je zaseban zadatak: tokenizacija boja u `style.css`, `studio.css` i `editor.css`.
5. **Model i trajanje revizije.** SRT predavanja od 60 minuta ima oko 25–35k tokena, pa ide u **jednom** Codex pozivu. Serije imaju najviše 3000 segmenata, a timeout je 30 minuta. Model i reasoning effort biraju se u aplikaciji (vidi ispod), ne kroz env varijable.
6. **Katalog modela zavisi od verzije Codex CLI-ja.** Instalirani CLI 0.142.5 prijavljuje GPT-5.5, gpt-5.4, GPT-5.4-Mini, gpt-5.3-codex i gpt-5.2. Novije modele (npr. Sol, Terra, Astra) donosi tek `codex update`, nakon čega se u Postavkama klikne „Osvježi”.

## Izbor AI modela i verzije transkripta (dopuna)

### Model i effort

- **Globalno.** Postavke → AI nalog → „Zadani AI model” (model + reasoning effort). Čuva se u `settings.json` u lokalnoj pohrani (`studio/settings.py`, `GET/PUT /api/settings`).
- **Po projektu.** U koracima 2 i 3, „AI model za ovaj projekat”, s opcijom „Globalno · …” za nasljeđivanje. Čuva se kao `preferences/ai` (`PUT /api/projects/{id}/ai`).
- **Prioritet.** Projekat ima prednost nad globalnom postavkom, a globalna nad zadanim modelom CLI-ja. Izabrani model i effort upisuju se u argumente posla, pa ponovni pokušaj koristi isti izbor.
- **Katalog.** Dolazi iz `codex debug models` (`GET /api/codex/models`, keš 10 min, `?refresh=true`). Prikazuju se modeli s `visibility=list` i njihovi podržani effort nivoi. Lista zato uvijek odgovara pretplati i verziji CLI-ja.
- **Env varijable.** `REELS_CODEX_MODEL` i `REELS_CODEX_EFFORT` više se ne koriste.

### Verzije transkripta

- **Whisper.** Svaka transkripcija je zasebna verzija sa `source: whisper` i `label` (npr. „Faster-Whisper Large-v3”). Korak 1 prikazuje „Transkribovao: …” ili „Poboljšao: …” i oznaku „ručno uređeno”.
- **Codex.** Svako AI poboljšanje (korak 2, „Poboljšaj s AI (nova verzija)”) pravi **novu verziju** (`source: codex`, oznaka „Codex · model · effort”). Ona sadrži sve prihvaćene validne izmjene i čuva vremena riječi kad se broj riječi ne mijenja. Pojedinačni prijedlozi za trenutno aktivne titlove ostaju dostupni za prihvatanje jedan po jedan.
- **Aktivni titlovi.** `transcript/edited` pamti iz koje verzije potiču (`version`) i jesu li ručno mijenjani (`modified`).
- **Poređenje.** Panel „Verzije transkripta” poredi bilo koje dvije verzije ili verziju s aktivnim titlovima, kao diff po riječima segment po segment.
- **Izbor verzije.** „Nastavi s ovom” (`POST /versions/{id}/activate`) postavlja verziju kao aktivne titlove za prijedloge, reels i export i briše stare prijedloge dijelova. Prije zamjene ručno uređenih titlova traži potvrdu.
- **Brisanje.** „Obriši” uklanja neaktivnu verziju.

### Provjere

- `test_versions_compare_and_activate` i `test_ai_settings_global_and_project`.
- Proširen `test_review_cleaning_and_apply`.
- `windows-smoke.mjs`: poređenje, „Nastavi s ovom” i oznaka porijekla.
- Backend: 33 prošlo, 2 preskočena zbog pristanka.
- Build, `studio-smoke.mjs`.

## Postavke · AI nalog i Poslovi (dopuna)

- **Zadani AI model** i **Nivo razmišljanja** su zasebni redovi. Opis svakog reda je u tooltipu uz ikonicu (prikazuje se na hover i fokus tastaturom). Nivoi su sortirani: Nisko, Srednje, Visoko, Ekstra visoko, Maksimalno (ako ga model podržava).
- **Dostupni modeli** se prikazuju kao tagovi koji se prelamaju. Dugme „Osvježi” ima fiksnu širinu od 96 px i ne prelama tekst.
- **ChatGPT nalog.** „Prijavi se” pokreće službeni `codex login` (`POST /api/codex/login`), koji otvara ChatGPT prijavu u browseru. Status se automatski provjerava dok prijava traje. Ako se browser ne otvori, prikazuje se dugme „Otvori prijavu” s URL-om iz CLI-ja. Proces se gasi nakon 10 minuta. „Odjavi se” pokreće `codex logout`. Testovi nikad ne pokreću stvarnu prijavu ni odjavu, nego provjeravaju samo stanje (`GET /api/codex/login`).
- **Poslovi.** Svaki posao je red sa nazivom, projektom, statusom, trajanjem, zadnjom linijom loga i progress barom. Boja bara prati status: plavo u toku, zeleno završeno, crveno greška. Dugmad su Prekini, Pokušaj ponovo i Detalji (log). Postavke prikazuju poslove svih projekata (`/api/events?all=true`, najviše 200), a stranice projekta samo poslove tog projekta.

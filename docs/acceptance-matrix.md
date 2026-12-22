# Matrica prihvatanja

**Potvrđeno 21 od 21 (100%).** Završna provjera na Windowsu povezuje stvarni lokalni Medium, odobreni SRT, službeni Codex CLI i finalni FFmpeg export. Backend moduli u tabeli nalaze se u `apps/api/studio`, komponente u `apps/web/src`, a imenovani pytest testovi u `apps/api/tests`. Browser provjera je u `apps/web/tests/windows-smoke.mjs`. Evidencija testnih scenarija i uslova je u [testing.md](testing.md).

| # | Kriterij | Status | Implementacija i dokaz |
|---|---|---|---|
| 1 | Pokrenuti aplikaciju lokalno na Windows 11. | Potvrđeno | scripts/setup-windows.ps1, scripts/start-windows.ps1, studio/launch.py · Windows 11 26H2, / HTTP 200 |
| 2 | Kreirati projekat. | Potvrđeno | studio/api.py · test_roundtrip |
| 3 | Učitati video od približno jednog sata. | Potvrđeno | studio/api.py, media.py · scripts/large-import-test.py, 3600 s, 2.147.536.475 B, SHA-256 i porast vršnog RSS-a 20,1 MiB |
| 4 | Odabrati bosanski jezik. | Potvrđeno | speech.py, speech.tsx · test_options |
| 5 | Testirati dostupne Whisper profile na kratkom segmentu. | Potvrđeno | speech.py, inference.py · test_real_installed_models obradio je govorni uzorak dostupnim Faster-Whisper Medium na CPU-u. |
| 6 | Odabrati model za kompletnu transkripciju. | Potvrđeno | speech.tsx, speech.py · test_options sprema i ponovno čita svaki profil |
| 7 | Dobiti i preuzeti SRT. | Potvrđeno | speech.py, subtitles.py · test_real_installed_models preuzeo je stvarni SRT sa dva segmenta govora, od 0,000 do 6,640 s. |
| 8 | Pregledati i ispraviti titlove. | Potvrđeno | speech.tsx, subtitles.py · test_srt uvoz, izmjena i ponovno preuzimanje |
| 9 | Poslati SRT Codex CLI-ju na analizu uz vlastitu ChatGPT prijavu i pristanak. | Potvrđeno | analysis.py · test_live_codex uspješno je analizirao tri odobrena bosanska titla kroz Codex CLI 0.169.1 uz postojeću ChatGPT prijavu. test_full_workflow provjerava sadržaj SRT-a prije slanja. |
| 10 | Dobiti stvarne prijedloge Reels isječaka sa naslovima i tačnim vremenskim oznakama. | Potvrđeno | analysis.py · test_live_codex provjerio je stvarni naslov, doslovan citat, izvorne segmente i vremena. test_full_workflow odabrao je prijedlog „Kako provjeriti montažu prije objave” (0,000–7,000 s) i izvezao ga. |
| 11 | Pregledati predložene isječke. | Potvrđeno | analysis.tsx · windows-smoke.mjs pretražuje i reproducira testne prijedloge |
| 12 | Odabrati jedan ili više isječaka. | Potvrđeno | clips.py, analysis.tsx · test_select_suggestions bira dva prijedloga u istoj transakciji |
| 13 | Ručno prilagoditi početak i kraj. | Potvrđeno | editor.tsx, editor.py · test_edit_reopen_overlay mijenja obje granice |
| 14 | Pretvoriti horizontalni video u vertikalni 9:16. | Potvrđeno | render.py, editor.tsx · windows-smoke.mjs izvor 320×180 → stvarni H.264 od 1080×1920 |
| 15 | Ručno odrediti koji dio horizontalnog kadra ostaje vidljiv. | Potvrđeno | editor.tsx, render.py · windows-smoke.mjs očitava plavi/desni i crveni/lijevi kadar te poredi MP4 |
| 16 | Dodati logo, tekst i druge podržane layere. | Potvrđeno | graphics.py, editor.py · test_batch_preview_final potvrđuje logo i tekst na izlaznim pikselima |
| 17 | Dodati i stilizovati titlove. | Potvrđeno | graphics.py, subtitles.py · test_batch_preview_final provjerava obojene titlove i relativni SRT |
| 18 | Vidjeti interaktivni preview. | Potvrđeno | editor.tsx, graphics.py · windows-smoke.mjs provjerava promjenu boje, drag i reprodukciju |
| 19 | Renderovati kratki testni preview. | Potvrđeno | render.py · test_batch_preview_final provjerava testni MP4 od 5 s |
| 20 | Generisati finalni MP4. | Potvrđeno | render.py, exports.tsx · test_batch_preview_final i windows-smoke.mjs provjeravaju H.264, AAC, yuv420p, 1080×1920 i trajanje |
| 21 | Ponovo otvoriti projekat sa sačuvanim postavkama. | Potvrđeno | editor.py, db.py · test_edit_reopen_overlay ponovo učitava spremljen projekat |

## Tok u 5 koraka (dopuna, 21. 11. 2026.)

| # | Kriterij | Status | Dokaz |
|---|---|---|---|
| W1 | UI koristi Outfit samo u težinama 300 i 400. | Potvrđeno | index.html, style.css · `npm run build`; u CSS-u nema drugih težina |
| W2 | Sidebar se animirano sakriva i prikazuje. | Potvrđeno | home.css, main.tsx · windows-smoke.mjs koristi uvijek montiran sidebar |
| W3 | Postavke imaju podnavigaciju u sidebaru i dugme za povratak. | Potvrđeno | settings.tsx, sidebar.tsx · windows-smoke.mjs otvara Sistem i vraća se na početnu |
| W4 | AI revizija titlova uz pristanak i pojedinačno ili skupno prihvatanje. | Djelimično | review.py, review.tsx · test_review_cleaning_and_apply i windows-smoke.mjs („Prihvati sve”). Stvarni Codex poziv još čeka pristanak. |
| W5 | Kompletan transkript kao .docx i .txt. | Potvrđeno | review.py · test_transcript_documents |
| W6 | Gradijent layer, intro i outro u finalnom MP4. | Potvrđeno | graphics.py, render.py · test_gradient_and_bumpers_render |
| W7 | Direktna objava na društvene mreže. | Otvoreno | Blokirano developerskim pristupima platformi (docs/workflow.md). Zasad postoji priprema teksta i link za upload. |
| W8 | Izbor Codex modela i effort-a globalno i po projektu, iz kataloga pretplate. | Potvrđeno | settings.py, aimodel.tsx · test_ai_settings_global_and_project |
| W9 | Zasebne verzije transkripta (Whisper i Codex), poređenje i izbor verzije za nastavak. | Potvrđeno | review.py, aimodel.tsx · test_versions_compare_and_activate, windows-smoke.mjs |
| W10 | Otvoren projekat je editor preko cijelog ekrana (gornja traka, plutajući meni s ikonama i tooltipom, stage, off-canvas panel, timeline), bez podnavigacije u sidebaru. | Potvrđeno | studio.tsx, steps.tsx, project.css, main.tsx · windows-smoke.mjs (nema `aside.sb` ni `.sb-modules`), studio-smoke.mjs |
| W11 | Korak 1: izbor Whisper modela i jezika, cijeli video ili raspon s timeline-a, tok obrade uživo. | Djelimično | speech.py (`range_start`/`range_end`, spajanje s titlovima van raspona), steps.tsx `GeneratePanel` · windows-smoke.mjs bira model i raspon. Stvarni Whisper nad rasponom nije pokrenut u ovom testu. |
| W12 | Korak 3: AI dorada svih titlova, raspona ili odabranog titla; razmišljanje modela uživo; rješavanje poboljšanja pojedinačno ili sve odjednom na karticama i timeline-u. | Djelimično | review.py (`ids`), analysis.py (`--json` i `event_text`) · test_partial_review_sends_only_selected_segments, test_codex_event_lines, windows-smoke.mjs. Stvarni Codex poziv čeka pristanak. |
| W13 | Korak 4: svi prijedlozi kao kartice (prvi kadar, od–do, naslov, opis) s filterima dužine, pretragom i sortiranjem; nove generacije se dodaju postojećim; uklanjanje prijedloga; „Pogledaj” pušta samo taj isječak u modalu; panel ima samo kontrole za generisanje. | Potvrđeno | gallery.tsx, steps.tsx `HighlightsPanel`, subtitles.py/review.py/worker.py (prijedlozi se više ne brišu) · test_suggestions_are_kept_and_curated, windows-smoke.mjs („PASS step 4 gallery…”) |
| W14 | Korak 5: svi generisani reelsi projekta, generisanje i priprema objave (Instagram, Facebook, TikTok, YouTube). | Potvrđeno | steps.tsx `PublishPanel` · windows-smoke.mjs (render 1080×1920 i TikTok link) |
| W15 | Dokumentovani promptovi za doradu i highlights te alat za testiranje izvan aplikacije. | Potvrđeno | docs/ai-prompts.md, scripts/codex-prompt.py · test_codex_event_lines (`build_prompt`) |
| W16 | Reels editor koristi isti shell kao koraci 1–5 (gornja traka, meni s koracima i povratkom, off-canvas panel, isti `.cs-timeline` s trakama za intro/reel/outro, layere, titlove i prijedloge); produžavanje reelsa (+5 s, trim na timeline-u), undo/redo i autosave. | Potvrđeno | studio.tsx, reel.tsx, reels.css · test_suggestions_are_kept_and_curated (kraj 6,5 s prihvaćen, 60 s odbijen), windows-smoke.mjs (crop pikseli, layer drag, perzistencija, MP4 1080×1920); test_layer_order_decides_what_is_in_front, windows-smoke.mjs (redoslijed layera, sakrivanje, prikaz kao u renderu) |
| W17 | Zajednička biblioteka za intro, outro, overlay slike i fontove, dodavanje u reels i layere preko videa. | Potvrđeno | catalog.py, migracija 0003_catalog, reel.tsx `LibraryPanel`/`LayersPanel` · test_shared_library, windows-smoke.mjs (outro iz biblioteke na timeline-u) |
| W18 | Stilski obrasci titlova (pilula, podvlačenje, pop riječ, karaoke, velika slova, boje obruba i sjene) jednaki u previewu i FFmpeg renderu. | Potvrđeno | captions.tsx, graphics.py, editor.py · test_caption_patterns, studio-smoke.mjs (preset), windows-smoke.mjs (dekodirani kadar = preview) |
| W19 | Titlovi izmijenjeni AI doradom ili ručno i dalje ističu riječ po riječ uz zvuk: nepromijenjene riječi zadržavaju vrijeme iz Whispera, nove dobijaju vrijeme između susjeda, a titlovi bez vremena riječi (SRT, ranije AI izmjene) dobijaju procjenu po dužini riječi u previewu i renderu. | Potvrđeno | subtitles.py `retime`/`timed_words`, review.py `retext`, graphics.py `caption_at`, captions.tsx `retime`/`captionAt` · test_ai_edited_captions_keep_word_by_word_timing, test_retext_keeps_word_timing_for_karaoke |

## Electron
| Kriterij | Status | Dokaz |
|---|---|---|
| Izolacija prozora, CPU render i SRT u razvojnom Electronu | PASS | DESKTOP=dev, tests/studio-smoke.mjs i tests/windows-smoke.mjs u apps/web, output/dev.log i output/dev-retest.log |
| Svi instalirani ciljevi | Otvoreno | docs/qa/UI_CONTROLS.csv i MIGRATION_PROGRESS.md |
| Instalirani Windows x64 0.1.2 na razvojnom računaru, ponovna instalacija, UI i mediji | Djelimično | output/012-*.log, docs/qa/UI_CONTROLS.csv |
| Windows CPU Medium, puna i ograničena transkripcija | PASS | DESKTOP postavljen na instalirani exe, node apps/web/tests/asr-desktop.mjs |
| Windows prekid pri unosu i izvozu, vraćanje, odbacivanje i čuvanje kopije | PASS | EXIT_CASES=1, node apps/web/tests/lifecycle.mjs, output/012-exit.log |
| macOS arm64 i x64 | BLOCKED | Potrebni lokalni Mac računari |
| Preuzimanje Medium, prekid na početku, ponavljanje, lokalna obrada i uklanjanje u zasebnoj testnoj bazi 0.1.2 | PASS | output/012-model.log, jednokratno odobreni model-download.mjs |
| Pomjeranje galerije, format, predložak, kopiranje i uređivanje slojeva 0.1.4 | PASS | output/014-windows-smoke.log |
| Windows otvaranje, spremanje, potvrda zamjene SRT, izbor foldera 0.1.4 | PASS | output/014-native.log |
| 0.1.10 nadogradnja, sadržaj paketa, očuvanje projekta | PASS | output/0110-retained.log, 0110-files.log i docs/qa/QA_REPORT.md |
| 0.1.10 editor, slojevi, titlovi, pojedinačni i grupni izvoz | PASS | output/0110-windows-smoke.log, 0110-studio.log, 0110-style.log i 0110-publish.log |
| 0.1.10 prekid rendera, ponovni pokušaj i provjera jedinog izlaza | PASS | output/0110-lifecycle.log |
| 0.1.10 Windows UI matrica | Djelimično | 443 PASS, 15 BLOCKED, 5 NOT RUN od 463, docs/qa/UI_CONTROLS.csv i MISSING_IDS.md |
| Potpuna vizuelna podudarnost, fizičko skaliranje, potpisana distribucija | Otvoreno | docs/qa/VISUAL_COMPARISON.md i docs/DESKTOP_RELEASE.md |
| Kvar radnika, izvor samo za čitanje, 10 izvoza i A/V oznake | PASS | output/0110-render-recovery.log |
| Oštećeni model, ponavljanje, offline CPU i uklanjanje | PASS, simuliran izvor | output/0110-model-loopback.log |
| Nedostajući FFmpeg i simulirani EACCES i ENOSPC pri izvozu | PASS, API | output/0110-fault-full.log |
| Windows 11 x64 0.1.11 | Djelimično | 456 PASS od 463 uključujući 16 sa simuliranim servisima, 2 BLOCKED, 5 NOT RUN, docs/qa/UI_CONTROLS.csv |
| 0.1.11 prijava, pristanak i ažuriranja | PASS za simulirane scenarije | output/0111-provider-controls.log i 0111-update-controls.log |
| 0.1.11 skaliranje i nestanak monitora | Djelimično | Simulacija, output/0111-display-3.log, prethodni GPU zapis opisan u docs/qa/VISUAL_COMPARISON.md |
| Nedostajući alati pri pokretanju | PASS u nepotpunoj probnoj kopiji | output/0111-missing-2.log |

Detaljne rezultate po izdanju čuva [dnevnik migracije](../MIGRATION_PROGRESS.md). Za aktuelne komande, ograničenja i rezultate pogledajte [Windows QA](qa/QA_REPORT.md).

### 0.1.18 · potvrda automatskog izbora

- Novi korisnički profil na RX 5700 XT automatski koristi AMD AMF i Optimizovano. Ručni izbor CPU-a ostaje sačuvan. output/0118-publish.log potvrđuje direktni i grupni izvoz, 0118-amf-sync.log sva četiri AMF profila, 0118-render-recovery.log tri CPU izvoza. Simulirani nedostupan uređaj i drajver te stvarno ponavljanje kodiranja na x264 nakon namjerno izazvane greške potvrđeni u apps/api/tests/test_render.py.
- API 52 prošlo, dva mrežna testa preskočena. Build, web i svih 15 instaliranih Windows grupa prošli. Matrica 462/469 s ranijih sedam otvorenih stavki. Uklonjena probna instalacija, potvrđen testni izvor. Lokalni nepotpisani instalacijski paket ostaje u output/distribution. Detalji u docs/qa/QA_REPORT.md.

### Održavanje testova

- Uz STUDIO_SHOTS postavljen na izdvojenu mapu, `node apps/web/tests/studio-smoke.mjs` sačuvao je tri PNG datoteke i uklonio testni profil iz Windows Temp. Upoređen je popis reels-studio-* mapa prije i poslije testa. Produkcijski build je prošao. Windows API testovi imaju 52 prolaza i dva preskočena mrežna testa.

### 0.1.19 · Samostalna biblioteka

- Grafike, font s licencom i odjava nalaze se u apps/api/studio/resources. Generator je scripts/build-library.py. Stari folderi ostaju za korisničku arhivu, bez zavisnosti u kodu i pakovanju. Ranije uvezene kopije u projektima ostaju očuvane. Direktna referenca builtin:outro sada koristi novu odjavu.
- Windows provjera ima 54 API prolaza, 2 preskočena mrežna testa, 10 prolaza u kopiji bez starih foldera, produkcijski build i web test. Instalirane grupe studio, library-smoke i publish prošle su zajedno. Devet poređenja osnovnog ekrana identično je 0.1.18. Upute i dokazi su u docs/qa/QA_REPORT.md. Uklanjanje starih foldera čeka korisničku arhivu.

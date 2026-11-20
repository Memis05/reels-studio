# Matrica prihvatanja

| # | Kriterij | Status | Implementacija i dokaz |
|---|---|---|---|
| 1 | Pokrenuti aplikaciju lokalno na Windows 11. | Potvrđeno | scripts/start-windows.ps1, studio/main.py · Windows build 26300, GET / HTTP 200 |
| 2 | Kreirati projekat. | Potvrđeno | studio/api.py · test_roundtrip |
| 3 | Učitati video od približno jednog sata. | Potvrđeno | studio/media.py · test_hour_import, FFprobe 3600 s |
| 4 | Odabrati bosanski jezik. | Potvrđeno | speech.py, speech.tsx · test_options |
| 5 | Testirati dostupne Whisper profile na kratkom segmentu. | Čeka model | speech.py, inference.py · test_real_installed_models preskočen |
| 6 | Odabrati model za kompletnu transkripciju. | Potvrđeno | speech.tsx, speech.py · test_options sprema i ponovno čita svaki profil |
| 7 | Dobiti i preuzeti SRT. | Djelimično | subtitles.py · test_srt potvrđuje izvoz; SRT iz stvarnog govora čeka model |
| 8 | Pregledati i ispraviti titlove. | Potvrđeno | speech.tsx, subtitles.py · test_srt uvoz, izmjena i ponovno preuzimanje |
| 9 | Poslati SRT Codex CLI-ju na analizu uz vlastitu ChatGPT prijavu i pristanak. | Čeka pristanak | analysis.py · test_consent blokira slanje, codex login status prijavljen |
| 10 | Dobiti stvarne prijedloge Reels isječaka sa naslovima i tačnim vremenskim oznakama. | Čeka live analizu | analysis.py · test_schema_grounding_dedupe provjerava shemu, kontekst i granice |
| 11 | Pregledati predložene isječke. | Potvrđeno | analysis.tsx · windows-smoke.mjs pretražuje i reproducira testne prijedloge |
| 12 | Odabrati jedan ili više isječaka. | Potvrđeno | clips.py, analysis.tsx · test_select_suggestions bira dva prijedloga u istoj transakciji |
| 13 | Ručno prilagoditi početak i kraj. | Potvrđeno | editor.tsx, editor.py · test_edit_reopen_overlay mijenja obje granice |
| 14 | Pretvoriti horizontalni video u vertikalni 9:16. | Potvrđeno | render.py · test_batch_preview_final provjerava 270×480 (9:16) iz 320×180 |
| 15 | Ručno odrediti koji dio horizontalnog kadra ostaje vidljiv. | Potvrđeno | editor.tsx, render.py · windows-smoke.mjs očitava plavi/desni i crveni/lijevi kadar te poredi MP4 |
| 16 | Dodati logo, tekst i druge podržane layere. | Potvrđeno | graphics.py, editor.py · test_batch_preview_final potvrđuje logo i tekst na izlaznim pikselima |
| 17 | Dodati i stilizovati titlove. | Potvrđeno | graphics.py, subtitles.py · test_batch_preview_final provjerava obojene titlove i relativni SRT |
| 18 | Vidjeti interaktivni preview. | Potvrđeno | editor.tsx, graphics.py · windows-smoke.mjs provjerava promjenu boje, drag i reprodukciju |
| 19 | Renderovati kratki testni preview. | Potvrđeno | render.py · test_batch_preview_final provjerava testni MP4 od 5 s |
| 20 | Generisati finalni MP4. | Potvrđeno | render.py · test_batch_preview_final provjerava H.264, AAC, yuv420p i 6 s |
| 21 | Ponovo otvoriti projekat sa sačuvanim postavkama. | Potvrđeno | editor.py, db.py · test_edit_reopen_overlay ponovo učitava spremljen projekat |

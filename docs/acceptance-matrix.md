# Pokrivenost funkcija

Svaki red navodi gdje se funkcija provjerava. Rezultati zavise od lokalnog okruženja i dostupnosti modela. [Komande za testiranje](testing.md).

| Funkcija | Provjera |
|---|---|
| Kreiranje, uvoz i ponovno otvaranje | `apps/api/tests/test_foundation.py`, `apps/api/tests/test_library.py` |
| Brisanje projekta i njegovih fajlova | `apps/api/tests/test_foundation.py` |
| Formati, zvuk i kompatibilne kopije | `apps/api/tests/test_formats.py`, `apps/api/tests/test_compatibility.py` |
| Izbor GPU ili CPU dekodera za pregled | `apps/api/tests/test_stream.py`, `apps/web/tests/decoder.mjs` |
| Transkripcija i SRT | `apps/api/tests/test_speech.py`, `apps/web/tests/asr-desktop.mjs` |
| Unos raspona i desni klik na timeline-u | `apps/web/tests/windows-smoke.mjs`, `apps/web/tests/asr-desktop.mjs` |
| Tekst titlova u reelsu, brzina slušanja i unos vrijednosti klizača | `apps/web/tests/windows-smoke.mjs` |
| Povlačenje timeline-a mišem | `apps/web/tests/windows-smoke.mjs`, `apps/web/tests/studio-smoke.mjs` (`DRAG_CASES`) |
| AI prijedlozi i obrada titlova | `apps/api/tests/test_analysis.py`, `apps/api/tests/test_workflow_steps.py` |
| Biblioteka, kadar, slojevi i titlovi | `apps/api/tests/test_reels.py`, `apps/api/tests/test_timeline.py`, `apps/web/tests/windows-smoke.mjs` |
| CPU, AMD AMF, red poslova i oporavak | `apps/api/tests/test_render.py`, `apps/web/tests/render-recovery.mjs` |
| Electron, vlastita naslovna traka i Windows dijalozi | `apps/web/tests/native.mjs`, `apps/web/tests/lifecycle.mjs` |
| Ažuriranja | `apps/web/tests/updates.mjs`, `apps/web/tests/update-controls.mjs` |
| Licenca u Windows paketu | Nakon raspakovanog builda u PowerShellu pokrenite `git diff --no-index --exit-code -- LICENSE output/distribution/win-unpacked/resources/runtime/Reels-Studio-AI-LICENSE.txt`. Očekivani izlazni kod je 0. |
| Vodič za prvi reel | Otvoriti [README](../README.md), provjeriti prikaz editora i pratiti korake sa [testnim SRT-om](../apps/api/tests/fixtures/editing-example.srt) i vlastitim snimkom. |

Testovi na stvarnom AMD uređaju zahtijevaju podržan drajver. Mrežni testovi i provjere potpisanih paketa zahtijevaju zasebne uslove.

Za provjeru raspakovanog Windows izdanja nakon `npm.cmd run unpacked --prefix apps/web` postavite `$env:DESKTOP=(Resolve-Path 'output/distribution/win-unpacked/Reels Studio AI.exe').Path` i pokrenite `node apps/web/tests/studio-smoke.mjs`. Provjerite i prisustvo licenci projekta, Outfita i Blinkera pod `resources/runtime`.

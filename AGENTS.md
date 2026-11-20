# Reels Studio AI
Počni s dokumentima REELS_STUDIO_AI_SPEC.md, docs/progress.md i docs/acceptance-matrix.md. Poštuj postojeće CaptionForge i ReelsPipeline alate.

- Aplikacijski kod je u apps/api/studio i apps/web/src. Ulazi su studio.main, studio.launch i main.tsx.
- Poslije izmjena pokreni scripts/test-windows.ps1 i produkcijski frontend build. Za promjene editora ili renderera pokreni i node apps/web/tests/windows-smoke.mjs.
- Testovi koriste zaseban privremeni storage. Postojeće modele mogu samo čitati iz lokalne biblioteke. Testni umjetni mediji i kandidati pripadaju isključivo testnoj bazi.
- Velika preuzimanja inicira korisnik. Codex može dobiti samo vremenski označeni tekst za koji je korisnik dao pristanak. Provjera prijave koristi službeni CLI. Fiksni tekst za test odobrenog slanja je apps/api/tests/fixtures/editing-example.srt. U tom režimu završni test provjerava podudaranje uređenog SRT-a s ovim fajlom prije mrežne analize.
- Svaki potvrđeni kriterij mora imati ponovljiv dokaz. Preskočeni test ostaje otvoren. Poslije provjerene cjeline ažuriraj matricu i napredak te napravi lokalni commit.
- U Git pohranjuj izvorni kod, skripte, specifikaciju i dokumentaciju. Modele, nove korisničke medije, baze, tokene i privremene rezultate drži izvan repozitorija.

# Testiranje na Windowsu

Pokrenite testove iz korijena projekta nakon [pripreme okruženja](installation.md). Potrebni su FFmpeg, FFprobe i Chrome ili Chromium. Ako se preglednik nalazi na drugoj lokaciji, postavite varijablu `REELS_BROWSER` na njegovu izvršnu datoteku.

```powershell
.\apps\api\tests\test-windows.ps1
npm.cmd run build --prefix apps/web
node --test apps/web/tests/updates.mjs
node apps/web/tests/windows-smoke.mjs
```

API testovi koriste privremenu bazu. Testovi govora koriste zasebne testne snimke, engleski Windows glas i već instalirane modele ako su dostupni. Za testove koji šalju tekst vanjskom servisu potrebni su zaseban pristanak i prijava. Prije pokretanja provjerite sadržaj [testnog SRT-a](../apps/api/tests/fixtures/editing-example.srt). Preskočeni testovi ostaju neprovjereni.

Test editora pokreće lokalni servis sa sintetičkim medijima i provjerava uređivanje, titlove, pregled i dekodiranje MP4 izvoza. Za Electron iz razvojne kopije postavite `$env:DESKTOP='dev'` prije pokretanja testa. Za test lokalne instalacije upotrijebite apsolutnu putanju do njene izvršne datoteke. Nakon provjere uklonite varijablu pomoću `Remove-Item Env:DESKTOP`.

Za izbor dekodera pokrenite `node apps/web/tests/decoder.mjs`. Test simulira neispravan GPU prikaz i provjerava tačan broj kadra poslije premotavanja. Za stvarni snimak koji GPU prikazuje pogrešno postavite `$env:SOURCE` na isječak do 90 sekundi.

Za provjeru registracije kontrola pokrenite `node apps/web/tests/inventory.mjs --validate`. Lokalni rezultati se zapisuju u `output/qa`. Za pokrivenost po funkcijama pogledajte [matricu](acceptance-matrix.md).

# Stanje projekta

## Windows x64 · 0.1.19

Electron pokreće lokalni API i editor. Ugrađeni resursi i font dostupni su u `apps/api/studio/resources`. Korisnički projekti i težine modela čuvaju se zasebno. Automatski izbor enkodera provjerava AMD AMF prije upotrebe i po potrebi prelazi na CPU.

## Pokretanje i održavanje

- [Instalacija i pakovanje](installation.md) opisuju pokretanje iz izvornog koda i izradu lokalnog instalera.
- [Testovi](testing.md) koriste privremene podatke. Pomoćne skripte se nalaze uz testove koje opslužuju.
- [Matrica](acceptance-matrix.md) povezuje funkcije s provjerama.

Lokalni Windows instaler je nepotpisan. Prije javne distribucije binarnog paketa treba provjeriti sve uključene komponente, licence i potpise. macOS izdanje nije potvrđeno.

## Provjera nakon čišćenja repozitorija

Na Windowsu je prošlo 54 API testa. Dva testa koja šalju tekst vanjskom servisu su preskočena. Prošli su produkcijski build, testovi ažuriranja, web editor, Windows dijalozi, lokalna transkripcija i oporavak. Raspakovani Electron paket s priloženom licencom izvezao je osam sekundi videa u rezoluciji 1080×1920, 25 fps, sa zvukom AAC. NSIS instaler nije ponovo izrađen u ovoj provjeri.

## Licenca projekta

[Licenca Reels Studio AI 1.0](../LICENSE) dopušta naplatu montaže i monetizaciju dopuštenog sadržaja. Komercijalizacija softvera i naplata pristupa njegovim funkcijama su zabranjene. Prije dijeljenja paketa provjerite da ugrađena licenca odgovara trenutnoj verziji u repozitoriju.

## Vodič za prvi reel

[README](../README.md) prikazuje editor na primjeru s generisanim pejzažom. Provjereno je 28 lokalnih referenci u README-u i vodičima za instalaciju i montažu. Produkcijski build je prošao, kao i 54 Windows API testa. Dva mrežna testa su preskočena.

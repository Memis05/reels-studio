# Stanje projekta

## Windows x64 · 0.1.19

Electron pokreće lokalni API i editor. Ugrađeni resursi i font dostupni su u `apps/api/studio/resources`. Korisnički projekti i težine modela čuvaju se zasebno. Automatski izbor enkodera provjerava AMD AMF prije upotrebe i po potrebi prelazi na CPU.

## Izgled desktop aplikacije

Prozor nema Windows okvir. Naslovnu traku s kontrolama za minimiziranje, maksimiziranje i zatvaranje crta aplikacija. Scrollbarovi su tanki i zaobljeni. Padajuće liste i akcenti koriste plavu boju aplikacije. Koraci 1 i 3 imaju sklopive sekcije sa strelicom. Korak 1 ima info ikonice za napredna polja. Titl se u koraku 2 otvara animacijom. Galerija u koraku 4 nema timeline. Na Windowsu su prošli `native.mjs`, `lifecycle.mjs` i `windows-smoke.mjs` u web i desktop režimu, kao i 54 API testa. Dva mrežna testa su preskočena.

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

## Brisanje projekta

Brisanje više ne vraća grešku 500 kada Windows privremeno drži neki fajl projekta otvorenim. Projekat se odmah uklanja iz baze, a folder se briše s ponovnim pokušajima, i kada sadrži fajlove samo za čitanje. Ako fajl ostane zaključan, brisanje se nastavlja u pozadini. Pri pokretanju aplikacija uklanja foldere projekata koji više ne postoje u bazi. Prošlo je 55 Windows API testa, uključujući test sa zaključanim fajlom. Dva mrežna testa su preskočena. Produkcijski build je prošao.

## Ikonica aplikacije

Aplikacija koristi vlastitu ikonicu umjesto Electronove. Windows instaler, deinstaler, .exe i prozor koriste `icon.ico`, a macOS paket koristi `icon.icns`. Fajlovi su u `apps/web/desktop/icons`. Pri pokretanju iz izvornog koda prozor dobija istu ikonicu, a na macOS-u i Dock. Prošlo je 55 Windows API testa, a dva mrežna testa su preskočena. Produkcijski build i Windows smoke test su prošli. Instaler nije ponovo izrađen u ovoj provjeri.

## Učitavanje u postavkama i sidebar

Vrijednosti koje se još učitavaju u postavkama prikazuju ikonicu koja se okreće umjesto tri tačke. To važi za lokalnu pohranu u profilu, Codex CLI i ChatGPT nalog, GPU, video enkoder te stranice Modeli i Sistem. Dostupni AI modeli dok se učitavaju prikazuju skeleton kartice. Opisi za GPU i video enkoder su uži, pa dropdown i vrijednost imaju više mjesta. Bedž "Lokalni studio" s ikonicom korisnika je uklonjen iz dna sidebara, a na njegovo mjesto je premještena stavka Postavke. Prošlo je 55 Windows API testa, a dva mrežna testa su preskočena. Produkcijski build, Windows smoke test i library smoke test (`DESKTOP=dev`) su prošli.

## Boje i pattern početne stranice

Gradijent na vrhu početne stranice ide od tirkizne (`#118c7d`) do pješčane boje (`#cca771`) i polako se pomjera. Na dnu stranice ista svjetlost prelazi u pattern iz `apps/web/src/assets/pattern.svg`, visok 170px i obojen istim prelazom. Pattern je izrezan na tačno 5 × 5 ponavljanja motiva, pa se pločice spajaju bez razmaka. Polako se pomjera, a uz smanjeno kretanje u sistemu ostaje miran.

Forma za novi projekat se skuplja kada se pomakne iznad vrha, a širi se tek kada je 150px ispod njega. Ranije se na dnu stranice skupljala i širila u krug: skupljanje bi skratilo stranicu, a to bi vratilo skrol. Provjera s 90 uzastopnih frejmova na dnu stranice pokazuje da forma ostaje stabilna. Prošlo je 55 Windows API testa, a dva mrežna testa su preskočena. Produkcijski build i library smoke test (`DESKTOP=dev`) su prošli.

## CPU dekodiranje kada GPU griješi

Neki HEVC snimci, na primjer s Samsung telefona, na kartici AMD Radeon RX 5700 XT prikazuju zelene mrlje, a drugi HEVC snimci na istoj kartici rade ispravno. Aplikacija zato pri otvaranju projekta provjerava stvarni prikaz. Ako se kadrovi s GPU-a ne podudaraju s CPU referencom, pregled odmah prelazi na CPU dekodiranje kroz lokalni HLS. Ne čeka se konverzija cijelog snimka. Provjera se ponavlja pri svakom pokretanju, pa vrijedi i nakon promjene drajvera ili kartice. Izvoz i dalje čita original i dekodira ga na procesoru. Pregled snimaka većih od 1920 px u ovom režimu je smanjen.

Na stvarnom snimku od 8 GB prvi dio je spreman za oko 1,2 sekunde na početku, u sredini i pri kraju. Broj kadra poslije premotavanja je tačan. Prošlo je 60 Windows API testova, a dva mrežna testa su preskočena. Prošli su i produkcijski build, `decoder.mjs` sa sintetičkim i stvarnim snimkom, `formats.mjs`, `updates.mjs` i Windows smoke test. Smoke test je prošao i s HEVC snimkom prisiljenim na CPU pregled. Instaler nije ponovo izrađen u ovoj provjeri.

## Tačan raspon za titlove

Polja **Od** i **Do** primaju minute, sekunde i milisekunde. Potvrđuju se tasterom Enter ili izlaskom iz polja. Strelice gore i dolje mijenjaju vrijednost, a može se zalijepiti i vrijeme kao `01:23.456`. Dugme pored polja uzima poziciju playheada. Ako se jedna granica pomjeri preko druge, druga se pomjera s njom, pa redoslijed unosa nije bitan. Najkraći raspon je 0,1 s.

Desni klik na timeline otvara meni sa stavkama **Postavi raspon od**, **Postavi raspon do** i **Ukloni raspon**. Meni prvo označava granicu koja je sljedeća na redu. Iz ostalih koraka postavljanje raspona otvara korak 1, a u koraku 3 bira raspon za AI doradu. Desni klik više ne pomjera playhead ni titlove. U reels editoru meni nije dostupan.

Prošlo je 60 Windows API testova, a dva mrežna testa su preskočena. Prošli su i produkcijski build, Windows smoke test u osnovnom i proširenom režimu (`TRIM_CASES`, `PUBLISH_CASES`) te lokalna transkripcija raspona u Electronu (`asr-desktop.mjs`). Instaler nije ponovo izrađen u ovoj provjeri.

## Tekst titlova u reelsu, povlačenje timeline-a, brzina i tačan unos

Reels editor ima panel **Tekst titlova**. Klik na titl na timeline-u ga otvara i prikazuje samo titlove tog reelsa. Riječ se može izmijeniti, dodati, obrisati ili zamijeniti sa susjednom. Zamjena mjesta ne mijenja vremena. Nova riječ dobija vrijeme iz pauze na tom mjestu ili ga dijeli sa susjednim riječima, a ostale zadržavaju svoje. Ista pravila važe za SRT bez vremena riječi, gdje su vremena procijenjena. Izmjene se spremaju u titlove projekta, pa važe i u koraku 2 i u izvozu. U reelsu Poništi i Ponovi prate redoslijed izmjena, bez obzira na to da li je mijenjan tekst ili reels.

Prazan dio timeline-a i lenjir se povlače mišem lijevo i desno, a snimak se pomjera ispod playheada. Klik i dalje premotava na to mjesto. Lenjir je ranije pri povlačenju pomjerao playhead do ruba prikaza.

Dugme s ikonicom i trenutnom brzinom (npr. x1) otvara meni s brzinama od x0.25 do x2. Brzina je zajednička za sve korake, pregled prijedloga i gotove videe. Pamti se i poslije ponovnog pokretanja. Ne utiče na izvoz.

Svaki klizač ima polje za unos stalne širine, pa se prikaz ne pomjera dok se vrijednost mijenja. Prihvata decimalni zarez i tačku, a kadar, pozicija, prozirnost, zoom i rotacija mogu se upisati preciznije nego povlačenjem.

Prošlo je 60 Windows API testova, a dva mrežna testa su preskočena. Prošli su i produkcijski build, Windows smoke test u osnovnom i proširenom režimu te u Electronu (`DESKTOP=dev`) i `studio-smoke.mjs` (`DRAG_CASES`, `KEY_CASES`, `EXTRA_CONTROLS`, `STYLE_CONTROLS`). Instaler nije ponovo izrađen u ovoj provjeri.

# Od snimka do reelsa

Otvorite **Projekti**, kreirajte projekat i odaberite snimak. U editoru su koraci dostupni u bočnom meniju.

1. **Titlovi.** Izaberite jezik, raspon i lokalni model ili uvezite SRT. Za provjeru modela koristite kraći dio snimka. Raspon upišite u poljima **Od** i **Do** (minute, sekunde i milisekunde) ili desnim klikom na timeline izaberite **Postavi raspon od**, pa **Postavi raspon do**.
2. **Uređivanje.** Klikom na segment pomjerate reprodukciju do odgovarajućeg dijela. Ispravite riječi, podijelite ili spojite segmente i podesite vrijeme. Provjerite stil titlova na stvarnom kadru.
3. **AI dorada.** Po želji izaberite segmente za doradu, pregledajte tekst koji se šalje i odobrite zahtjev. Svaku predloženu izmjenu možete prihvatiti ili odbaciti. Izbor modela na projektu ima prednost nad globalnim postavkama. [Detalji obrade](ai-prompts.md).
4. **Highlights i reels.** Označite raspon ručno ili pregledajte AI prijedloge. Podesite granice, format i kadar isječka. Klik na titl na timeline-u otvara njegov tekst, pa riječi možete ispraviti dok slušate reels. U biblioteci izaberite intro, outro ili sliku. Dodajte tekst i gradijent te na vremenskoj liniji provjerite prikaz slojeva.
5. **Izvoz.** Izaberite enkoder i kvalitet te pokrenite pojedinačni ili grupni izvoz. Provjerite video, zvuk i SRT. Dugmad za društvene mreže otvaraju stranicu za objavljivanje. Slanje završne datoteke potvrđujete na odabranoj platformi.

## Slušanje i kretanje

Timeline povucite mišem lijevo ili desno po lenjiru, sličicama ili zvuku. Klik premotava na to mjesto. Brzinu od x0.25 do x2 birate klikom na ikonicu brzine pored dugmeta za reprodukciju, a važi za sve preglede. Vrijednost svakog klizača možete i upisati, pa potvrditi tasterom Enter.

## Lokalni rad

Za ručni odabir isječaka, lokalnu transkripciju sa preuzetim modelom, uređivanje i izvoz nije potrebna prijava. AI dorada i prijedlozi preko Codexa su opcionalni. Za prenos projekata zatvorite aplikaciju i kopirajte cijelu [biblioteku](installation.md).

## Kvalitet izvoza

U **Postavke → Sistem → Video enkoder** ili u završnom koraku generisanja odaberi **Automatski**, **CPU · x264** ili **GPU · AMD AMF**. Ranije spremljen izbor ostaje nakon nadogradnje.

Automatski izbor provjerava AMD AMF na probnim kadrovima. Ako provjera uspije, početni profil je **Optimizovano** (H.264 VBR, cilj 5,586 Mb/s, AAC 256 kb/s). Inače studio koristi CPU i profil **Visoki**. Ako AMF zakaže u automatskom režimu, studio jednom ponavlja kodiranje na CPU-u. Profil Optimizovano tada prelazi na Visoki. Konačna veličina zavisi od sadržaja.

## Oporavak projekta

Prije nadogradnje zatvori aplikaciju i kopiraj cijelu [biblioteku](installation.md). Ako izvoz stane, provjeri slobodan prostor, dozvole i izvorni snimak. Privremene datoteke možeš očistiti u **Postavke → Sistem**. Poslije prekida pregledaj ponuđene izmjene prije vraćanja ili odbacivanja.

Projekti sa sačuvanom kopijom stare grafike ili odjave nastavljaju koristiti tu kopiju. Ako isječak referencira samo `builtin:outro`, koristi novu odjavu. Za stari izgled uvezi sačuvani MP4 u Biblioteku i odaberi ga za taj isječak.

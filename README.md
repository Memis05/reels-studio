<h1 align="center">Reels Studio AI</h1>

<p align="center">
  <strong>Od dugog snimka do vertikalnih isječaka s titlovima.</strong><br>
  Pronađi najbolji dio razgovora, prilagodi kadar i izvezi više reelsa odjednom.<br>
  Video i zvuk ostaju na tvom računaru.
</p>

<p align="center">
  <a href="docs/installation.md"><img alt="Windows 11 x64" src="https://img.shields.io/badge/Windows_11-x64-1674CF?style=flat-square"></a>
  <img alt="Interfejs na bosanskom" src="https://img.shields.io/badge/Interfejs-Bosanski-7857D8?style=flat-square">
  <a href="docs/installation.md"><img alt="Lokalni Whisper" src="https://img.shields.io/badge/Whisper-Lokalno-098676?style=flat-square"></a>
  <a href="LICENSE"><img alt="Uslovi korištenja" src="https://img.shields.io/badge/Licenca-Posebni_uslovi-424755?style=flat-square"></a>
</p>

<p align="center">
  <a href="#pokretanje">Pokreni studio</a> ·
  <a href="#prvi-reel">Napravi prvi reel</a> ·
  <a href="#privatnost">Privatnost</a> ·
  <a href="docs/workflow.md">Vodič kroz editor</a>
</p>

![Editor projekta Jutro na planini s označenom riječju u titlu, pregledom videa i vremenskom linijom](docs/editor.png)

**Reels Studio AI** je besplatan desktop editor s dostupnim izvornim kodom za islamske podcaste, intervjue i predavanja. Recimo da iz jednog razgovora želiš izdvojiti tri odgovora. Transkribuj snimak jednom, klikni na rečenicu da čuješ taj dio i za svaki odgovor podesi zaseban kadar. Zatim ih zajedno izvezi kao tri MP4 videa.

> [!IMPORTANT]
> **Aplikacija je besplatna i mora ostati besplatna.** Možeš naplatiti svoj montažerski rad i monetizovati dopuštene videozapise. Zabranjeno je prodavati aplikaciju, njen kod ili izmjene i zarađivati na pristupu njenim funkcijama. Prije korištenja pročitaj [vjerska ograničenja](#vjerska-ograničenja) i [punu licencu](LICENSE).

## Šta možeš napraviti

| | U studiju |
|---|---|
| **Titlovi koji prate govor** | Uvezi SRT ili pretvori govor u tekst pomoću Whispera. Ispravi riječi, spoji segmente i istakni riječ koja se upravo izgovara. |
| **Isječci iz razgovora** | Označi početak i kraj ili zatraži AI prijedloge na osnovu transkripta. Pregledaj svaki prijedlog prije izvoza. |
| **Kadar za svaku mrežu** | Prilagodi isti snimak za Reels, Shorts i TikTok u **9:16** ili biraj između formata **4:5**, **1:1** i **16:9**. |
| **Prepoznatljiv izgled** | Dodaj logo, gradijent, tekst, intro i outro. Na vremenskoj liniji odredi kada se svaki sloj pojavljuje. |
| **Grupni izvoz** | Pokreni više izvoza odjednom i prati napredak svakog posla. Dobijaš MP4 s H.264 videom i AAC zvukom. |

## Pokretanje

**Već imaš instaliranu aplikaciju?** Otvori **Reels Studio AI** iz Start menija i preskoči na [prvi reel](#prvi-reel).

Za pokretanje iz izvornog koda na **Windowsu 11 x64** pripremi Git, Python 3.10, Node.js 24 s npm-om i FFmpeg s FFprobeom. U PowerShellu pokreni

```powershell
git clone https://github.com/Memis05/reels-studio.git
cd reels-studio
.\scripts\setup-windows.ps1
npm.cmd run desktop --prefix apps/web
```

Prva instalacija zahtijeva internet. Za svako sljedeće pokretanje dovoljna je posljednja komanda iz foldera projekta.

<details>
<summary><strong>Nemam SRT. Kako uključiti automatske titlove?</strong></summary>

Ako pokrećeš studio iz izvornog koda, prvo u korijenu projekta instaliraj Faster Whisper. U zapakovanom Windows izdanju ovaj korak je već obavljen.

```powershell
.\scripts\install-engine.ps1 -Engine faster
```

U aplikaciji otvori **Postavke**, odaberi profil **Faster Whisper** i klikni **Preuzmi model**. Provjeri veličinu i licencu prije potvrde. Modeli se preuzimaju zasebno s Hugging Facea. Za prvu probu odaberi kraći dio snimka.

[Drugi modeli, hardversko ubrzanje i izrada Windows instalera](docs/installation.md)

</details>

## Prvi reel

1. **Učitaj snimak.** U odjeljku **Projekti** kreiraj projekat i odaberi video.
2. **Dodaj titlove.** Klikni **Uvezi SRT** ili odaberi jezik i pokreni transkripciju preuzetim modelom. Klikni na titl da preslušaš rečenicu i ispraviš tekst.
3. **Izdvoji trenutak.** U **Highlights i reels** označi dio koji želiš zadržati. Odaberi **9:16 Reels** i namjesti kadar tako da govornik ostane u slici.
4. **Provjeri izgled.** Pregledaj titlove na videu. Ako želiš, iz biblioteke dodaj logo, intro ili outro.
5. **Izvezi MP4.** Klikni **Generiši reels** za izvoz sa zadanim profilom. Za više isječaka koristi grupni izvoz.

> [!TIP]
> Za najveći kvalitet odaberi **Visoki** u završnom koraku izvoza. Za manji fajl na podržanoj AMD grafičkoj kartici probaj **Optimizovano**. [Kako studio bira GPU ili CPU](docs/workflow.md#kvalitet-izvoza).

**Prečice** &nbsp; <kbd>Ctrl</kbd> + <kbd>O</kbd> odabire snimak · <kbd>Ctrl</kbd> + <kbd>S</kbd> sprema projekat · <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>S</kbd> sprema kopiju

## Privatnost

**Bez prijave i bez interneta** možeš uređivati video, koristiti već preuzete lokalne modele, ručno birati isječke i izvoziti ih. Za preuzimanje novih modela i provjeru ažuriranja potrebna je mreža.

**AI prijedlozi i dorada teksta preko Codexa su opcionalni.** Prije slanja pregledaš i odobravaš tekst s oznakama segmenata i vremenima. Video i zvuk ostaju lokalno. Potrebni su službeni Codex CLI i vlastita prijava, a korištenje može trošiti kvotu ili izazvati trošak prema tvom planu. [Kako radi AI obrada](docs/ai-prompts.md)

## Dokumentacija i doprinosi

- [Instalacija, modeli i Windows paket](docs/installation.md)
- [Montaža, izvoz i oporavak projekta](docs/workflow.md)
- [Arhitektura aplikacije](docs/architecture.md) · [Pokretanje testova](docs/testing.md) · [Pokrivenost funkcija](docs/acceptance-matrix.md)

Za prijavu problema [otvori issue](https://github.com/Memis05/reels-studio/issues) i navedi verziju Windowsa, korake i očekivani rezultat. Za probleme s izvozom dodaj naziv enkodera i profil kvaliteta. Izostavi privatne snimke, titlove i pristupne podatke.

## Vjerska ograničenja

Reels Studio AI je namijenjen stvaranju sadržaja u skladu s islamskim vrijednostima. Prema [tački 4 licence](LICENSE), **zabranjeno je** koristiti aplikaciju za izradu, uređivanje, titlovanje, izvoz ili širenje sadržaja koji sadrže ili promovišu

- muziku, uključujući muzičke podloge i instrumentale,
- prikaze žena koje nisu odjevene u skladu s islamskim propisima, otkrivenog avreta, golotinje ili pornografije,
- alkohol, opojne droge i druga opojna sredstva,
- kockanje, klađenje, lutriju, kamatu i finansijske prevare,
- blud, prostituciju, sihr, vračanje ili proricanje budućnosti,
- klevetu, ogovaranje, potvoru, lažno svjedočenje, ismijavanje vjere ili pozivanje na nasilje i nepravdu,
- druge šerijatski sporne sadržaje i postupke.

Ovo važi i za zvuk, grafiku, intro i outro, bez obzira na to da li je video monetizovan.

## Licenca

[Licenca Reels Studio AI 1.0](LICENSE) dopušta besplatno korištenje, proučavanje, izmjene i dijeljenje pod istim uslovima. Uz kopiju priloži licencu i obavijesti o autorskim pravima, a izmjene jasno označi i opiši.

| Dopušteno | Zabranjeno |
|---|---|
| Besplatno podijeliti izmijenjenu verziju pod istom licencom | Prodavati aplikaciju ili njen kod, čak i pod drugim imenom |
| Naplatiti klijentu montažu i isporučiti gotov video | Naplaćivati pretplatu, API ili pristup editoru |
| Monetizovati video koji ispunjava vjerske uslove | Zarađivati od oglasa u aplikaciji ili distribucije plaćenog paketa koji je uključuje |

Biblioteke, fontovi, vanjski alati i modeli imaju vlastite licence. [Resursi i licence za distribuciju](docs/installation.md#resursi-i-licence)

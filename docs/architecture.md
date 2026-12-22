# Arhitektura
## Lokalni procesi

Glavni Electron proces pokreće studio.desktop kao zaseban Python proces na slobodnom lokalnom portu. Ključ sesije šalje mu kroz standardni ulaz. FastAPI iz istog origina poslužuje API, SSE, medije sa HTTP Range podrškom i Vite build. React i TypeScript koriste TanStack Query za serverske podatke, Zustand za radnu kopiju montaže i Tailwind, shadcn/ui i Lucide za interfejs. U režimu razvoja Vite prosljeđuje zahtjeve na lokalni backend.

SQLite koristi SQLAlchemy konekcije, Alembic migracije, WAL i strane ključeve. Pisci koriste kratke transakcije sa BEGIN IMMEDIATE. Tabela projekata čuva naziv i FFprobe metapodatke. Projektni zapisi sadrže transkripte, prijedloge, montažne dokumente, slike, predloške i završene exporte. Posebna tabela pohranjuje FIFO poslove i snapshot ulaza. Jedna instanca upravlja istim storageom.

## Obrada i oporavak

Import čita HTTP tijelo u dijelovima. Fajl i thumbnail se objavljuju tek nakon uspješnog FFprobe i FFmpeg koraka. Reprodukcija koristi original kada ga uređaj ispravno dekodira. H.264 se pušta direktno. Za ostale video kodeke `decoder.ts` pri otvaranju projekta poredi tri kadra iz browsera s kadrovima koje FFmpeg dekodira na procesoru. Ako se ne podudaraju ili browser prijavi grešku, `stream.py` dekodira snimak na procesoru i šalje ga kao HLS u dijelovima od 4 sekunde. FFmpeg radi samo malo ispred pozicije gledanja, a stari dijelovi se brišu. Ako ni to nije moguće, i za zvučne fajlove, lokalni radnik priprema kompatibilnu kopiju. Završni render uvijek čita original.

Scheduler prosljeđuje identifikator posla zasebnom Python procesu. Windows Job Object vezuje potomke za životni ciklus servera. Radnik dobija signal za početak nakon povezivanja sa nadzorom. Prekid i završni upis provjeravaju status u bazi. Restart označava nezavršene poslove prekinutim i čuva ih za ponovni pokušaj.

Faster-Whisper, WhisperX i originalni Whisper rade u odvojenim interpreterima. FFmpeg na disku priprema mono PCM od 16 kHz. Inference radnik obrađuje prozore do pet minuta i traži tišu granicu u zadnjih pet sekundi svakog prozora. Učitani ASR model zadržava između prozora. Vremena pretvara na osu izvora. U toku inferencea uključeni su lokalni režimi biblioteka i blokada odlaznih Python socket konekcija. Model download je posebna korisnička akcija.

## Transkript i Codex

Baza čuva originalni rezultat svakog ASR posla i uređenu verziju. Izvedeni SRT, VTT, segmenti i raspoložive riječi čuvaju se u sadržajno adresiranom direktoriju. Izmjena titlova uklanja zastarjele prijedloge. Render uzima vlastiti snapshot titlova i stila.

Na Windowsu studio prvo traži codex.exe na PATH-u, a zatim izvršnu datoteku službenog npm paketa. CodexAnalysisService provjerava službeni status prijave i prosljeđuje vremenski označen tekst kroz stdin. Svaki poziv ima vlastiti privremeni radni direktorij, ograničenja alata, read-only sandbox, timeout i JSON Schema. Radnik analizira preklapajuće vremenske cjeline. Provjerava uzastopnost ID-jeva, granice, doslovan citat, trajanje i subjektivnu ocjenu. Poseban prolaz provjerava odgovaraju li naslov i opis govoru. Semantička provjera je procjena modela. Korisnik odlučuje koje kandidate dodati u montažu.

## Koordinate i render

Clip dokument sadrži start i kraj na izvorniku, izlazne dimenzije, način kadriranja, normalizovani položaj kadra, zoom, stil titlova i poredane layere. Pozicija i dimenzije layera su udjeli izlaznog okvira. Početak i kraj layera su sekunde od početka isječka. Vodiči sigurne zone postoje samo u browseru.

Browser iscrtava video na canvasu, a grafiku dobija od istog Pillow rasterizatora koji koristi FFmpeg. Drag i kontrole mijenjaju dokument. Renderer priprema prozirne PNG kompozicije na granicama titlova, riječi i layera, gradi vremensku traku i spaja je sa video i audio tokovima. FFprobe provjerava izlaz prije objave. Preview i batch koriste isti pipeline. Za zvučni izvor generiše se vizuelna pozadina, a video bez zvuka dobija tihi AAC tok.

## Lokalni podaci i pristup

Storage sadrži studio.sqlite3, models i projects. Putanje do korisničkih medija nalaze se pod UUID direktorijem projekta. Naziv projekta je tekstualni podatak. HTTP izmjene traže lokalni token sesije i provjeru origina. CLI upravlja svojom prijavom. API učitava ugrađene resurse iz apps/api/studio/resources. Isti direktorij ulazi u desktop paket. Ranije kopije u projektima ostaju nezavisne od biblioteke.

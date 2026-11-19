# Arhitektura
Windows pokreće FastAPI na 127.0.0.1. Uvicorn iz istog procesa poslužuje Vite produkcijski build. React koristi TanStack Query za podatke projekta. SQLite transakcije čuvaju verzije transkripta, medijske metapodatke, montaže i poslove. Velike datoteke ostaju na disku. Jedan red izvršava poslove u zasebnim procesima, uz prekid potomaka i oporavak nakon restarta.
 
Šest faza redom obuhvata osnovu i import, transkripciju, Codex, editor, FFmpeg i stabilizaciju. Legacy alati ostaju zasebni. Putanje modela i resursa su pod konfigurabilnim REELS_STORAGE. Pozicije su relativne izlaznom okviru, vremena izvora i lokalna vremena isječka su u sekundama.

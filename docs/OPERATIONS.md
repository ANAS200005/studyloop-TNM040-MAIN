# Drift och teknisk konfiguration för StudyLoop

## Teknik

StudyLoop är utvecklat med React, TypeScript och Vite. React Router används för navigering mellan sidorna. Servern använder Node.js 24 och hanterar dokument, användare och AI-funktioner. Supabase används för inloggning, databas och molnlagring.



## Installation och start

Installera Node.js 24 och öppna terminalen i projektmappen. Kör npm ci för att installera projektets beroenden.

Fyll i miljövariablerna för Supabase, Claude och OpenAI i den lokala miljöfilen. När databasen och miljövariablerna är konfigurerade startas projektet med npm run dev:all.

Gränssnittet körs på http://localhost:5183 och servern på http://localhost:4000. Dokumentarbetaren startas också om RAG\_WORKER\_MODE är inställd på external.



## Databas

StudyLoop använder PostgreSQL genom Supabase. Databasen lagrar bland annat kurser, mappar, chattar, inställningar och studiestatistik.

Vid installation av en ny databas körs följande SQL-filer från mappen supabase i denna ordning:

1. migrations/202611070001\_studyloop\_rag.sql
2. setup\_rag\_queue.sql
3. migrations/202611080001\_studyloop\_hybrid\_search.sql
4. setup\_cloud\_storage.sql
5. setup\_profile\_avatars.sql
6. setup\_production\_hardening.sql

Använd en separat databas vid testning.



## Molnlagring och säkerhet

PDF-filer och profilbilder lagras privat i Supabase Storage. Databasens åtkomstregler begränsar användarnas åtkomst till deras egna uppgifter. Supabase Auth hanterar registrering, inloggning och lösenordsåterställning.

När databasen är konfigurerad och kontrollerad aktiveras molnlagring och säkerhetsskydd genom att sätta VITE\_CLOUD\_STORAGE\_ENABLED, CLOUD\_STORAGE\_ENABLED, VITE\_CLOUD\_HARDENING\_ENABLED och CLOUD\_HARDENING\_ENABLED till true. Dokumentarbetaren kan köras med RAG\_WORKER\_MODE inställd på external och RAG\_WORKER\_CONCURRENCY på 2.

Vid publicering behöver serverns tillåtna HTTPS-adresser, CORS\_ORIGIN, och omdirigeringsadresserna i Supabase Auth konfigureras. SESSION\_SECRET ska innehålla minst 32 tecken. Privata API-nycklar och lösenord ska inte publiceras på GitHub eller placeras i miljövariabler som exponeras i webbläsaren.



## AI och dokumenthantering

Claude används som huvudsaklig AI-tjänst för chattsvar. OpenAI används för att skapa embeddings, som hjälper systemet att hitta relevant innehåll i kursmaterialet. OpenAI kan även användas som reserv vid visuell dokumentanalys om reservtjänsten är konfigurerad.

PDF-text delas upp i mindre delar och indexeras. När användaren ställer en fråga söker systemet efter relevanta textdelar med hjälp av fulltextsökning och, när embeddings är aktiverade, vektorsökning. Materialet används sedan för att skapa svar med källhänvisningar.



## Tillfälliga begränsningar

* En PDF-fil får vara högst 25 MB och innehålla högst 400 sidor.
* Vid indexering gäller högst 120 000 tecken och 100 textsegment per dokument.
* Högst 50 dokumentkällor kan väljas åt gången.
* Flashcards och quiz används via chatten.

Större dokument kan delas upp i mindre PDF-filer.



## Drift och säkerhetskopiering

Gränssnittet kan publiceras via Vercel och servern köras som en Node.js-tjänst. Docker kan användas för att köra servern.

Säkerhetskopiering kan göras med cloud-backup.mjs och full-backup.mjs i mappen scripts, om dessa finns kvar i projektet. En fullständig säkerhetskopia kräver PostgreSQL:s klientverktyg. Säkerhetskopior ska förvaras krypterat. Fullständig återställning av konton och molnlagring behöver kontrolleras separat.


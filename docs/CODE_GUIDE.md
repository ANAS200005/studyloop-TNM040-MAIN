# Kodguide – StudyLoop

StudyLoop är uppdelat i ett användargränssnitt, en server och en databas. Här beskrivs de viktigaste delarna av projektet.



## Projektets mappar

* src – användargränssnitt och funktioner.
* server – API och serverlogik.
* supabase – databas och lagring.
* scripts – verktyg för utveckling och kodkontroll.
* tests – automatiserade tester. (Automatiserade tester har använts under utvecklingen men ingår inte i den inlämnade versionen.)
* docs – teknisk dokumentation.



## Användargränssnitt

Gränssnittet är utvecklat med React, TypeScript och Vite.



### Sidor (src/pages)

* Auth.tsx – inloggning och registrering.
* Onboarding.tsx – introduktion för nya användare.
* Dashboard.tsx – översikt över studier och kurser.
* Courses.tsx – hantering av kurser.
* CourseDetail.tsx – kursmaterial, mappar och chattar.
* AICenter.tsx – notebookar, AI-chatt och studieverktyg.
* Mindmap.tsx – tankekartor.
* Schedule.tsx – schema och studieplanering.
* Progress.tsx – studietid och statistik.
* Settings.tsx – profil och inställningar.
* 

### Komponenter (src/components)

Innehåller återanvändbara delar av gränssnittet, till exempel menyer, dialogrutor, kurskort, sökning och filuppladdning.



### Hjälpfunktioner (src/lib)

Innehåller funktioner för API-anrop, inloggning, lagring, PDF-hantering, chattar, källhänvisningar och diagram.



### Design (src/styles)

* app.css – gemensam design och layout.
* ai-center.css – design för AI Center.
* responsive.css – anpassning till olika skärmstorlekar.



### Gemensamma filer

* main.tsx – startar applikationen.
* AuthProvider.tsx och auth-context.ts – hanterar inloggning.
* study-loop-context.ts – delar data mellan olika delar av appen.
* types.ts – innehåller gemensamma TypeScript-typer.



## Server (server)

Servern hanterar kommunikationen mellan gränssnittet, databasen och externa tjänster. Den ansvarar bland annat för inloggning, dokumenthantering, AI-svar, sökning och säkerhet.

* index.ts – startar API-servern.
* worker.ts – bearbetar dokument i bakgrunden.



## Databas (supabase)

Supabase används för inloggning, databas och molnlagring. Mappen migrations innehåller databasens struktur och ändringar. Övriga SQL-filer används för att konfigurera och korrigera databasens funktioner samt för tester.



## Konfiguration

* index.html – startfil för webbapplikationen.
* package.json – projektets kommandon och beroenden.
* package-lock.json – låser beroendenas versioner.
* vite.config.ts – inställningar för Vite.
* tsconfig-filerna – inställningar för TypeScript.
* eslint.config.js – regler för kodkontroll.
* .env.example – exempel på miljövariabler.



Privata API-nycklar och lösenord ska inte sparas i repositoryt.


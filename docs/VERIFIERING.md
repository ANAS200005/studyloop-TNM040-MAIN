# Kodverifiering för StudyLoop

## Kodkontroll

Koden har kontrollerats med TypeScript och ESLint för att hitta kodfel, oanvända variabler och parametrar. Produktionsbygget har också kontrollerats med Vite.



## Lokal verifiering

För att kontrollera projektet lokalt behövs Node.js 24 och npm. Installera projektets beroenden med npm ci och konfigurera miljövariablerna för en separat testmiljö.

Kör npm run lint för kodkontroll och npm run build för att kontrollera att gränssnittet kan byggas. Kör npm audit för att kontrollera kända säkerhetsproblem i projektets beroenden.



## Tidigare testresultat

Vid den lokala verifieringen den 29 november 2026 rapporterades följande resultat:

* TypeScript och ESLint utan rapporterade fel.
* 254 av 254 automatiserade tester godkända.
* Produktionsbygget slutfördes.
* Kontroll av exponerade nycklar godkändes.
* Inga sårbarheter rapporterades av npm audit.
* 

Vissa tekniska varningar förekom men hindrade inte verifieringen.



Automatiserade tester användes under utvecklingen men testfilerna ingår inte i inlämningsversionen. GitHub Actions ingår inte heller. Tidigare automatiska GitHub-kontroller rapporterade fel utan tillgängliga detaljer om orsaken.



## Slutlig kontroll

Verifieringen den 29 november gäller den tidigare kodversionen. Inlämningsversionen behöver kontrolleras på nytt. Kontrollera även att inloggning, dokumentuppladdning, AI Center och övriga funktioner fungerar samt att kursens särskilda kodverifiering är godkänd.


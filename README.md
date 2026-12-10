# FlashGPT

FlashGPT hämtar inlägg från Flashback och kan sammanfatta diskussionen eller besvara en fråga om den med OpenAI eller Gemini.

| Hämta en tråd | Läs sammanfattningen och källorna |
| --- | --- |
| ![FlashGPT med trådlänk och populära trådar](FlashGPT1.png) | ![FlashGPT med en sammanfattning, klickbara hänvisningar, citat och svar](FlashGPT2.png) |

Skärmbilderna använder tråden [Hur fångar jag en korpunge?](https://www.flashback.org/t3658119) som exempel. Inläggstexterna är förkortade och omskrivna.

Klistra in en trådlänk eller välj en populär tråd. **Hämta och sammanfatta** startar båda stegen. Sammanfattningen kan följas upp med frågor, och klickbara inläggsnummer öppnar den hämtade källtexten.

## Lokal utveckling med liveuppdatering

Använd Node.js 24 LTS. Öppna två PowerShell-terminaler i projektroten.

```powershell
git clone https://github.com/elfgren89/FlashGPT.git
cd FlashGPT
```

**Terminal 1 · Backend**

```powershell
cd backend
npm.cmd ci
npm.cmd run dev
```

**Terminal 2 · Frontend**

```powershell
cd frontend
npm.cmd ci
$env:REACT_APP_API_BASE_URL = "/api"
npm.cmd start
```

Öppna [localhost:3000](http://localhost:3000). React uppdaterar sidan när du sparar och Node startar om backend vid kodändringar. Frontend skickar API-anrop via utvecklingsproxyn till port 5000. Inställningen i terminalen åsidosätter ett eventuellt äldre värde i `frontend/.env`.

Hämtning av trådar fungerar utan AI-nyckel. För analys behöver du en nyckel i `backend/.env`. Om filen saknas, kopiera `backend/.env.example`. Fyll i `OPENAI_API_KEY` för OpenAI eller sätt `USE_GEMINI=true` och fyll i `GEMINI_API_KEY` för Gemini. Du kan ändra modell med `OPENAI_MODEL` eller `GEMINI_MODEL`. Starta om backend efter ändringar i `.env`. När du begär en analys skickas de hämtade inläggen till den valda leverantören.

## Docker

Starta Docker Desktop med Linux-containrar och kör i projektroten.

```powershell
docker compose up --build -d
```

Öppna [localhost:3000](http://localhost:3000). Compose bygger den lokala källkoden och Express serverar både frontend och API från samma container. API-nyckeln läses från `backend/.env` vid start om filen finns. Kör kommandot igen för att bygga in nya ändringar. Kör `docker compose down` för att stoppa containern.

## Tester

Kör kommandona från projektroten efter att beroendena installerats.

```powershell
npm.cmd --prefix backend test
npm.cmd --prefix frontend test -- --watchAll=false --runInBand
npm.cmd --prefix frontend run build
```

Backendtesterna använder simulerade Flashback- och AI-svar. FlashGPT gör högst ett Flashback-anrop åt gången och pausar vid avvisad åtkomst, hastighetsbegränsning eller tillfällig otillgänglighet. Vid avbrott från Flashback kan redan hämtade inlägg fortfarande analyseras.

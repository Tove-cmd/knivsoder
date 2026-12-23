# Knivsöder

Receptapp. Sidan är statisk och publiceras med GitHub Pages. Inloggning, recept, bilder och import ligger i Supabase.

- `index.html` – appen
- `koppling.js` – inloggning, databas, bilder, import och säkerhetskopia
- `config.js` – Supabase-adress och publik nyckel
- `supabase/schema.sql` – databas och regler, körs i SQL Editor
- `supabase/functions/import/index.ts` – importen. Hemligheter: `ANTHROPIC_API_KEY`, `FIRECRAWL_API_KEY`, `OWNER_EMAIL`

Lägg aldrig hemliga nycklar, recept eller säkerhetskopior i repot.

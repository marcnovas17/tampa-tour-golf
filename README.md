# Tampa Tour golf

The website for the Tampa Tour golf league, at https://tampatourgolf.com.

- `index.html`, `styles.css`, `app.js`: the site.
- `config.js`: the Supabase project URL and public (anon) key.
- `data.json`: starting data, used only if the database can't be reached.
- `supabase/schema.sql`: database tables and security rules. Run once in Supabase's SQL Editor.
- `supabase/seed.sql`: starting data. Run once after the schema.

Hosted on GitHub Pages. Players pick tee times with a group code; the organizer edits everything from the Admin panel after logging in.

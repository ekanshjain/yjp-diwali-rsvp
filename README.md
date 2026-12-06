# YJP Diwali Mixer RSVP (Chicago, November 6)

A small RSVP app for a fictional YJP event.

- **Public RSVP form:** name, email and dietary needs (Jain, vegetarian or vegan). Submitting again with the same email updates the answer instead of creating a duplicate.
- **Organizer view** at `/organizer`, behind a password: guest list, totals by dietary need.
- **CSV download** of all RSVPs, protected the same way.

## Stack and choices

- Node.js + Express, SQLite (`better-sqlite3`). One process, no paid services, easy for a volunteer to read in an afternoon.
- No client-side JavaScript: the form works on any phone and the page stays fast.
- Security basics: the password comes from an environment variable, the organizer session is a signed HttpOnly, SameSite=Strict cookie that expires after 8 hours, login attempts are rate-limited, all output is HTML-escaped, a strict Content-Security-Policy is set, and CSV cells that start with `= + - @` are neutralised so the export can't run formulas in Excel.

## Run locally

```bash
npm install
ORGANIZER_PASSWORD=choose-a-strong-password npm start
# open http://localhost:3000
npm test   # smoke tests
```

## Deploy free on Render

1. Push this folder to a GitHub repository.
2. On render.com: **New → Web Service**, connect the repo.
3. Build command `npm install`, start command `npm start`, instance type **Free**.
4. Add environment variables `ORGANIZER_PASSWORD` (strong password) and `SESSION_SECRET` (any long random string).
5. Deploy. The live link is `https://<service-name>.onrender.com`.

Note: Render's free tier has no persistent disk, so RSVPs reset when the service redeploys or restarts. For a real event, attach a persistent disk (set `DB_PATH` to it) or swap SQLite for a free Postgres database.

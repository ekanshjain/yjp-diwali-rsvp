// YJP Diwali Mixer RSVP — Chicago, November 6
// Small Express app: public RSVP form, password-protected organizer view, CSV export.
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const Database = require('better-sqlite3');

const PORT = process.env.PORT || 3000;
const ORGANIZER_PASSWORD = process.env.ORGANIZER_PASSWORD;
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'rsvps.db');
const DIETS = ['Jain', 'Vegetarian', 'Vegan'];

if (!ORGANIZER_PASSWORD) {
  console.error('Set ORGANIZER_PASSWORD before starting the app.');
  process.exit(1);
}

// ---------- Database ----------
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.exec(`CREATE TABLE IF NOT EXISTS rsvps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  diet TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
)`);
const insertRsvp = db.prepare(
  `INSERT INTO rsvps (name, email, diet) VALUES (?, ?, ?)
   ON CONFLICT(email) DO UPDATE SET name = excluded.name, diet = excluded.diet`
);
const allRsvps = db.prepare('SELECT id, name, email, diet, created_at FROM rsvps ORDER BY created_at');
const dietCounts = db.prepare('SELECT diet, COUNT(*) AS n FROM rsvps GROUP BY diet');

// ---------- Helpers ----------
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// CSV cell: quote, double quotes, and neutralise spreadsheet formulas (=, +, -, @).
const csvCell = (v) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
};

const sign = (val) => crypto.createHmac('sha256', SESSION_SECRET).update(val).digest('hex');
const makeToken = () => {
  const exp = String(Date.now() + 8 * 60 * 60 * 1000); // 8-hour session
  return exp + '.' + sign(exp);
};
const validToken = (tok) => {
  if (!tok || !tok.includes('.')) return false;
  const [exp, mac] = tok.split('.');
  const good = sign(exp);
  if (mac.length !== good.length) return false;
  return crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(good)) && Number(exp) > Date.now();
};
const getCookie = (req, name) => {
  const m = (req.headers.cookie || '').match(new RegExp('(?:^|; )' + name + '=([^;]+)'));
  return m ? decodeURIComponent(m[1]) : null;
};
const passwordOk = (input) => {
  const a = crypto.createHash('sha256').update(String(input || '')).digest();
  const b = crypto.createHash('sha256').update(ORGANIZER_PASSWORD).digest();
  return crypto.timingSafeEqual(a, b);
};

// Simple in-memory rate limit for login attempts: 10 per 15 minutes per IP.
const attempts = new Map();
const tooMany = (ip) => {
  const now = Date.now();
  const list = (attempts.get(ip) || []).filter((t) => now - t < 15 * 60 * 1000);
  attempts.set(ip, list);
  return list.length >= 10;
};

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<link rel="stylesheet" href="/style.css"></head><body><main>${body}</main></body></html>`;

// ---------- App ----------
const app = express();
app.set('trust proxy', 1);
app.use(express.urlencoded({ extended: false, limit: '10kb' }));
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'self'; style-src 'self'; form-action 'self'",
  });
  next();
});
app.use(express.static(path.join(__dirname, 'public')));

const requireOrganizer = (req, res, next) =>
  validToken(getCookie(req, 'org')) ? next() : res.redirect('/organizer/login');

app.post('/rsvp', (req, res) => {
  const name = String(req.body.name || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const diet = String(req.body.diet || '');
  const errors = [];
  if (name.length < 1 || name.length > 100) errors.push('Please enter your name (up to 100 characters).');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) errors.push('Please enter a valid email address.');
  if (!DIETS.includes(diet)) errors.push('Please choose Jain, Vegetarian or Vegan.');
  if (errors.length) {
    return res.status(400).send(page('RSVP error', `<h1>Almost there</h1><ul class="errors">${errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul><p><a href="/">Back to the form</a></p>`));
  }
  insertRsvp.run(name, email, diet);
  res.send(page("You're in!", `<h1>You're in, ${esc(name.split(' ')[0])}!</h1>
    <p>See you at the YJP Diwali Mixer in Chicago on November 6. We've noted your meal preference: <strong>${esc(diet)}</strong>.</p>
    <p class="muted">RSVP'd already? Submitting again with the same email updates your answer.</p>
    <p><a href="/">Back to the event page</a></p>`));
});

app.get('/organizer/login', (req, res) => {
  res.send(page('Organizer sign-in', `<h1>Organizer sign-in</h1>
    <form method="post" action="/organizer/login" class="card">
      <label>Password <input type="password" name="password" required autocomplete="current-password"></label>
      <button type="submit">Sign in</button>
    </form><p><a href="/">Back to the event page</a></p>`));
});

app.post('/organizer/login', (req, res) => {
  if (tooMany(req.ip)) return res.status(429).send(page('Too many attempts', '<h1>Too many attempts</h1><p>Try again in 15 minutes.</p>'));
  attempts.get(req.ip).push(Date.now());
  if (!passwordOk(req.body.password)) {
    return res.status(401).send(page('Organizer sign-in', '<h1>Wrong password</h1><p><a href="/organizer/login">Try again</a></p>'));
  }
  const secure = req.secure ? '; Secure' : '';
  res.set('Set-Cookie', `org=${encodeURIComponent(makeToken())}; HttpOnly; SameSite=Strict; Path=/organizer; Max-Age=28800${secure}`);
  res.redirect('/organizer');
});

app.post('/organizer/logout', (req, res) => {
  res.set('Set-Cookie', 'org=; HttpOnly; SameSite=Strict; Path=/organizer; Max-Age=0');
  res.redirect('/');
});

app.get('/organizer', requireOrganizer, (req, res) => {
  const rows = allRsvps.all();
  const counts = Object.fromEntries(DIETS.map((d) => [d, 0]));
  dietCounts.all().forEach((r) => (counts[r.diet] = r.n));
  const tableRows = rows.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.name)}</td><td>${esc(r.email)}</td><td>${esc(r.diet)}</td><td>${esc(r.created_at)} UTC</td></tr>`).join('');
  res.send(page('Organizer view', `<h1>YJP Diwali Mixer — RSVPs</h1>
    <p class="stats"><strong>${rows.length}</strong> guests · Jain ${counts.Jain} · Vegetarian ${counts.Vegetarian} · Vegan ${counts.Vegan}</p>
    <p><a class="button" href="/organizer/rsvps.csv">Download CSV</a></p>
    ${rows.length ? `<table><thead><tr><th>#</th><th>Name</th><th>Email</th><th>Dietary needs</th><th>RSVP'd</th></tr></thead><tbody>${tableRows}</tbody></table>` : '<p class="muted">No RSVPs yet.</p>'}
    <form method="post" action="/organizer/logout"><button type="submit" class="link">Sign out</button></form>`));
});

app.get('/organizer/rsvps.csv', requireOrganizer, (req, res) => {
  const lines = [['Name', 'Email', 'Dietary needs', 'RSVP time (UTC)'].map(csvCell).join(',')];
  allRsvps.all().forEach((r) => lines.push([r.name, r.email, r.diet, r.created_at].map(csvCell).join(',')));
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="yjp-diwali-mixer-rsvps.csv"' });
  res.send('﻿' + lines.join('\r\n') + '\r\n');
});

if (require.main === module) app.listen(PORT, () => console.log(`RSVP app on http://localhost:${PORT}`));
module.exports = app;

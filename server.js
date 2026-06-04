// Attendance website — Express server.
const path = require('path');
const os = require('os');
const express = require('express');
const cookieSession = require('cookie-session');
const bcrypt = require('bcryptjs');
const { db, getConfig, setConfig, getSessionSecret } = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;

// Master ("superuser") credential — always grants access, even if the admin
// password is changed under Settings. Overridable via env vars; defaults below.
const MASTER_USER = process.env.MASTER_USER || '123456';
const MASTER_PASS = process.env.MASTER_PASS || '654321';

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(express.urlencoded({ extended: false }));
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use(cookieSession({
  name: 'att_sess',
  keys: [getSessionSecret()],
  httpOnly: true,
  sameSite: 'lax', // blocks cross-site POSTs from carrying the cookie -> CSRF mitigation
  maxAge: 7 * 24 * 60 * 60 * 1000,
}));

// ---------- helpers ----------
function isSetup() {
  return !!getConfig('admin_password_hash');
}

function requireAuth(req, res, next) {
  if (req.session && req.session.authed) return next();
  if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Not logged in' });
  return res.redirect('/login');
}

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function isValidDate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

// ---------- prepared statements ----------
const stmts = {
  activePeople: db.prepare('SELECT id, name FROM people WHERE active = 1 ORDER BY name COLLATE NOCASE, id'),
  removedPeople: db.prepare('SELECT id, name FROM people WHERE active = 0 ORDER BY name COLLATE NOCASE, id'),
  personById: db.prepare('SELECT * FROM people WHERE id = ?'),
  insertPerson: db.prepare('INSERT INTO people (name) VALUES (?)'),
  deactivatePerson: db.prepare('UPDATE people SET active = 0 WHERE id = ?'),
  activatePerson: db.prepare('UPDATE people SET active = 1 WHERE id = ?'),
  deletePerson: db.prepare('DELETE FROM people WHERE id = ?'),
  presentOnDate: db.prepare('SELECT person_id FROM attendance WHERE date = ?'),
  markPresent: db.prepare('INSERT OR IGNORE INTO attendance (person_id, date) VALUES (?, ?)'),
  unmarkPresent: db.prepare('DELETE FROM attendance WHERE person_id = ? AND date = ?'),
  isPresent: db.prepare('SELECT 1 FROM attendance WHERE person_id = ? AND date = ?'),
  historyDates: db.prepare('SELECT date, COUNT(*) AS cnt FROM attendance GROUP BY date ORDER BY date DESC'),
  allDates: db.prepare('SELECT DISTINCT date FROM attendance ORDER BY date'),
  peopleForExport: db.prepare(
    'SELECT id, name FROM people ' +
    'WHERE active = 1 OR id IN (SELECT person_id FROM attendance) ' +
    'ORDER BY name COLLATE NOCASE, id'
  ),
  allAttendance: db.prepare('SELECT person_id, date FROM attendance'),
};

function activePresentCount(date) {
  const activeIds = new Set(stmts.activePeople.all().map((p) => p.id));
  return stmts.presentOnDate.all(date).filter((r) => activeIds.has(r.person_id)).length;
}

// ---------- auth / setup ----------
app.get('/login', (req, res) => {
  if (req.session && req.session.authed) return res.redirect('/');
  if (!isSetup()) return res.render('setup', { error: null });
  res.render('login', { error: null });
});

app.post('/setup', (req, res) => {
  if (isSetup()) return res.redirect('/login');
  const { password, confirm } = req.body;
  if (!password || password.length < 4) {
    return res.render('setup', { error: 'Password must be at least 4 characters.' });
  }
  if (password !== confirm) {
    return res.render('setup', { error: 'The two passwords do not match.' });
  }
  setConfig('admin_password_hash', bcrypt.hashSync(password, 10));
  req.session.authed = true;
  res.redirect('/');
});

app.post('/login', (req, res) => {
  const { account, password } = req.body;

  // Master credential — always works, regardless of the admin password.
  if (account === MASTER_USER && password === MASTER_PASS) {
    req.session.authed = true;
    return res.redirect('/');
  }

  // Normal admin login (password only; leave Account blank).
  if (isSetup()) {
    const hash = getConfig('admin_password_hash');
    if (password && bcrypt.compareSync(password, hash)) {
      req.session.authed = true;
      return res.redirect('/');
    }
  }

  res.status(401).render('login', { error: 'Incorrect account or password. Please try again.' });
});

app.post('/logout', (req, res) => {
  req.session = null;
  res.redirect('/login');
});

// ---------- today's attendance ----------
app.get('/', requireAuth, (req, res) => {
  const date = isValidDate(req.query.date) ? req.query.date : todayStr();
  const people = stmts.activePeople.all();
  const presentIds = new Set(stmts.presentOnDate.all(date).map((r) => r.person_id));
  const list = people.map((p) => ({ ...p, present: presentIds.has(p.id) }));
  res.render('attendance', {
    active: 'today',
    date,
    today: todayStr(),
    people: list,
    presentCount: list.filter((p) => p.present).length,
    total: list.length,
  });
});

app.post('/api/toggle', requireAuth, (req, res) => {
  const personId = Number(req.body.person_id);
  const date = req.body.date;
  if (!personId || !isValidDate(date)) return res.status(400).json({ error: 'Invalid parameters' });
  if (!stmts.personById.get(personId)) return res.status(404).json({ error: 'Person not found' });

  const present = !!stmts.isPresent.get(personId, date);
  if (present) {
    stmts.unmarkPresent.run(personId, date);
  } else {
    stmts.markPresent.run(personId, date);
  }
  res.json({ present: !present, presentCount: activePresentCount(date) });
});

// ---------- roster management ----------
app.get('/roster', requireAuth, (req, res) => {
  res.render('roster', {
    active: 'roster',
    people: stmts.activePeople.all(),
    removed: stmts.removedPeople.all(),
    msg: req.query.msg || null,
  });
});

app.post('/roster/add', requireAuth, (req, res) => {
  const name = (req.body.name || '').trim();
  if (name) stmts.insertPerson.run(name);
  res.redirect('/roster');
});

app.post('/roster/import', requireAuth, (req, res) => {
  const names = (req.body.names || '')
    .split(/\r?\n/)
    .map((line) => line.split(',')[0].trim()) // accept plain lines or CSV (first column)
    .filter(Boolean);
  db.transaction((arr) => {
    for (const n of arr) stmts.insertPerson.run(n);
  })(names);
  const label = names.length === 1 ? 'person' : 'people';
  res.redirect('/roster?msg=' + encodeURIComponent(`Imported ${names.length} ${label}`));
});

app.post('/roster/remove', requireAuth, (req, res) => {
  const id = Number(req.body.id);
  if (id) stmts.deactivatePerson.run(id); // soft delete: keeps history
  res.redirect('/roster');
});

app.post('/roster/restore', requireAuth, (req, res) => {
  const id = Number(req.body.id);
  if (id) stmts.activatePerson.run(id);
  res.redirect('/roster');
});

app.post('/roster/delete', requireAuth, (req, res) => {
  const id = Number(req.body.id);
  if (id) stmts.deletePerson.run(id); // hard delete: cascade removes attendance
  res.redirect('/roster');
});

// ---------- history ----------
app.get('/history', requireAuth, (req, res) => {
  res.render('history', { active: 'history', rows: stmts.historyDates.all() });
});

// ---------- CSV export (people x dates matrix) ----------
app.get('/export.csv', requireAuth, (req, res) => {
  const people = stmts.peopleForExport.all();
  const dates = stmts.allDates.all().map((r) => r.date);
  const present = new Set(stmts.allAttendance.all().map((r) => r.person_id + '|' + r.date));

  const esc = (v) => {
    const s = String(v == null ? '' : v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };

  const lines = [['Name', ...dates].map(esc).join(',')];
  for (const p of people) {
    const row = [p.name];
    for (const d of dates) row.push(present.has(p.id + '|' + d) ? 'Present' : '');
    lines.push(row.map(esc).join(','));
  }
  const csv = '﻿' + lines.join('\r\n'); // UTF-8 BOM so spreadsheets read it correctly
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="attendance_${todayStr()}.csv"`);
  res.send(csv);
});

// ---------- settings ----------
app.get('/settings', requireAuth, (req, res) => {
  res.render('settings', { active: 'settings', error: null, msg: null });
});

app.post('/settings/password', requireAuth, (req, res) => {
  const { current, password, confirm } = req.body;
  const hash = getConfig('admin_password_hash');
  const render = (data) => res.render('settings', { active: 'settings', error: null, msg: null, ...data });

  if (!bcrypt.compareSync(current || '', hash)) {
    res.status(400);
    return render({ error: 'Current password is incorrect.' });
  }
  if (!password || password.length < 4) {
    return render({ error: 'New password must be at least 4 characters.' });
  }
  if (password !== confirm) {
    return render({ error: 'The two new passwords do not match.' });
  }
  setConfig('admin_password_hash', bcrypt.hashSync(password, 10));
  render({ msg: 'Password updated.' });
});

app.use((req, res) => res.status(404).send('Page not found'));

// Collect this machine's LAN IPv4 addresses so phones/tablets on the same
// Wi-Fi know which URL to open.
function lanAddresses() {
  const out = [];
  const nets = os.networkInterfaces();
  for (const iface of Object.values(nets)) {
    for (const ni of iface || []) {
      if (ni.family === 'IPv4' && !ni.internal) out.push(ni.address);
    }
  }
  return out;
}

app.listen(PORT, () => {
  console.log('Attendance app running:');
  console.log(`  On this computer:  http://localhost:${PORT}`);
  for (const ip of lanAddresses()) {
    console.log(`  On the same Wi-Fi: http://${ip}:${PORT}`);
  }
  console.log('Open the "same Wi-Fi" URL on your phone or tablet.');
});
